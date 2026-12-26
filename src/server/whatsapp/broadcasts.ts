/**
 * Disparos em massa com modelo aprovado: público por etiquetas/etapas, agendamento, ritmo por minuto,
 * limite diário da Meta (faixa do número) e descadastro respeitado. O disparo não abre conversa:
 * só a resposta do cliente abre.
 */
import { and, eq, sql, type SQL } from "drizzle-orm";
import { db } from "@/server/db";
import { waAccounts, waBroadcastRecipients, waBroadcasts, waTemplates, type WaAudience, type WaBroadcast } from "@/server/db/whatsapp-schema";
import { ensureConversation, sendMessage } from "./inbox";
import { tierLimit } from "./rules";
import { publish, WaError } from "./store";

function audienceWhere(affiliateId: string, a: WaAudience): SQL {
  // contato do Instagram não tem telefone: disparo é só pelo WhatsApp
  const parts: SQL[] = [sql`c.affiliate_id = ${affiliateId}`, sql`not c.blocked`, sql`not c.opted_out`, sql`c.wa_id not like 'ig:%'`];
  if (!a.all) {
    // "com qualquer uma destas etiquetas OU em uma destas etapas" (como a tela diz)
    const any: SQL[] = [];
    if (a.tagIds?.length) any.push(sql`exists (select 1 from wa_contact_tags t where t.contact_id = c.id and t.tag_id in (${sql.join(a.tagIds.map((x) => sql`${x}::uuid`), sql`, `)}))`);
    if (a.stageIds?.length) any.push(sql`c.stage_id in (${sql.join(a.stageIds.map((x) => sql`${x}::uuid`), sql`, `)})`);
    if (any.length) parts.push(sql`(${sql.join(any, sql` or `)})`);
    if (!a.tagIds?.length && !a.stageIds?.length && !a.activeDays) parts.push(sql`false`);
  }
  if (a.excludeTagIds?.length) parts.push(sql`not exists (select 1 from wa_contact_tags t where t.contact_id = c.id and t.tag_id in (${sql.join(a.excludeTagIds.map((x) => sql`${x}::uuid`), sql`, `)}))`);
  if (a.activeDays) parts.push(sql`c.last_inbound_at > now() - (${a.activeDays} || ' days')::interval`);
  return sql.join(parts, sql` and `);
}

export type AudienceCount = { total: number; optedOut: number; limit: number | null; remainingToday: number | null };

export async function countAudience(affiliateId: string, a: WaAudience, accountId?: string): Promise<AudienceCount> {
  const r = await db.execute<{ n: number }>(sql`select count(*)::int as n from wa_contacts c where ${audienceWhere(affiliateId, a)}`);
  const o = await db.execute<{ n: number }>(sql`select count(*)::int as n from wa_contacts c where c.affiliate_id = ${affiliateId} and c.opted_out`);
  let limit: number | null = null;
  let remainingToday: number | null = null;
  if (accountId) {
    const [acc] = await db.select().from(waAccounts).where(and(eq(waAccounts.id, accountId), eq(waAccounts.affiliateId, affiliateId)));
    if (acc) {
      const d = await dailyAllowance(acc);
      if (Number.isFinite(d.limit)) {
        limit = d.limit;
        remainingToday = d.remaining;
      }
    }
  }
  return { total: Number(r.rows[0]?.n ?? 0), optedOut: Number(o.rows[0]?.n ?? 0), limit, remainingToday };
}

/** Contatos únicos que receberam mensagem iniciada pela empresa (modelo) nas últimas 24 h, por número. */
export async function businessInitiatedLast24h(accountId: string): Promise<number> {
  const r = await db.execute<{ n: number }>(sql`select count(distinct contact_id)::int as n from wa_messages where account_id = ${accountId} and direction = 'OUT' and type = 'template' and status <> 'FAILED' and created_at > now() - interval '24 hours'`);
  return Number(r.rows[0]?.n ?? 0);
}

/** Quanto ainda cabe hoje no limite da Meta (contatos únicos chamados por modelo em 24 h) e quando libera mais. */
export async function dailyAllowance(account: { id: string; messagingLimit: string | null }): Promise<{ limit: number; used: number; remaining: number; nextFreeAt: Date | null }> {
  const limit = tierLimit(account.messagingLimit);
  if (!Number.isFinite(limit)) return { limit, used: 0, remaining: Number.POSITIVE_INFINITY, nextFreeAt: null };
  const r = await db.execute<{ n: number; first: Date | null }>(sql`
    select count(distinct contact_id)::int as n, min(created_at) as first from wa_messages
    where account_id = ${account.id} and direction = 'OUT' and type = 'template' and status <> 'FAILED' and created_at > now() - interval '24 hours'`);
  const used = Number(r.rows[0]?.n ?? 0);
  const first = r.rows[0]?.first ? new Date(r.rows[0].first) : null;
  return { limit, used, remaining: Math.max(0, limit - used), nextFreeAt: first ? new Date(first.getTime() + 86_400_000) : null };
}

