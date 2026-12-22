/** Quem recebe push de cada acontecimento (mensagem nova, ligação, menção). */
import { and, eq, gt, isNull, or, sql } from "drizzle-orm";
import { db } from "@/server/db";
import { affiliateUsers } from "@/server/db/schema";
import { waAccounts, waContacts, waConversations, waPushSubs, waTeamMembers, waUserState, type WaConversation } from "@/server/db/whatsapp-schema";
import { aiShouldHandle } from "./ai";
import { plainPreview } from "./rules";
import { pushToUsers, vapidKeys, type PushPayload } from "./webpush";

/** Pessoas com push ligado que devem saber da conversa: o responsável, ou (sem responsável) a equipe, ou todo mundo. */
async function audience(conv: Pick<WaConversation, "affiliateId" | "assigneeId" | "teamId">, includeAway = false): Promise<string[]> {
  if (conv.assigneeId) return [conv.assigneeId];
  const rows = await db
    .selectDistinct({ id: affiliateUsers.id, role: affiliateUsers.role, away: waUserState.away })
    .from(affiliateUsers)
    .innerJoin(waPushSubs, eq(waPushSubs.userId, affiliateUsers.id))
    .leftJoin(waUserState, eq(waUserState.userId, affiliateUsers.id))
    .where(and(eq(affiliateUsers.affiliateId, conv.affiliateId), eq(affiliateUsers.active, true)));
  let ids = rows.filter((r) => includeAway || !r.away).map((r) => r.id);
  if (conv.teamId) {
    const team = new Set((await db.select({ id: waTeamMembers.userId }).from(waTeamMembers).where(eq(waTeamMembers.teamId, conv.teamId))).map((r) => r.id));
    ids = rows.filter((r) => (includeAway || !r.away) && (team.has(r.id) || r.role === "ADMIN")).map((r) => r.id);
  }
  return ids;
}

/** Conversas com mensagem não lida que a pessoa enxerga (número no ícone do app). */
async function badgeFor(affiliateId: string, userId: string): Promise<number> {
  const [r] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(waConversations)
    .where(and(eq(waConversations.affiliateId, affiliateId), eq(waConversations.status, "OPEN"), gt(waConversations.unreadCount, 0), or(eq(waConversations.assigneeId, userId), isNull(waConversations.assigneeId))));
  return Number(r?.n ?? 0);
}

async function send(affiliateId: string, users: string[], payload: Omit<PushPayload, "badge">) {
  if (!vapidKeys() || !users.length) return;
  // número no ícone é por pessoa
  await Promise.all(users.map(async (u) => pushToUsers([u], { ...payload, badge: await badgeFor(affiliateId, u) })));
}

async function contactName(contactId: string) {
  const [c] = await db.select({ name: waContacts.name, profileName: waContacts.profileName, waId: waContacts.waId }).from(waContacts).where(eq(waContacts.id, contactId));
  return c?.name || c?.profileName || (c ? `+${c.waId}` : "Cliente");
}

export async function pushInbound(conversationId: string, type: string, body: string | null) {
  if (!vapidKeys()) return;
  const [row] = await db.select({ conv: waConversations, account: waAccounts }).from(waConversations).innerJoin(waAccounts, eq(waAccounts.id, waConversations.accountId)).where(eq(waConversations.id, conversationId));
  const conv = row?.conv;
  // a IA está atendendo de fato (não basta a marca: fora do modo dela, a equipe precisa saber)
  if (!conv || conv.status !== "OPEN" || aiShouldHandle(row.account, conv)) return;
  const users = await audience(conv);
  // mesma etiqueta da notificação da página: o aparelho mostra uma só
  await send(conv.affiliateId, users, { title: await contactName(conv.contactId), body: plainPreview(type, body), url: `/afiliado/whatsapp?c=${conv.id}`, tag: `wa-${conv.id}`, kind: "message", renotify: true });
}

/** Lead novo de formulário da Meta: avisa quem atende a conversa (ou a equipe). */
export async function pushLead(conversationId: string, formName: string | null) {
  if (!vapidKeys()) return;
  const [conv] = await db.select().from(waConversations).where(eq(waConversations.id, conversationId));
  if (!conv || conv.status !== "OPEN") return;
  await send(conv.affiliateId, await audience(conv), { title: `Novo lead: ${await contactName(conv.contactId)}`, body: formName ? `Preencheu o formulário ${formName}` : "Preencheu um formulário", url: `/afiliado/whatsapp?c=${conv.id}`, tag: `wa-${conv.id}`, kind: "message", renotify: true });
}

export async function pushCall(conversationId: string) {
  if (!vapidKeys()) return;
  const [conv] = await db.select().from(waConversations).where(eq(waConversations.id, conversationId));
  if (!conv) return;
  const users = await audience({ ...conv, assigneeId: null }, false);
  await send(conv.affiliateId, users, { title: await contactName(conv.contactId), body: "Ligando pelo WhatsApp. Toque para atender.", url: `/afiliado/whatsapp?c=${conv.id}`, tag: `call${conv.id.replace(/-/g, "")}`, kind: "call", renotify: true });
}

export async function pushMention(conversationId: string, userIds: string[], by: string | null, text: string) {
  if (!vapidKeys() || !userIds.length) return;
  const [conv] = await db.select().from(waConversations).where(eq(waConversations.id, conversationId));
  if (!conv) return;
  await send(conv.affiliateId, userIds, { title: `${by ?? "Alguém"} mencionou você`, body: text.slice(0, 160), url: `/afiliado/whatsapp?c=${conv.id}`, tag: `m${conv.id.replace(/-/g, "")}`, kind: "mention" });
}
