/**
 * Chamadas à Graph API para os formulários da Meta (Lead Ads). Só no servidor.
 * Todo pedido leva o appsecret_proof: se a chave secreta não for do app que gerou o token, a Meta recusa
 * na hora da conexão, em vez de os avisos de lead falharem calados depois.
 */
import { createHmac } from "node:crypto";
import type { WaLeadQuestion } from "@/server/db/whatsapp-schema";
import { DEFAULT_GRAPH_VERSION, graphBase, GraphError } from "./graph";

type Json = Record<string, unknown>;

/** O que o token precisa para ler os leads e receber o aviso de cada um. */
export const LEAD_PERMISSIONS = ["leads_retrieval", "pages_show_list", "pages_read_engagement", "pages_manage_metadata", "pages_manage_ads"];
/** Direct do Instagram (ler e responder mensagens pela página). */
export const IG_PERMISSIONS = ["instagram_basic", "instagram_manage_messages", "pages_messaging"];
/** Automação por comentário: receber o aviso de comentário e responder em público. */
export const IG_COMMENT_PERMISSIONS = ["instagram_manage_comments"];

export function leadGraphMessage(code: number | null, subcode: number | null, raw: string | null): string {
  const m = raw ?? "";
  if (/appsecret_proof|client secret|app secret/i.test(m)) return "A chave secreta não é do mesmo app que gerou o token. Copie a chave do app certo.";
  if (code === 190) return "Token da Meta vencido ou inválido. Gere um novo e cole em Trocar token.";
  if (code === 4 || code === 17 || code === 32 || code === 613) return "Muitas chamadas para a Meta agora. A gente tenta de novo sozinho.";
  if (code === 100 && subcode === 33) return "A Meta não deixou ler este item. Confira se quem gerou o token tem acesso à página e aos leads (Gerenciador de acesso a leads).";
  if (code === 10 || (code !== null && code >= 200 && code < 300) || code === 3) return `Falta permissão no token para ler os leads desta página${/leads_retrieval|pages_\w+|ads_management/.test(m) ? ` (${m.match(/leads_retrieval|pages_\w+|ads_management/)![0]})` : ""}.`;
  if (code === 1 || code === 2) return "A Meta está instável agora. A gente tenta de novo sozinho.";
  return m ? `A Meta respondeu: ${m.slice(0, 200)}` : "Erro na Meta";
}

export class LeadGraph {
  constructor(
    private readonly token: string,
    private readonly secret: string | null,
    private readonly version: string = DEFAULT_GRAPH_VERSION,
  ) {}

  async call<T = Json>(method: "GET" | "POST" | "DELETE", path: string, params: Record<string, string> = {}): Promise<T> {
    const q = new URLSearchParams(params);
    if (this.secret) q.set("appsecret_proof", createHmac("sha256", this.secret).update(this.token).digest("hex"));
    const url = `${graphBase()}/${this.version}/${path}`;
    let res: Response;
    try {
      res = await fetch(method === "POST" ? url : `${url}?${q}`, {
        method,
        headers: { Authorization: `Bearer ${this.token}`, ...(method === "POST" ? { "Content-Type": "application/x-www-form-urlencoded" } : {}) },
        body: method === "POST" ? q.toString() : undefined,
        signal: AbortSignal.timeout(20_000),
        cache: "no-store",
      });
    } catch {
      throw new GraphError("Sem resposta da Meta. A gente tenta de novo sozinho.", 0, null);
    }
    const text = await res.text();
    let data: Json;
    try {
      // ids grandes sem aspas perderiam os últimos dígitos
      data = text ? (JSON.parse(text.replace(/("id"\s*:\s*)(\d+)/g, '$1"$2"')) as Json) : {};
    } catch {
      throw new GraphError("Resposta inesperada da Meta. A gente tenta de novo sozinho.", res.ok ? 502 : res.status, null);
    }
    if (!res.ok || data.error) {
      const e = (data.error ?? {}) as { message?: string; code?: number; error_subcode?: number; fbtrace_id?: string };
      const code = typeof e.code === "number" ? e.code : null;
      throw new GraphError(leadGraphMessage(code, e.error_subcode ?? null, e.message ?? null), res.status, code, e.error_subcode ?? null, e.message ?? null, e.fbtrace_id ?? null);
    }
    return data as T;
  }

  /** Lista com paginação pelo cursor (o endereço "next" da Meta traz o token: não é usado). */
  async list<T = Json>(path: string, params: Record<string, string>, max = 5_000): Promise<T[]> {
    const out: T[] = [];
    let after = "";
    for (;;) {
      const r = await this.call<{ data?: T[]; paging?: { cursors?: { after?: string }; next?: string } }>("GET", path, { limit: "100", ...params, ...(after ? { after } : {}) });
      out.push(...(r.data ?? []));
      const next = r.paging?.next ? (r.paging.cursors?.after ?? "") : "";
      if (!next || next === after || out.length >= max) return out;
      after = next;
    }
  }
}