async function load(affiliateId: string, id: string): Promise<WaBroadcast> {
  const [b] = await db.select().from(waBroadcasts).where(and(eq(waBroadcasts.id, id), eq(waBroadcasts.affiliateId, affiliateId)));
  if (!b) throw new WaError("Disparo não encontrado");
  return b;
}

async function validate(b: WaBroadcast) {
  if (!b.templateId) throw new WaError("Escolha o modelo do disparo");
  const [t] = await db.select().from(waTemplates).where(eq(waTemplates.id, b.templateId));
  if (!t || t.accountId !== b.accountId) throw new WaError("Modelo não encontrado para este número");
  if (t.status !== "APPROVED") throw new WaError(`O modelo "${t.name}" não está aprovado pela Meta`);
  const [acc] = await db.select().from(waAccounts).where(eq(waAccounts.id, b.accountId));
  if (!acc || acc.status === "DISABLED") throw new WaError("O número do disparo está desligado");
  return { template: t, account: acc };
}

/** Começa agora: congela a lista de destinatários e confere o limite diário da Meta. */
export async function startBroadcast(affiliateId: string, id: string): Promise<{ total: number }> {
  const b = await load(affiliateId, id);
  if (!["DRAFT", "SCHEDULED"].includes(b.status)) throw new WaError("Este disparo já foi iniciado");
  await validate(b);
  return db.transaction(async (tx) => {
    const lock = await tx.execute<{ ok: boolean }>(sql`select pg_try_advisory_xact_lock(hashtext(${"wa-bc:" + id})) as ok`);
    if (!lock.rows[0]?.ok) throw new WaError("Disparo já está sendo iniciado");
    await tx.execute(sql`
      insert into wa_broadcast_recipients (broadcast_id, contact_id)
      select ${id}, c.id from wa_contacts c where ${audienceWhere(affiliateId, b.audience)}
      on conflict do nothing`);
    const [{ n }] = (await tx.execute<{ n: number }>(sql`select count(*)::int as n from wa_broadcast_recipients where broadcast_id = ${id}`)).rows;
    const total = Number(n);
    if (!total) throw new WaError("Nenhum contato no público escolhido (descadastrados e bloqueados ficam de fora)");
    // passou do limite diário da Meta? Não recusa: manda o que cabe agora e o resto sai sozinho conforme o limite libera
    await tx.update(waBroadcasts).set({ status: "SENDING", total, startedAt: new Date(), lastError: null, updatedAt: new Date() }).where(eq(waBroadcasts.id, id));
    await publish(tx, affiliateId, null, "broadcast");
    return { total };
  });
}

export async function scheduleBroadcast(affiliateId: string, id: string, at: Date): Promise<void> {
  const b = await load(affiliateId, id);
  if (!["DRAFT", "SCHEDULED"].includes(b.status)) throw new WaError("Este disparo já foi iniciado");
  if (Number.isNaN(at.getTime()) || at.getTime() < Date.now() + 60_000) throw new WaError("Escolha um horário daqui a pelo menos 1 minuto");
  await validate(b);
  await db.update(waBroadcasts).set({ status: "SCHEDULED", scheduledAt: at, updatedAt: new Date() }).where(eq(waBroadcasts.id, id));
}

export async function cancelBroadcast(affiliateId: string, id: string): Promise<void> {
  const b = await load(affiliateId, id);
  if (b.status === "SCHEDULED") await db.update(waBroadcasts).set({ status: "DRAFT", scheduledAt: null, updatedAt: new Date() }).where(eq(waBroadcasts.id, id));
  else if (b.status === "SENDING" || b.status === "PAUSED") {
    await db.update(waBroadcasts).set({ status: "CANCELLED", finishedAt: new Date(), updatedAt: new Date() }).where(eq(waBroadcasts.id, id));
    await db.update(waBroadcastRecipients).set({ status: "SKIPPED", error: "Disparo cancelado" }).where(and(eq(waBroadcastRecipients.broadcastId, id), eq(waBroadcastRecipients.status, "PENDING")));
  } else throw new WaError("Nada para cancelar");
}

export async function pauseBroadcast(affiliateId: string, id: string, pause: boolean): Promise<void> {
  const b = await load(affiliateId, id);
  if (pause && b.status !== "SENDING") throw new WaError("Só dá para pausar um disparo em andamento");
  if (!pause && b.status !== "PAUSED") throw new WaError("O disparo não está pausado");
  await db.update(waBroadcasts).set({ status: pause ? "PAUSED" : "SENDING", updatedAt: new Date() }).where(eq(waBroadcasts.id, id));
}

