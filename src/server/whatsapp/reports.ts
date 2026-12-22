/**
 * Relatórios do WhatsApp: volume, tempo da primeira resposta, tempo de resolução, desempenho por
 * atendente, horários de pico, motivos de fechamento e funil. Base: wa_cycles (cada abertura) e wa_messages.
 */
import { sql } from "drizzle-orm";
import { db } from "@/server/db";

export type ReportRange = { from: Date; to: Date; accountId?: string | null; tz?: string };

const acc = (r: ReportRange, col = "account_id") => (r.accountId ? sql.raw(`and ${col} = '${r.accountId.replace(/[^0-9a-f-]/gi, "")}'`) : sql``);

export async function whatsappReport(affiliateId: string, range: ReportRange) {
  const tz = range.tz ?? "America/Sao_Paulo";
  // o período começa à meia-noite do primeiro dia no fuso do número, não no do servidor
  const startRows = await db.execute<{ start: string }>(sql`select (date_trunc('day', ${range.from}::timestamptz at time zone ${tz}) at time zone ${tz}) as start`);
  const r: ReportRange = { ...range, from: new Date(startRows.rows[0].start) };
  const accCycle = r.accountId ? sql`and c.conversation_id in (select id from wa_conversations where account_id = ${r.accountId})` : sql``;

  const [summary] = (
    await db.execute<{ opened: number; closed: number; responded: number; frt_avg: number | null; frt_median: number | null; frt_5min: number; res_avg: number | null; res_median: number | null }>(sql`
      select
        count(*) filter (where c.opened_at between ${r.from} and ${r.to})::int as opened,
        count(*) filter (where c.closed_at between ${r.from} and ${r.to})::int as closed,
        count(*) filter (where c.opened_at between ${r.from} and ${r.to} and c.first_response_at is not null)::int as responded,
        avg(extract(epoch from c.first_response_at - c.first_inbound_at)) filter (where c.opened_at between ${r.from} and ${r.to} and c.first_response_at is not null and c.first_inbound_at is not null) as frt_avg,
        percentile_cont(0.5) within group (order by extract(epoch from c.first_response_at - c.first_inbound_at)) filter (where c.opened_at between ${r.from} and ${r.to} and c.first_response_at is not null and c.first_inbound_at is not null) as frt_median,
        count(*) filter (where c.opened_at between ${r.from} and ${r.to} and c.first_response_at - c.first_inbound_at <= interval '5 minutes')::int as frt_5min,
        avg(extract(epoch from c.closed_at - c.opened_at)) filter (where c.closed_at between ${r.from} and ${r.to}) as res_avg,
        percentile_cont(0.5) within group (order by extract(epoch from c.closed_at - c.opened_at)) filter (where c.closed_at between ${r.from} and ${r.to}) as res_median
      from wa_cycles c where c.affiliate_id = ${affiliateId} ${accCycle}`)
  ).rows;

  const [msgs] = (
    await db.execute<{ inbound: number; outbound: number; agent: number; automated: number; broadcast: number; failed: number; new_contacts: number; open_now: number; waiting_now: number }>(sql`
      select
        count(*) filter (where direction = 'IN')::int as inbound,
        count(*) filter (where direction = 'OUT')::int as outbound,
        count(*) filter (where direction = 'OUT' and source = 'AGENT')::int as agent,
        count(*) filter (where direction = 'OUT' and source in ('AUTOMATION','SYSTEM','AI'))::int as automated,
        count(*) filter (where direction = 'OUT' and source = 'BROADCAST')::int as broadcast,
        count(*) filter (where direction = 'OUT' and status = 'FAILED')::int as failed,
        (select count(*) from wa_contacts where affiliate_id = ${affiliateId} and created_at between ${r.from} and ${r.to})::int as new_contacts,
        (select count(*) from wa_conversations where affiliate_id = ${affiliateId} and status = 'OPEN' ${acc(r)})::int as open_now,
        (select count(*) from wa_conversations where affiliate_id = ${affiliateId} and status = 'OPEN' and awaiting_reply ${acc(r)})::int as waiting_now
      from wa_messages where affiliate_id = ${affiliateId} and created_at between ${r.from} and ${r.to} ${acc(r)}`)
  ).rows;

  const daily = (
    await db.execute<{ day: string; inbound: number; outbound: number; opened: number; closed: number }>(sql`
      with days as (
        select generate_series((${r.from}::timestamptz at time zone ${tz})::date, (${r.to}::timestamptz at time zone ${tz})::date, interval '1 day')::date as day
      ),
      -- uma passada por tabela, dentro do período (usa os índices por agência e data)
      msg as (
        select (m.created_at at time zone ${tz})::date as day, count(*) filter (where m.direction = 'IN') as inbound, count(*) filter (where m.direction = 'OUT') as outbound
        from wa_messages m where m.affiliate_id = ${affiliateId} and m.created_at between ${r.from} and ${r.to} ${acc(r, "m.account_id")}
        group by 1
      ),
      op as (
        select (c.opened_at at time zone ${tz})::date as day, count(*) as n from wa_cycles c
        where c.affiliate_id = ${affiliateId} and c.opened_at between ${r.from} and ${r.to} ${accCycle} group by 1
      ),
      cl as (
        select (c.closed_at at time zone ${tz})::date as day, count(*) as n from wa_cycles c
        where c.affiliate_id = ${affiliateId} and c.closed_at between ${r.from} and ${r.to} ${accCycle} group by 1
      )
      select to_char(d.day, 'YYYY-MM-DD') as day, coalesce(msg.inbound, 0)::int as inbound, coalesce(msg.outbound, 0)::int as outbound, coalesce(op.n, 0)::int as opened, coalesce(cl.n, 0)::int as closed
      from days d left join msg on msg.day = d.day left join op on op.day = d.day left join cl on cl.day = d.day
      order by d.day`)
  ).rows;

  const agents = (
    await db.execute<{ id: string; name: string; assigned: number; closed: number; messages: number; frt_avg: number | null; open_now: number }>(sql`
      select u.id, u.name,
        (select count(*) from wa_cycles c where c.affiliate_id = ${affiliateId} and c.assignee_id = u.id and c.opened_at between ${r.from} and ${r.to} ${accCycle})::int as assigned,
        (select count(*) from wa_cycles c where c.affiliate_id = ${affiliateId} and c.closed_by_id = u.id and c.closed_at between ${r.from} and ${r.to} ${accCycle})::int as closed,
        (select count(*) from wa_messages m where m.affiliate_id = ${affiliateId} and m.author_id = u.id and m.direction = 'OUT' and m.created_at between ${r.from} and ${r.to} ${acc(r, "m.account_id")})::int as messages,
        (select avg(extract(epoch from c.first_response_at - c.first_inbound_at)) from wa_cycles c where c.affiliate_id = ${affiliateId} and c.first_responder_id = u.id and c.opened_at between ${r.from} and ${r.to} ${accCycle}) as frt_avg,
        (select count(*) from wa_conversations w where w.affiliate_id = ${affiliateId} and w.assignee_id = u.id and w.status = 'OPEN' ${acc(r, "w.account_id")})::int as open_now
      from affiliate_users u where u.affiliate_id = ${affiliateId} and u.active
      order by messages desc, closed desc, u.name`)
  ).rows;

  const heat = (
    await db.execute<{ dow: number; hour: number; n: number }>(sql`
      select extract(dow from created_at at time zone ${tz})::int as dow, extract(hour from created_at at time zone ${tz})::int as hour, count(*)::int as n
      from wa_messages where affiliate_id = ${affiliateId} and direction = 'IN' and created_at between ${r.from} and ${r.to} ${acc(r)}
      group by 1, 2`)
  ).rows;

  const categories = (
    await db.execute<{ category: string; n: number }>(sql`
      select coalesce(close_category, 'Sem motivo') as category, count(*)::int as n from wa_cycles c
      where c.affiliate_id = ${affiliateId} and c.closed_at between ${r.from} and ${r.to} ${accCycle}
      group by 1 order by 2 desc`)
  ).rows;

  const funnel = (
    await db.execute<{ id: string; name: string; color: string; n: number }>(sql`
      select s.id, s.name, s.color, (select count(*) from wa_contacts c where c.stage_id = s.id)::int as n
      from wa_stages s where s.affiliate_id = ${affiliateId} order by s.position`)
  ).rows;

  // pesquisa de satisfação (pela data da resposta) e agente de IA
  const csatRows = (
    await db.execute<{ score: number; n: number }>(sql`
      select c.csat_score as score, count(*)::int as n from wa_cycles c
      where c.affiliate_id = ${affiliateId} and c.csat_score is not null and c.csat_at between ${r.from} and ${r.to} ${accCycle}
      group by 1 order by 1`)
  ).rows;
  const csatAgents = (
    await db.execute<{ id: string; avg: number; n: number }>(sql`
      select c.closed_by_id as id, avg(c.csat_score)::float as avg, count(*)::int as n from wa_cycles c
      where c.affiliate_id = ${affiliateId} and c.csat_score is not null and c.closed_by_id is not null and c.csat_at between ${r.from} and ${r.to} ${accCycle}
      group by 1`)
  ).rows;
  const csatComments = (
    await db.execute<{ score: number; comment: string; at: Date; conversation_id: string; name: string | null }>(sql`
      select c.csat_score as score, c.csat_comment as comment, c.csat_at as at, c.conversation_id, coalesce(k.name, k.profile_name) as name
      from wa_cycles c join wa_conversations w on w.id = c.conversation_id join wa_contacts k on k.id = w.contact_id
      where c.affiliate_id = ${affiliateId} and c.csat_comment is not null and c.csat_at between ${r.from} and ${r.to} ${accCycle}
      order by c.csat_at desc limit 8`)
  ).rows;
  const [aiRow] = (
    await db.execute<{ handled: number; handoff: number; replies: number }>(sql`
      select
        count(*) filter (where c.ai_handled)::int as handled,
        count(*) filter (where c.ai_handled and c.handoff_at is not null)::int as handoff,
        (select count(*) from wa_messages m where m.affiliate_id = ${affiliateId} and m.direction = 'OUT' and m.source = 'AI' and m.created_at between ${r.from} and ${r.to} ${acc(r, "m.account_id")})::int as replies
      from wa_cycles c where c.affiliate_id = ${affiliateId} and c.opened_at between ${r.from} and ${r.to} ${accCycle}`)
  ).rows;
  const csatTotal = csatRows.reduce((t, x) => t + Number(x.n), 0);
  const csatSum = csatRows.reduce((t, x) => t + Number(x.score) * Number(x.n), 0);
  const csatAgentMap = new Map(csatAgents.map((x) => [x.id, { avg: Number(x.avg), n: Number(x.n) }]));

  const num = (v: unknown) => (v == null ? null : Number(v));
  return {
    csat: {
      responses: csatTotal,
      average: csatTotal ? csatSum / csatTotal : null,
      /** Notas 4 e 5 sobre o total (o "CSAT" de mercado). */
      satisfied: csatTotal ? csatRows.filter((x) => Number(x.score) >= 4).reduce((t, x) => t + Number(x.n), 0) / csatTotal : null,
      distribution: [1, 2, 3, 4, 5].map((sc) => ({ score: sc, n: Number(csatRows.find((x) => Number(x.score) === sc)?.n ?? 0) })),
      comments: csatComments.map((c) => ({ score: Number(c.score), comment: c.comment, at: new Date(c.at).toISOString(), conversationId: c.conversation_id, name: c.name })),
    },
    ai: { handled: Number(aiRow?.handled ?? 0), handoff: Number(aiRow?.handoff ?? 0), replies: Number(aiRow?.replies ?? 0) },
    summary: {
      opened: Number(summary?.opened ?? 0),
      closed: Number(summary?.closed ?? 0),
      responded: Number(summary?.responded ?? 0),
      frtAvg: num(summary?.frt_avg),
      frtMedian: num(summary?.frt_median),
      frtWithin5: Number(summary?.frt_5min ?? 0),
      resolutionAvg: num(summary?.res_avg),
      resolutionMedian: num(summary?.res_median),
      inbound: Number(msgs?.inbound ?? 0),
      outbound: Number(msgs?.outbound ?? 0),
      byAgent: Number(msgs?.agent ?? 0),
      automated: Number(msgs?.automated ?? 0),
      broadcast: Number(msgs?.broadcast ?? 0),
      failed: Number(msgs?.failed ?? 0),
      newContacts: Number(msgs?.new_contacts ?? 0),
      openNow: Number(msgs?.open_now ?? 0),
      waitingNow: Number(msgs?.waiting_now ?? 0),
    },
    daily: daily.map((d) => ({ day: d.day, inbound: Number(d.inbound), outbound: Number(d.outbound), opened: Number(d.opened), closed: Number(d.closed) })),
    agents: agents.map((a) => ({ id: a.id, name: a.name, assigned: Number(a.assigned), closed: Number(a.closed), messages: Number(a.messages), frtAvg: num(a.frt_avg), openNow: Number(a.open_now), csatAvg: csatAgentMap.get(a.id)?.avg ?? null, csatN: csatAgentMap.get(a.id)?.n ?? 0 })),
    heat: heat.map((h) => ({ dow: Number(h.dow), hour: Number(h.hour), n: Number(h.n) })),
    categories: categories.map((c) => ({ category: c.category, n: Number(c.n) })),
    funnel: funnel.map((f) => ({ id: f.id, name: f.name, color: f.color, n: Number(f.n) })),
  };
}

