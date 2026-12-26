/**
 * Núcleo da caixa de entrada: mensagens que chegam (webhook), status de entrega, envio pela Cloud API e
 * o ciclo da conversa (abrir, atribuir, adiar, fechar). Toda mudança publica no wa_feed (tempo real).
 */
import { and, desc, eq, gte, inArray, isNull, lte, sql } from "drizzle-orm";
import { db, type Tx } from "@/server/db";
import { affiliates, affiliateUsers, files } from "@/server/db/schema";
import {
  waAccounts,
  waBroadcastRecipients,
  waContacts,
  waConversations,
  waCycles,
  waMentions,
  waMessages,
  waTemplates,
  type WaAccount,
  type WaContact,
  type WaConversation,
  type WaMedia,
  type WaMessage,
  type WaReaction,
  type WaTemplateParams,
} from "@/server/db/whatsapp-schema";
import { originFromReferral, originFromText, stampOrigin } from "./entry-links";
import { GraphError } from "./graph";
import type { InboundMessage, StatusUpdate } from "./parse";
import { STATUS_RANK } from "./parse";
import { ALBUM_PREVIEW, ALBUM_WINDOW_MS, brVariants, formatPhone, isAlbumMarker, isAlbumMedia, previewOf, readCsatReply, windowOpen, type ContactVars } from "./rules";
import { igAttachmentProblem, igRawId, IG_SENDABLE, igTextTooLong, isInstagramId } from "./instagram-rules";
import { clientFor, fileMeta, igClientFor, igMediaClient, isInstagram, publish, saveFile, WaError } from "./store";
import { buildTemplate, TemplateParamError } from "./template-build";

export type Actor = { id: string | null; name: string | null };
export const SYSTEM: Actor = { id: null, name: "Sistema" };

// ───────────── Contatos e conversas ─────────────

export async function findContact(tx: Tx, affiliateId: string, waId: string): Promise<WaContact | null> {
  const [c] = await tx
    .select()
    .from(waContacts)
    .where(and(eq(waContacts.affiliateId, affiliateId), inArray(waContacts.waId, brVariants(waId))))
    .orderBy(waContacts.createdAt)
    .limit(1);
  return c ?? null;
}

export async function upsertContact(tx: Tx, affiliateId: string, waId: string, data: { profileName?: string | null; name?: string | null; source?: string; defaultStageId?: string | null }): Promise<{ contact: WaContact; created: boolean }> {
  const found = await findContact(tx, affiliateId, waId);
  if (found) {
    // a Meta é a fonte do wa_id correto (com ou sem o 9): guarda o que ela informou
    const patch: Partial<WaContact> = {};
    if (data.profileName && data.profileName !== found.profileName) patch.profileName = data.profileName;
    if (data.source === "INBOUND" && found.waId !== waId) patch.waId = waId;
    if (Object.keys(patch).length) {
      const [u] = await tx.update(waContacts).set({ ...patch, updatedAt: new Date() }).where(eq(waContacts.id, found.id)).returning();
      return { contact: u, created: false };
    }
    return { contact: found, created: false };
  }
  const [c] = await tx
    .insert(waContacts)
    .values({ affiliateId, waId, profileName: data.profileName ?? null, name: data.name ?? null, source: data.source ?? "INBOUND", stageId: data.defaultStageId ?? null })
    .onConflictDoNothing()
    .returning();
  if (c) return { contact: c, created: true };
  const again = await findContact(tx, affiliateId, waId);
  if (!again) throw new WaError("Não foi possível registrar o contato");
  return { contact: again, created: false };
}

export async function defaultStageId(tx: Tx, affiliateId: string): Promise<string | null> {
  const r = await tx.execute<{ id: string }>(sql`select id from wa_stages where affiliate_id = ${affiliateId} and is_default limit 1`);
  return r.rows[0]?.id ?? null;
}

/** Conversa do contato naquele número (cria fechada, se não existir). */
export async function ensureConversation(tx: Tx, account: Pick<WaAccount, "id" | "affiliateId">, contactId: string): Promise<{ conv: WaConversation; created: boolean }> {
  const [ins] = await tx.insert(waConversations).values({ affiliateId: account.affiliateId, accountId: account.id, contactId, status: "CLOSED" }).onConflictDoNothing().returning();
  if (ins) return { conv: ins, created: true };
  const [c] = await tx
    .select()
    .from(waConversations)
    .where(and(eq(waConversations.accountId, account.id), eq(waConversations.contactId, contactId)))
    .for("update");
  return { conv: c, created: false };
}

/** Linha de evento na conversa ("Ana atribuiu a conversa a Bruno"). */
export async function addEvent(tx: Tx, conv: Pick<WaConversation, "id" | "affiliateId" | "contactId" | "accountId">, text: string, actor: Actor = SYSTEM, data: Record<string, unknown> = {}) {
  await tx.insert(waMessages).values({
    affiliateId: conv.affiliateId,
    conversationId: conv.id,
    contactId: conv.contactId,
    accountId: conv.accountId,
    direction: "EVENT",
    type: "event",
    status: "RECEIVED",
    body: text,
    payload: data,
    authorId: actor.id,
    authorName: actor.name,
    source: actor.id ? "AGENT" : "SYSTEM",
  });
}

/** Abre (ou reabre) a conversa e inicia um ciclo novo. Devolve a conversa atualizada. */
export async function openConversation(tx: Tx, conv: WaConversation, by: "CONTACT" | "AGENT" | "AUTOMATION", actor: Actor = SYSTEM): Promise<WaConversation> {
  if (conv.status === "OPEN") return conv;
  if (conv.status === "SNOOZED") {
    const [u] = await tx.update(waConversations).set({ status: "OPEN", snoozedUntil: null, updatedAt: new Date() }).where(eq(waConversations.id, conv.id)).returning();
    await addEvent(tx, conv, by === "CONTACT" ? "O cliente respondeu e a conversa saiu do adiamento" : "Conversa retomada", actor);
    return u;
  }
  const [cycle] = await tx.insert(waCycles).values({ affiliateId: conv.affiliateId, conversationId: conv.id, openedBy: by, assigneeId: conv.assigneeId }).returning({ id: waCycles.id });
  const now = new Date();
  const [u] = await tx
    .update(waConversations)
    .set({ status: "OPEN", cycleId: cycle.id, openedAt: now, closedAt: null, snoozedUntil: null, updatedAt: now })
    .where(eq(waConversations.id, conv.id))
    .returning();
  await addEvent(tx, conv, conv.openedAt ? (by === "CONTACT" ? "Conversa reaberta pelo cliente" : `Conversa reaberta${actor.name && actor.id ? ` por ${actor.name}` : ""}`) : "Conversa aberta", actor);
  return u;
}

// ───────────── Webhook: mensagem recebida ─────────────

export type InboundResult = {
  skipped?: "duplicate" | "unknown-account" | "blocked";
  account?: WaAccount;
  contact?: WaContact;
  conversation?: WaConversation;
  message?: WaMessage;
  contactCreated?: boolean;
  conversationOpened?: boolean;
  firstConversation?: boolean;
  /** A mensagem respondeu à pesquisa de satisfação: o que mandar em seguida. */
  csat?: "COMMENT" | "THANKS";
  /** Veio por um link de captação: etiqueta e etapa a aplicar (disparam as automações). */
  entry?: { tagId: string | null; stageId: string | null };
};

