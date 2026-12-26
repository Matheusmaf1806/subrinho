/**
 * Agendador do WhatsApp: tira conversas do adiamento, fecha as paradas, inicia disparos agendados,
 * envia lotes, busca leads dos formulários da Meta, retoma automações em espera, rebaixa mídia que falhou e limpa filas antigas.
 *
 * No plano Hobby da Vercel não há cron por minuto: ele roda (1) pela rota /api/cron/whatsapp chamada
 * por um agendador externo, (2) depois de cada webhook e (3) enquanto alguém está com a caixa de
 * entrada aberta (a conexão de tempo real chama a cada ~30 s). Tudo é seguro em paralelo.
 */
import { eq, sql } from "drizzle-orm";
import { db } from "@/server/db";
import { waConversations } from "@/server/db/whatsapp-schema";
import { processPendingAi } from "./ai";
import { afterClose, processDueRuns } from "./automations";
import { processBroadcast, startBroadcast } from "./broadcasts";
import { addEvent, closeConversation, storeInboundMedia } from "./inbox";
import { processPendingComments } from "./instagram-comments";
import { tickLeads } from "./leads";
import { publish } from "./store";

export type TickSummary = { woke: number; closed: number; started: number; sent: number; runs: number; media: number; leads: number; comments: number };

const g = globalThis as unknown as { __waLastTick?: number; __waLastCleanup?: number };

/** Evita rodar várias vezes por segundo na mesma instância (cada aba aberta pede um tick). */
export function tickThrottled(minGapMs = 15_000): boolean {
  const now = Date.now();
  if (g.__waLastTick && now - g.__waLastTick < minGapMs) return true;
  g.__waLastTick = now;
  return false;
}

export async function runTick(budgetMs = 25_000): Promise<TickSummary> {
  const deadline = Date.now() + budgetMs;
  const s: TickSummary = { woke: 0, closed: 0, started: 0, sent: 0, runs: 0, media: 0, leads: 0, comments: 0 };

  // 1) fim do adiamento
  const snoozed = await db.execute<{ id: string }>(sql`select id from wa_conversations where status = 'SNOOZED' and snoozed_until <= now() limit 200`);
  for (const r of snoozed.rows) {
    await db.transaction(async (tx) => {
      const [c] = await tx.update(waConversations).set({ status: "OPEN", snoozedUntil: null, updatedAt: new Date() }).where(sql`${waConversations.id} = ${r.id} and ${waConversations.status} = 'SNOOZED'`).returning();
      if (!c) return;
      await addEvent(tx, c, "O adiamento terminou e a conversa voltou para a caixa de entrada");
      await publish(tx, c.affiliateId, c.id, "conversation");
      s.woke++;
    });
  }

  // leads dos formulários da Meta: fila e conferência (antes dos disparos, que podem gastar o tempo todo)
  s.leads = await tickLeads(Math.min(deadline, Date.now() + budgetMs / 3)).catch((e) => {
    console.error("[whatsapp] leads:", e instanceof Error ? e.message : e);
    return 0;
  });

  // comentários do Instagram que ficaram pela metade (resposta no Direct)
  s.comments = await processPendingComments(Math.min(deadline, Date.now() + budgetMs / 6)).catch((e) => {
    console.error("[whatsapp] comentários:", e instanceof Error ? e.message : e);
    return 0;
  });

  // 2) fechamento automático (cliente não respondeu à última mensagem da agência)
  const stale = await db.execute<{ id: string }>(sql`
    select c.id from wa_conversations c join wa_accounts a on a.id = c.account_id
    where a.auto_close_hours > 0 and c.status = 'OPEN' and not c.awaiting_reply
      and c.last_outbound_at is not null and c.last_outbound_at < now() - (a.auto_close_hours || ' hours')::interval
      and (c.last_inbound_at is null or c.last_inbound_at < c.last_outbound_at)
    limit 200`);
  for (const r of stale.rows) {
    // outro tique pode ter fechado antes: só quem fechou manda a pesquisa e dispara as automações
    if (await closeConversation(r.id, { id: null, name: "Sistema" }, { auto: true }).catch(() => false)) {
      await afterClose(r.id).catch(() => null);
      s.closed++;
    }
  }

  // 3) disparos agendados que venceram
  const due = await db.execute<{ id: string; affiliate_id: string }>(sql`select id, affiliate_id from wa_broadcasts where status = 'SCHEDULED' and scheduled_at <= now() limit 20`);
  for (const b of due.rows) {
    try {
      await startBroadcast(b.affiliate_id, b.id);
      s.started++;
    } catch (e) {
      // só marca falha se ninguém começou o disparo enquanto isso (outro tique pode estar enviando)
      await db.execute(sql`update wa_broadcasts set status = 'FAILED', last_error = ${e instanceof Error ? e.message : String(e)}, updated_at = now() where id = ${b.id} and status = 'SCHEDULED'`);
    }
  }

  // 4) automações em espera
  s.runs = await processDueRuns(40, Math.min(deadline, Date.now() + budgetMs / 2));

  // IA que ficou pendente (o servidor caiu entre a mensagem e a resposta)
  if (Date.now() < deadline) await processPendingAi(5).catch((e) => console.error("[whatsapp] IA pendente:", e));

  // 5) lotes dos disparos em andamento
  const sending = await db.execute<{ id: string }>(sql`select id from wa_broadcasts where status = 'SENDING' and (locked_until is null or locked_until < now()) order by started_at limit 5`);
  for (const b of sending.rows) {
    if (Date.now() > deadline) break;
    s.sent += await processBroadcast(b.id, deadline);
  }

  // 6) mídia recebida que não baixou
  const pending = await db.execute<{ id: string }>(sql`
    select id from wa_messages where direction in ('IN','OUT') and media->>'state' = 'PENDING' and media->>'waMediaId' is not null
      and created_at < now() - interval '20 seconds' and created_at > now() - interval '25 days' order by created_at desc limit 10`);
  for (const m of pending.rows) {
    if (Date.now() > deadline) break;
    if ((await storeInboundMedia(m.id)) === "READY") s.media++;
  }

  // 7) limpeza (no máximo a cada 30 min por instância)
  if (!g.__waLastCleanup || Date.now() - g.__waLastCleanup > 30 * 60_000) {
    g.__waLastCleanup = Date.now();
    await db.execute(sql`delete from wa_feed where created_at < now() - interval '3 days'`);
    await db.execute(sql`delete from wa_webhook_log where received_at < now() - interval '7 days'`);
    await db.execute(sql`delete from wa_uploads where created_at < now() - interval '1 day'`);
  }
  return s;
}

/** Conversa existe? (usado pelas rotas para responder 404 limpo). */
export async function conversationAffiliate(id: string): Promise<string | null> {
  const [c] = await db.select({ a: waConversations.affiliateId }).from(waConversations).where(eq(waConversations.id, id));
  return c?.a ?? null;
}
