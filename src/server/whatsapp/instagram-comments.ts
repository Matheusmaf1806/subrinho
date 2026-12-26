/**
 * Comentou no post, recebeu no Direct. O aviso de comentário (objeto "instagram", campo "comments") fica
 * registrado em wa_ig_comments antes de responder à Meta; depois, fora da resposta, cada comentário procura a
 * automação "Comentou no Instagram" da conta e recebe a resposta privada (uma por comentário, até 7 dias),
 * a resposta pública sorteada e as etapas da automação (etiqueta, funil, atendente).
 *
 * Se o servidor cair no meio, o agendador retoma os comentários pendentes. Mandar de novo não duplica: a Meta
 * só aceita uma resposta privada por comentário.
 */
import { and, asc, eq, inArray, lt, ne, sql } from "drizzle-orm";
import { db } from "@/server/db";
import { affiliates } from "@/server/db/schema";
import { waAccounts, waAutomations, waContacts, waConversations, waIgComments, waMessages, type WaAccount, type WaAutomation, type WaCommentTrigger, type WaIgComment } from "@/server/db/whatsapp-schema";
import { startAutomation } from "./automations";
import { stampOrigin } from "./entry-links";
import { GraphError } from "./graph";
import type { IgMedia } from "./instagram-client";
import { defaultStageId, ensureConversation, upsertContact } from "./inbox";
import { commentMatches, IG_PRIVATE_REPLY_DAYS, igKey, pickReply, type IgComment } from "./instagram-rules";
import { previewOf, renderVars } from "./rules";
import { igClientFor, publish } from "./store";

const ACTOR = "Comentário no Instagram";

/** Grava os comentários do aviso (rápido, antes do 200). Devolve os ids novos para tratar logo depois. */
export async function recordComments(acc: WaAccount, list: IgComment[]): Promise<string[]> {
  const ids: string[] = [];
  for (const c of list) {
    const [row] = await db
      .insert(waIgComments)
      .values({ affiliateId: acc.affiliateId, accountId: acc.id, commentId: c.commentId, mediaId: c.mediaId, fromIgId: c.fromId, username: c.username, text: c.text.slice(0, 2000), createdAt: c.at })
      .onConflictDoNothing()
      .returning({ id: waIgComments.id });
    if (row) ids.push(row.id);
  }
  return ids;
}