export async function accountByPhoneId(phoneNumberId: string) {
  const [a] = await db.select().from(waAccounts).where(eq(waAccounts.phoneNumberId, phoneNumberId));
  return a ?? null;
}

export async function ingestInbound(ev: InboundMessage, account?: WaAccount | null): Promise<InboundResult> {
  const acc = account ?? (await accountByPhoneId(ev.phoneNumberId));
  if (!acc) return { skipped: "unknown-account" };
  if (!ev.from || !ev.waMessageId) return { skipped: "duplicate" };

  return db.transaction(async (tx) => {
    const [dup] = await tx.select({ id: waMessages.id }).from(waMessages).where(eq(waMessages.waMessageId, ev.waMessageId));
    if (dup) return { skipped: "duplicate" } as InboundResult;

    // Mensagem enviada pelo app do WhatsApp Business no mesmo número (coexistência): entra como saída.
    if (ev.echo) return ingestEcho(tx, acc, ev);

    const stage = await defaultStageId(tx, acc.affiliateId);
    const { contact, created } = await upsertContact(tx, acc.affiliateId, ev.from, { profileName: ev.profileName, source: "INBOUND", defaultStageId: stage });
    let { conv, created: convCreated } = await ensureConversation(tx, acc, contact.id);

    // Reação: vira selo na mensagem original (não cria linha nova)
    if (ev.type === "reaction" && ev.reaction) {
      const [target] = await tx.select().from(waMessages).where(and(eq(waMessages.waMessageId, ev.reaction.messageId), eq(waMessages.affiliateId, acc.affiliateId)));
      if (target) {
        const others = (target.reactions ?? []).filter((r) => r.by !== "contact");
        const next: WaReaction[] = ev.reaction.emoji ? [...others, { by: "contact", emoji: ev.reaction.emoji, at: ev.timestamp.toISOString() }] : others;
        await tx.update(waMessages).set({ reactions: next }).where(eq(waMessages.id, target.id));
      }
      if (ev.reaction.emoji) {
        if (contact.blocked) return { skipped: "blocked" } as InboundResult;
        const wasOpen = conv.status === "OPEN";
        conv = await openConversation(tx, conv, "CONTACT");
        await tx
          .update(waConversations)
          .set({ lastMessageAt: ev.timestamp, lastMessagePreview: previewOf("reaction", null, { emoji: ev.reaction.emoji }), lastMessageDirection: "IN", unreadCount: sql`${waConversations.unreadCount} + 1`, updatedAt: new Date() })
          .where(eq(waConversations.id, conv.id));
        await publish(tx, acc.affiliateId, conv.id, "message");
        return { account: acc, contact, conversation: conv, conversationOpened: !wasOpen, contactCreated: created } as InboundResult;
      }
      await publish(tx, acc.affiliateId, conv.id, "message");
      return { account: acc, contact, conversation: conv } as InboundResult;
    }

    if (contact.blocked) return { skipped: "blocked" } as InboundResult;

    // resposta à pesquisa de satisfação: grava a nota sem reabrir a conversa
    if (conv.csatStage && conv.status === "CLOSED" && conv.csatCycleId) {
      const [cy] = await tx.select({ csatAt: waCycles.csatAt, closedAt: waCycles.closedAt }).from(waCycles).where(eq(waCycles.id, conv.csatCycleId));
      const reply = readCsatReply(conv.csatStage, ev);
      const since = conv.csatStage === "COMMENT" ? cy?.csatAt : cy?.closedAt;
      const fresh = since && Date.now() - since.getTime() < (conv.csatStage === "COMMENT" ? 0.5 : 24) * 3_600_000;
      if (reply && fresh) {
        const at = ev.timestamp > new Date() ? new Date() : ev.timestamp;
        const [msg] = await tx
          .insert(waMessages)
          .values({ affiliateId: acc.affiliateId, conversationId: conv.id, contactId: contact.id, accountId: acc.id, direction: "IN", type: ev.type, waMessageId: ev.waMessageId, status: "RECEIVED", body: ev.body, payload: { ...(ev.payload ?? {}), csat: true }, source: "CONTACT", waTimestamp: ev.timestamp, createdAt: new Date() })
          .onConflictDoNothing()
          .returning();
        if (!msg) return { skipped: "duplicate" } as InboundResult;
        let next: "COMMENT" | "THANKS" = "THANKS";
        if (reply.score) {
          next = acc.csatAskComment && reply.score ? "COMMENT" : "THANKS";
          await tx.update(waCycles).set({ csatScore: reply.score, csatAt: at }).where(eq(waCycles.id, conv.csatCycleId));
          await addEvent(tx, conv, `O cliente avaliou o atendimento com nota ${reply.score} de 5`, SYSTEM, { csat: reply.score });
        } else if (reply.comment) {
          await tx.update(waCycles).set({ csatComment: reply.comment }).where(eq(waCycles.id, conv.csatCycleId));
        }
        await tx
          .update(waConversations)
          .set({ csatStage: next === "COMMENT" ? "COMMENT" : null, lastMessageAt: at, lastInboundAt: at, lastMessagePreview: previewOf(ev.type, ev.body), lastMessageDirection: "IN", updatedAt: new Date() })
          .where(eq(waConversations.id, conv.id));
        await tx.update(waContacts).set({ lastInboundAt: at, updatedAt: new Date() }).where(eq(waContacts.id, contact.id));
        await publish(tx, acc.affiliateId, conv.id, "message");
        return { account: acc, contact, conversation: conv, message: msg, csat: next } as InboundResult;
      }
      // não era resposta (ou passou do prazo): a pesquisa termina e a mensagem segue o caminho normal
      await tx.update(waConversations).set({ csatStage: null }).where(eq(waConversations.id, conv.id));
      conv = { ...conv, csatStage: null };
    }

    const wasOpen = conv.status === "OPEN";
    const firstConversation = !conv.openedAt;
    conv = await openConversation(tx, conv, "CONTACT");

    const media: WaMedia | null = ev.media ? { waMediaId: ev.media.id, mime: ev.media.mime, sha256: ev.media.sha256, filename: ev.media.filename, voice: ev.media.voice, animated: ev.media.animated, state: "PENDING" } : null;
    // álbum: o aviso da Meta e a primeira mídia contam como uma mensagem só, em qualquer ordem de chegada
    const marker = isAlbumMarker(ev.type, ev.payload);
    let albumPair = false;
    if (marker || isAlbumMedia(ev.type)) {
      const near = await tx
        .select({ id: waMessages.id, type: waMessages.type, payload: waMessages.payload })
        .from(waMessages)
        .where(
          and(
            eq(waMessages.conversationId, conv.id),
            eq(waMessages.direction, "IN"),
            inArray(waMessages.type, marker ? ["image", "video"] : ["unsupported"]),
            gte(waMessages.waTimestamp, new Date(ev.timestamp.getTime() - (marker ? 0 : ALBUM_WINDOW_MS))),
            lte(waMessages.waTimestamp, new Date(ev.timestamp.getTime() + (marker ? ALBUM_WINDOW_MS : 0))),
          ),
        )
        .orderBy(desc(waMessages.waTimestamp));
      if (marker) albumPair = near.length > 0;
      else {
        const open = near.find((m) => isAlbumMarker(m.type, m.payload) && !(m.payload as { albumArrived?: boolean }).albumArrived);
        if (open) {
          albumPair = true;
          await tx.update(waMessages).set({ payload: { ...(open.payload ?? {}), albumArrived: true } }).where(eq(waMessages.id, open.id));
        }
      }
    }
    if (marker && albumPair) ev = { ...ev, payload: { ...ev.payload, albumArrived: true } };
    const preview = marker ? ALBUM_PREVIEW : previewOf(ev.type, ev.body, { filename: ev.media?.filename });

    const payload: Record<string, unknown> | null = ev.payload || ev.forwarded || ev.referral ? { ...(ev.payload ?? {}), ...(ev.forwarded ? { forwarded: true } : {}), ...(ev.referral ? { referral: ev.referral } : {}) } : null;
    const [msg] = await tx
      .insert(waMessages)
      .values({
        affiliateId: acc.affiliateId,
        conversationId: conv.id,
        contactId: contact.id,
        accountId: acc.id,
        direction: "IN",
        type: ev.type,
        waMessageId: ev.waMessageId,
        status: "RECEIVED",
        body: ev.body,
        media,
        payload,
        replyToWaId: ev.replyToWaId,
        source: "CONTACT",
        waTimestamp: ev.timestamp,
        createdAt: new Date(),
      })
      .onConflictDoNothing()
      .returning();
    if (!msg) return { skipped: "duplicate" } as InboundResult;

    const at = ev.timestamp > new Date() ? new Date() : ev.timestamp;
    const [updated] = await tx
      .update(waConversations)
      .set({
        // a Meta pode entregar fora de ordem: o resumo e a janela de 24 h nunca andam para trás
        lastMessageAt: sql`greatest(coalesce(${waConversations.lastMessageAt}, '-infinity'::timestamptz), ${at})`,
        lastInboundAt: sql`greatest(coalesce(${waConversations.lastInboundAt}, '-infinity'::timestamptz), ${at})`,
        lastMessagePreview: sql`case when ${waConversations.lastMessageAt} is null or ${waConversations.lastMessageAt} <= ${at} then ${marker && albumPair ? sql`${waConversations.lastMessagePreview}` : preview} else ${waConversations.lastMessagePreview} end`,
        lastMessageDirection: sql`case when ${waConversations.lastMessageAt} is null or ${waConversations.lastMessageAt} <= ${at} then 'IN' else ${waConversations.lastMessageDirection} end`,
        awaitingReply: true,
        unreadCount: albumPair ? sql`greatest(${waConversations.unreadCount}, 1)` : sql`${waConversations.unreadCount} + 1`,
        updatedAt: new Date(),
      })
      .where(eq(waConversations.id, conv.id))
      .returning();
    if (updated.cycleId)
      await tx
        .update(waCycles)
        .set({ firstInboundAt: sql`coalesce(${waCycles.firstInboundAt}, ${at})`, inboundCount: sql`${waCycles.inboundCount} + ${albumPair ? 0 : 1}` })
        .where(eq(waCycles.id, updated.cycleId));
    await tx.update(waContacts).set({ lastInboundAt: sql`greatest(coalesce(${waContacts.lastInboundAt}, '-infinity'::timestamptz), ${at})`, updatedAt: new Date() }).where(eq(waContacts.id, contact.id));

    // de onde veio: anúncio da Meta (referral) ou link de captação (código na mensagem)
    const origin = originFromReferral(ev.referral) ?? (ev.type === "text" ? await originFromText(tx, acc.affiliateId, ev.body) : null);
    let entry: InboundResult["entry"];
    if (origin) {
      await stampOrigin(tx, contact.id, origin, at);
      await addEvent(tx, updated, origin.kind === "AD" ? `Chegou pelo anúncio ${origin.name}` : `Chegou pelo link ${origin.name}`, SYSTEM, { origin: origin.kind, ref: origin.ref });
      if (origin.kind === "LINK" && (origin.tagId || origin.stageId)) entry = { tagId: origin.tagId ?? null, stageId: origin.stageId ?? null };
    }

    // resposta a um disparo recente (relatório do disparo)
    await tx.execute(sql`
      update wa_broadcast_recipients r set replied_at = ${at}
      where r.contact_id = ${contact.id} and r.replied_at is null and r.sent_at > now() - interval '7 days'`);

    await publish(tx, acc.affiliateId, conv.id, "message");
    return { account: acc, contact, conversation: updated, message: msg, contactCreated: created, conversationOpened: !wasOpen || convCreated, firstConversation, entry } as InboundResult;
  });
}

