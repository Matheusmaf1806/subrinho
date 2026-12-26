/** Leituras da caixa de entrada (lista, conversa, busca, contadores e dados iniciais). */
import { aiAvailable } from "./ai";
import { and, asc, desc, eq, ilike, inArray, isNull, lt, ne, or, sql, type SQL } from "drizzle-orm";
import { db } from "@/server/db";
import { affiliateUsers } from "@/server/db/schema";
import {
  waAccounts,
  waAutomationRuns,
  waAutomations,
  waContacts,
  waContactTags,
  waConversations,
  waCycles,
  waFields,
  waMentions,
  waMessages,
  waSnippets,
  waStages,
  waTags,
  waTeamMembers,
  waTeams,
  waTemplates,
  waUserState,
  type WaMessage,
} from "@/server/db/whatsapp-schema";
import { CLOSE_CATEGORIES, type Bootstrap, type ConversationDetail, type ConversationRow, type Counts, type MessageRow } from "@/lib/whatsapp-types";
import { visibleConversations, type WaCtx } from "./access";
import { ensureDefaults } from "./crm";
import { brVariants, formatPhone, withoutAlbumMarkers } from "./rules";
import { feedHead } from "./store";
import { igHandle, isInstagramId } from "./instagram-rules";

/** Telefone formatado ou, no Instagram, o @ do perfil. */
const contactPhone = (k: { waId: string; igUsername?: string | null }) => (isInstagramId(k.waId) ? igHandle(k.igUsername) : formatPhone(k.waId));

const iso = (d: Date | null | undefined) => (d ? d.toISOString() : null);

export type ListFilter = {
  view?: string; // mine | unassigned | all | team:<id> | mentions
  status?: string; // OPEN | SNOOZED | CLOSED | ALL
  q?: string;
  accountId?: string;
  tagId?: string;
  stageId?: string;
  unreplied?: boolean;
  sort?: "newest" | "oldest" | "waiting";
  offset?: number;
  limit?: number;
  ids?: string[];
};

function listWhere(ctx: WaCtx, f: ListFilter): SQL {
  const conds: SQL[] = [visibleConversations(ctx)];
  if (f.ids?.length) {
    conds.push(inArray(waConversations.id, f.ids));
    return and(...conds)!;
  }
  const v = f.view ?? "all";
  if (v === "mine") conds.push(eq(waConversations.assigneeId, ctx.userId));
  else if (v === "unassigned") conds.push(isNull(waConversations.assigneeId));
  else if (v.startsWith("team:")) conds.push(eq(waConversations.teamId, v.slice(5)));
  else if (v === "mentions")
    conds.push(sql`${waConversations.id} in (select conversation_id from wa_mentions where user_id = ${ctx.userId} and read_at is null)`);
  const st = f.status ?? "OPEN";
  if (st !== "ALL" && v !== "mentions") conds.push(eq(waConversations.status, st));
  // conversas que nunca tiveram mensagem (só cadastro) não poluem a lista
  conds.push(sql`(${waConversations.lastMessageAt} is not null or ${waConversations.status} <> 'CLOSED')`);
  if (f.unreplied) conds.push(eq(waConversations.awaitingReply, true));
  if (f.accountId) conds.push(eq(waConversations.accountId, f.accountId));
  if (f.tagId) conds.push(sql`exists (select 1 from wa_contact_tags t where t.contact_id = ${waConversations.contactId} and t.tag_id = ${f.tagId}::uuid)`);
  if (f.stageId) conds.push(eq(waContacts.stageId, f.stageId));
  const q = f.q?.trim();
  if (q) {
    const digits = q.replace(/\D/g, "");
    const like = `%${q.replace(/[%_\\]/g, "\\$&")}%`;
    conds.push(or(ilike(waContacts.name, like), ilike(waContacts.profileName, like), ...(digits.length >= 4 ? [ilike(waContacts.waId, `%${digits}%`)] : []))!);
  }
  return and(...conds)!;
}

/** Ids de todas as conversas que batem com o filtro (para ações em massa), até `max`, e o total. */
export async function listConversationIds(ctx: WaCtx, f: ListFilter, max = 1000): Promise<{ ids: string[]; total: number }> {
  const where = listWhere(ctx, { ...f, ids: undefined });
  const rows = await db
    .select({ id: waConversations.id })
    .from(waConversations)
    .innerJoin(waContacts, eq(waContacts.id, waConversations.contactId))
    .where(where)
    .orderBy(desc(sql`coalesce(${waConversations.lastMessageAt}, ${waConversations.createdAt})`), desc(waConversations.id))
    .limit(max);
  const [{ n }] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(waConversations)
    .innerJoin(waContacts, eq(waContacts.id, waConversations.contactId))
    .where(where);
  return { ids: rows.map((r) => r.id), total: Number(n) };
}

