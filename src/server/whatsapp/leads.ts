/**
 * Formulários da Meta (Lead Ads) direto no CRM, sem ferramenta no meio.
 *
 *   aviso da Meta (webhook) ─┐
 *                            ├→ wa_leads (um por lead, nunca repete) → contato + conversa + automações
 *   conferência periódica ───┘
 *
 * O aviso chega em segundos. A conferência busca na Meta o que o aviso perdeu (site fora do ar, token
 * vencido, webhook desligado), então nenhum lead depende de um único caminho. O que falha fica na fila
 * e tenta de novo. Lead gravado e contato criado na mesma transação: ou tudo, ou nada.
 */
import { and, asc, desc, eq, inArray, or, sql } from "drizzle-orm";
import { db, type Tx } from "@/server/db";
import {
  waAccounts,
  waContacts,
  waContactTags,
  waConversations,
  waCycles,
  waFields,
  waLeadForms,
  waLeadPages,
  waLeads,
  waMessages,
  waStages,
  waTags,
  type WaAccount,
  type WaLead,
  type WaLeadChecks,
  type WaLeadEffects,
  type WaLeadPage,
  type WaLeadQuestion,
} from "@/server/db/whatsapp-schema";
import { openSecret, sealSecret } from "@/server/auth/totp";
import { randomToken } from "@/lib/random";
import { fireTrigger, pickAgent } from "./automations";
import { ensureDefaults, validateField } from "./crm";
import { stampOrigin } from "./entry-links";
import { DEFAULT_GRAPH_VERSION, GraphError } from "./graph";
import { assign, defaultStageId, ensureConversation, openConversation, upsertContact, type InboundResult } from "./inbox";
import { instagramAccountOf, receiveInstagram } from "./instagram";
import { igHandle, igKey } from "./instagram-rules";
import { fetchForm, IG_COMMENT_PERMISSIONS, inspectPageToken, inspectToken, instagramOfPage, isPermissionError, LeadGraph, setupInstagramWebhook, setupWebhook, withAdFields, type MetaLead, type WebhookTarget } from "./lead-graph";
import { fieldLabel, leadNote, leadTime, MAX_LEAD_ATTEMPTS, parseLeadgen, parseMetaJson, readLead, retryDelayMs, standardField } from "./lead-rules";
import { pushLead } from "./push-notify";
import { verifySignature } from "./signature";
import { publish, WaError } from "./store";
import { templateName } from "./template-build";

const DAY = 86_400_000;
/** Intervalo da conferência periódica com a Meta. */
const SYNC_EVERY_MS = 10 * 60_000;
/** A conferência volta um pouco no tempo para não perder lead que a Meta demorou a publicar. */
const SYNC_OVERLAP_MS = 2 * DAY;
const MAX_FIELDS = 50;

const WEBHOOK_PATH = "/api/whatsapp/leads/";
const webhookUrl = (base: string, key: string) => `${base.replace(/\/+$/, "")}${WEBHOOK_PATH}${key}`;

/** Endereço do aviso de uma página: é do Subrinho se começa pelo caminho dele, e vale se a chave ainda existe. */
function webhookTarget(p: WaLeadPage, base: string, force = false): WebhookTarget {
  const prefix = `${base.replace(/\/+$/, "")}${WEBHOOK_PATH}`;
  const ours = (u: string) => u.startsWith(prefix);
  return {
    url: webhookUrl(base, p.webhookKey),
    verifyToken: p.verifyToken,
    ours,
    live: async (u) => {
      if (!ours(u)) return false;
      const key = u.slice(prefix.length).split(/[/?#]/)[0];
      if (!key) return false;
      const [r] = await db.select({ id: waLeadPages.id }).from(waLeadPages).where(and(eq(waLeadPages.webhookKey, key), eq(waLeadPages.appId, p.appId)));
      return !!r;
    },
    force,
  };
}
const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e)).slice(0, 500);

function graphFor(p: Pick<WaLeadPage, "accessToken" | "appSecret" | "graphVersion">): LeadGraph {
  const token = openSecret(p.accessToken);
  const secret = openSecret(p.appSecret);
  if (!token || !secret) throw new WaError("Credenciais ilegíveis: cole o token e a chave secreta de novo em Trocar token", "TOKEN");
  return new LeadGraph(token, secret, p.graphVersion);
}

// ───────────── Conexão ─────────────

function cleanCreds(token: string, secret: string) {
  if (!process.env.AUTH_SECRET && !process.env.CRON_SECRET) throw new WaError("Configure AUTH_SECRET (ou CRON_SECRET) no servidor antes de conectar uma página");
  const t = token.replace(/\s/g, "");
  const s = secret.trim();
  if (t.length < 30) throw new WaError("Token muito curto: cole o token completo");
  if (!/^[0-9a-f]{32}$/i.test(s)) throw new WaError("A chave secreta do app tem 32 caracteres (0-9 e a-f)");
  return { token: t, secret: s };
}

async function inspect(token: string, secret: string) {
  try {
    return await inspectToken(token, secret);
  } catch (e) {
    if (e instanceof GraphError) throw new WaError(e.message.replace(" e cole em Trocar token", ""));
    throw e;
  }
}

/** Páginas que o token alcança (para a pessoa escolher). Nunca devolve os tokens delas. */
export async function findLeadPages(affiliateId: string, token: string, secret: string) {
  const c = cleanCreds(token, secret);
  const info = await inspect(c.token, c.secret);
  if (!info.pages.length) throw new WaError("Este token não alcança nenhuma página. Ao gerar, marque a página e a permissão pages_show_list.");
  const taken = await db.select({ pageId: waLeadPages.pageId, affiliateId: waLeadPages.affiliateId }).from(waLeadPages).where(inArray(waLeadPages.pageId, info.pages.map((p) => p.id)));
  return {
    app: info.app,
    missing: info.missing,
    pages: info.pages.map((p) => {
      const t = taken.find((x) => x.pageId === p.id);
      return { id: p.id, name: p.name, taken: t ? (t.affiliateId === affiliateId ? ("mine" as const) : ("other" as const)) : null };
    }),
  };
}

export type LeadPageSettings = { accountId?: string | null; tagId?: string | null; stageId?: string | null };

async function checkSettings(affiliateId: string, s: LeadPageSettings) {
  if (s.accountId) {
    const [a] = await db.select({ id: waAccounts.id }).from(waAccounts).where(and(eq(waAccounts.id, s.accountId), eq(waAccounts.affiliateId, affiliateId)));
    if (!a) throw new WaError("Número não encontrado");
  }
  if (s.tagId) {
    const [t] = await db.select({ id: waTags.id }).from(waTags).where(and(eq(waTags.id, s.tagId), eq(waTags.affiliateId, affiliateId)));
    if (!t) throw new WaError("Etiqueta não encontrada");
  }
  if (s.stageId) {
    const [st] = await db.select({ id: waStages.id }).from(waStages).where(and(eq(waStages.id, s.stageId), eq(waStages.affiliateId, affiliateId)));
    if (!st) throw new WaError("Etapa não encontrada");
  }
  return { accountId: s.accountId || null, tagId: s.tagId || null, stageId: s.stageId || null };
}