async function ingestEcho(tx: Tx, acc: WaAccount, ev: InboundMessage): Promise<InboundResult> {
  const { contact } = await upsertContact(tx, acc.affiliateId, ev.from, { source: "INBOUND" });
  const { conv } = await ensureConversation(tx, acc, contact.id);
  const media: WaMedia | null = ev.media ? { waMediaId: ev.media.id, mime: ev.media.mime, filename: ev.media.filename, voice: ev.media.voice, state: "PENDING" } : null;
  const [msg] = await tx
    .insert(waMessages)
    .values({ affiliateId: acc.affiliateId, conversationId: conv.id, contactId: contact.id, accountId: acc.id, direction: "OUT", type: ev.type, waMessageId: ev.waMessageId, status: "SENT", body: ev.body, media, payload: ev.payload, source: "AGENT", authorName: "App do WhatsApp", sentAt: ev.timestamp })
    .onConflictDoNothing()
    .returning();
  if (!msg) return { skipped: "duplicate" } as InboundResult;
  const later = sql`(${waConversations.lastMessageAt} is null or ${waConversations.lastMessageAt} <= ${ev.timestamp})`;
  await tx
    .update(waConversations)
    .set({
      lastMessageAt: sql`greatest(coalesce(${waConversations.lastMessageAt}, '-infinity'::timestamptz), ${ev.timestamp})`,
      lastOutboundAt: sql`greatest(coalesce(${waConversations.lastOutboundAt}, '-infinity'::timestamptz), ${ev.timestamp})`,
      lastMessagePreview: sql`case when ${later} then ${previewOf(ev.type, ev.body)} else ${waConversations.lastMessagePreview} end`,
      lastMessageDirection: sql`case when ${later} then 'OUT' else ${waConversations.lastMessageDirection} end`,
      awaitingReply: sql`case when ${later} then false else ${waConversations.awaitingReply} end`,
      updatedAt: new Date(),
    })
    .where(eq(waConversations.id, conv.id));
  await publish(tx, acc.affiliateId, conv.id, "message");
  return { account: acc, contact, conversation: conv, message: msg };
}

// ───────────── Webhook: status de entrega ─────────────