export async function listConversations(ctx: WaCtx, f: ListFilter): Promise<{ rows: ConversationRow[]; hasMore: boolean }> {
  const limit = Math.min(f.limit ?? 40, 100);
  const order =
    f.sort === "oldest"
      ? [asc(sql`coalesce(${waConversations.lastMessageAt}, ${waConversations.createdAt})`)]
      : f.sort === "waiting"
        ? [desc(waConversations.awaitingReply), asc(waConversations.lastInboundAt)]
        : [desc(sql`coalesce(${waConversations.lastMessageAt}, ${waConversations.createdAt})`)];
  const rows = await db
    .select({ c: waConversations, k: waContacts })
    .from(waConversations)
    .innerJoin(waContacts, eq(waContacts.id, waConversations.contactId))
    .where(listWhere(ctx, f))
    .orderBy(...order, desc(waConversations.id))
    .limit(limit + 1)
    .offset(f.offset ?? 0);
  const page = rows.slice(0, limit);
  return { rows: await toRows(page), hasMore: rows.length > limit };
}

async function toRows(page: { c: typeof waConversations.$inferSelect; k: typeof waContacts.$inferSelect }[]): Promise<ConversationRow[]> {
  if (!page.length) return [];
  const contactIds = page.map((r) => r.k.id);
  const tags = await db.select().from(waContactTags).where(inArray(waContactTags.contactId, contactIds));
  const convIds = page.map((r) => r.c.id);
  const lastOut = await db.execute<{ conversation_id: string; status: string }>(sql`
    select distinct on (conversation_id) conversation_id, status from wa_messages
    where conversation_id in (${sql.join(convIds.map((i) => sql`${i}::uuid`), sql`, `)}) and direction in ('IN','OUT')
    order by conversation_id, created_at desc`);
  const st = new Map(lastOut.rows.map((r) => [r.conversation_id, r.status]));
  return page.map(({ c, k }) => ({
    id: c.id,
    status: c.status as ConversationRow["status"],
    accountId: c.accountId,
    contact: { id: k.id, name: k.name || k.profileName || contactPhone(k), waId: k.waId, phone: contactPhone(k), optedOut: k.optedOut, blocked: k.blocked, stageId: k.stageId },
    assigneeId: c.assigneeId,
    teamId: c.teamId,
    lastMessageAt: iso(c.lastMessageAt),
    lastInboundAt: iso(c.lastInboundAt),
    lastMessagePreview: c.lastMessagePreview,
    lastMessageDirection: c.lastMessageDirection,
    lastMessageStatus: c.lastMessageDirection === "OUT" ? (st.get(c.id) ?? null) : null,
    unreadCount: c.unreadCount,
    awaitingReply: c.awaitingReply,
    snoozedUntil: iso(c.snoozedUntil),
    tagIds: tags.filter((t) => t.contactId === k.id).map((t) => t.tagId),
  }));
}

export async function counts(ctx: WaCtx): Promise<Counts> {
  const vis = visibleConversations(ctx);
  const r = await db
    .select({
      mine: sql<number>`count(*) filter (where ${waConversations.assigneeId} = ${ctx.userId} and ${waConversations.status} = 'OPEN')::int`,
      unassigned: sql<number>`count(*) filter (where ${waConversations.assigneeId} is null and ${waConversations.status} = 'OPEN')::int`,
      all: sql<number>`count(*) filter (where ${waConversations.status} = 'OPEN')::int`,
      snoozed: sql<number>`count(*) filter (where ${waConversations.status} = 'SNOOZED')::int`,
      unreplied: sql<number>`count(*) filter (where ${waConversations.status} = 'OPEN' and ${waConversations.awaitingReply})::int`,
    })
    .from(waConversations)
    .where(vis);
  const teams = await db
    .select({ teamId: waConversations.teamId, n: sql<number>`count(*)::int` })
    .from(waConversations)
    .where(and(vis, eq(waConversations.status, "OPEN"), sql`${waConversations.teamId} is not null`))
    .groupBy(waConversations.teamId);
  const [m] = await db
    .select({ n: sql<number>`count(distinct ${waMentions.conversationId})::int` })
    .from(waMentions)
    .where(and(eq(waMentions.userId, ctx.userId), isNull(waMentions.readAt)));
  return { ...r[0], mentions: m?.n ?? 0, teams: Object.fromEntries(teams.map((t) => [t.teamId!, t.n])) };
}

