/**
 * Quem pode o quê no WhatsApp da agência.
 *  - ADMIN (gerente): tudo, inclusive conexão, modelos, automações, disparos e relatórios.
 *  - AGENT (atendente): caixa de entrada, contatos e respostas rápidas. Se o número estiver com
 *    "agentes veem só as suas", enxerga as próprias, as da equipe e as sem dono.
 */
import { and, eq, sql, type SQL } from "drizzle-orm";
import { db } from "@/server/db";
import { currentAffiliateUser } from "@/server/auth/session";
import { waAccounts, waConversations, waTeamMembers, waUserState } from "@/server/db/whatsapp-schema";
import { WaError } from "./store";

export type WaCtx = {
  userId: string;
  userName: string;
  affiliateId: string;
  affiliateName: string;
  isAdmin: boolean;
  teamIds: string[];
  /** Números em que o atendente só vê as suas (vazio = vê tudo em todos). */
  restrictedAccounts: string[];
};

export class WaAuthError extends WaError {
  constructor(message = "Faça login no Painel do Afiliado") {
    super(message, "AUTH");
  }
}

export async function waContext(opts: { admin?: boolean } = {}): Promise<WaCtx> {
  const s = await currentAffiliateUser();
  if (!s) throw new WaAuthError();
  const isAdmin = s.user.role === "ADMIN";
  if (opts.admin && !isAdmin) throw new WaError("Apenas administradores da agência podem fazer isso", "FORBIDDEN");
  const teams = await db.select({ id: waTeamMembers.teamId }).from(waTeamMembers).where(eq(waTeamMembers.userId, s.user.id));
  const restricted = isAdmin
    ? []
    : (await db.select({ id: waAccounts.id }).from(waAccounts).where(and(eq(waAccounts.affiliateId, s.affiliate.id), eq(waAccounts.agentVisibility, "MINE")))).map((a) => a.id);
  return { userId: s.user.id, userName: s.user.name, affiliateId: s.affiliate.id, affiliateName: s.affiliate.name, isAdmin, teamIds: teams.map((t) => t.id), restrictedAccounts: restricted };
}

/** Filtro SQL das conversas que o usuário pode ver. */
export function visibleConversations(ctx: WaCtx): SQL {
  const base = eq(waConversations.affiliateId, ctx.affiliateId);
  if (ctx.isAdmin || !ctx.restrictedAccounts.length) return base;
  const teams = ctx.teamIds.length ? sql`or ${waConversations.teamId} in (${sql.join(ctx.teamIds.map((t) => sql`${t}::uuid`), sql`, `)})` : sql``;
  return and(
    base,
    sql`(${waConversations.accountId} not in (${sql.join(ctx.restrictedAccounts.map((a) => sql`${a}::uuid`), sql`, `)}) or ${waConversations.assigneeId} = ${ctx.userId} or ${waConversations.assigneeId} is null ${teams})`,
  )!;
}

export async function assertConversation(ctx: WaCtx, conversationId: string) {
  if (!/^[0-9a-f-]{36}$/i.test(conversationId)) throw new WaError("Conversa não encontrada", "NOT_FOUND");
  const [c] = await db.select().from(waConversations).where(and(eq(waConversations.id, conversationId), visibleConversations(ctx)));
  if (!c) throw new WaError("Conversa não encontrada", "NOT_FOUND");
  return c;
}

/** Marca o atendente como online (rodízio de conversas só entre quem está com a caixa aberta). */
export async function touchPresence(ctx: WaCtx, away?: boolean) {
  await db
    .insert(waUserState)
    .values({ userId: ctx.userId, affiliateId: ctx.affiliateId, lastSeenAt: new Date(), ...(away !== undefined ? { away } : {}) })
    .onConflictDoUpdate({ target: waUserState.userId, set: { lastSeenAt: new Date(), ...(away !== undefined ? { away } : {}) } });
}

/** Resposta JSON padronizada para as rotas da caixa de entrada. */
export function jsonError(e: unknown): Response {
  if (e instanceof WaError) {
    const status = e.code === "AUTH" ? 401 : e.code === "FORBIDDEN" ? 403 : e.code === "NOT_FOUND" ? 404 : 422;
    return Response.json({ error: e.message, code: e.code }, { status });
  }
  console.error("[whatsapp]", e);
  return Response.json({ error: "Algo deu errado. Tente de novo." }, { status: 500 });
}
