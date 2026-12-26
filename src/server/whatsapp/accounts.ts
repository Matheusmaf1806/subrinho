/** Conexão do número com a Meta, modelos (templates) e processamento do webhook. */
import { and, eq, sql } from "drizzle-orm";
import { db } from "@/server/db";
import { waAccounts, waTemplates, waWebhookLog, type WaAccount, type WaTemplateComponent } from "@/server/db/whatsapp-schema";
import { openSecret, sealSecret } from "@/server/auth/totp";
import { randomToken } from "@/lib/random";
import { afterInbound } from "./automations";
import { GraphError } from "./graph";
import { accountByPhoneId, applyStatus, ingestInbound, type InboundResult } from "./inbox";
import { applyCallPermission, ingestCall } from "./calls";
import { applyContactSync, importHistory } from "./coexistence";
import { pushCall } from "./push-notify";
import { parseWebhook } from "./parse";
import { verifySignature } from "./signature";
import { clientFor, isInstagram, publish, WaError } from "./store";
import { templateName } from "./template-build";

export type AccountInput = { label?: string | null; phoneNumberId: string; wabaId: string; accessToken?: string | null; appSecret?: string | null; graphVersion?: string | null };

function cleanId(v: string, what: string) {
  const s = v.replace(/\s/g, "");
  if (!/^\d{5,25}$/.test(s)) throw new WaError(`${what} deve ter só números (copie do painel da Meta)`);
  return s;
}

export async function saveAccount(affiliateId: string, input: AccountInput, id?: string | null): Promise<WaAccount> {
  // o token da Meta é cifrado com uma chave derivada destes segredos: sem eles, a chave seria fraca
  if (!process.env.AUTH_SECRET && !process.env.CRON_SECRET) throw new WaError("Configure AUTH_SECRET (ou CRON_SECRET) no servidor antes de conectar um número");
  const phoneNumberId = cleanId(input.phoneNumberId, "ID do número de telefone");
  const wabaId = cleanId(input.wabaId, "ID da conta do WhatsApp Business");
  const token = input.accessToken?.replace(/\s/g, "") || null;
  const secret = input.appSecret?.trim() || null;
  const version = input.graphVersion?.trim() || "v26.0";
  if (!/^v\d{2}\.\d$/.test(version)) throw new WaError("Versão da Graph API inválida (ex.: v26.0)");
  if (token && token.length < 30) throw new WaError("Token muito curto: cole o token completo do usuário do sistema");
  if (secret && !/^[0-9a-f]{32}$/i.test(secret)) throw new WaError("A chave secreta do app tem 32 caracteres (0-9 e a-f)");

  const [taken] = await db.select({ id: waAccounts.id, affiliateId: waAccounts.affiliateId }).from(waAccounts).where(eq(waAccounts.phoneNumberId, phoneNumberId));
  if (taken && taken.id !== id) throw new WaError(taken.affiliateId === affiliateId ? "Este número já está conectado" : "Este número já está conectado em outra agência");

  if (id) {
    const [cur] = await db.select().from(waAccounts).where(and(eq(waAccounts.id, id), eq(waAccounts.affiliateId, affiliateId)));
    if (!cur) throw new WaError("Conexão não encontrada");
    if (isInstagram(cur)) throw new WaError("O Instagram usa o acesso da página: troque em Captação");
    const [u] = await db
      .update(waAccounts)
      .set({
        label: input.label?.trim() || null,
        phoneNumberId,
        wabaId,
        graphVersion: version,
        ...(token ? { accessToken: sealSecret(token) } : {}),
        ...(secret ? { appSecret: sealSecret(secret) } : {}),
        updatedAt: new Date(),
      })
      .where(eq(waAccounts.id, id))
      .returning();
    return u;
  }
  if (!token) throw new WaError("Cole o token de acesso");
  if (!secret) throw new WaError("Cole a chave secreta do app");
  const [a] = await db
    .insert(waAccounts)
    .values({ affiliateId, label: input.label?.trim() || null, phoneNumberId, wabaId, graphVersion: version, accessToken: sealSecret(token), appSecret: sealSecret(secret), verifyToken: randomToken(18), webhookKey: randomToken(18) })
    .returning();
  return a;
}