/** Trata um comentário registrado. Só uma instância trata cada um (trava de 2 minutos em handled_at). */
export async function processComment(id: string): Promise<WaIgComment["status"] | null> {
  const claimed = await db.execute<{ id: string }>(sql`
    update wa_ig_comments set handled_at = now()
    where id = ${id} and status = 'PENDING' and (handled_at is null or handled_at < now() - interval '2 minutes')
    returning id`);
  if (!claimed.rows[0]) return null;
  const [c] = await db.select().from(waIgComments).where(eq(waIgComments.id, id));
  const [acc] = await db.select().from(waAccounts).where(eq(waAccounts.id, c.accountId));
  const done = async (status: "SENT" | "SKIPPED" | "FAILED", patch: Partial<WaIgComment> = {}) => {
    await db
      .update(waIgComments)
      .set({ status, handledAt: new Date(), ...patch })
      .where(eq(waIgComments.id, id));
    return status;
  };
  if (!acc || acc.status === "DISABLED") return done("SKIPPED", { detail: "O Direct desta conta está desligado" });
  if (Date.now() - c.createdAt.getTime() > IG_PRIVATE_REPLY_DAYS * 86400_000) return done("SKIPPED", { detail: "Passaram 7 dias do comentário: a Meta não deixa mais responder no Direct" });

  // retomada: a automação já reservada continua valendo enquanto estiver ligada
  const kept = c.automationId ? (await db.select().from(waAutomations).where(and(eq(waAutomations.id, c.automationId), eq(waAutomations.active, true))))[0] : undefined;
  const automation = kept ?? (await automationFor(acc, c));
  if (!automation) return done("SKIPPED", { detail: "Nenhuma automação ligada para este comentário" });
  const t = automation.trigger as WaCommentTrigger;
  // o Direct já saiu numa tentativa anterior (o servidor caiu antes de terminar): só falta registrar
  const resumed = !!c.dmMessageId;

  if (!resumed) {
    // uma vez por pessoa em cada post (ou em todos, com "uma vez por contato"). A trava por pessoa impede que dois
    // comentários seguidos, tratados ao mesmo tempo, mandem duas mensagens
    const taken = await db.transaction(async (tx) => {
      if (c.fromIgId) {
        await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`igc:${automation.id}:${c.fromIgId}`}))`);
        const [other] = await tx
          .select({ status: waIgComments.status })
          .from(waIgComments)
          .where(
            and(
              eq(waIgComments.automationId, automation.id),
              eq(waIgComments.accountId, acc.id),
              eq(waIgComments.fromIgId, c.fromIgId),
              ne(waIgComments.id, c.id),
              inArray(waIgComments.status, ["SENT", "PENDING"]),
              automation.oncePerContact ? sql`true` : c.mediaId ? eq(waIgComments.mediaId, c.mediaId) : sql`${waIgComments.mediaId} is null`,
            ),
          )
          .limit(1);
        if (other) return other.status;
      }
      await tx.update(waIgComments).set({ automationId: automation.id }).where(eq(waIgComments.id, id));
      return null;
    });
    if (taken)
      return done("SKIPPED", {
        automationId: automation.id,
        detail: taken === "PENDING" ? "Esta pessoa já está recebendo a mensagem por outro comentário" : automation.oncePerContact ? "Esta pessoa já recebeu a mensagem desta automação" : "Esta pessoa já recebeu a mensagem por este post",
      });
  }

  const [known] = c.fromIgId ? await db.select().from(waContacts).where(and(eq(waContacts.affiliateId, acc.affiliateId), eq(waContacts.waId, igKey(c.fromIgId)))) : [];
  if (known?.blocked || known?.optedOut) return done("SKIPPED", { automationId: automation.id, contactId: known.id, detail: known.blocked ? "Contato bloqueado" : "Contato pediu para não receber mensagens" });
  const [agency] = await db.select({ name: affiliates.name }).from(affiliates).where(eq(affiliates.id, acc.affiliateId));
  const vars = { name: known?.name ?? null, profileName: known?.profileName ?? c.username, waId: null, email: known?.email ?? null, custom: (known?.custom as Record<string, string>) ?? null, agencyName: agency?.name ?? "" };
  const dm = renderVars(t.dm, vars).trim();
  if (!dm) return done("FAILED", { automationId: automation.id, detail: "A automação está sem a mensagem do Direct" });

  const client = igClientFor(acc);
  let sent: { mid: string; igsid: string | null };
  if (resumed) sent = { mid: c.dmMessageId!, igsid: null };
  else {
    try {
      sent = await client.privateReply(c.commentId, dm);
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      // instabilidade: o agendador tenta de novo (a trava de handled_at vence em 2 minutos)
      if (e instanceof GraphError && e.retryable) {
        await db.update(waIgComments).set({ detail: msg.slice(0, 300) }).where(eq(waIgComments.id, id));
        return "PENDING";
      }
      return done("FAILED", { automationId: automation.id, detail: msg.slice(0, 300) });
    }
    // guardado na hora: se algo cair daqui para frente, a retomada não manda de novo
    await db.update(waIgComments).set({ dmMessageId: sent.mid, detail: null }).where(eq(waIgComments.id, id));
  }

  // resposta pública: falhar aqui não desfaz o Direct
  let replyId: string | null = c.replyId;
  let replyError: string | null = null;
  const reply = replyId ? null : pickReply(t.publicReplies ?? []);
  if (reply) {
    try {
      replyId = (await client.replyComment(c.commentId, renderVars(reply, vars).slice(0, 2000))) || null;
      if (replyId) await db.update(waIgComments).set({ replyId }).where(eq(waIgComments.id, id));
    } catch (e) {
      replyError = `Resposta pública: ${e instanceof Error ? e.message : String(e)}`.slice(0, 300);
    }
  }

  // legenda do post: guardada na automação ou, em "qualquer post", perguntada à Meta
  const post = t.media?.find((m) => m.id === c.mediaId) ?? (c.mediaId ? await client.mediaInfo(c.mediaId).catch(() => null) : null);
  const igsid = sent.igsid ?? c.fromIgId;
  const conv = igsid ? await recordConversation(acc, c, post, automation, igsid, dm, sent.mid) : null;
  await done("SENT", { automationId: automation.id, contactId: conv?.contactId ?? null, dmMessageId: sent.mid, replyId, detail: replyError });
  if (conv) await startAutomation(automation, { affiliateId: acc.affiliateId, contactId: conv.contactId, conversationId: conv.id }, `Iniciada por comentário no Instagram: "${(c.text ?? "").slice(0, 60)}"`).catch((e) => console.error("[whatsapp] automação do comentário:", e instanceof Error ? e.message : e));
  return "SENT";
}

/** A primeira automação ligada da conta que vale para o comentário (post e palavra). */
async function automationFor(acc: WaAccount, c: WaIgComment): Promise<WaAutomation | null> {
  const list = await db
    .select()
    .from(waAutomations)
    .where(and(eq(waAutomations.affiliateId, acc.affiliateId), eq(waAutomations.accountId, acc.id), eq(waAutomations.active, true), sql`${waAutomations.trigger}->>'type' = 'IG_COMMENT'`))
    .orderBy(asc(waAutomations.createdAt));
  // post escolhido vence "qualquer post"; palavra-chave vence "qualquer comentário"
  const score = (a: WaAutomation) => {
    const t = a.trigger as WaCommentTrigger;
    return ((t.mediaIds ?? []).length ? 2 : 0) + (t.match && t.match !== "any" ? 1 : 0);
  };
  return (
    list
      .filter((a) => commentMatches(a.trigger as WaCommentTrigger, { mediaId: c.mediaId, text: c.text ?? "" }))
      .sort((a, b) => score(b) - score(a))[0] ?? null
  );
}

/** Contato, conversa e a mensagem enviada no histórico. A conversa fica fechada até a pessoa responder. */
async function recordConversation(acc: WaAccount, c: WaIgComment, post: { caption: string | null; permalink: string | null } | null, a: WaAutomation, igsid: string, dm: string, mid: string) {
  const now = new Date();
  return db.transaction(async (tx) => {
    // retomada depois de registrar: não repete a nota nem a mensagem
    const [done] = await tx.select({ id: waMessages.conversationId, contactId: waMessages.contactId }).from(waMessages).where(and(eq(waMessages.waMessageId, mid), eq(waMessages.accountId, acc.id)));
    if (done?.contactId) return { id: done.id, contactId: done.contactId };
    const { contact: found, created } = await upsertContact(tx, acc.affiliateId, igKey(igsid), { profileName: c.username, source: "INBOUND", defaultStageId: await defaultStageId(tx, acc.affiliateId) });
    if (!found.igUsername && c.username) await tx.update(waContacts).set({ igUsername: c.username, updatedAt: now }).where(eq(waContacts.id, found.id));
    // origem pelo post: "De onde vieram os leads" compara os posts
    await stampOrigin(tx, found.id, { kind: "COMMENT", name: postName(post?.caption ?? null), ref: c.mediaId ?? acc.id }, c.createdAt);
    const { conv } = await ensureConversation(tx, acc, found.id);
    await tx.insert(waMessages).values({
      affiliateId: acc.affiliateId,
      conversationId: conv.id,
      contactId: found.id,
      accountId: acc.id,
      direction: "NOTE",
      type: "note",
      status: "RECEIVED",
      body: `${c.username ? `@${c.username}` : "A pessoa"} comentou${post?.caption ? ` no post "${postName(post.caption)}"` : " num post"}: "${(c.text ?? "").slice(0, 500)}"${post?.permalink ? `\n${post.permalink}` : ""}\nA automação "${a.name}" respondeu no Direct. A conversa abre quando a pessoa responder.`,
      authorName: ACTOR,
      source: "SYSTEM",
      payload: { igComment: c.commentId, mediaId: c.mediaId },
      createdAt: new Date(now.getTime() - 1),
    });
    await tx
      .insert(waMessages)
      .values({ affiliateId: acc.affiliateId, conversationId: conv.id, contactId: found.id, accountId: acc.id, direction: "OUT", type: "text", waMessageId: mid, status: "SENT", body: dm, source: "AUTOMATION", authorName: "Automação", payload: { privateReply: c.commentId }, sentAt: now, createdAt: now })
      .onConflictDoNothing();
    await tx
      .update(waConversations)
      .set({ lastMessageAt: now, lastOutboundAt: now, lastMessagePreview: previewOf("text", dm), lastMessageDirection: "OUT", awaitingReply: false, updatedAt: now })
      .where(eq(waConversations.id, conv.id));
    await publish(tx, acc.affiliateId, conv.id, created ? "contact" : "message");
    return { id: conv.id, contactId: found.id };
  });
}

function postName(caption: string | null): string {
  const first = (caption ?? "").split("\n")[0].trim();
  if (!first) return "Post do Instagram";
  return first.length > 60 ? `${first.slice(0, 57)}...` : first;
}

/** Agendador: comentários que ficaram pela metade (queda do servidor ou instabilidade da Meta). */
export async function processPendingComments(deadline: number, limit = 30): Promise<number> {
  const rows = await db
    .select({ id: waIgComments.id })
    .from(waIgComments)
    .where(and(eq(waIgComments.status, "PENDING"), lt(waIgComments.createdAt, new Date(Date.now() - 60_000)), sql`(${waIgComments.handledAt} is null or ${waIgComments.handledAt} < now() - interval '2 minutes')`))
    .orderBy(asc(waIgComments.createdAt))
    .limit(limit);
  let n = 0;
  for (const r of rows) {
    if (Date.now() > deadline) break;
    if ((await processComment(r.id).catch(() => null)) === "SENT") n++;
  }
  return n;
}

/** Números da automação por comentário (lista de automações). */
export async function commentStats(automationIds: string[]): Promise<Map<string, { comments: number; sent: number; failed: number }>> {
  const out = new Map<string, { comments: number; sent: number; failed: number }>();
  if (!automationIds.length) return out;
  const rows = await db
    .select({ id: waIgComments.automationId, status: waIgComments.status, n: sql<number>`count(*)::int` })
    .from(waIgComments)
    .where(inArray(waIgComments.automationId, automationIds))
    .groupBy(waIgComments.automationId, waIgComments.status);
  for (const r of rows) {
    if (!r.id) continue;
    const s = out.get(r.id) ?? { comments: 0, sent: 0, failed: 0 };
    s.comments += Number(r.n);
    if (r.status === "SENT") s.sent += Number(r.n);
    if (r.status === "FAILED") s.failed += Number(r.n);
    out.set(r.id, s);
  }
  return out;
}

/** Últimos comentários tratados por uma automação (janela "Execuções"). */
export async function recentComments(affiliateId: string, automationId: string, limit = 50) {
  return db
    .select({ id: waIgComments.id, username: waIgComments.username, text: waIgComments.text, status: waIgComments.status, detail: waIgComments.detail, createdAt: waIgComments.createdAt, contactId: waIgComments.contactId })
    .from(waIgComments)
    .where(and(eq(waIgComments.affiliateId, affiliateId), eq(waIgComments.automationId, automationId)))
    .orderBy(sql`${waIgComments.createdAt} desc`)
    .limit(limit);
}

/** Últimos posts e reels da conta, para escolher na automação. */
export async function instagramPosts(affiliateId: string, accountId: string): Promise<{ media: IgMedia[]; error: string | null }> {
  const [acc] = await db.select().from(waAccounts).where(and(eq(waAccounts.id, accountId), eq(waAccounts.affiliateId, affiliateId), eq(waAccounts.channel, "INSTAGRAM")));
  if (!acc) return { media: [], error: "Conta do Instagram não encontrada" };
  try {
    return { media: await igClientFor(acc).media(acc.phoneNumberId.replace(/^ig:/, ""), 30), error: null };
  } catch (e) {
    return { media: [], error: e instanceof Error ? e.message : String(e) };
  }
}