/** Conecta a página (ou troca o token de uma já conectada) e liga o aviso de lead na Meta. */
export async function connectLeadPage(affiliateId: string, input: { token: string; secret: string; pageId: string; includePast?: boolean } & LeadPageSettings, base: string): Promise<WaLeadPage> {
  const c = cleanCreds(input.token, input.secret);
  const info = await inspect(c.token, c.secret);
  const page = info.pages.find((p) => p.id === input.pageId);
  if (!page) throw new WaError("Este token não alcança a página escolhida");
  if (info.missing.includes("leads_retrieval")) throw new WaError("O token não tem a permissão leads_retrieval, que libera a leitura dos leads. Gere outro com ela marcada.");
  const [cur] = await db.select().from(waLeadPages).where(eq(waLeadPages.pageId, page.id));
  if (cur && cur.affiliateId !== affiliateId) throw new WaError("Esta página já está conectada em outra agência");
  await ensureDefaults(affiliateId);
  const creds = { pageName: page.name, appId: info.app.id, appName: info.app.name, graphVersion: DEFAULT_GRAPH_VERSION, accessToken: sealSecret(page.token), appSecret: sealSecret(c.secret), checks: { missing: info.missing, igMissing: info.igMissing, igCommentsMissing: info.igCommentsMissing, tokenExpiresAt: info.tokenExpiresAt } satisfies WaLeadChecks, status: "CONNECTED", statusDetail: null, nextSyncAt: new Date(), updatedAt: new Date() };
  let row: WaLeadPage | undefined;
  if (cur) {
    [row] = await db.update(waLeadPages).set(creds).where(eq(waLeadPages.id, cur.id)).returning();
    // o que estava parado por causa do token antigo tenta agora
    await db.update(waLeads).set({ nextAttemptAt: new Date(), attempts: 0 }).where(and(eq(waLeads.leadPageId, cur.id), eq(waLeads.status, "PENDING")));
  } else {
    const settings = await checkSettings(affiliateId, input);
    // margem: a Meta marca a hora sem fração de segundo e o relógio dela não é o nosso
    const now = Date.now() - 60_000;
    [row] = await db
      .insert(waLeadPages)
      .values({ affiliateId, pageId: page.id, ...creds, ...settings, verifyToken: randomToken(18), webhookKey: randomToken(18), liveFrom: new Date(now), syncFrom: new Date(input.includePast ? now - 90 * DAY : now), syncedUntil: new Date(input.includePast ? now - 90 * DAY : now) })
      .onConflictDoNothing()
      .returning();
    if (!row) throw new WaError("Esta página já está conectada");
  }
  return checkLeadPage(row, base);
}

export async function saveLeadSettings(affiliateId: string, id: string, s: LeadPageSettings): Promise<void> {
  const v = await checkSettings(affiliateId, s);
  const r = await db.update(waLeadPages).set({ ...v, updatedAt: new Date() }).where(and(eq(waLeadPages.id, id), eq(waLeadPages.affiliateId, affiliateId))).returning({ id: waLeadPages.id });
  if (!r.length) throw new WaError("Página não encontrada", "NOT_FOUND");
}

export async function leadPageOf(affiliateId: string, id: string): Promise<WaLeadPage> {
  const [p] = await db.select().from(waLeadPages).where(and(eq(waLeadPages.id, id), eq(waLeadPages.affiliateId, affiliateId)));
  if (!p) throw new WaError("Página não encontrada", "NOT_FOUND");
  return p;
}

/** Confere tudo na Meta e religa o que faltar: token, permissões, inscrição da página e endereço do aviso. */
export async function checkLeadPage(p: WaLeadPage, base: string, force = false): Promise<WaLeadPage> {
  const checks: WaLeadChecks = {};
  let status = "CONNECTED";
  let detail: string | null = null;
  const igAcc = await instagramAccountOf(p.id);
  const igWanted = !!igAcc && igAcc.status !== "DISABLED";
  let ig: { id: string; username: string | null } | null | undefined;
  try {
    const g = graphFor(p);
    const secret = openSecret(p.appSecret)!;
    Object.assign(checks, await inspectPageToken(p.appId, openSecret(p.accessToken)!, secret));
    const target = webhookTarget(p, base, force);
    const w = await setupWebhook(p.appId, secret, target);
    checks.webhook = w.state;
    checks.webhookDetail = w.detail;
    // Instagram profissional ligado à página (para o Direct)
    ig = await instagramOfPage(g, p.pageId);
    const igOn = igWanted && !!ig && igKey(ig.id) === igAcc!.phoneNumberId;
    try {
      // subscribed_fields substitui a lista do app na página: mantém o que já estava ligado
      const subs = await g.call<{ data?: { id?: string; subscribed_fields?: string[] }[] }>("GET", `${p.pageId}/subscribed_apps`, { fields: "id,subscribed_fields" });
      const mine = subs.data?.find((a) => a.id === p.appId)?.subscribed_fields ?? [];
      if (!mine.includes("leadgen")) await g.call("POST", `${p.pageId}/subscribed_apps`, { subscribed_fields: [...mine, "leadgen"].join(",") });
      checks.subscribed = true;
      if (igOn) {
        // separado: se faltar permissão para as mensagens, o aviso de lead continua ligado
        try {
          if (!mine.includes("messages")) await g.call("POST", `${p.pageId}/subscribed_apps`, { subscribed_fields: [...new Set([...mine, "leadgen", "messages"])].join(",") });
          checks.igSubscribed = true;
        } catch (e) {
          if (!(e instanceof GraphError)) throw e;
          checks.igSubscribed = false;
        }
      }
    } catch (e) {
      if (!(e instanceof GraphError)) throw e;
      checks.subscribed = false;
    }
    if (igOn) {
      // comentários só com a permissão; se a Meta recusar o campo, as mensagens continuam ligadas
      const comments = !(checks.igCommentsMissing ?? IG_COMMENT_PERMISSIONS).length;
      let w2 = await setupInstagramWebhook(p.appId, secret, { ...target, comments });
      if (comments && w2.state === "FAILED") {
        checks.igComments = "FAILED";
        w2 = await setupInstagramWebhook(p.appId, secret, target);
      } else checks.igComments = comments && w2.state === "OK" ? "OK" : undefined;
      checks.igWebhook = w2.state;
      checks.igWebhookDetail = w2.detail;
    }
    await syncForms(p, g); // por último: se faltar permissão só aqui, o aviso na hora já ficou ligado
  } catch (e) {
    if (!(e instanceof GraphError) && !(e instanceof WaError)) throw e;
    // instabilidade da Meta não é defeito da conexão
    if (e instanceof GraphError && e.retryable) detail = e.message;
    else {
      status = "ERROR";
      detail = e.message;
    }
  }
  const igPatch = ig !== undefined ? { igUserId: ig?.id ?? null, igUsername: ig?.username ?? null } : {};
  const [u] = await db.update(waLeadPages).set({ status, statusDetail: detail, checks: { ...p.checks, ...checks }, ...igPatch, updatedAt: new Date() }).where(eq(waLeadPages.id, p.id)).returning();
  if (igWanted) await syncInstagramAccount(igAcc!, u ?? p, { status, detail, checks, ig });
  await db.transaction((tx) => publish(tx, p.affiliateId, null, "contact"));
  return u ?? p;
}