export const isPermissionError = (e: unknown) => e instanceof GraphError && !e.retryable && !e.tokenInvalid && (e.code === 10 || e.code === 3 || e.code === 100 || (e.code !== null && e.code >= 200 && e.code < 300));

const BASE_FIELDS = "id,created_time,form_id,field_data";
const AD_FIELDS = "ad_id,ad_name,adset_name,campaign_id,campaign_name,is_organic,platform";

/** Pede os dados do anúncio junto; sem permissão para eles, traz pelo menos o lead (que é o que importa). */
export async function withAdFields<T>(run: (fields: string) => Promise<T>): Promise<T> {
  try {
    return await run(`${BASE_FIELDS},${AD_FIELDS}`);
  } catch (e) {
    if (!isPermissionError(e) || (e as GraphError).subcode === 33) throw e;
    return run(BASE_FIELDS);
  }
}

export type FoundPage = { id: string; name: string; token: string };
export type TokenInfo = { app: { id: string; name: string | null }; pages: FoundPage[]; missing: string[]; igMissing: string[]; igCommentsMissing: string[]; tokenExpiresAt: string | null };

/** Confere token e chave secreta e devolve as páginas que eles alcançam. */
export async function inspectToken(token: string, secret: string): Promise<TokenInfo> {
  let g = new LeadGraph(token, secret);
  const app = await g.call<{ id: string; name?: string }>("GET", "app", { fields: "id,name" });
  const appGraph = new LeadGraph(`${app.id}|${secret}`, null);
  const debug = (t: string) => appGraph.call<{ data?: { type?: string; expires_at?: number; scopes?: string[]; is_valid?: boolean } }>("GET", "debug_token", { input_token: t }).then((r) => r.data ?? {});
  let info = await debug(token);
  // token de pessoa vence em 1 ou 2 horas: troca pelo de longa duração, e o token da página que sai dele não vence
  if (info.type === "USER" && info.expires_at) {
    const r = await appGraph.call<{ access_token?: string }>("GET", "oauth/access_token", { grant_type: "fb_exchange_token", client_id: app.id, client_secret: secret, fb_exchange_token: token });
    if (r.access_token) {
      g = new LeadGraph(r.access_token, secret);
      info = await debug(r.access_token);
    }
  }
  let pages: FoundPage[];
  if (info.type === "PAGE") {
    const me = await g.call<{ id: string; name: string }>("GET", "me", { fields: "id,name" });
    pages = [{ id: me.id, name: me.name, token }];
  } else {
    const list = await g.list<{ id: string; name: string; access_token?: string }>("me/accounts", { fields: "id,name,access_token" }, 500);
    pages = list.filter((p) => p.access_token).map((p) => ({ id: p.id, name: p.name, token: p.access_token! }));
    if (pages[0]) info = { ...(await debug(pages[0].token)), scopes: info.scopes };
  }
  const scopes = new Set(info.scopes ?? LEAD_PERMISSIONS);
  return {
    app: { id: app.id, name: app.name ?? null },
    pages,
    missing: LEAD_PERMISSIONS.filter((p) => !scopes.has(p)),
    igMissing: info.scopes ? IG_PERMISSIONS.filter((p) => !scopes.has(p)) : [],
    igCommentsMissing: info.scopes ? IG_COMMENT_PERMISSIONS.filter((p) => !scopes.has(p)) : [],
    tokenExpiresAt: info.expires_at ? new Date(info.expires_at * 1000).toISOString() : null,
  };
}

/** Validade e permissões do token da página já conectada. */
export async function inspectPageToken(appId: string, token: string, secret: string): Promise<{ missing: string[]; igMissing: string[]; igCommentsMissing: string[]; tokenExpiresAt: string | null }> {
  const r = await new LeadGraph(`${appId}|${secret}`, null).call<{ data?: { expires_at?: number; scopes?: string[] } }>("GET", "debug_token", { input_token: token });
  const scopes = new Set(r.data?.scopes ?? LEAD_PERMISSIONS);
  return {
    missing: LEAD_PERMISSIONS.filter((p) => !scopes.has(p)),
    igMissing: r.data?.scopes ? IG_PERMISSIONS.filter((p) => !scopes.has(p)) : [],
    igCommentsMissing: r.data?.scopes ? IG_COMMENT_PERMISSIONS.filter((p) => !scopes.has(p)) : [],
    tokenExpiresAt: r.data?.expires_at ? new Date(r.data.expires_at * 1000).toISOString() : null,
  };
}

/** Instagram profissional ligado à página (null se não houver ou se o token não puder ver). */
export async function instagramOfPage(g: LeadGraph, pageId: string): Promise<{ id: string; username: string | null } | null> {
  try {
    const r = await g.call<{ instagram_business_account?: { id?: string; username?: string } }>("GET", pageId, { fields: "instagram_business_account{id,username}" });
    const ig = r.instagram_business_account;
    return ig?.id ? { id: String(ig.id), username: ig.username ?? null } : null;
  } catch (e) {
    if (e instanceof GraphError && !e.retryable && !e.tokenInvalid) return null;
    throw e;
  }
}