/** Consulta o número na Meta: nome verificado, qualidade, limite. Também inscreve o app no WABA. */
export async function checkAccount(account: WaAccount, base?: string): Promise<WaAccount> {
  // Direct do Instagram: a conferência é a da página em Captação
  if (isInstagram(account)) {
    if (!account.leadPageId) throw new WaError("Este Instagram perdeu a página. Em Captação, conecte a página e ligue o Direct de novo.");
    const { checkLeadPage, leadPageOf } = await import("./leads");
    await checkLeadPage(await leadPageOf(account.affiliateId, account.leadPageId), base || process.env.APP_URL || "");
    const [u] = await db.select().from(waAccounts).where(eq(waAccounts.id, account.id));
    return u ?? account;
  }
  try {
    const c = clientFor(account);
    const info = await c.phoneNumber();
    await c.subscribeApp().catch(() => null);
    const [u] = await db
      .update(waAccounts)
      .set({
        status: account.status === "DISABLED" ? "DISABLED" : "CONNECTED",
        statusDetail: null,
        displayPhone: info.display_phone_number ?? account.displayPhone,
        verifiedName: info.verified_name ?? account.verifiedName,
        qualityRating: info.quality_rating ?? null,
        messagingLimit: info.messaging_limit_tier ?? account.messagingLimit,
        nameStatus: info.name_status ?? null,
        lastCheckedAt: new Date(),
        updatedAt: new Date(),
      })
      .where(eq(waAccounts.id, account.id))
      .returning();
    return u;
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    const [u] = await db.update(waAccounts).set({ status: account.status === "DISABLED" ? "DISABLED" : "ERROR", statusDetail: msg, lastCheckedAt: new Date(), updatedAt: new Date() }).where(eq(waAccounts.id, account.id)).returning();
    if (e instanceof GraphError || e instanceof WaError) return u;
    throw e;
  }
}

// ───────────── Modelos ─────────────

export async function syncTemplates(account: WaAccount): Promise<{ total: number }> {
  const list = await clientFor(account).listTemplates();
  const now = new Date();
  await db.transaction(async (tx) => {
    for (const t of list) {
      await tx
        .insert(waTemplates)
        .values({ affiliateId: account.affiliateId, accountId: account.id, metaId: t.id, name: t.name, language: t.language, category: t.category, status: t.status, rejectedReason: t.rejected_reason && t.rejected_reason !== "NONE" ? t.rejected_reason : null, components: t.components as WaTemplateComponent[], syncedAt: now })
        .onConflictDoUpdate({
          target: [waTemplates.accountId, waTemplates.name, waTemplates.language],
          set: { metaId: t.id, category: t.category, status: t.status, rejectedReason: t.rejected_reason && t.rejected_reason !== "NONE" ? t.rejected_reason : null, components: t.components as WaTemplateComponent[], syncedAt: now, updatedAt: now },
        });
    }
    // os que sumiram da Meta foram apagados lá
    if (list.length)
      await tx.execute(sql`delete from wa_templates where account_id = ${account.id} and (synced_at is null or synced_at < ${now}) and status <> 'PENDING'`);
    else await tx.execute(sql`delete from wa_templates where account_id = ${account.id} and meta_id is not null`);
  });
  return { total: list.length };
}

export type TemplateDraft = {
  name: string;
  language: string;
  category: "MARKETING" | "UTILITY" | "AUTHENTICATION";
  headerText?: string | null;
  headerFormat?: "NONE" | "TEXT" | "IMAGE" | "VIDEO" | "DOCUMENT";
  headerExample?: string | null;
  body: string;
  bodyExamples?: string[];
  footer?: string | null;
  buttons?: { type: "QUICK_REPLY" | "URL" | "PHONE_NUMBER"; text: string; url?: string; phone?: string; example?: string }[];
};