/** Leva o resultado da conferência para a conta do Direct: token novo da página e o que impede de receber. */
async function syncInstagramAccount(acc: WaAccount, p: WaLeadPage, r: { status: string; detail: string | null; checks: WaLeadChecks; ig: { id: string; username: string | null } | null | undefined }) {
  let status = "CONNECTED";
  let detail: string | null = null;
  const missing = r.checks.igMissing ?? [];
  if (r.status === "ERROR") [status, detail] = ["ERROR", r.detail];
  else if (r.ig === null) [status, detail] = ["ERROR", "A página não tem mais um Instagram profissional ligado"];
  else if (r.ig && igKey(r.ig.id) !== acc.phoneNumberId) [status, detail] = ["ERROR", `A página agora está ligada a outro Instagram (${igHandle(r.ig.username)}). Desligue e ligue o Direct de novo.`];
  else if (missing.length) [status, detail] = ["ERROR", `Falta permissão para o Direct (${missing.join(", ")}). Entre com o Facebook de novo e aceite o acesso ao Instagram.`];
  else if (r.checks.igWebhook === "OTHER") [status, detail] = ["ERROR", `O app já manda as mensagens do Instagram para outro sistema (${r.checks.igWebhookDetail ?? "outro endereço"})`];
  else if (r.checks.igWebhook === "FAILED" || r.checks.igSubscribed === false) [status, detail] = ["ERROR", `Não foi possível ligar o aviso das mensagens do Instagram${r.checks.igWebhookDetail ? `: ${r.checks.igWebhookDetail}` : ""}`];
  else if (r.detail) detail = r.detail; // instabilidade da Meta: segue ligado
  const sameIg = r.ig && igKey(r.ig.id) === acc.phoneNumberId;
  await db
    .update(waAccounts)
    .set({
      status,
      statusDetail: detail,
      accessToken: p.accessToken,
      appSecret: p.appSecret,
      graphVersion: p.graphVersion,
      wabaId: p.pageId,
      verifiedName: p.pageName,
      ...(sameIg ? { displayPhone: igHandle(r.ig!.username) } : {}),
      lastCheckedAt: new Date(),
      updatedAt: new Date(),
    })
    .where(eq(waAccounts.id, acc.id));
  await db.transaction((tx) => publish(tx, acc.affiliateId, null, "account"));
}

export type CommentsReady = { ok: boolean; problem: string | null; igUserId: string | null; username: string | null };

/**
 * Automação por comentário: liga o aviso de comentários na página da conta do Instagram (se ainda não estiver)
 * e diz o que falta para funcionar.
 */
export async function instagramCommentsSetup(affiliateId: string, accountId: string, base: string): Promise<CommentsReady> {
  const [acc] = await db.select().from(waAccounts).where(and(eq(waAccounts.id, accountId), eq(waAccounts.affiliateId, affiliateId), eq(waAccounts.channel, "INSTAGRAM")));
  if (!acc) throw new WaError("Conta do Instagram não encontrada", "NOT_FOUND");
  const igUserId = acc.phoneNumberId.replace(/^ig:/, "");
  const username = acc.displayPhone?.replace(/^@/, "") || null;
  if (acc.status === "DISABLED" || !acc.leadPageId) return { ok: false, problem: "O Direct desta conta está desligado. Ligue em Captação.", igUserId, username };
  let [p] = await db.select().from(waLeadPages).where(eq(waLeadPages.id, acc.leadPageId));
  if (!p) return { ok: false, problem: "A página desta conta foi desconectada. Conecte de novo em Captação.", igUserId, username };
  // falta de permissão já conhecida: só muda com novo Entrar com o Facebook (que refaz a conferência)
  if (p.checks.igComments !== "OK" && !p.checks.igCommentsMissing?.length) p = await checkLeadPage(p, base);
  const missing = p.checks.igCommentsMissing ?? [];
  if (missing.length) return { ok: false, problem: "Falta a permissão de comentários do Instagram. Em Captação, clique em Entrar com o Facebook e aprove de novo.", igUserId, username };
  if (p.checks.igComments === "FAILED") return { ok: false, problem: "A Meta recusou o aviso de comentários para este app. Enquanto o app não for aprovado na análise da Meta, isso pode acontecer.", igUserId, username };
  if (p.checks.igComments !== "OK") return { ok: false, problem: p.statusDetail ?? "Não foi possível ligar o aviso de comentários agora. Tente de novo em instantes.", igUserId, username };
  return { ok: true, problem: null, igUserId, username };
}

/** Liga ou desliga o Direct do Instagram ligado à página. Ligado, ele vira mais uma conta na caixa de entrada. */
export async function setInstagramDirect(affiliateId: string, id: string, on: boolean, base: string): Promise<WaLeadPage> {
  const p = await leadPageOf(affiliateId, id);
  const acc = await instagramAccountOf(p.id);
  if (!on) {
    if (acc) {
      // o código de acesso sai da conta do Direct: ao ligar de novo, ele é copiado da página
      await db.update(waAccounts).set({ status: "DISABLED", statusDetail: "Desligado em Captação", accessToken: "", appSecret: "", updatedAt: new Date() }).where(eq(waAccounts.id, acc.id));
      await stopInstagramMessages(p);
      await db.transaction((tx) => publish(tx, affiliateId, null, "account"));
    }
    return p;
  }
  const g = graphFor(p);
  const perms = await inspectPageToken(p.appId, openSecret(p.accessToken)!, openSecret(p.appSecret)!);
  if (perms.igMissing.length) throw new WaError(`O acesso desta página não inclui as mensagens do Instagram (falta ${perms.igMissing.join(", ")}). Clique em Entrar com o Facebook, aceite o acesso ao Instagram e conecte a página de novo.`);
  const ig = await instagramOfPage(g, p.pageId);
  if (!ig) throw new WaError("Esta página não tem uma conta profissional do Instagram ligada. No Facebook, ligue o Instagram à página (Configurações da página › Contas vinculadas) e tente de novo.");
  const key = igKey(ig.id);
  const [taken] = await db.select().from(waAccounts).where(eq(waAccounts.phoneNumberId, key));
  if (taken && taken.affiliateId !== affiliateId) throw new WaError("Este Instagram já está ligado em outra agência");
  const values = {
    channel: "INSTAGRAM",
    leadPageId: p.id,
    wabaId: p.pageId,
    displayPhone: igHandle(ig.username),
    verifiedName: p.pageName,
    accessToken: p.accessToken,
    appSecret: p.appSecret,
    graphVersion: p.graphVersion,
    status: "PENDING",
    statusDetail: null,
    updatedAt: new Date(),
  };
  if (taken) await db.update(waAccounts).set(values).where(eq(waAccounts.id, taken.id));
  else await db.insert(waAccounts).values({ affiliateId, phoneNumberId: key, label: `Instagram ${igHandle(ig.username)}`, ...values, verifyToken: randomToken(18), webhookKey: randomToken(18) });
  const [fresh] = await db.update(waLeadPages).set({ igUserId: ig.id, igUsername: ig.username }).where(eq(waLeadPages.id, p.id)).returning();
  return checkLeadPage(fresh ?? p, base);
}