export async function applyStatus(ev: StatusUpdate, affiliateId?: string): Promise<boolean> {
  const next = ev.status.toUpperCase();
  if (!(next in STATUS_RANK)) return false;
  return db.transaction(async (tx) => {
    const [m] = await tx.select().from(waMessages).where(eq(waMessages.waMessageId, ev.waMessageId)).for("update");
    if (!m || m.direction !== "OUT") return false;
    if (affiliateId && m.affiliateId !== affiliateId) return false; // aviso de outra agência
    const cur = STATUS_RANK[m.status] ?? 0;
    const rank = STATUS_RANK[next];
    // FAILED só vale antes de entregue; os demais só avançam
    const apply = next === "FAILED" ? cur < STATUS_RANK.DELIVERED : rank > cur || (m.status === "FAILED" && rank >= STATUS_RANK.DELIVERED);
    const patch: Partial<WaMessage> = {};
    if (next === "SENT") patch.sentAt = m.sentAt ?? ev.timestamp;
    if (next === "DELIVERED") patch.deliveredAt = ev.timestamp;
    if (next === "READ") {
      patch.readAt = ev.timestamp;
      patch.deliveredAt = m.deliveredAt ?? ev.timestamp;
    }
    if (next === "FAILED") {
      patch.failedAt = ev.timestamp;
      patch.errorCode = ev.error?.code ?? null;
      patch.errorTitle = ev.error ? (await import("./graph")).friendlyGraphError(ev.error.code, ev.error.title) : "Falha no envio";
      patch.errorDetail = ev.error?.detail ?? null;
    }
    if (apply) patch.status = next;
    if (!Object.keys(patch).length) return false;
    await tx.update(waMessages).set(patch).where(eq(waMessages.id, m.id));
    if (m.broadcastId && apply)
      await tx
        .update(waBroadcastRecipients)
        .set({ status: next, ...(next === "FAILED" ? { error: patch.errorTitle ?? null } : {}) })
        .where(and(eq(waBroadcastRecipients.broadcastId, m.broadcastId), eq(waBroadcastRecipients.messageId, m.id)));
    await publish(tx, m.affiliateId, m.conversationId, "message");
    return true;
  });
}

// ───────────── Envio ─────────────

export type OutboundContent =
  | { type: "text"; body: string; previewUrl?: boolean }
  | { type: "image" | "video" | "audio" | "document" | "sticker"; fileId: string; caption?: string | null; filename?: string | null; voice?: boolean }
  | { type: "template"; templateId: string; params: WaTemplateParams; headerFileId?: string | null }
  | { type: "location"; latitude: number; longitude: number; name?: string | null; address?: string | null }
  | { type: "contacts"; contacts: { name: string; phone: string }[] }
  /** Mensagem interativa (lista, botões, pedido de permissão de chamada). preview é o texto que aparece na conversa. */
  | { type: "interactive"; interactive: Record<string, unknown>; preview: string; payload?: Record<string, unknown> };

export type SendOptions = {
  conversationId: string;
  content: OutboundContent;
  replyToMessageId?: string | null;
  actor?: Actor;
  source?: "AGENT" | "AUTOMATION" | "BROADCAST" | "SYSTEM" | "AI";
  automationRunId?: string | null;
  broadcastId?: string | null;
  /** Não abre a conversa (disparos em massa: só a resposta do cliente abre). */
  keepClosed?: boolean;
  /** Sem a chamada à Meta (só para testes do fluxo de banco). */
  dryRun?: boolean;
};

export type SendResult = { message: WaMessage; ok: boolean; error?: string; retryable?: boolean };

export function contactVars(contact: WaContact, extra: { agentName?: string | null; agencyName?: string | null } = {}): ContactVars {
  return { name: contact.name, profileName: contact.profileName, waId: contact.waId, email: contact.email, custom: contact.custom, ...extra };
}

async function loadSendContext(conversationId: string) {
  const [row] = await db
    .select({ conv: waConversations, contact: waContacts, account: waAccounts, agencyName: affiliates.name })
    .from(waConversations)
    .innerJoin(waContacts, eq(waContacts.id, waConversations.contactId))
    .innerJoin(waAccounts, eq(waAccounts.id, waConversations.accountId))
    .innerJoin(affiliates, eq(affiliates.id, waConversations.affiliateId))
    .where(eq(waConversations.id, conversationId));
  if (!row) throw new WaError("Conversa não encontrada");
  return row;
}