export function toMessageRow(m: WaMessage, replies: Map<string, WaMessage>): MessageRow {
  const r = m.replyToWaId ? replies.get(m.replyToWaId) : null;
  return {
    id: m.id,
    direction: m.direction as MessageRow["direction"],
    type: m.type,
    status: m.status,
    body: m.body,
    media: m.media ? { fileId: m.media.fileId, mime: m.media.mime, size: m.media.size, filename: m.media.filename, voice: m.media.voice, animated: m.media.animated, state: m.media.state, error: m.media.error } : null,
    payload: m.payload,
    replyTo: r ? { id: r.id, direction: r.direction, type: r.type, body: r.body, authorName: r.authorName } : m.replyToWaId ? { id: "", direction: "IN", type: "text", body: null, authorName: null } : null,
    reactions: (m.reactions ?? []).map((x) => ({ by: x.by, emoji: x.emoji, userId: x.userId ?? null })),
    authorId: m.authorId,
    authorName: m.authorName,
    source: m.source,
    createdAt: m.createdAt.toISOString(),
    at: (m.waTimestamp && m.direction === "IN" ? m.waTimestamp : m.createdAt).toISOString(),
    sentAt: iso(m.sentAt),
    deliveredAt: iso(m.deliveredAt),
    readAt: iso(m.readAt),
    failedAt: iso(m.failedAt),
    errorTitle: m.errorTitle,
    errorCode: m.errorCode,
    mentions: m.mentions ?? [],
  };
}

export async function messagesOf(conversationId: string, opts: { before?: string | null; after?: string | null; limit?: number } = {}): Promise<{ rows: MessageRow[]; hasMore: boolean }> {
  const limit = Math.min(opts.limit ?? 60, 200);
  const conds: SQL[] = [eq(waMessages.conversationId, conversationId)];
  if (opts.before) conds.push(lt(waMessages.createdAt, new Date(opts.before)));
  const list = await db
    .select()
    .from(waMessages)
    .where(and(...conds))
    .orderBy(desc(waMessages.createdAt), desc(waMessages.id))
    .limit(limit + 1);
  const page = list.slice(0, limit).reverse();
  const replyIds = [...new Set(page.map((m) => m.replyToWaId).filter((x): x is string => !!x))];
  const replies = replyIds.length ? await db.select().from(waMessages).where(inArray(waMessages.waMessageId, replyIds)) : [];
  const map = new Map(replies.map((r) => [r.waMessageId!, r]));
  return { rows: withoutAlbumMarkers(page.map((m) => toMessageRow(m, map))), hasMore: list.length > limit };
}