/** Tira o aviso de mensagens da página (o de lead continua). */
async function stopInstagramMessages(p: WaLeadPage): Promise<void> {
  try {
    const g = graphFor(p);
    const subs = await g.call<{ data?: { id?: string; subscribed_fields?: string[] }[] }>("GET", `${p.pageId}/subscribed_apps`, { fields: "id,subscribed_fields" });
    const mine = subs.data?.find((a) => a.id === p.appId)?.subscribed_fields ?? [];
    if (mine.includes("messages")) {
      const rest = mine.filter((f) => f !== "messages");
      await g.call(rest.length ? "POST" : "DELETE", `${p.pageId}/subscribed_apps`, rest.length ? { subscribed_fields: rest.join(",") } : {});
    }
  } catch {
    // sem acesso: com a conta desligada, o que chegar é ignorado
  }
}

/** Desliga a página. Os contatos e as respostas que já entraram continuam. */
export async function disconnectLeadPage(affiliateId: string, id: string, base = process.env.APP_URL ?? ""): Promise<void> {
  const p = await leadPageOf(affiliateId, id);
  try {
    // só tira o "leadgen": o app pode usar outros avisos da mesma página
    const g = graphFor(p);
    const subs = await g.call<{ data?: { id?: string; subscribed_fields?: string[] }[] }>("GET", `${p.pageId}/subscribed_apps`, { fields: "id,subscribed_fields" });
    const mine = subs.data?.find((a) => a.id === p.appId)?.subscribed_fields ?? [];
    const rest = mine.filter((f) => f !== "leadgen" && f !== "messages");
    if (mine.includes("leadgen") || mine.includes("messages")) await g.call(rest.length ? "POST" : "DELETE", `${p.pageId}/subscribed_apps`, rest.length ? { subscribed_fields: rest.join(",") } : {});
  } catch {
    // token vencido: a Meta para de avisar sozinha quando o endereço deixa de responder
  }
  // o Direct sai junto: as conversas ficam, mas sem o acesso da página não dá para responder. O código de acesso é
  // apagado na hora (como diz a política de privacidade)
  await db.update(waAccounts).set({ status: "DISABLED", statusDetail: "A página foi desconectada em Captação", accessToken: "", appSecret: "", updatedAt: new Date() }).where(and(eq(waAccounts.leadPageId, p.id), eq(waAccounts.channel, "INSTAGRAM")));
  await db.delete(waLeadPages).where(eq(waLeadPages.id, p.id));
  if (base) await repointAppWebhooks(p.appId, base).catch((e) => console.error("[whatsapp] aviso do app:", errorText(e)));
}

/**
 * O app tem um endereço de aviso só, com a chave de uma das páginas. Quando essa página sai, o aviso passa para
 * outra página do mesmo app; sem isso, as outras páginas (de qualquer agência) deixariam de receber avisos.
 */
export async function repointAppWebhooks(appId: string, base: string): Promise<void> {
  // da mais nova para a mais antiga: a chave secreta de uma página antiga pode estar vencida ou ilegível
  const pages = await db.select().from(waLeadPages).where(eq(waLeadPages.appId, appId)).orderBy(desc(waLeadPages.createdAt));
  for (const p of pages) {
    const secret = openSecret(p.appSecret);
    if (secret && (await setupWebhook(appId, secret, webhookTarget(p, base))).state === "OK") break;
  }
  // Instagram: só para uma página com o Direct ligado (os campos já assinados, como comentários, continuam)
  for (const q of pages) {
    const acc = await instagramAccountOf(q.id);
    const secret = openSecret(q.appSecret);
    if (acc && acc.status !== "DISABLED" && secret && (await setupInstagramWebhook(appId, secret, webhookTarget(q, base))).state === "OK") break;
  }
}

// ───────────── Webhook ─────────────

export async function verifyLeadWebhook(key: string, params: URLSearchParams): Promise<{ status: number; body: string }> {
  const [p] = await db.select().from(waLeadPages).where(eq(waLeadPages.webhookKey, key));
  if (!p) return { status: 404, body: "Não encontrado" };
  if (params.get("hub.mode") !== "subscribe" || params.get("hub.verify_token") !== p.verifyToken) return { status: 403, body: "Token de verificação inválido" };
  await db.update(waLeadPages).set({ webhookVerifiedAt: new Date() }).where(eq(waLeadPages.id, p.id));
  return { status: 200, body: params.get("hub.challenge") ?? "" };
}

