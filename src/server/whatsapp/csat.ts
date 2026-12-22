/**
 * Pesquisa de satisfação (CSAT) no fim do atendimento.
 * Ao encerrar, o cliente recebe uma lista de 1 a 5 estrelas (só com a janela de 24 h aberta).
 * A resposta é lida em ingestInbound (não reabre a conversa) e o que vem depois sai daqui.
 */
import { and, eq, isNull, ne, or } from "drizzle-orm";
import { db } from "@/server/db";
import { waAccounts, waContacts, waConversations, waCycles } from "@/server/db/whatsapp-schema";
import { sendMessage } from "./inbox";
import { csatInteractive, windowOpen } from "./rules";

const ACTOR = { id: null, name: "Pesquisa de satisfação" };

export type CsatSkip = "disabled" | "window" | "optout" | "empty" | "already" | "not-closed";

/** Manda a pergunta depois que a conversa foi encerrada. Devolve o motivo quando não manda. */
export async function sendCsat(conversationId: string): Promise<{ sent: boolean; skipped?: CsatSkip }> {
  const [row] = await db
    .select({ conv: waConversations, account: waAccounts, contact: waContacts })
    .from(waConversations)
    .innerJoin(waAccounts, eq(waAccounts.id, waConversations.accountId))
    .innerJoin(waContacts, eq(waContacts.id, waConversations.contactId))
    .where(eq(waConversations.id, conversationId));
  if (!row) return { sent: false, skipped: "not-closed" };
  const { conv, account, contact } = row;
  if (!account.csatEnabled) return { sent: false, skipped: "disabled" };
  if (conv.status !== "CLOSED" || !conv.cycleId) return { sent: false, skipped: "not-closed" };
  if (contact.optedOut || contact.blocked) return { sent: false, skipped: "optout" };
  if (!windowOpen(conv.lastInboundAt)) return { sent: false, skipped: "window" };
  const [cycle] = await db.select().from(waCycles).where(eq(waCycles.id, conv.cycleId));
  // só pergunta quando houve conversa de verdade: o cliente escreveu e alguém respondeu
  if (!cycle || !cycle.inboundCount || !cycle.outboundCount) return { sent: false, skipped: "empty" };
  if (cycle.csatScore != null || (conv.csatCycleId === cycle.id && conv.csatStage)) return { sent: false, skipped: "already" };

  // marca antes de mandar (uma resposta rápida já encontra a pesquisa aberta) e só um envio ganha a vez
  const claimed = await db
    .update(waConversations)
    .set({ csatStage: "ASKED", csatCycleId: cycle.id })
    .where(and(eq(waConversations.id, conv.id), eq(waConversations.status, "CLOSED"), or(isNull(waConversations.csatCycleId), ne(waConversations.csatCycleId, cycle.id))))
    .returning({ id: waConversations.id });
  if (!claimed.length) return { sent: false, skipped: "already" };
  const r = await sendMessage({
    conversationId: conv.id,
    content: { type: "interactive", interactive: csatInteractive(account.csatQuestion), preview: account.csatQuestion, payload: { csat: true } },
    source: "SYSTEM",
    actor: ACTOR,
    keepClosed: true,
  }).catch((e) => ({ ok: false, error: e instanceof Error ? e.message : String(e) }));
  if (!r.ok) {
    await db.update(waConversations).set({ csatStage: null }).where(eq(waConversations.id, conv.id));
    return { sent: false, skipped: "window" };
  }
  return { sent: true };
}

/** O que mandar depois da nota: o pedido de comentário ou o agradecimento. */
export async function csatFollowUp(conversationId: string, next: "COMMENT" | "THANKS"): Promise<void> {
  const [row] = await db.select({ account: waAccounts }).from(waConversations).innerJoin(waAccounts, eq(waAccounts.id, waConversations.accountId)).where(eq(waConversations.id, conversationId));
  if (!row) return;
  const body = next === "COMMENT" ? "Obrigado! Quer contar o que podemos melhorar? É só escrever aqui. Se preferir, pode ignorar esta mensagem." : row.account.csatThanks;
  await sendMessage({ conversationId, content: { type: "text", body }, source: "SYSTEM", actor: ACTOR, keepClosed: true }).catch(() => null);
}