export type WhatsappReport = Awaited<ReturnType<typeof whatsappReport>>;

/** Visão da equipe Subrinho: só saúde da conexão e volumes por agência (sem abrir conversas). */
export async function platformOverview() {
  const r = await db.execute<{
    affiliate_id: string;
    affiliate_name: string;
    account_id: string;
    display_phone: string | null;
    verified_name: string | null;
    status: string;
    status_detail: string | null;
    quality_rating: string | null;
    messaging_limit: string | null;
    last_webhook_at: Date | null;
    inbound_7d: number;
    outbound_7d: number;
    failed_7d: number;
    open_now: number;
    contacts: number;
  }>(sql`
    select a.id as affiliate_id, a.name as affiliate_name, w.id as account_id, w.display_phone, w.verified_name, w.status, w.status_detail,
      w.quality_rating, w.messaging_limit, w.last_webhook_at,
      (select count(*) from wa_messages m where m.account_id = w.id and m.direction = 'IN' and m.created_at > now() - interval '7 days')::int as inbound_7d,
      (select count(*) from wa_messages m where m.account_id = w.id and m.direction = 'OUT' and m.created_at > now() - interval '7 days')::int as outbound_7d,
      (select count(*) from wa_messages m where m.account_id = w.id and m.direction = 'OUT' and m.status = 'FAILED' and m.created_at > now() - interval '7 days')::int as failed_7d,
      (select count(*) from wa_conversations c where c.account_id = w.id and c.status = 'OPEN')::int as open_now,
      (select count(*) from wa_contacts k where k.affiliate_id = a.id)::int as contacts
    from wa_accounts w join affiliates a on a.id = w.affiliate_id
    order by a.name`);
  return r.rows.map((x) => ({ ...x, inbound_7d: Number(x.inbound_7d), outbound_7d: Number(x.outbound_7d), failed_7d: Number(x.failed_7d), open_now: Number(x.open_now), contacts: Number(x.contacts) }));
}