/** Confere a assinatura e guarda os leads avisados. Devolve os ids para processar depois da resposta. */
export async function receiveLeadWebhook(key: string, raw: string, signature: string | null): Promise<{ status: number; body: string; ids: string[]; effects?: InboundResult[]; comments?: string[]; followUps?: (() => Promise<void>)[] }> {
  const [p] = await db.select().from(waLeadPages).where(eq(waLeadPages.webhookKey, key));
  if (!p) return { status: 404, body: "Não encontrado", ids: [] };
  const secret = openSecret(p.appSecret);
  if (!secret || !verifySignature(raw, signature, secret)) return { status: 401, body: "Assinatura inválida", ids: [] };
  let body: unknown;
  try {
    body = parseMetaJson(raw);
  } catch {
    return { status: 400, body: "JSON inválido", ids: [] };
  }
  // mensagens do Direct do Instagram chegam pelo mesmo endereço da página
  if ((body as { object?: unknown } | null)?.object === "instagram") return { status: 200, body: "EVENT_RECEIVED", ids: [], ...(await receiveInstagram(p, body)) };
  const ids: string[] = [];
  const pages = new Map<string, WaLeadPage | null>([[p.pageId, p]]);
  for (const ev of parseLeadgen(body)) {
    // um app tem um só endereço de aviso: as outras páginas do mesmo app chegam por aqui também
    if (!pages.has(ev.pageId)) {
      const [other] = await db.select().from(waLeadPages).where(and(eq(waLeadPages.pageId, ev.pageId), eq(waLeadPages.appId, p.appId)));
      pages.set(ev.pageId, other ?? null);
    }
    const target = pages.get(ev.pageId);
    if (!target) continue;
    await db.update(waLeadPages).set({ lastWebhookAt: new Date() }).where(eq(waLeadPages.id, target.id));
    const [ins] = await db
      .insert(waLeads)
      .values({ affiliateId: target.affiliateId, leadPageId: target.id, leadgenId: ev.leadgenId, formId: ev.formId, adId: ev.adId, leadAt: ev.at })
      .onConflictDoNothing()
      .returning({ id: waLeads.id });
    if (ins) ids.push(ins.id);
  }
  return { status: 200, body: "EVENT_RECEIVED", ids };
}

// ───────────── Processamento ─────────────

/** Nome e perguntas do formulário (guardados; a Meta não deixa mudar as perguntas depois de publicado). */
async function formOf(p: WaLeadPage, g: LeadGraph, formId: string | null): Promise<{ name: string | null; questions: WaLeadQuestion[] }> {
  if (!formId) return { name: null, questions: [] };
  const [f] = await db.select().from(waLeadForms).where(and(eq(waLeadForms.leadPageId, p.id), eq(waLeadForms.formId, formId)));
  if (f?.questions.length) return f;
  try {
    const got = await fetchForm(g, formId);
    await db.insert(waLeadForms).values({ leadPageId: p.id, formId, ...got }).onConflictDoUpdate({ target: [waLeadForms.leadPageId, waLeadForms.formId], set: { ...got, fetchedAt: new Date() } });
    return got;
  } catch (e) {
    // sem permissão para ver o formulário, o lead entra com as chaves das perguntas no lugar do texto
    if (isPermissionError(e)) return { name: f?.name ?? null, questions: [] };
    throw e;
  }
}

