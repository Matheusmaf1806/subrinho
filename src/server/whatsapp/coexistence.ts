/**
 * Coexistência: o mesmo número no app do WhatsApp Business (celular) e na plataforma.
 *
 * O que a Meta manda depois que o número entra pelo Cadastro Incorporado (Embedded Signup) de um
 * Tech Provider ou Solution Partner:
 *  - smb_message_echoes: o que a pessoa mandou pelo app (tratado em inbox.ts, entra como saída);
 *  - smb_app_state_sync: contatos adicionados ou removidos no app;
 *  - history: até 6 meses de conversas do app, em lotes, depois que pedimos.
 * Os pedidos de sincronização (contatos e histórico) só valem nas 24 horas depois da conexão.
 */
import { and, eq, sql } from "drizzle-orm";
import { db } from "@/server/db";
import { waAccounts, waContacts, waConversations, waMessages, type WaAccount, type WaMedia } from "@/server/db/whatsapp-schema";
import { GraphError } from "./graph";
import { defaultStageId, ensureConversation, upsertContact } from "./inbox";
import type { ContactSyncEvent, HistoryEvent } from "./parse";
import { previewOf } from "./rules";
import { clientFor, publish, WaError } from "./store";

/** Contato salvo no app do celular: cria ou dá nome ao contato (remoção no app não apaga nada aqui). */
export async function applyContactSync(ev: ContactSyncEvent, acc: WaAccount): Promise<void> {
  const phone = ev.phone.replace(/\D/g, "");
  if (phone.length < 8) return;
  await db.transaction(async (tx) => {
    if (ev.action === "remove") return;
    const stage = await defaultStageId(tx, acc.affiliateId);
    const name = ev.fullName?.trim() || ev.firstName?.trim() || null;
    const { contact, created } = await upsertContact(tx, acc.affiliateId, phone, { name, source: "APP", defaultStageId: stage });
    // nome dado pela equipe aqui vale mais que o do celular
    if (!created && !contact.name && name) await tx.update(waContacts).set({ name, updatedAt: new Date() }).where(eq(waContacts.id, contact.id));
    await publish(tx, acc.affiliateId, null, "contact");
  });
}

/** Lote do histórico do app: grava as mensagens antigas sem abrir conversa, contar não lidas ou disparar automações. */
export async function importHistory(ev: HistoryEvent, acc: WaAccount): Promise<{ messages: number }> {
  let count = 0;
  if (ev.error) {
    await db.update(waAccounts).set({ statusDetail: `Histórico do app: ${ev.error}`, updatedAt: new Date() }).where(eq(waAccounts.id, acc.id));
  }
  for (const thread of ev.threads) {
    const phone = thread.phone.replace(/\D/g, "");
    if (!phone || !thread.messages.length) continue;
    await db.transaction(async (tx) => {
      const stage = await defaultStageId(tx, acc.affiliateId);
      const profile = thread.messages.find((m) => !m.echo && m.profileName)?.profileName ?? null;
      const { contact } = await upsertContact(tx, acc.affiliateId, phone, { profileName: profile, source: "APP", defaultStageId: stage });
      const { conv } = await ensureConversation(tx, acc, contact.id);
      let lastIn: Date | null = null;
      let last: { at: Date; type: string; body: string | null; dir: "IN" | "OUT" } | null = null;
      for (const m of thread.messages) {
        if (!m.waMessageId || m.type === "reaction") continue;
        const out = !!m.echo;
        const media: WaMedia | null = m.media ? { waMediaId: m.media.id, mime: m.media.mime, filename: m.media.filename, voice: m.media.voice, state: "PENDING" } : null;
        const [row] = await tx
          .insert(waMessages)
          .values({
            affiliateId: acc.affiliateId,
            conversationId: conv.id,
            contactId: contact.id,
            accountId: acc.id,
            direction: out ? "OUT" : "IN",
            type: m.type,
            waMessageId: m.waMessageId,
            status: out ? (m.historyStatus === "READ" ? "READ" : m.historyStatus === "DELIVERED" ? "DELIVERED" : "SENT") : "RECEIVED",
            body: m.body,
            media,
            payload: { ...(m.payload ?? {}), history: true },
            source: out ? "AGENT" : "CONTACT",
            authorName: out ? "App do WhatsApp" : null,
            sentAt: out ? m.timestamp : null,
            createdAt: m.timestamp,
          })
          .onConflictDoNothing()
          .returning({ id: waMessages.id });
        if (!row) continue;
        count++;
        if (!out && (!lastIn || m.timestamp > lastIn)) lastIn = m.timestamp;
        if (!last || m.timestamp > last.at) last = { at: m.timestamp, type: m.type, body: m.body, dir: out ? "OUT" : "IN" };
      }
      if (last) {
        // só avança o resumo da conversa se o histórico for mais novo que o que já está lá
        await tx
          .update(waConversations)
          .set({
            lastMessageAt: sql`greatest(${waConversations.lastMessageAt}, ${last.at})`,
            lastMessagePreview: sql`case when ${waConversations.lastMessageAt} is null or ${waConversations.lastMessageAt} < ${last.at} then ${previewOf(last.type, last.body)} else ${waConversations.lastMessagePreview} end`,
            lastMessageDirection: sql`case when ${waConversations.lastMessageAt} is null or ${waConversations.lastMessageAt} < ${last.at} then ${last.dir} else ${waConversations.lastMessageDirection} end`,
            updatedAt: new Date(),
          })
          .where(eq(waConversations.id, conv.id));
      }
    });
  }
  if (ev.progress != null) await db.update(waAccounts).set({ historyProgress: Math.max(0, Math.min(100, Math.round(ev.progress))), updatedAt: new Date() }).where(eq(waAccounts.id, acc.id));
  await db.transaction(async (tx) => {
    await publish(tx, acc.affiliateId, null, "contact");
    // tela de configurações mostra o progresso
    await publish(tx, acc.affiliateId, null, "account");
  });
  return { messages: count };
}

/** Pede à Meta os contatos e o histórico do app (uma vez; só nas 24 horas depois de conectar). */
export async function requestAppSync(affiliateId: string, accountId: string): Promise<void> {
  const [acc] = await db.select().from(waAccounts).where(and(eq(waAccounts.id, accountId), eq(waAccounts.affiliateId, affiliateId)));
  if (!acc) throw new WaError("Número não encontrado", "NOT_FOUND");
  if (!acc.coexistence) throw new WaError("Marque antes que este número também é usado no app do WhatsApp Business");
  const client = clientFor(acc);
  try {
    await client.requestAppData("smb_app_state_sync");
    await client.requestAppData("history");
  } catch (e) {
    const msg = e instanceof GraphError || e instanceof Error ? e.message : String(e);
    throw new WaError(`A Meta não aceitou o pedido: ${msg}. Ele só vale nas 24 horas depois de conectar o número pelo Cadastro Incorporado.`);
  }
  await db.transaction(async (tx) => {
    await tx.update(waAccounts).set({ historyRequestedAt: new Date(), historyProgress: 0, updatedAt: new Date() }).where(eq(waAccounts.id, acc.id));
    await publish(tx, affiliateId, null, "account");
  });
}