export function draftComponents(d: TemplateDraft): WaTemplateComponent[] {
  const comps: WaTemplateComponent[] = [];
  const vars = (s: string) => [...new Set([...s.matchAll(/\{\{\s*(\w+)\s*\}\}/g)].map((m) => m[1]))];
  if (d.headerFormat === "TEXT" && d.headerText?.trim()) {
    const hv = vars(d.headerText);
    if (hv.length > 1) throw new WaError("O cabeçalho aceita no máximo 1 variável");
    comps.push({ type: "HEADER", format: "TEXT", text: d.headerText.trim().slice(0, 60), ...(hv.length ? { example: { header_text: [d.headerExample || "exemplo"] } } : {}) });
  } else if (d.headerFormat && d.headerFormat !== "NONE" && d.headerFormat !== "TEXT") {
    if (!d.headerExample) throw new WaError("Para cabeçalho com mídia, informe um link público de exemplo do arquivo");
    comps.push({ type: "HEADER", format: d.headerFormat, example: { header_handle: [d.headerExample] } });
  }
  const body = d.body.trim();
  if (!body) throw new WaError("Escreva o corpo do modelo");
  if (body.length > 1024) throw new WaError("O corpo do modelo tem no máximo 1.024 caracteres");
  if (/^\s*\{\{|\}\}\s*$/.test(body)) throw new WaError("A Meta não aceita variável no começo ou no fim do texto");
  const bv = vars(body);
  if (bv.length && (d.bodyExamples ?? []).filter((x) => x?.trim()).length < bv.length) throw new WaError("Preencha um exemplo para cada variável do corpo");
  const named = bv.some((v) => !/^\d+$/.test(v));
  comps.push({
    type: "BODY",
    text: body,
    ...(bv.length
      ? { example: named ? { body_text_named_params: bv.map((v, i) => ({ param_name: v, example: d.bodyExamples![i] })) } : { body_text: [d.bodyExamples!.slice(0, bv.length)] } }
      : {}),
  });
  if (d.footer?.trim()) comps.push({ type: "FOOTER", text: d.footer.trim().slice(0, 60) });
  const btns = (d.buttons ?? []).filter((b) => b.text.trim());
  if (btns.length) {
    if (btns.length > 10) throw new WaError("Máximo de 10 botões");
    comps.push({
      type: "BUTTONS",
      buttons: btns.map((b) => {
        if (b.type === "URL") {
          if (!/^https:\/\//.test(b.url ?? "")) throw new WaError("O link do botão precisa começar com https://");
          return { type: "URL", text: b.text.slice(0, 25), url: b.url!, ...(/\{\{/.test(b.url!) ? { example: [b.example || b.url!.replace(/\{\{\s*\w+\s*\}\}/, "exemplo")] } : {}) };
        }
        if (b.type === "PHONE_NUMBER") return { type: "PHONE_NUMBER", text: b.text.slice(0, 25), phone_number: (b.phone ?? "").replace(/[^\d+]/g, "") };
        return { type: "QUICK_REPLY", text: b.text.slice(0, 25) };
      }),
    });
  }
  return comps;
}

export async function createTemplate(account: WaAccount, d: TemplateDraft) {
  const name = templateName(d.name);
  if (!name) throw new WaError("Dê um nome ao modelo (letras, números e _)");
  const components = draftComponents(d);
  const r = await clientFor(account).createTemplate({ name, language: d.language, category: d.category, components });
  const [t] = await db
    .insert(waTemplates)
    .values({ affiliateId: account.affiliateId, accountId: account.id, metaId: r.id, name, language: d.language, category: r.category ?? d.category, status: r.status ?? "PENDING", components, syncedAt: new Date() })
    .onConflictDoUpdate({ target: [waTemplates.accountId, waTemplates.name, waTemplates.language], set: { metaId: r.id, status: r.status ?? "PENDING", components, updatedAt: new Date() } })
    .returning();
  return t;
}

export async function deleteTemplate(account: WaAccount, templateId: string) {
  const [t] = await db.select().from(waTemplates).where(and(eq(waTemplates.id, templateId), eq(waTemplates.accountId, account.id)));
  if (!t) throw new WaError("Modelo não encontrado");
  // a Meta apaga o modelo em todos os idiomas quando vai só o nome; com hsm_id, só este
  await clientFor(account).deleteTemplate(t.name, t.metaId);
  await db.delete(waTemplates).where(and(eq(waTemplates.accountId, account.id), t.metaId ? eq(waTemplates.metaId, t.metaId) : eq(waTemplates.name, t.name)));
}

// ───────────── Webhook ─────────────

export type WebhookOutcome = { status: number; body: string; effects?: InboundResult[] };

/** Verificação do webhook (GET com hub.challenge). */
export async function verifyWebhook(key: string, params: URLSearchParams): Promise<WebhookOutcome> {
  const [acc] = await db.select().from(waAccounts).where(eq(waAccounts.webhookKey, key));
  if (!acc) return { status: 404, body: "Não encontrado" };
  if (params.get("hub.mode") === "subscribe" && params.get("hub.verify_token") === acc.verifyToken) {
    await db.update(waAccounts).set({ webhookVerifiedAt: new Date() }).where(eq(waAccounts.id, acc.id));
    return { status: 200, body: params.get("hub.challenge") ?? "" };
  }
  return { status: 403, body: "Token de verificação inválido" };
}

/**
 * Recebe o POST da Meta: confere a assinatura, grava mensagens e status (rápido) e devolve os
 * "efeitos" (baixar mídia, automações) para rodar depois da resposta.
 */
export async function receiveWebhook(key: string, raw: string, signature: string | null): Promise<WebhookOutcome> {
  const [acc] = await db.select().from(waAccounts).where(eq(waAccounts.webhookKey, key));
  if (!acc) return { status: 404, body: "Não encontrado" };
  const secret = openSecret(acc.appSecret);
  const ok = !!secret && verifySignature(raw, signature, secret);
  let body: unknown = null;
  try {
    body = JSON.parse(raw);
  } catch {
    body = null;
  }
  const [log] = await db.insert(waWebhookLog).values({ accountId: acc.id, signatureOk: ok, payload: ok && body && typeof body === "object" ? (body as Record<string, unknown>) : { invalid: true, size: raw.length }, error: ok ? null : "Assinatura inválida" }).returning({ id: waWebhookLog.id });
  if (!ok) return { status: 401, body: "Assinatura inválida" };
  await db.update(waAccounts).set({ lastWebhookAt: new Date() }).where(eq(waAccounts.id, acc.id));

  const effects: InboundResult[] = [];
  const errors: string[] = [];
  for (const ev of parseWebhook(body)) {
   // um evento com problema não pode derrubar o lote: a Meta reenviaria tudo por dias
   try {
    if (ev.kind === "message") {
      // mesmo app pode servir vários números: o phone_number_id manda
      const target = ev.phoneNumberId === acc.phoneNumberId ? acc : await accountByPhoneId(ev.phoneNumberId);
      if (!target || target.affiliateId !== acc.affiliateId) continue;
      const r = await ingestInbound(ev, target);
      // resposta ao pedido de permissão para ligar
      if (r.contact && ev.payload?.interactiveType === "call_permission_reply") await applyCallPermission(r.contact.id, ev.payload);
      effects.push(r);
    } else if (ev.kind === "call" || ev.kind === "contactSync" || ev.kind === "history") {
      const target = ev.phoneNumberId === acc.phoneNumberId ? acc : await accountByPhoneId(ev.phoneNumberId);
      if (!target || target.affiliateId !== acc.affiliateId) continue;
      if (ev.kind === "call") {
        const call = await ingestCall(ev, target);
        if (call && ev.event === "connect" && ev.direction === "USER_INITIATED" && call.status === "RINGING") void pushCall(call.conversationId).catch(() => null);
      }
      else if (ev.kind === "contactSync") await applyContactSync(ev, target);
      else await importHistory(ev, target);
    } else if (ev.kind === "status") {
      await applyStatus(ev, acc.affiliateId);
    } else if (ev.kind === "template") {
      if (ev.metaId || ev.name) {
        const status = ev.event.toUpperCase();
        await db
          .update(waTemplates)
          .set({ status, rejectedReason: ev.reason, updatedAt: new Date() })
          .where(and(eq(waTemplates.affiliateId, acc.affiliateId), ev.metaId ? eq(waTemplates.metaId, ev.metaId) : eq(waTemplates.name, ev.name!)));
        // telas abertas (modelos, caixa de entrada) recarregam a lista
        await db.transaction((tx) => publish(tx, acc.affiliateId, null, "account"));
      }
    } else if (ev.kind === "quality") {
      await db
        .update(waAccounts)
        .set({ ...(ev.limit ? { messagingLimit: ev.limit } : {}), statusDetail: ev.event === "FLAGGED" ? "A Meta sinalizou a qualidade do número como baixa" : null, qualityRating: ev.event === "FLAGGED" ? "RED" : ev.event === "UNFLAGGED" ? "GREEN" : acc.qualityRating, updatedAt: new Date() })
        .where(and(eq(waAccounts.wabaId, acc.wabaId), eq(waAccounts.affiliateId, acc.affiliateId)));
      await db.transaction((tx) => publish(tx, acc.affiliateId, null, "account"));
    } else if (ev.kind === "account") {
      if (/BAN|DISABLED|RESTRICT/i.test(ev.event)) {
        await db.update(waAccounts).set({ status: "ERROR", statusDetail: `Meta: ${ev.event}`, updatedAt: new Date() }).where(and(eq(waAccounts.wabaId, acc.wabaId), eq(waAccounts.affiliateId, acc.affiliateId)));
        await db.transaction((tx) => publish(tx, acc.affiliateId, null, "account"));
      }
    }
   } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error(`[whatsapp] evento ${ev.kind} falhou:`, msg);
    errors.push(`${ev.kind}: ${msg}`.slice(0, 300));
   }
  }
  if (errors.length && log) await db.update(waWebhookLog).set({ error: errors.join(" | ").slice(0, 1000) }).where(eq(waWebhookLog.id, log.id)).catch(() => null);
  return { status: 200, body: "EVENT_RECEIVED", effects };
}

export async function runEffects(effects: InboundResult[] | undefined) {
  for (const e of effects ?? []) {
    try {
      await afterInbound(e);
    } catch (err) {
      console.error("[whatsapp] efeito após mensagem falhou:", err instanceof Error ? err.message : err);
    }
  }
}