/** Guarda as respostas nos campos do contato: usa o campo padrão quando serve e cria um para as outras perguntas. */
async function applyAnswers(tx: Tx, affiliateId: string, current: Record<string, string>, answers: { label: string; value: string }[], overwrite: boolean): Promise<Record<string, string>> {
  const custom = { ...current };
  if (!answers.length) return custom;
  // dois leads juntos não podem criar o mesmo campo nem passar do limite
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${"wa-fields:" + affiliateId}))`);
  const fields = await tx.select().from(waFields).where(eq(waFields.affiliateId, affiliateId));
  const put = (key: string, type: string, options: string[], value: string): boolean => {
    try {
      const v = validateField(type, value, options);
      if (v && (overwrite || !custom[key])) custom[key] = v;
      return true;
    } catch {
      return false; // resposta que não cabe no tipo do campo (ex.: "3 ou mais" num campo de número)
    }
  };
  for (const a of answers) {
    const std = standardField(a.label);
    const f = std ? fields.find((x) => x.key === std) : undefined;
    if (f && put(f.key, f.type, f.options, a.value)) continue;
    const label = fieldLabel(a.label);
    let key = templateName(label).slice(0, 40);
    if (!key) continue;
    let own = fields.find((x) => x.key === key);
    // já existe um campo com esse nome e outro tipo: usa um próprio do formulário
    if (own && !put(own.key, own.type, own.options, a.value)) {
      key = `form_${key}`.slice(0, 40);
      own = fields.find((x) => x.key === key);
      if (own) put(own.key, own.type, own.options, a.value);
    } else if (own) continue;
    if (!own && fields.length < MAX_FIELDS) {
      const [n] = await tx.insert(waFields).values({ affiliateId, key, label, type: "TEXT", position: fields.length }).onConflictDoNothing().returning();
      if (n) {
        fields.push(n);
        put(n.key, n.type, n.options, a.value);
      }
    }
    // passou do limite de campos: a resposta continua na conversa e na lista de leads
  }
  return custom;
}

async function accountFor(tx: Tx, p: WaLeadPage) {
  // lead tem telefone: conversa só pelo WhatsApp
  const list = await tx.select().from(waAccounts).where(and(eq(waAccounts.affiliateId, p.affiliateId), eq(waAccounts.channel, "WHATSAPP"))).orderBy(asc(waAccounts.createdAt));
  return list.find((a) => a.id === p.accountId && a.status !== "DISABLED") ?? list.find((a) => a.status === "CONNECTED") ?? list.find((a) => a.status !== "DISABLED") ?? null;
}

/** Grava o contato e a conversa do lead numa transação só. */
async function storeLead(leadId: string, p: WaLeadPage, meta: MetaLead, form: { name: string | null; questions: WaLeadQuestion[] }): Promise<void> {
  const d = readLead(meta.field_data, form.questions);
  const leadAt = leadTime(meta.created_time);
  await db.transaction(async (tx) => {
    const [lead] = await tx.select().from(waLeads).where(eq(waLeads.id, leadId)).for("update");
    if (!lead || lead.status !== "PENDING") return;
    const base = {
      raw: meta as unknown as Record<string, unknown>,
      formId: meta.form_id ?? lead.formId,
      formName: form.name,
      adId: meta.ad_id ?? lead.adId,
      adName: meta.ad_name ?? null,
      campaignName: meta.campaign_name ?? null,
      answers: d.answers,
      name: d.name,
      email: d.email,
      phone: d.phone,
      leadAt: leadAt ?? lead.leadAt,
      lastError: null,
      processedAt: new Date(),
    };
    if (!d.waId) {
      await tx.update(waLeads).set({ ...base, status: d.test ? "TEST" : "NO_PHONE" }).where(eq(waLeads.id, lead.id));
      await publish(tx, p.affiliateId, null, "contact");
      return;
    }
    const at = base.leadAt > new Date() ? new Date() : base.leadAt;
    // leads de antes da conexão entram só na base: ninguém recebe mensagem por algo que pediu há semanas
    const live = at >= p.liveFrom;
    const { contact: found, created } = await upsertContact(tx, p.affiliateId, d.waId, { name: d.name, source: "FORM", defaultStageId: await defaultStageId(tx, p.affiliateId) });
    // trava o contato: alguém da equipe pode estar editando um campo agora
    const [contact] = await tx.select().from(waContacts).where(eq(waContacts.id, found.id)).for("update");
    const custom = await applyAnswers(tx, p.affiliateId, contact.custom, d.answers, live || created);

    // etapa: contato novo, sem etapa, na inicial ou perdido. Quem já está em negociação não volta para trás
    let stageId = contact.stageId;
    if (p.stageId && p.stageId !== contact.stageId) {
      const [s] = contact.stageId ? await tx.select({ d: waStages.isDefault, l: waStages.isLost }).from(waStages).where(eq(waStages.id, contact.stageId)) : [];
      if (created || !s || s.d || s.l) stageId = p.stageId;
    }
    await tx
      .update(waContacts)
      .set({ custom, stageId, ...(!contact.name && d.name ? { name: d.name } : {}), ...(!contact.email && d.email ? { email: d.email } : {}), updatedAt: new Date() })
      .where(eq(waContacts.id, contact.id));
    // origem pelo anúncio (dá para comparar criativos); sem anúncio, pelo formulário
    await stampOrigin(tx, contact.id, { kind: "FORM", name: (base.adName ?? form.name ?? "Formulário da Meta").slice(0, 120), ref: base.adId ?? base.formId ?? p.pageId }, at);
    let tagAdded = false;
    if (p.tagId) tagAdded = (await tx.insert(waContactTags).values({ contactId: contact.id, tagId: p.tagId }).onConflictDoNothing().returning()).length > 0;

    let conversationId: string | null = null;
    const acc = live && !contact.blocked ? await accountFor(tx, p) : null;
    if (acc) {
      const { conv } = await ensureConversation(tx, acc, contact.id);
      const open = await openConversation(tx, conv, "CONTACT");
      const now = new Date();
      await tx.insert(waMessages).values({ affiliateId: p.affiliateId, conversationId: conv.id, contactId: contact.id, accountId: acc.id, direction: "NOTE", type: "note", status: "RECEIVED", body: leadNote({ ...base, email: d.email }), authorName: "Formulário da Meta", source: "SYSTEM", payload: { lead: lead.id }, createdAt: now });
      // sobe para o topo como não lida e esperando resposta (o cliente pediu contato)
      await tx
        .update(waConversations)
        .set({ lastMessageAt: now, lastMessagePreview: `Novo lead${form.name ? `: ${form.name}` : " de formulário"}`.slice(0, 200), lastMessageDirection: "IN", awaitingReply: true, unreadCount: sql`${waConversations.unreadCount} + 1`, updatedAt: now })
        .where(eq(waConversations.id, conv.id));
      if (open.cycleId) await tx.update(waCycles).set({ firstInboundAt: sql`coalesce(${waCycles.firstInboundAt}, ${now})` }).where(eq(waCycles.id, open.cycleId));
      conversationId = conv.id;
      await publish(tx, p.affiliateId, conv.id, "message");
    }
    const effects: WaLeadEffects | null = live && !contact.blocked ? { tagId: tagAdded ? p.tagId : null, stageId: stageId !== contact.stageId ? stageId : null } : null;
    // se o servidor cair antes de disparar as automações, o agendador dispara (nextAttemptAt)
    await tx.update(waLeads).set({ ...base, status: "DONE", contactId: contact.id, conversationId, effects, nextAttemptAt: new Date(Date.now() + 5 * 60_000) }).where(eq(waLeads.id, lead.id));
    await publish(tx, p.affiliateId, conversationId, "contact");
  });
}

/** Distribuição, aviso no celular e automações do lead. Só uma instância faz (quem limpar "effects"). */
async function runLeadEffects(leadId: string): Promise<void> {
  const claimed = await db.execute<{ effects: WaLeadEffects }>(sql`
    update wa_leads l set effects = null from (select id, effects from wa_leads where id = ${leadId} and effects is not null for update) o
    where l.id = o.id returning o.effects`);
  const effects = claimed.rows[0]?.effects;
  if (!effects) return;
  const [lead] = await db.select().from(waLeads).where(eq(waLeads.id, leadId));
  if (!lead?.contactId) return;
  const [row] = lead.conversationId ? await db.select({ conv: waConversations, acc: waAccounts }).from(waConversations).innerJoin(waAccounts, eq(waAccounts.id, waConversations.accountId)).where(eq(waConversations.id, lead.conversationId)) : [];
  if (row && !row.conv.assigneeId && row.acc.autoAssign !== "NONE") {
    const user = await pickAgent(lead.affiliateId, row.acc.autoAssign === "LEAST_OPEN" ? "LEAST_OPEN" : "ROUND_ROBIN", row.acc.autoAssignTeamId);
    if (user) await assign(row.conv.id, user, { id: null, name: "Distribuição automática" }).catch(() => null);
  }
  if (row) await pushLead(row.conv.id, lead.formName).catch(() => null);
  const ctx = { affiliateId: lead.affiliateId, accountId: row?.acc.id ?? null, contactId: lead.contactId, conversationId: lead.conversationId };
  const fire = (ev: Parameters<typeof fireTrigger>[1]) => fireTrigger(ctx, ev).catch((e) => console.error("[whatsapp] automação do lead:", errorText(e)));
  if (effects.tagId) await fire({ type: "TAG_ADDED", tagId: effects.tagId });
  if (effects.stageId) await fire({ type: "STAGE_CHANGED", stageId: effects.stageId });
  await fire({ type: "FORM_LEAD" });
}

/** Processa um lead da fila. Falha vira nova tentativa, nunca lead perdido. */
export async function processLead(id: string): Promise<WaLead["status"] | null> {
  // reserva por 2 min: webhook e agendador podem pegar o mesmo lead
  const [lead] = await db
    .update(waLeads)
    .set({ attempts: sql`${waLeads.attempts} + 1`, nextAttemptAt: new Date(Date.now() + 2 * 60_000) })
    .where(and(eq(waLeads.id, id), eq(waLeads.status, "PENDING"), sql`${waLeads.nextAttemptAt} <= now() + interval '1 second'`))
    .returning();
  if (!lead) return null;
  const [p] = lead.leadPageId ? await db.select().from(waLeadPages).where(eq(waLeadPages.id, lead.leadPageId)) : [];
  if (!p) {
    await db.update(waLeads).set({ status: "FAILED", lastError: "A página foi desconectada antes de o lead ser lido" }).where(eq(waLeads.id, id));
    return "FAILED";
  }
  try {
    const g = graphFor(p);
    const meta = (lead.raw as MetaLead | null) ?? (await withAdFields((fields) => g.call<MetaLead>("GET", lead.leadgenId, { fields })));
    await storeLead(lead.id, p, meta, await formOf(p, g, meta.form_id ?? lead.formId));
    if (p.status === "ERROR") await db.update(waLeadPages).set({ status: "CONNECTED", statusDetail: null }).where(eq(waLeadPages.id, p.id));
  } catch (e) {
    const msg = errorText(e);
    const giveUp = lead.attempts >= MAX_LEAD_ATTEMPTS;
    await db.update(waLeads).set({ lastError: msg, ...(giveUp ? { status: "FAILED" } : { nextAttemptAt: new Date(Date.now() + retryDelayMs(lead.attempts)) }) }).where(and(eq(waLeads.id, id), eq(waLeads.status, "PENDING")));
    if ((e instanceof GraphError && (e.tokenInvalid || (isPermissionError(e) && e.code !== 100))) || (e instanceof WaError && e.code === "TOKEN")) await db.update(waLeadPages).set({ status: "ERROR", statusDetail: msg }).where(eq(waLeadPages.id, p.id));
    else if (!(e instanceof GraphError)) console.error("[whatsapp] lead:", msg);
    await db.transaction((tx) => publish(tx, lead.affiliateId, null, "contact"));
    return giveUp ? "FAILED" : "PENDING";
  }
  await runLeadEffects(lead.id).catch((e) => console.error("[whatsapp] efeitos do lead:", errorText(e)));
  const [done] = await db.select({ status: waLeads.status }).from(waLeads).where(eq(waLeads.id, id));
  return done?.status ?? null;
}

export async function retryLead(affiliateId: string, id: string): Promise<WaLead["status"] | null> {
  const r = await db.update(waLeads).set({ status: "PENDING", attempts: 0, nextAttemptAt: new Date() }).where(and(eq(waLeads.id, id), eq(waLeads.affiliateId, affiliateId), or(eq(waLeads.status, "FAILED"), eq(waLeads.status, "PENDING")))).returning({ id: waLeads.id });
  if (!r.length) throw new WaError("Este lead já foi tratado");
  return processLead(id);
}

// ───────────── Conferência com a Meta ─────────────

async function syncForms(p: WaLeadPage, g: LeadGraph): Promise<{ id: string; status: string | null }[]> {
  const forms = await g.list<{ id: string; name?: string; status?: string }>(`${p.pageId}/leadgen_forms`, { fields: "id,name,status" }, 1_000);
  for (const f of forms)
    await db
      .insert(waLeadForms)
      .values({ leadPageId: p.id, formId: f.id, name: (f.name ?? "Formulário").slice(0, 200), status: f.status ?? null })
      .onConflictDoUpdate({ target: [waLeadForms.leadPageId, waLeadForms.formId], set: { name: (f.name ?? "Formulário").slice(0, 200), status: f.status ?? null } });
  return forms.map((f) => ({ id: f.id, status: f.status ?? null }));
}

/** Busca na Meta os leads que ainda não estão aqui. Devolve quantos eram novos. */
export async function syncLeadPage(p: WaLeadPage): Promise<{ found: number }> {
  const started = new Date();
  const since = new Date(Math.max(p.syncedUntil.getTime() - SYNC_OVERLAP_MS, p.syncFrom.getTime(), Date.now() - 90 * DAY));
  let found = 0;
  try {
    const g = graphFor(p);
    const forms = await syncForms(p, g);
    // formulário arquivado não recebe lead novo: só entra quando há mais de 3 dias para recuperar
    const catchUp = started.getTime() - since.getTime() > 3 * DAY;
    for (const f of forms) {
      if (f.status && f.status !== "ACTIVE" && !catchUp) continue;
      const leads = await withAdFields((fields) => g.list<MetaLead>(`${f.id}/leads`, { fields, filtering: JSON.stringify([{ field: "time_created", operator: "GREATER_THAN", value: Math.floor(since.getTime() / 1000) }]) }, 50_000));
      for (const l of leads) {
        if (!l.id) continue;
        const r = await db
          .insert(waLeads)
          .values({ affiliateId: p.affiliateId, leadPageId: p.id, leadgenId: l.id, formId: l.form_id ?? f.id, adId: l.ad_id ?? null, raw: { ...l, form_id: l.form_id ?? f.id }, leadAt: leadTime(l.created_time) ?? started })
          // já avisado mas ainda não lido (ou que tinha falhado): aproveita os dados que vieram
          .onConflictDoUpdate({ target: [waLeads.affiliateId, waLeads.leadgenId], set: { raw: sql`excluded.raw`, leadPageId: p.id, status: "PENDING", attempts: 0, nextAttemptAt: new Date() }, setWhere: sql`${waLeads.status} in ('PENDING','FAILED') and ${waLeads.raw} is null` })
          .returning({ fresh: sql<boolean>`(xmax = 0)` });
        if (r[0]?.fresh) found++;
      }
    }
    await db.update(waLeadPages).set({ syncedUntil: started, lastSyncAt: started, nextSyncAt: new Date(Date.now() + SYNC_EVERY_MS), status: "CONNECTED", statusDetail: null }).where(eq(waLeadPages.id, p.id));
    if (p.status !== "CONNECTED") await db.transaction((tx) => publish(tx, p.affiliateId, null, "contact"));
  } catch (e) {
    const known = e instanceof GraphError || e instanceof WaError;
    const soft = e instanceof GraphError && (e.retryable || [17, 32, 613, 1, 2].includes(e.code ?? -1));
    // syncedUntil não anda: a próxima conferência recupera o período inteiro
    await db.update(waLeadPages).set({ nextSyncAt: new Date(Date.now() + (soft ? SYNC_EVERY_MS : 3 * SYNC_EVERY_MS)), ...(known && !soft ? { status: "ERROR" } : {}), statusDetail: errorText(e) }).where(eq(waLeadPages.id, p.id));
    if (!known) console.error("[whatsapp] conferência de leads:", errorText(e));
    throw e;
  }
  return { found };
}

/** Passo do agendador: leads na fila, automações pendentes e conferência das páginas vencidas. */
export async function tickLeads(deadline: number, affiliateId?: string): Promise<number> {
  const mine = affiliateId ? sql`and affiliate_id = ${affiliateId}` : sql``;
  let done = 0;
  const drain = async () => {
    while (Date.now() < deadline) {
      const due = await db.execute<{ id: string }>(sql`select id from wa_leads where status = 'PENDING' and next_attempt_at <= now() ${mine} order by lead_at limit 50`);
      if (!due.rows.length) return;
      for (const l of due.rows) {
        if (Date.now() > deadline) return;
        if ((await processLead(l.id)) === "DONE") done++;
      }
    }
  };
  await drain();
  const stuck = await db.execute<{ id: string }>(sql`select id from wa_leads where effects is not null and next_attempt_at <= now() ${mine} limit 20`);
  for (const l of stuck.rows) if (Date.now() < deadline) await runLeadEffects(l.id).catch((e) => console.error("[whatsapp] efeitos do lead:", errorText(e)));
  while (Date.now() < deadline) {
    // reserva a página antes de consultar: duas instâncias não conferem a mesma
    const [p] = await db
      .update(waLeadPages)
      .set({ nextSyncAt: new Date(Date.now() + SYNC_EVERY_MS) })
      .where(sql`${waLeadPages.id} = (select id from wa_lead_pages where next_sync_at <= now() ${mine} order by next_sync_at limit 1 for update skip locked)`)
      .returning();
    if (!p) break;
    await syncLeadPage(p).catch(() => null); // o erro já ficou na página
  }
  await drain();
  return done;
}

// ───────────── Lead de teste ─────────────

/** Cria um lead de teste de verdade na Meta, que volta pelo mesmo caminho dos leads reais. */
export async function sendTestLead(affiliateId: string, id: string, formId: string, phone: string | null): Promise<void> {
  const p = await leadPageOf(affiliateId, id);
  const g = graphFor(p);
  let digits: string | null = null;
  if (phone?.trim()) {
    const { normalizeWaId } = await import("./rules");
    digits = normalizeWaId(phone);
    if (!digits) throw new WaError("Telefone inválido. Use DDD + número, ex.: 11 98765-4321");
  }
  const [known] = await db.select().from(waLeadForms).where(and(eq(waLeadForms.leadPageId, p.id), eq(waLeadForms.formId, formId)));
  if (!known) throw new WaError("Formulário não encontrado", "NOT_FOUND");
  try {
    const form = await formOf(p, g, formId);
    const params: Record<string, string> = {};
    if (digits) {
      const value = (q: WaLeadQuestion) => {
        const t = q.type.toUpperCase();
        if (/PHONE|WHATSAPP/.test(t)) return `+${digits}`;
        if (/EMAIL/.test(t)) return "teste@example.com";
        if (t === "FIRST_NAME") return "Lead";
        if (t === "LAST_NAME") return "de Teste";
        if (/NAME/.test(t)) return "Lead de Teste";
        return q.options?.[0]?.key ?? "Teste";
      };
      params.field_data = JSON.stringify(form.questions.map((q) => ({ name: q.key, values: [value(q)] })));
    }
    // a Meta só aceita um lead de teste por formulário: apaga o anterior
    const old = await g.list<{ id: string }>(`${formId}/test_leads`, { fields: "id" }, 20);
    for (const o of old) await g.call("DELETE", o.id);
    await g.call("POST", `${formId}/test_leads`, params);
  } catch (e) {
    if (e instanceof GraphError) throw new WaError(e.message);
    throw e;
  }
}

// ───────────── Tela ─────────────

export type LeadPageRow = {
  id: string;
  pageName: string;
  appName: string | null;
  status: string;
  statusDetail: string | null;
  checks: WaLeadChecks;
  webhookUrl: string;
  verifyToken: string;
  accountId: string | null;
  tagId: string | null;
  stageId: string | null;
  lastWebhookAt: string | null;
  lastSyncAt: string | null;
  forms: { id: string; name: string; active: boolean; leads: number }[];
  /** Instagram profissional ligado à página e, se já foi ligado, o Direct na caixa de entrada. */
  instagram: { username: string | null; linked: boolean; direct: { status: string; statusDetail: string | null; lastWebhookAt: string | null } | null };
};
export type LeadRow = { id: string; name: string | null; phone: string | null; email: string | null; formName: string | null; adName: string | null; campaignName: string | null; answers: { label: string; value: string }[]; status: string; error: string | null; conversationId: string | null; at: string };

export async function leadsOverview(affiliateId: string, base: string): Promise<{ pages: LeadPageRow[]; leads: LeadRow[]; pending: number }> {
  const [pages, leads, counts, [p]] = await Promise.all([
    db.select().from(waLeadPages).where(eq(waLeadPages.affiliateId, affiliateId)).orderBy(asc(waLeadPages.createdAt)),
    db.select().from(waLeads).where(and(eq(waLeads.affiliateId, affiliateId), sql`${waLeads.status} <> 'DELETED'`)).orderBy(desc(waLeads.leadAt), desc(waLeads.receivedAt)).limit(30),
    db.execute<{ form_id: string; n: number }>(sql`select form_id, count(*)::int as n from wa_leads where affiliate_id = ${affiliateId} and form_id is not null and status <> 'TEST' group by form_id`),
    db.select({ n: sql<number>`count(*)::int` }).from(waLeads).where(and(eq(waLeads.affiliateId, affiliateId), inArray(waLeads.status, ["PENDING", "FAILED"]))),
  ]);
  const forms = pages.length ? await db.select({ leadPageId: waLeadForms.leadPageId, formId: waLeadForms.formId, name: waLeadForms.name, status: waLeadForms.status }).from(waLeadForms).where(inArray(waLeadForms.leadPageId, pages.map((x) => x.id))).orderBy(waLeadForms.name) : [];
  const igs = pages.length
    ? await db
        .select({ leadPageId: waAccounts.leadPageId, status: waAccounts.status, statusDetail: waAccounts.statusDetail, lastWebhookAt: waAccounts.lastWebhookAt })
        .from(waAccounts)
        .where(and(eq(waAccounts.channel, "INSTAGRAM"), inArray(waAccounts.leadPageId, pages.map((x) => x.id))))
    : [];
  const n = new Map(counts.rows.map((c) => [c.form_id, Number(c.n)]));
  return {
    pages: pages.map((x) => ({
      id: x.id,
      pageName: x.pageName,
      appName: x.appName,
      status: x.status,
      statusDetail: x.statusDetail,
      checks: x.checks,
      webhookUrl: webhookUrl(base, x.webhookKey),
      verifyToken: x.verifyToken,
      accountId: x.accountId,
      tagId: x.tagId,
      stageId: x.stageId,
      lastWebhookAt: x.lastWebhookAt?.toISOString() ?? null,
      lastSyncAt: x.lastSyncAt?.toISOString() ?? null,
      forms: forms.filter((f) => f.leadPageId === x.id).map((f) => ({ id: f.formId, name: f.name, active: !f.status || f.status === "ACTIVE", leads: n.get(f.formId) ?? 0 })),
      instagram: (() => {
        const mine = igs.filter((a) => a.leadPageId === x.id);
        const d = mine.find((a) => a.status !== "DISABLED") ?? mine[0];
        return { username: x.igUsername, linked: !!x.igUserId, direct: d ? { status: d.status, statusDetail: d.statusDetail, lastWebhookAt: d.lastWebhookAt?.toISOString() ?? null } : null };
      })(),
    })),
    leads: leads.map((l) => ({ id: l.id, name: l.name, phone: l.phone, email: l.email, formName: l.formName, adName: l.adName, campaignName: l.campaignName, answers: l.answers.map((a) => ({ label: a.label, value: a.value })), status: l.status, error: l.lastError, conversationId: l.conversationId, at: l.leadAt.toISOString() })),
    pending: p?.n ?? 0,
  };
}
