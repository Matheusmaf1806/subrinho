/**
 * "Entrar com o Facebook" para conectar a página dos formulários da Meta sem copiar token.
 *
 *   botão → /api/afiliado/whatsapp/facebook → janela da Meta → /api/afiliado/whatsapp/facebook/retorno
 *         → token da pessoa guardado cifrado num cookie curto → escolhe a página → connectLeadPage
 *
 * O app e a chave secreta ficam em variáveis de ambiente (nunca vão para o navegador). Daí em diante tudo é
 * igual ao token colado: o token da pessoa vira o de longa duração e o da página, que não vence, é o que fica.
 */
import { timingSafeEqual } from "node:crypto";
import { randomToken } from "@/lib/random";
import { openSecret, sealSecret } from "@/server/auth/totp";
import { DEFAULT_GRAPH_VERSION, GraphError } from "./graph";
import { IG_COMMENT_PERMISSIONS, IG_PERMISSIONS, LEAD_PERMISSIONS, LeadGraph } from "./lead-graph";
import { WaError } from "./store";

export const FB_STATE_COOKIE = "wa_fb_state";
export const FB_LOGIN_COOKIE = "wa_fb_login";
export const FB_START_PATH = "/api/afiliado/whatsapp/facebook";
export const FB_CALLBACK_PATH = "/api/afiliado/whatsapp/facebook/retorno";
/** O cookie do login só vai para as rotas do WhatsApp. */
export const FB_COOKIE_PATH = "/api/afiliado/whatsapp";
/** Tempo para terminar na janela da Meta e para escolher a página depois. */
export const FB_STATE_TTL_S = 10 * 60;
export const FB_LOGIN_TTL_S = 15 * 60;

/**
 * Pedidas no login clássico. No Login para Empresas, as permissões vêm da configuração (config_id).
 * business_management: sem ela, me/accounts pode não trazer as páginas que pertencem a um portfólio de empresa.
 * ads_management fica de fora: só servia para o nome do anúncio no lead, que cai no nome do formulário sem ela.
 */
export const FB_SCOPES = [...LEAD_PERMISSIONS, ...IG_PERMISSIONS, ...IG_COMMENT_PERMISSIONS, "business_management"];

export type FacebookLoginConfig = {
  appId: string;
  secret: string;
  configId: string | null;
};

export function facebookLoginConfig(): FacebookLoginConfig | null {
  const appId = process.env.META_LEADS_APP_ID?.trim() ?? "";
  const secret = process.env.META_LEADS_APP_SECRET?.trim() ?? "";
  if (!/^\d{5,25}$/.test(appId) || !/^[0-9a-f]{32}$/i.test(secret)) return null;
  // sem chave de cifra, o token não pode ser guardado
  if (!process.env.AUTH_SECRET && !process.env.CRON_SECRET) return null;
  return {
    appId,
    secret,
    configId: process.env.META_LEADS_LOGIN_CONFIG_ID?.trim() || null,
  };
}

export const callbackUrl = (base: string) => `${base.replace(/\/+$/, "")}${FB_CALLBACK_PATH}`;

export function loginDialogUrl(cfg: FacebookLoginConfig, base: string, state: string): string {
  // só para testes locais: a "janela da Meta" do simulador
  const dialog = (process.env.META_LOGIN_DIALOG_BASE?.trim() || "https://www.facebook.com").replace(/\/+$/, "");
  const q = new URLSearchParams({
    client_id: cfg.appId,
    redirect_uri: callbackUrl(base),
    state,
    response_type: "code",
  });
  if (cfg.configId) q.set("config_id", cfg.configId);
  else q.set("scope", FB_SCOPES.join(","));
  return `${dialog}/${DEFAULT_GRAPH_VERSION}/dialog/oauth?${q}`;
}

type Ticket = { v: string; a: string; u: string; exp: number };

function seal(t: Ticket): string {
  return sealSecret(JSON.stringify(t));
}

function open(value: string | undefined | null): Ticket | null {
  const raw = openSecret(value);
  if (!raw) return null;
  try {
    const t = JSON.parse(raw) as Ticket;
    return typeof t.v === "string" && typeof t.a === "string" && typeof t.u === "string" && typeof t.exp === "number" ? t : null;
  } catch {
    return null;
  }
}

const same = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

/** Começa o login: o "state" vai para a Meta e uma cópia cifrada, presa a quem clicou, fica no cookie. */
export function startLogin(who: { affiliateId: string; userId: string }, now = Date.now()): { state: string; cookie: string } {
  const state = randomToken(24);
  return {
    state,
    cookie: seal({
      v: state,
      a: who.affiliateId,
      u: who.userId,
      exp: now + FB_STATE_TTL_S * 1000,
    }),
  };
}

/** Confere que a volta da Meta é do login que esta pessoa começou (protege contra login forjado). */
export function checkState(cookie: string | undefined, state: string | null, who: { affiliateId: string; userId: string }, now = Date.now()): void {
  const t = open(cookie);
  if (!t || !state || t.exp < now || !same(t.v, state) || t.a !== who.affiliateId || t.u !== who.userId)
    throw new WaError("O login com o Facebook expirou ou veio de outra janela. Clique em Entrar com o Facebook de novo.");
}

/** Troca o código que a Meta devolveu pelo token da pessoa. */
export async function exchangeCode(cfg: FacebookLoginConfig, code: string, base: string): Promise<string> {
  if (!code || code.length > 2000) throw new WaError("A Meta não devolveu o código do login. Tente de novo.");
  try {
    const r = await new LeadGraph(`${cfg.appId}|${cfg.secret}`, null).call<{
      access_token?: string;
    }>("GET", "oauth/access_token", {
      client_id: cfg.appId,
      client_secret: cfg.secret,
      redirect_uri: callbackUrl(base),
      code,
    });
    if (!r.access_token) throw new WaError("A Meta não devolveu o acesso. Tente de novo.");
    return r.access_token;
  } catch (e) {
    if (e instanceof GraphError) {
      if (/redirect_uri|URL blocked|redirect/i.test(e.details ?? e.message))
        throw new WaError(`A Meta recusou o endereço de retorno. No app, em Login do Facebook para Empresas, Configurações, adicione ${callbackUrl(base)} nos URIs de redirecionamento.`);
      if (/code has expired|been used|verification code/i.test(e.details ?? e.message)) throw new WaError("O login com o Facebook expirou. Clique em Entrar com o Facebook de novo.");
      throw new WaError(e.message);
    }
    throw e;
  }
}

/** Guarda o token da pessoa só pelo tempo de escolher a página, preso à agência e a quem entrou. */
export function sealLogin(token: string, who: { affiliateId: string; userId: string }, now = Date.now()): string {
  return seal({
    v: token,
    a: who.affiliateId,
    u: who.userId,
    exp: now + FB_LOGIN_TTL_S * 1000,
  });
}

export function openLogin(cookie: string | undefined, who: { affiliateId: string; userId: string }, now = Date.now()): string {
  const t = open(cookie);
  if (!t || t.exp < now || t.a !== who.affiliateId || t.u !== who.userId) throw new WaError("O login com o Facebook expirou. Clique em Entrar com o Facebook de novo.");
  return t.v;
}

/** Mensagem curta e segura para a volta da Meta quando a pessoa cancela ou algo falha. */
export function loginErrorText(error: string | null, reason: string | null): string {
  if (error === "access_denied" || reason === "user_denied") return "Login cancelado. Nada foi conectado.";
  return "A Meta não concluiu o login. Tente de novo.";
}