/** Liga o aviso de mensagens do Instagram (objeto "instagram" do app) no mesmo endereço da página. */
export async function setupInstagramWebhook(appId: string, secret: string, o: WebhookTarget & { comments?: boolean }): Promise<WebhookSetup> {
  const g = new LeadGraph(`${appId}|${secret}`, null);
  const want = ["messages", "messaging_seen", "message_reactions", ...(o.comments ? ["comments"] : [])];
  try {
    const subs = await g.call<{ data?: { object: string; callback_url?: string; active?: boolean; fields?: ({ name: string } | string)[] }[] }>("GET", `${appId}/subscriptions`);
    const ig = subs.data?.find((s) => s.object === "instagram" && s.callback_url);
    const fields = (ig?.fields ?? []).map((f) => (typeof f === "string" ? f : f.name));
    if (ig && (await o.live(ig.callback_url!)) && ig.active !== false && want.every((f) => fields.includes(f))) return { state: "OK", detail: null };
    if (ig && !o.ours(ig.callback_url!) && !o.force) {
      let host = ig.callback_url!;
      try {
        host = new URL(host).host;
      } catch {
        // endereço estranho: mostra como veio
      }
      return { state: "OTHER", detail: host };
    }
    await g.call("POST", `${appId}/subscriptions`, { object: "instagram", callback_url: o.url, verify_token: o.verifyToken, fields: [...new Set([...(ig ? fields : []), ...want])].join(","), include_values: "true" });
    return { state: "OK", detail: null };
  } catch (e) {
    return { state: "FAILED", detail: e instanceof GraphError ? (e.details ?? e.message).slice(0, 300) : "Não foi possível ligar o aviso do Instagram" };
  }
}

export type WebhookSetup = { state: "OK" | "OTHER" | "FAILED"; detail: string | null };

/**
 * Para onde apontar o aviso do app. ours: o endereço é do Subrinho (pode trocar sem perguntar). live: além disso,
 * a chave dele ainda é de uma página conectada (o app tem um endereço só, compartilhado por todas as páginas dele).
 */
export type WebhookTarget = { url: string; verifyToken: string; ours: (url: string) => boolean; live: (url: string) => Promise<boolean>; force?: boolean };

/**
 * Liga o aviso de lead do app ao Subrinho. Cada app tem um só endereço para o objeto Página: se já houver
 * outro sistema nele, não troca sem a agência confirmar (force).
 */
export async function setupWebhook(appId: string, secret: string, o: WebhookTarget): Promise<WebhookSetup> {
  const g = new LeadGraph(`${appId}|${secret}`, null);
  try {
    const subs = await g.call<{ data?: { object: string; callback_url?: string; active?: boolean; fields?: ({ name: string } | string)[] }[] }>("GET", `${appId}/subscriptions`);
    const page = subs.data?.find((s) => s.object === "page" && s.callback_url);
    const fields = (page?.fields ?? []).map((f) => (typeof f === "string" ? f : f.name));
    if (page && (await o.live(page.callback_url!)) && page.active !== false && fields.includes("leadgen")) return { state: "OK", detail: null };
    if (page && !o.ours(page.callback_url!) && !o.force) {
      let host = page.callback_url!;
      try {
        host = new URL(host).host;
      } catch {
        // endereço estranho: mostra como veio
      }
      return { state: "OTHER", detail: host };
    }
    await g.call("POST", `${appId}/subscriptions`, { object: "page", callback_url: o.url, verify_token: o.verifyToken, fields: [...new Set([...(page ? fields : []), "leadgen"])].join(","), include_values: "true" });
    return { state: "OK", detail: null };
  } catch (e) {
    return { state: "FAILED", detail: e instanceof GraphError ? (e.details ?? e.message).slice(0, 300) : "Não foi possível ligar o aviso" };
  }
}

export type MetaLead = { id: string; created_time?: string; form_id?: string; ad_id?: string; ad_name?: string; campaign_name?: string; field_data?: unknown };

export async function fetchForm(g: LeadGraph, formId: string): Promise<{ name: string; status: string | null; questions: WaLeadQuestion[] }> {
  const f = await g.call<{ name?: string; status?: string; questions?: { key?: string; label?: string; type?: string; options?: { key?: string; value?: string }[] }[] }>("GET", formId, { fields: "id,name,status,questions" });
  return {
    name: (f.name ?? "Formulário").slice(0, 200),
    status: f.status ?? null,
    questions: (f.questions ?? []).filter((q) => q.key).map((q) => ({ key: q.key!, label: q.label ?? q.key!, type: q.type ?? "CUSTOM", ...(q.options?.length ? { options: q.options.map((o) => ({ key: String(o.key ?? o.value ?? ""), value: String(o.value ?? o.key ?? "") })) } : {}) })),
  };
}