/** Envia o próximo lote respeitando o ritmo por minuto (compartilhado com as automações do número). */
export async function processBroadcast(id: string, deadline = Date.now() + 20_000): Promise<number> {
  const claimed = await db.execute<{ id: string }>(sql`
    update wa_broadcasts set locked_until = now() + interval '90 seconds'
    where id = ${id} and status = 'SENDING' and (locked_until is null or locked_until < now()) returning id`);
  if (!claimed.rows[0]) return 0;
  let sent = 0;
  try {
    const [b] = await db.select().from(waBroadcasts).where(eq(waBroadcasts.id, id));
    const [account] = await db.select().from(waAccounts).where(eq(waAccounts.id, b.accountId));
    const rate = Math.max(1, Math.min(b.ratePerMinute ?? account.sendRatePerMinute, 1000));
    while (Date.now() < deadline) {
      const [st] = await db.select({ status: waBroadcasts.status }).from(waBroadcasts).where(eq(waBroadcasts.id, id));
      if (st?.status !== "SENDING") break;
      const recent = await db.execute<{ n: number }>(sql`select count(*)::int as n from wa_messages where account_id = ${account.id} and direction = 'OUT' and source in ('AUTOMATION','BROADCAST') and created_at > now() - interval '60 seconds'`);
      const daily = await dailyAllowance(account);
      if (daily.remaining <= 0) {
        // limite diário da Meta: fica em "Enviando" e continua sozinho quando liberar (o agendador tenta a cada rodada)
        const at = daily.nextFreeAt ? fmtWhen(daily.nextFreeAt, account.timezone) : "nas próximas horas";
        const note = `Limite diário da Meta atingido. Continua sozinho ${at}.`;
        if (b.lastError !== note) await db.update(waBroadcasts).set({ lastError: note, updatedAt: new Date() }).where(eq(waBroadcasts.id, id));
        break;
      }
      if (b.lastError?.startsWith("Limite diário da Meta")) {
        await db.update(waBroadcasts).set({ lastError: null, updatedAt: new Date() }).where(eq(waBroadcasts.id, id));
        b.lastError = null;
      }
      const allowance = Math.min(rate - Number(recent.rows[0]?.n ?? 0), daily.remaining);
      if (allowance <= 0) {
        if (deadline - Date.now() < 5_000) break;
        await new Promise((r) => setTimeout(r, Math.min(5_000, deadline - Date.now())));
        continue;
      }
      const batch = await db
        .select()
        .from(waBroadcastRecipients)
        .where(and(eq(waBroadcastRecipients.broadcastId, id), eq(waBroadcastRecipients.status, "PENDING")))
        .limit(Math.min(allowance, 25));
      if (!batch.length) {
        await db.update(waBroadcasts).set({ status: "DONE", finishedAt: new Date(), updatedAt: new Date() }).where(eq(waBroadcasts.id, id));
        await db.transaction((tx) => publish(tx, b.affiliateId, null, "broadcast"));
        break;
      }
      let stop = false;
      for (const rec of batch) {
        if (Date.now() > deadline) {
          stop = true;
          break;
        }
        const { conv } = await db.transaction((tx) => ensureConversation(tx, account, rec.contactId));
        try {
          const r = await sendMessage({ conversationId: conv.id, content: { type: "template", templateId: b.templateId!, params: b.params }, source: "BROADCAST", broadcastId: id, keepClosed: true, actor: { id: null, name: b.name } });
          if (!r.ok && r.retryable) {
            // limite da Meta: devolve para a fila e espera a próxima rodada
            await db.execute(sql`delete from wa_messages where id = ${r.message.id}`);
            stop = true;
            break;
          }
          await db
            .update(waBroadcastRecipients)
            .set({ status: r.ok ? "SENT" : "FAILED", messageId: r.message.id, error: r.ok ? null : (r.error ?? "Falha"), sentAt: new Date() })
            .where(eq(waBroadcastRecipients.id, rec.id));
          sent++;
        } catch (e) {
          await db.update(waBroadcastRecipients).set({ status: "SKIPPED", error: e instanceof Error ? e.message : String(e) }).where(eq(waBroadcastRecipients.id, rec.id));
        }
      }
      await db.transaction((tx) => publish(tx, b.affiliateId, null, "broadcast"));
      if (stop) break;
    }
  } finally {
    await db.execute(sql`update wa_broadcasts set locked_until = null where id = ${id}`);
  }
  return sent;
}

export async function broadcastStats(id: string) {
  const r = await db.execute<{ status: string; n: number; replied: number }>(sql`
    select status, count(*)::int as n, count(replied_at)::int as replied from wa_broadcast_recipients where broadcast_id = ${id} group by status`);
  const s = { PENDING: 0, SENT: 0, DELIVERED: 0, READ: 0, FAILED: 0, SKIPPED: 0, replied: 0 };
  for (const row of r.rows) {
    if (row.status in s) s[row.status as keyof typeof s] = Number(row.n);
    s.replied += Number(row.replied);
  }
  // "enviada" inclui as que já foram entregues e lidas
  return { ...s, sentTotal: s.SENT + s.DELIVERED + s.READ, deliveredTotal: s.DELIVERED + s.READ };
}

function fmtWhen(d: Date, timeZone: string): string {
  const day = (x: Date) => x.toLocaleDateString("pt-BR", { timeZone });
  const hm = d.toLocaleTimeString("pt-BR", { timeZone, hour: "2-digit", minute: "2-digit" });
  if (day(d) === day(new Date())) return `hoje às ${hm}`;
  if (day(d) === day(new Date(Date.now() + 86_400_000))) return `amanhã às ${hm}`;
  return `em ${d.toLocaleDateString("pt-BR", { timeZone, day: "2-digit", month: "2-digit" })} às ${hm}`;
}