export async function conversationDetail(ctx: WaCtx, conversationId: string): Promise<ConversationDetail | null> {
  const [row] = await db
    .select({ c: waConversations, k: waContacts })
    .from(waConversations)
    .innerJoin(waContacts, eq(waContacts.id, waConversations.contactId))
    .where(and(eq(waConversations.id, conversationId), visibleConversations(ctx)));
  if (!row) return null;
  const [conv] = await toRows([row]);
  const cycle = row.c.cycleId ? (await db.select().from(waCycles).where(eq(waCycles.id, row.c.cycleId)))[0] : null;
  const [acc] = await db.select().from(waAccounts).where(eq(waAccounts.id, row.c.accountId));
  const msgs = await messagesOf(conversationId);
  const others = await db
    .select({ id: waConversations.id, accountId: waConversations.accountId, status: waConversations.status, lastMessageAt: waConversations.lastMessageAt })
    .from(waConversations)
    .where(and(eq(waConversations.contactId, row.k.id), ne(waConversations.id, conversationId)));
  const runs = await db
    .select({ id: waAutomationRuns.id, automationName: waAutomations.name, status: waAutomationRuns.status, nextRunAt: waAutomationRuns.nextRunAt })
    .from(waAutomationRuns)
    .innerJoin(waAutomations, eq(waAutomations.id, waAutomationRuns.automationId))
    .where(and(eq(waAutomationRuns.contactId, row.k.id), inArray(waAutomationRuns.status, ["RUNNING", "WAITING"])));
  const variants = brVariants(row.k.waId);
  const orders = await db.execute<{ id: string; number: number; status: string; total: string; created_at: Date }>(sql`
    select o.id, o.number, o.status, o.total_pix as total, o.created_at from orders o
    where o.affiliate_id = ${ctx.affiliateId} and (
      ('55' || regexp_replace(coalesce(o.customer_data->>'phone',''), '\\D', '', 'g')) in (${sql.join(variants.map((v) => sql`${v}`), sql`, `)})
      or regexp_replace(coalesce(o.customer_data->>'phone',''), '\\D', '', 'g') in (${sql.join(variants.map((v) => sql`${v}`), sql`, `)})
      ${row.k.email ? sql`or lower(o.customer_data->>'email') = ${row.k.email.toLowerCase()}` : sql``}
    ) order by o.created_at desc limit 5`);
  return {
    conversation: {
      ...conv,
      cycleOpenedAt: iso(cycle?.openedAt),
      firstResponseAt: iso(cycle?.firstResponseAt),
      ai: acc && aiAvailable(acc) ? { name: acc.aiName, active: row.c.aiActive, replies: row.c.aiReplies, max: acc.aiMaxReplies } : null,
      csat: cycle?.csatScore != null ? { score: cycle.csatScore, comment: cycle.csatComment } : null,
      calling: acc?.callingEnabled
        ? {
            permissionUntil: iso(row.k.callPermissionUntil && row.k.callPermissionUntil > new Date() ? row.k.callPermissionUntil : null),
            askedAt: iso(row.k.callPermissionAskedAt),
          }
        : null,
    },
    contact: {
      id: row.k.id,
      name: row.k.name,
      profileName: row.k.profileName,
      waId: row.k.waId,
      phone: contactPhone(row.k),
      email: row.k.email,
      stageId: row.k.stageId,
      custom: row.k.custom,
      tagIds: conv.tagIds,
      optedOut: row.k.optedOut,
      blocked: row.k.blocked,
      createdAt: row.k.createdAt.toISOString(),
      origin: row.k.originKind ? { kind: row.k.originKind as "LINK" | "AD" | "FORM" | "COMMENT", name: row.k.originName ?? "" } : row.k.source === "MANUAL" ? { kind: "TEAM" as const, name: "Cadastrado pela equipe" } : null,
      otherConversations: others.map((o) => ({ ...o, lastMessageAt: iso(o.lastMessageAt) })),
      runs: runs.map((r) => ({ ...r, nextRunAt: r.nextRunAt.toISOString() })),
      orders: orders.rows.map((o) => ({ id: o.id, number: Number(o.number), status: o.status, total: String(o.total), createdAt: new Date(o.created_at).toISOString() })),
    },
    messages: msgs.rows,
    hasMore: msgs.hasMore,
  };
}