/** Valida, grava como "enviando", manda para a Meta e atualiza o status. Nunca lança erro da Meta: devolve ok=false. */
export async function sendMessage(opts: SendOptions): Promise<SendResult> {
  const { conv, contact, account, agencyName } = await loadSendContext(opts.conversationId);
  const source = opts.source ?? "AGENT";
  const actor = opts.actor ?? SYSTEM;
  const c = opts.content;

  const ig = isInstagram(account);
  if (account.status === "DISABLED") throw new WaError(ig ? "O Direct do Instagram está desligado em Captação" : "Este número está desligado nas configurações");
  if (contact.blocked) throw new WaError("Contato bloqueado: desbloqueie para enviar mensagens");
  if (ig !== isInstagramId(contact.waId)) throw new WaError(ig ? "Este contato não é do Instagram" : "Contato do Instagram: responda pela conversa do Direct", "CHANNEL");
  if (ig && !(IG_SENDABLE as readonly string[]).includes(c.type)) throw new WaError(c.type === "template" ? "O Instagram não tem modelos aprovados: só dá para responder quando o cliente escreve" : "O Instagram não aceita este tipo de mensagem", "CHANNEL");
  if (c.type !== "template" && !windowOpen(conv.lastInboundAt))
    throw new WaError(ig ? "Fora da janela de 24 horas: no Instagram só dá para responder até 24 h depois da última mensagem do cliente." : "Fora da janela de 24 horas: o cliente não escreve há mais de 24 h. Envie um modelo aprovado.", "WINDOW");
  if ((source === "BROADCAST" || source === "AUTOMATION") && contact.optedOut) throw new WaError("Contato descadastrado (pediu para não receber mensagens automáticas)", "OPTOUT");
  if (c.type === "text" && !c.body.trim()) throw new WaError("Mensagem vazia");
  if (c.type === "text" && c.body.length > 4096) throw new WaError("Mensagem longa demais (máximo de 4.096 caracteres)");
  if (ig && c.type === "text" && igTextTooLong(c.body)) throw new WaError("Mensagem longa demais para o Instagram (máximo de 1.000 caracteres)");

  // monta o conteúdo
  let body: string | null = null;
  let media: WaMedia | null = null;
  let payload: Record<string, unknown> | null = null;
  let type: string = c.type;
  let graphMessage: Record<string, unknown> = {};
  let templateHeaderFile: string | null = null;

  if (c.type === "text") {
    body = c.body;
    graphMessage = { type: "text", text: { body: c.body, preview_url: c.previewUrl ?? /https?:\/\//.test(c.body) } };
  } else if (c.type === "template") {
    const [t] = await db.select().from(waTemplates).where(and(eq(waTemplates.id, c.templateId), eq(waTemplates.accountId, account.id)));
    if (!t) throw new WaError("Modelo não encontrado para este número");
    if (t.status !== "APPROVED") throw new WaError(`O modelo "${t.name}" não está aprovado pela Meta (situação: ${t.status})`);
    // {{atendente}}: quem escreve; em disparo e automação, o dono da conversa (nunca o nome da campanha)
    let agentName = source === "AGENT" ? actor.name : null;
    if (!agentName && conv.assigneeId) {
      const [u] = await db.select({ name: affiliateUsers.name }).from(affiliateUsers).where(eq(affiliateUsers.id, conv.assigneeId));
      agentName = u?.name ?? null;
    }
    templateHeaderFile = c.headerFileId ?? c.params.headerMedia?.fileId ?? null;
    // o arquivo do cabeçalho tem de ser desta agência
    if (templateHeaderFile && !(await fileMeta(conv.affiliateId, templateHeaderFile))) throw new WaError("Arquivo do cabeçalho não encontrado");
    try {
      const built = buildTemplate(t, c.params, contactVars(contact, { agentName, agencyName }), templateHeaderFile ? { id: "pending", filename: c.params.headerMedia?.filename } : c.params.headerMedia?.link ? { link: c.params.headerMedia.link, filename: c.params.headerMedia.filename } : null);
      body = built.preview;
      payload = { template: { id: t.id, name: t.name, language: t.language, category: t.category }, header: built.headerText, footer: built.footer, buttons: built.buttons, params: c.params };
      graphMessage = { type: "template", template: built.template };
      if (templateHeaderFile) media = { fileId: templateHeaderFile, state: "READY" };
    } catch (e) {
      if (e instanceof TemplateParamError) throw new WaError(e.message, "PARAMS");
      throw e;
    }
  } else if (c.type === "interactive") {
    body = c.preview;
    payload = { interactive: c.interactive, ...(c.payload ?? {}) };
    graphMessage = { type: "interactive", interactive: c.interactive };
  } else if (c.type === "location") {
    if (!Number.isFinite(c.latitude) || !Number.isFinite(c.longitude) || Math.abs(c.latitude) > 90 || Math.abs(c.longitude) > 180) throw new WaError("Coordenadas inválidas");
    body = [c.name, c.address].filter(Boolean).join(" · ") || null;
    payload = { latitude: c.latitude, longitude: c.longitude, name: c.name ?? null, address: c.address ?? null };
    graphMessage = { type: "location", location: { latitude: c.latitude, longitude: c.longitude, ...(c.name ? { name: c.name } : {}), ...(c.address ? { address: c.address } : {}) } };
  } else if (c.type === "contacts") {
    const list = c.contacts.filter((x) => x.name.trim() && x.phone.replace(/\D/g, "").length >= 8);
    if (!list.length) throw new WaError("Informe nome e telefone do contato");
    body = list.map((x) => x.name).join(", ");
    payload = { contacts: list.map((x) => ({ name: x.name, phones: [{ phone: x.phone, waId: x.phone.replace(/\D/g, "") }] })) };
    graphMessage = {
      type: "contacts",
      contacts: list.map((x) => {
        const parts = x.name.trim().split(/\s+/);
        return { name: { formatted_name: x.name.trim(), first_name: parts[0], ...(parts.length > 1 ? { last_name: parts.slice(1).join(" ") } : {}) }, phones: [{ phone: x.phone, wa_id: x.phone.replace(/\D/g, ""), type: "CELL" }] };
      }),
    };
  } else {
    const f = await fileMeta(conv.affiliateId, c.fileId);
    if (!f) throw new WaError("Arquivo não encontrado");
    if (ig) {
      const problem = igAttachmentProblem(c.type, f.mimeType, f.size);
      if (problem) throw new WaError(problem, "CHANNEL");
      if (c.caption?.trim() && igTextTooLong(c.caption.trim())) throw new WaError("Legenda longa demais para o Instagram (máximo de 1.000 caracteres)");
    }
    type = c.type;
    body = c.type === "audio" || c.type === "sticker" ? null : (c.caption?.trim() || null);
    media = { fileId: f.id, mime: f.mimeType, size: f.size, filename: c.filename || f.filename, voice: !!c.voice, state: "READY" };
  }

  let replyToWaId: string | null = null;
  if (opts.replyToMessageId) {
    const [r] = await db.select({ wa: waMessages.waMessageId }).from(waMessages).where(and(eq(waMessages.id, opts.replyToMessageId), eq(waMessages.conversationId, conv.id)));
    replyToWaId = r?.wa ?? null;
  }

  // 1) grava "enviando" (a bolha aparece na hora)
  const pending = await db.transaction(async (tx) => {
    let cv = conv;
    if (!opts.keepClosed && source !== "BROADCAST" && cv.status !== "OPEN") cv = await openConversation(tx, cv, source === "AGENT" ? "AGENT" : "AUTOMATION", actor);
    if (source === "AGENT" && conv.aiActive) {
      await tx.update(waConversations).set({ aiActive: false, aiPendingAt: null }).where(eq(waConversations.id, conv.id));
      await addEvent(tx, conv, `${actor.name ?? "Um atendente"} assumiu a conversa e a IA parou de responder`, actor);
    }
    const [m] = await tx
      .insert(waMessages)
      .values({
        affiliateId: conv.affiliateId,
        conversationId: conv.id,
        contactId: contact.id,
        accountId: account.id,
        direction: "OUT",
        type,
        status: "PENDING",
        body,
        media,
        payload,
        replyToWaId,
        authorId: actor.id,
        authorName: actor.name,
        source,
        automationRunId: opts.automationRunId ?? null,
        broadcastId: opts.broadcastId ?? null,
      })
      .returning();
    const now = new Date();
    await tx
      .update(waConversations)
      .set({
        lastMessageAt: now,
        lastOutboundAt: now,
        lastMessagePreview: previewOf(type, body, { filename: media?.filename }),
        lastMessageDirection: "OUT",
        ...(source !== "BROADCAST" ? { awaitingReply: false } : {}),
        ...(source === "AGENT" ? { unreadCount: 0 } : {}),
        updatedAt: now,
      })
      .where(eq(waConversations.id, conv.id));
    if (cv.cycleId && cv.status === "OPEN") {
      await tx
        .update(waCycles)
        .set({
          outboundCount: sql`${waCycles.outboundCount} + 1`,
          ...(source === "AGENT"
            ? { firstResponseAt: sql`coalesce(${waCycles.firstResponseAt}, case when ${waCycles.firstInboundAt} is not null then ${now}::timestamptz end)`, firstResponderId: sql`coalesce(${waCycles.firstResponderId}, case when ${waCycles.firstInboundAt} is not null then ${actor.id}::uuid end)` }
            : {}),
        })
        .where(eq(waCycles.id, cv.cycleId));
    }
    await publish(tx, conv.affiliateId, conv.id, "message");
    return m;
  });

  if (opts.dryRun) return { message: pending, ok: true };

  // 2) manda para a Meta
  try {
    let wamid: string;
    if (ig) {
      // Direct: anexo sobe antes e a legenda vai como texto logo depois (o Instagram não tem legenda)
      const client = igClientFor(account);
      const to = igRawId(contact.waId);
      if (media) {
        const [f] = await db.select({ data: files.data, mimeType: files.mimeType, filename: files.filename }).from(files).where(eq(files.id, media.fileId!));
        const id = await client.uploadAttachment(f.data, f.mimeType.split(";")[0], media.filename || f.filename, type);
        media = { ...media, waMediaId: id };
        wamid = await client.sendAttachment(to, type, id);
        // o anexo já foi: se só a legenda falhar, a mensagem fica enviada (reenviar mandaria o anexo de novo)
        if (body && type !== "audio")
          await client.sendText(to, body).catch(async (e) => {
            const why = e instanceof Error ? e.message : String(e);
            await db.update(waMessages).set({ errorTitle: `O anexo foi, mas o texto não: ${why}`.slice(0, 300) }).where(eq(waMessages.id, pending.id));
          });
      } else wamid = await client.sendText(to, body ?? "");
    } else {
      const client = clientFor(account);
      if (media && type !== "template") {
        const [f] = await db.select({ data: files.data, mimeType: files.mimeType, filename: files.filename }).from(files).where(eq(files.id, media.fileId!));
        const id = await client.uploadMedia(f.data, f.mimeType.split(";")[0], media.filename || f.filename);
        media = { ...media, waMediaId: id };
        const obj: Record<string, unknown> = { id };
        if (body && type !== "audio" && type !== "sticker") obj.caption = body;
        if (type === "document") obj.filename = media.filename;
        if (type === "audio" && media.voice) obj.voice = true;
        graphMessage = { type, [type]: obj };
      }
      if (type === "template" && templateHeaderFile) {
        const [f] = await db.select({ data: files.data, mimeType: files.mimeType, filename: files.filename }).from(files).where(eq(files.id, templateHeaderFile));
        if (!f) throw new WaError("Arquivo do cabeçalho não encontrado");
        const id = await client.uploadMedia(f.data, f.mimeType.split(";")[0], f.filename);
        const tpl = graphMessage.template as { components?: { type: string; parameters: Record<string, Record<string, unknown>>[] }[] };
        const header = tpl.components?.find((x) => x.type === "header");
        const p = header?.parameters?.[0];
        if (p) {
          const k = String(p.type);
          p[k] = { ...(p[k] ?? {}), id };
        }
      }
      if (replyToWaId) graphMessage.context = { message_id: replyToWaId };
      wamid = await client.sendMessage(contact.waId, graphMessage);
    }
    const [sent] = await db.transaction(async (tx) => {
      const r = await tx
        .update(waMessages)
        .set({ waMessageId: wamid, status: sql`case when ${waMessages.status} = 'PENDING' then 'SENT' else ${waMessages.status} end`, sentAt: new Date(), media })
        .where(eq(waMessages.id, pending.id))
        .returning();
      await publish(tx, conv.affiliateId, conv.id, "message");
      return r;
    });
    return { message: sent, ok: true };
  } catch (e) {
    const ge = e instanceof GraphError ? e : null;
    const msg = e instanceof Error ? e.message : String(e);
    const [failed] = await db.transaction(async (tx) => {
      const r = await tx
        .update(waMessages)
        .set({ status: "FAILED", failedAt: new Date(), errorCode: ge?.code != null ? String(ge.code) : e instanceof WaError ? e.code : null, errorTitle: msg.slice(0, 300), errorDetail: ge?.details?.slice(0, 500) ?? null })
        .where(eq(waMessages.id, pending.id))
        .returning();
      if (ge?.tokenInvalid) await tx.update(waAccounts).set({ status: "ERROR", statusDetail: msg, updatedAt: new Date() }).where(eq(waAccounts.id, account.id));
      await publish(tx, conv.affiliateId, conv.id, "message");
      return r;
    });
    return { message: failed, ok: false, error: msg, retryable: ge?.retryable ?? false };
  }
}

/** Reenvia uma mensagem que falhou (cria uma nova e apaga a falha da tela). */
export async function retryMessage(messageId: string, actor: Actor, conversationId: string): Promise<SendResult> {
  const [m] = await db.select().from(waMessages).where(and(eq(waMessages.id, messageId), eq(waMessages.conversationId, conversationId)));
  if (!m || m.direction !== "OUT" || m.status !== "FAILED") throw new WaError("Só dá para reenviar mensagens que falharam");
  let content: OutboundContent;
  if (m.type === "text") content = { type: "text", body: m.body ?? "" };
  else if (m.type === "template") {
    const p = m.payload as { template?: { id: string }; params?: WaTemplateParams } | null;
    if (!p?.template?.id) throw new WaError("Modelo original não encontrado");
    content = { type: "template", templateId: p.template.id, params: p.params ?? {}, headerFileId: m.media?.fileId ?? null };
  } else if (["image", "video", "audio", "document", "sticker"].includes(m.type) && m.media?.fileId)
    content = { type: m.type as "image", fileId: m.media.fileId, caption: m.body, filename: m.media.filename, voice: m.media.voice };
  else if (m.type === "location") {
    const p = m.payload as { latitude: number; longitude: number; name?: string; address?: string };
    content = { type: "location", latitude: p.latitude, longitude: p.longitude, name: p.name, address: p.address };
  } else if (m.type === "contacts") {
    const p = m.payload as { contacts: { name: string; phones: { phone: string }[] }[] };
    content = { type: "contacts", contacts: p.contacts.map((x) => ({ name: x.name, phone: x.phones[0]?.phone ?? "" })) };
  } else throw new WaError("Este tipo de mensagem não pode ser reenviado");
  const replyTo = m.replyToWaId ? (await db.select({ id: waMessages.id }).from(waMessages).where(eq(waMessages.waMessageId, m.replyToWaId)))[0]?.id : null;
  const r = await sendMessage({ conversationId: m.conversationId, content, actor, replyToMessageId: replyTo, source: "AGENT" });
  if (r.ok) {
    await db.transaction(async (tx) => {
      await tx.delete(waMessages).where(eq(waMessages.id, m.id));
      await publish(tx, m.affiliateId, m.conversationId, "message");
    });
  }
  return r;
}

/** Reação do atendente (emoji vazio remove). */
export async function react(messageId: string, emoji: string, actor: Actor, conversationId: string): Promise<void> {
  const [m] = await db.select().from(waMessages).where(and(eq(waMessages.id, messageId), eq(waMessages.conversationId, conversationId)));
  if (!m?.waMessageId || (m.direction !== "IN" && m.direction !== "OUT")) throw new WaError("Não é possível reagir a esta mensagem");
  const { conv, account } = await loadSendContext(m.conversationId);
  if (!windowOpen(conv.lastInboundAt)) throw new WaError("Fora da janela de 24 horas: reações só podem ser enviadas com a janela aberta", "WINDOW");
  if (Date.now() - m.createdAt.getTime() > 30 * 86400_000) throw new WaError("Só dá para reagir a mensagens dos últimos 30 dias");
  const [contact] = await db.select().from(waContacts).where(eq(waContacts.id, m.contactId));
  // o Direct só tem o coração
  if (isInstagram(account)) await igClientFor(account).react(igRawId(contact.waId), m.waMessageId.replace(/:\d+$/, ""), !!emoji);
  else await clientFor(account).sendMessage(contact.waId, { type: "reaction", reaction: { message_id: m.waMessageId, emoji } });
  await db.transaction(async (tx) => {
    const others = (m.reactions ?? []).filter((r) => r.by !== "agent");
    await tx
      .update(waMessages)
      .set({ reactions: emoji ? [...others, { by: "agent", emoji, userId: actor.id, at: new Date().toISOString() }] : others })
      .where(eq(waMessages.id, m.id));
    await publish(tx, m.affiliateId, m.conversationId, "message");
  });
}

// ───────────── Notas internas e menções ─────────────

export async function addNote(conversationId: string, text: string, mentions: string[], actor: Actor, fileId?: string | null): Promise<WaMessage> {
  const body = text.trim();
  if (!body && !fileId) throw new WaError("Escreva a nota");
  return db.transaction(async (tx) => {
    const [conv] = await tx.select().from(waConversations).where(eq(waConversations.id, conversationId));
    if (!conv) throw new WaError("Conversa não encontrada");
    let media: WaMedia | null = null;
    if (fileId) {
      const f = await fileMeta(conv.affiliateId, fileId);
      if (f) media = { fileId: f.id, filename: f.filename, mime: f.mimeType, size: f.size, state: "READY" };
    }
    const valid = mentions.length
      ? (await tx.select({ id: affiliateUsers.id }).from(affiliateUsers).where(and(eq(affiliateUsers.affiliateId, conv.affiliateId), inArray(affiliateUsers.id, mentions), eq(affiliateUsers.active, true)))).map((u) => u.id)
      : [];
    const [m] = await tx
      .insert(waMessages)
      .values({ affiliateId: conv.affiliateId, conversationId: conv.id, contactId: conv.contactId, accountId: conv.accountId, direction: "NOTE", type: "note", status: "RECEIVED", body, media, authorId: actor.id, authorName: actor.name, source: "AGENT", mentions: valid })
      .returning();
    for (const u of valid.filter((u) => u !== actor.id)) await tx.insert(waMentions).values({ userId: u, messageId: m.id, conversationId: conv.id });
    await publish(tx, conv.affiliateId, conv.id, "message");
    if (valid.length) await publish(tx, conv.affiliateId, conv.id, "mention");
    return m;
  });
}

// ───────────── Ações na conversa ─────────────

async function userName(tx: Tx, id: string | null) {
  if (!id) return null;
  const [u] = await tx.select({ name: affiliateUsers.name }).from(affiliateUsers).where(eq(affiliateUsers.id, id));
  return u?.name ?? null;
}

export async function assign(conversationId: string, userId: string | null, actor: Actor): Promise<void> {
  await db.transaction(async (tx) => {
    const [conv] = await tx.select().from(waConversations).where(eq(waConversations.id, conversationId)).for("update");
    if (!conv) throw new WaError("Conversa não encontrada");
    if (conv.assigneeId === userId) return;
    if (userId) {
      const [u] = await tx.select({ id: affiliateUsers.id }).from(affiliateUsers).where(and(eq(affiliateUsers.id, userId), eq(affiliateUsers.affiliateId, conv.affiliateId), eq(affiliateUsers.active, true)));
      if (!u) throw new WaError("Atendente inválido");
    }
    await tx.update(waConversations).set({ assigneeId: userId, updatedAt: new Date() }).where(eq(waConversations.id, conv.id));
    if (conv.cycleId) await tx.update(waCycles).set({ assigneeId: userId }).where(and(eq(waCycles.id, conv.cycleId), isNull(waCycles.closedAt)));
    if (userId) await tx.execute(sql`insert into wa_user_state (user_id, affiliate_id, last_assigned_at, last_seen_at) values (${userId}, ${conv.affiliateId}, now(), now() - interval '1 day') on conflict (user_id) do update set last_assigned_at = now()`);
    const to = await userName(tx, userId);
    const self = userId && userId === actor.id;
    await addEvent(tx, conv, userId ? (self ? `${actor.name ?? "Atendente"} assumiu a conversa` : `${actor.name ?? "Sistema"} atribuiu a conversa a ${to}`) : `${actor.name ?? "Sistema"} tirou o responsável da conversa`, actor, { assigneeId: userId });
    await publish(tx, conv.affiliateId, conv.id, "conversation");
  });
}

export async function setTeam(conversationId: string, teamId: string | null, actor: Actor): Promise<void> {
  await db.transaction(async (tx) => {
    const [conv] = await tx.select().from(waConversations).where(eq(waConversations.id, conversationId));
    if (!conv) throw new WaError("Conversa não encontrada");
    let name: string | null = null;
    if (teamId) {
      const r = await tx.execute<{ name: string }>(sql`select name from wa_teams where id = ${teamId} and affiliate_id = ${conv.affiliateId}`);
      if (!r.rows[0]) throw new WaError("Equipe inválida");
      name = r.rows[0].name;
    }
    await tx.update(waConversations).set({ teamId, updatedAt: new Date() }).where(eq(waConversations.id, conv.id));
    await addEvent(tx, conv, teamId ? `${actor.name ?? "Sistema"} mandou a conversa para a equipe ${name}` : `${actor.name ?? "Sistema"} tirou a conversa da equipe`, actor);
    await publish(tx, conv.affiliateId, conv.id, "conversation");
  });
}

/** Fecha a conversa. Devolve false se ela já estava fechada (quem chamou não repete a pesquisa nem as automações). */
export async function closeConversation(conversationId: string, actor: Actor, opts: { category?: string | null; note?: string | null; auto?: boolean } = {}): Promise<boolean> {
  return db.transaction(async (tx) => {
    const [conv] = await tx.select().from(waConversations).where(eq(waConversations.id, conversationId)).for("update");
    if (!conv) throw new WaError("Conversa não encontrada");
    if (conv.status === "CLOSED") return false;
    const now = new Date();
    await tx.update(waConversations).set({ status: "CLOSED", closedAt: now, snoozedUntil: null, awaitingReply: false, unreadCount: 0, updatedAt: now }).where(eq(waConversations.id, conv.id));
    if (conv.cycleId)
      await tx
        .update(waCycles)
        .set({ closedAt: now, closedById: actor.id, closeCategory: opts.category?.slice(0, 80) || null, closeNote: opts.note?.slice(0, 2000) || null })
        .where(eq(waCycles.id, conv.cycleId));
    const extra = [opts.category ? `Motivo: ${opts.category}` : null, opts.note ? `Resumo: ${opts.note}` : null].filter(Boolean).join(" · ");
    await addEvent(tx, conv, `${opts.auto ? "Conversa fechada automaticamente por falta de resposta" : `${actor.name ?? "Sistema"} fechou a conversa`}${extra ? `. ${extra}` : ""}`, actor, { category: opts.category ?? null });
    await publish(tx, conv.affiliateId, conv.id, "conversation");
    return true;
  });
}

export async function reopenConversation(conversationId: string, actor: Actor): Promise<void> {
  await db.transaction(async (tx) => {
    const [conv] = await tx.select().from(waConversations).where(eq(waConversations.id, conversationId)).for("update");
    if (!conv) throw new WaError("Conversa não encontrada");
    await openConversation(tx, conv, "AGENT", actor);
    await publish(tx, conv.affiliateId, conv.id, "conversation");
  });
}

export async function snooze(conversationId: string, until: Date, actor: Actor): Promise<void> {
  if (!(until instanceof Date) || Number.isNaN(until.getTime()) || until.getTime() < Date.now() + 60_000) throw new WaError("Escolha um horário no futuro");
  await db.transaction(async (tx) => {
    const [conv] = await tx.select().from(waConversations).where(eq(waConversations.id, conversationId)).for("update");
    if (!conv) throw new WaError("Conversa não encontrada");
    let c = conv;
    if (c.status === "CLOSED") c = await openConversation(tx, c, "AGENT", actor);
    await tx.update(waConversations).set({ status: "SNOOZED", snoozedUntil: until, updatedAt: new Date() }).where(eq(waConversations.id, conv.id));
    // no fuso da agência (o mesmo do horário de atendimento)
    const [acc] = c.accountId ? await tx.select({ tz: waAccounts.timezone }).from(waAccounts).where(eq(waAccounts.id, c.accountId)) : [];
    const when = new Intl.DateTimeFormat("pt-BR", { timeZone: acc?.tz || "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" }).format(until);
    await addEvent(tx, conv, `${actor.name ?? "Sistema"} adiou a conversa até ${when}`, actor);
    await publish(tx, conv.affiliateId, conv.id, "conversation");
  });
}

/** Zera os não lidos e avisa a Meta (✓✓ azul no celular do cliente). Devolve o wamid lido. */
export async function markConversationRead(conversationId: string): Promise<string | null> {
  const [conv] = await db.select().from(waConversations).where(eq(waConversations.id, conversationId));
  if (!conv) return null;
  if (conv.unreadCount > 0)
    await db.transaction(async (tx) => {
      await tx.update(waConversations).set({ unreadCount: 0 }).where(eq(waConversations.id, conv.id));
      await publish(tx, conv.affiliateId, conv.id, "conversation");
    });
  const [last] = await db
    .select({ wa: waMessages.waMessageId, at: waMessages.createdAt })
    .from(waMessages)
    .where(and(eq(waMessages.conversationId, conv.id), eq(waMessages.direction, "IN")))
    .orderBy(desc(waMessages.createdAt))
    .limit(1);
  if (!last?.wa || Date.now() - last.at.getTime() > 30 * 86400_000) return null;
  try {
    const acc = await db.select().from(waAccounts).where(eq(waAccounts.id, conv.accountId));
    if (acc[0] && acc[0].status !== "DISABLED" && !isInstagram(acc[0])) await clientFor(acc[0]).markRead(last.wa);
  } catch {
    // confirmação de leitura é cortesia: falha não atrapalha o atendente
  }
  return last.wa;
}

/** Inicia conversa com um número (contato novo ou existente). */
export async function startConversation(affiliateId: string, accountId: string, phone: string, name: string | null, actor: Actor): Promise<{ conversationId: string; contactId: string }> {
  const { normalizeWaId } = await import("./rules");
  const waId = normalizeWaId(phone);
  if (!waId) throw new WaError("Telefone inválido. Use DDI + DDD + número, ex.: +55 11 98765-4321");
  return db.transaction(async (tx) => {
    const [acc] = await tx.select().from(waAccounts).where(and(eq(waAccounts.id, accountId), eq(waAccounts.affiliateId, affiliateId)));
    if (!acc) throw new WaError("Número de WhatsApp inválido");
    if (isInstagram(acc)) throw new WaError("No Instagram, a conversa começa quando o cliente manda mensagem para a conta");
    const stage = await defaultStageId(tx, affiliateId);
    const { contact, created } = await upsertContact(tx, affiliateId, waId, { name, source: "MANUAL", defaultStageId: stage });
    if (!created && name && !contact.name) await tx.update(waContacts).set({ name }).where(eq(waContacts.id, contact.id));
    const { conv } = await ensureConversation(tx, acc, contact.id);
    if (created) await addEvent(tx, conv, `${actor.name ?? "Atendente"} cadastrou o contato ${name ?? formatPhone(waId)}`, actor);
    await publish(tx, affiliateId, conv.id, "conversation");
    return { conversationId: conv.id, contactId: contact.id };
  });
}

/** Grava mídia recebida (baixada da Meta) e atualiza a mensagem. */
export async function storeInboundMedia(messageId: string): Promise<"READY" | "FAILED" | "TOO_LARGE" | "SKIP"> {
  const [m] = await db.select().from(waMessages).where(eq(waMessages.id, messageId));
  if (!m?.media?.waMediaId || m.media.state === "READY" || m.media.fileId) return "SKIP";
  const [acc] = await db.select().from(waAccounts).where(eq(waAccounts.id, m.accountId));
  if (!acc) return "SKIP";
  const { maxStoredBytes } = await import("./store");
  let state: "READY" | "FAILED" | "TOO_LARGE" = "FAILED";
  let patch: WaMedia = { ...m.media };
  try {
    // Instagram: o aviso já traz o endereço do arquivo; WhatsApp: pede o endereço pelo id da mídia
    const client = isInstagram(acc) ? null : clientFor(acc);
    const info = client ? await client.mediaInfo(m.media.waMediaId) : null;
    if (info?.file_size && info.file_size > maxStoredBytes()) {
      state = "TOO_LARGE";
      patch = { ...patch, size: info.file_size, mime: info.mime_type ?? patch.mime, state, error: "Arquivo grande demais para guardar" };
    } else {
      const got = client && info ? { data: await client.download(info.url, maxStoredBytes()), mime: info.mime_type } : await igMediaClient(acc).download(m.media.waMediaId, maxStoredBytes());
      const data = got.data;
      const mime = (got.mime || m.media.mime || "application/octet-stream").split(";")[0];
      const ext = mime.split("/")[1]?.replace("jpeg", "jpg").replace("mpeg", "mp3").replace(/[^a-z0-9]/g, "") || "bin";
      const filename = m.media.filename || `${m.type}-${m.createdAt.toISOString().slice(0, 10)}.${ext}`;
      const fileId = await db.transaction((tx) => saveFile(tx, m.affiliateId, { data, mime, filename }));
      state = "READY";
      patch = { ...patch, fileId, mime, size: data.length, filename, state, error: null };
    }
  } catch (e) {
    const attempts = Number((m.payload as { mediaAttempts?: number } | null)?.mediaAttempts ?? 0) + 1;
    patch = { ...patch, state: attempts >= 5 ? "FAILED" : "PENDING", error: e instanceof Error ? e.message : String(e) };
    await db.update(waMessages).set({ media: patch, payload: { ...(m.payload ?? {}), mediaAttempts: attempts } }).where(eq(waMessages.id, m.id));
    await db.transaction((tx) => publish(tx, m.affiliateId, m.conversationId, "message"));
    return "FAILED";
  }
  await db.transaction(async (tx) => {
    await tx.update(waMessages).set({ media: patch }).where(eq(waMessages.id, m.id));
    await publish(tx, m.affiliateId, m.conversationId, "message");
  });
  return state;
}

export async function senderName(userId: string): Promise<Actor> {
  const [u] = await db.select({ id: affiliateUsers.id, name: affiliateUsers.name }).from(affiliateUsers).where(eq(affiliateUsers.id, userId));
  return { id: u?.id ?? userId, name: u?.name ?? null };
}