export async function bootstrap(ctx: WaCtx): Promise<Bootstrap> {
  await ensureDefaults(ctx.affiliateId);
  const a = ctx.affiliateId;
  const [users, states, teams, members, tags, stages, fields, snippets, templates, accounts, automations, head] = await Promise.all([
    db.select({ id: affiliateUsers.id, name: affiliateUsers.name, role: affiliateUsers.role }).from(affiliateUsers).where(and(eq(affiliateUsers.affiliateId, a), eq(affiliateUsers.active, true))).orderBy(affiliateUsers.name),
    db.select().from(waUserState).where(eq(waUserState.affiliateId, a)),
    db.select().from(waTeams).where(eq(waTeams.affiliateId, a)).orderBy(waTeams.name),
    db.select({ teamId: waTeamMembers.teamId, userId: waTeamMembers.userId }).from(waTeamMembers).innerJoin(waTeams, eq(waTeams.id, waTeamMembers.teamId)).where(eq(waTeams.affiliateId, a)),
    db.select().from(waTags).where(eq(waTags.affiliateId, a)).orderBy(waTags.name),
    db.select().from(waStages).where(eq(waStages.affiliateId, a)).orderBy(waStages.position),
    db.select().from(waFields).where(eq(waFields.affiliateId, a)).orderBy(waFields.position),
    db.select().from(waSnippets).where(eq(waSnippets.affiliateId, a)).orderBy(waSnippets.shortcut),
    db.select().from(waTemplates).where(eq(waTemplates.affiliateId, a)).orderBy(waTemplates.name),
    db.select().from(waAccounts).where(eq(waAccounts.affiliateId, a)).orderBy(waAccounts.createdAt),
    db.select({ id: waAutomations.id, name: waAutomations.name, trigger: waAutomations.trigger }).from(waAutomations).where(eq(waAutomations.affiliateId, a)),
    feedHead(a),
  ]);
  const online = new Map(states.map((s) => [s.userId, !s.away && Date.now() - s.lastSeenAt.getTime() < 10 * 60_000]));
  const me = states.find((s) => s.userId === ctx.userId);
  return {
    me: { id: ctx.userId, name: ctx.userName, isAdmin: ctx.isAdmin, away: !!me?.away, teamIds: ctx.teamIds },
    agency: { id: a, name: ctx.affiliateName },
    users: users.map((u) => ({ ...u, online: online.get(u.id) ?? false })),
    teams: teams.map((t) => ({ id: t.id, name: t.name, memberIds: members.filter((m) => m.teamId === t.id).map((m) => m.userId) })),
    tags: tags.map((t) => ({ id: t.id, name: t.name, color: t.color })),
    stages: stages.map((s) => ({ id: s.id, name: s.name, color: s.color, isLost: s.isLost })),
    fields: fields.map((f) => ({ key: f.key, label: f.label, type: f.type, options: f.options })),
    snippets: snippets.map((s) => ({ id: s.id, shortcut: s.shortcut, title: s.title, body: s.body, fileId: s.fileId })),
    templates: templates.map((t) => ({ id: t.id, accountId: t.accountId, name: t.name, language: t.language, category: t.category, status: t.status, components: t.components })),
    accounts: accounts.map((x) => ({ id: x.id, label: x.label, displayPhone: x.displayPhone, verifiedName: x.verifiedName, status: x.status, qualityRating: x.qualityRating, channel: x.channel === "INSTAGRAM" ? ("INSTAGRAM" as const) : ("WHATSAPP" as const) })),
    automations: automations.filter((x) => x.trigger.type === "MANUAL").map((x) => ({ id: x.id, name: x.name })),
    closeCategories: CLOSE_CATEGORIES,
    head,
  };
}

/** Busca global (Ctrl/⌘ K): contatos e mensagens. */
export async function search(ctx: WaCtx, q: string) {
  const term = q.trim();
  if (term.length < 2) return { contacts: [], messages: [] };
  const like = `%${term.replace(/[%_\\]/g, "\\$&")}%`;
  const digits = term.replace(/\D/g, "");
  const contacts = await db
    .select({ conv: waConversations.id, name: waContacts.name, profileName: waContacts.profileName, waId: waContacts.waId, status: waConversations.status })
    .from(waConversations)
    .innerJoin(waContacts, eq(waContacts.id, waConversations.contactId))
    .where(and(visibleConversations(ctx), or(ilike(waContacts.name, like), ilike(waContacts.profileName, like), ilike(waContacts.email, like), ...(digits.length >= 4 ? [ilike(waContacts.waId, `%${digits}%`)] : []))))
    .orderBy(desc(waConversations.lastMessageAt))
    .limit(8);
  const messages = await db
    .select({ id: waMessages.id, conv: waMessages.conversationId, body: waMessages.body, direction: waMessages.direction, createdAt: waMessages.createdAt, name: waContacts.name, profileName: waContacts.profileName, waId: waContacts.waId })
    .from(waMessages)
    .innerJoin(waConversations, eq(waConversations.id, waMessages.conversationId))
    .innerJoin(waContacts, eq(waContacts.id, waMessages.contactId))
    .where(and(visibleConversations(ctx), ilike(waMessages.body, like), inArray(waMessages.direction, ["IN", "OUT", "NOTE"])))
    .orderBy(desc(waMessages.createdAt))
    .limit(12);
  return {
    contacts: contacts.map((c) => ({ conversationId: c.conv, name: c.name || c.profileName || formatPhone(c.waId), phone: formatPhone(c.waId), status: c.status })),
    messages: messages.map((m) => ({ id: m.id, conversationId: m.conv, body: m.body ?? "", direction: m.direction, createdAt: m.createdAt.toISOString(), name: m.name || m.profileName || formatPhone(m.waId) })),
  };
}

export async function markMentionsRead(ctx: WaCtx, conversationId: string) {
  await db.update(waMentions).set({ readAt: new Date() }).where(and(eq(waMentions.userId, ctx.userId), eq(waMentions.conversationId, conversationId), isNull(waMentions.readAt)));
}
