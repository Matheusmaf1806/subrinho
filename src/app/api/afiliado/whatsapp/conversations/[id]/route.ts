import { setAiActive } from "@/server/whatsapp/ai";
import { after } from "next/server";
import { assertConversation, jsonError, waContext } from "@/server/whatsapp/access";
import { afterClose } from "@/server/whatsapp/automations";
import { addNote, assign, closeConversation, markConversationRead, react, reopenConversation, retryMessage, sendMessage, senderName, setTeam, snooze, type OutboundContent } from "@/server/whatsapp/inbox";
import { conversationDetail, markMentionsRead } from "@/server/whatsapp/queries";
import { pushMention } from "@/server/whatsapp/push-notify";
import { WaError } from "@/server/whatsapp/store";

/** Conversa completa (contato, CRM, últimas mensagens). Abrir a conversa marca como lida. */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const ctx = await waContext();
    const d = await conversationDetail(ctx, id);
    if (!d) throw new WaError("Conversa não encontrada", "NOT_FOUND");
    if (new URL(req.url).searchParams.get("read") !== "0") {
      await markMentionsRead(ctx, id);
      if (d.conversation.unreadCount > 0) after(() => markConversationRead(id).then(() => undefined));
    }
    return Response.json(d, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    return jsonError(e);
  }
}

type Body =
  | { action: "send"; content: OutboundContent; replyTo?: string | null }
  | { action: "retry"; messageId: string }
  | { action: "react"; messageId: string; emoji: string }
  | { action: "note"; text: string; mentions?: string[]; fileId?: string | null }
  | { action: "assign"; userId: string | null }
  | { action: "team"; teamId: string | null }
  | { action: "close"; category?: string | null; note?: string | null }
  | { action: "reopen" }
  | { action: "snooze"; until: string }
  | { action: "ai"; active: boolean }
  | { action: "read" };

/** Ações na conversa: enviar, reagir, nota, atribuir, equipe, fechar, reabrir, adiar, marcar lida. */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const ctx = await waContext();
    await assertConversation(ctx, id);
    const b = (await req.json()) as Body;
    const actor = await senderName(ctx.userId);
    switch (b.action) {
      case "send": {
        if (!b.content || typeof b.content !== "object") throw new WaError("Mensagem inválida");
        if ("fileId" in b.content && b.content.fileId) await ensureOwnFile(ctx.affiliateId, b.content.fileId);
        if (b.content.type === "template" && b.content.headerFileId) await ensureOwnFile(ctx.affiliateId, b.content.headerFileId);
        if (b.content.type === "template" && b.content.params?.headerMedia?.fileId) await ensureOwnFile(ctx.affiliateId, b.content.params.headerMedia.fileId);
        const r = await sendMessage({ conversationId: id, content: b.content, replyToMessageId: b.replyTo ?? null, actor, source: "AGENT" });
        return Response.json({ ok: r.ok, error: r.error ?? null, messageId: r.message.id }, { status: r.ok ? 200 : 502 });
      }
      case "retry": {
        const r = await retryMessage(String(b.messageId), actor, id);
        return Response.json({ ok: r.ok, error: r.error ?? null }, { status: r.ok ? 200 : 502 });
      }
      case "react":
        await react(String(b.messageId), String(b.emoji ?? "").slice(0, 16), actor, id);
        break;
      case "note":
        if (b.fileId) await ensureOwnFile(ctx.affiliateId, b.fileId);
        {
          const note = await addNote(id, String(b.text ?? "").slice(0, 4000), Array.isArray(b.mentions) ? b.mentions.slice(0, 20) : [], actor, b.fileId ?? null);
          const others = (note.mentions ?? []).filter((u) => u !== ctx.userId);
          if (others.length) after(() => pushMention(id, others, actor.name, note.body ?? "").catch(() => undefined));
        }
        break;
      case "assign":
        // atendente pode assumir ou passar para um colega da mesma agência (validado em assign())
        await assign(id, b.userId ?? null, actor);
        break;
      case "team":
        await setTeam(id, b.teamId ?? null, actor);
        break;
      case "close":
        if (await closeConversation(id, actor, { category: b.category ?? null, note: b.note ?? null })) after(() => afterClose(id));
        break;
      case "reopen":
        await reopenConversation(id, actor);
        break;
      case "ai":
        await setAiActive(id, !!b.active, { id: ctx.userId, name: ctx.userName });
        break;
      case "snooze":
        await snooze(id, new Date(b.until), actor);
        break;
      case "read":
        await markMentionsRead(ctx, id);
        after(() => markConversationRead(id).then(() => undefined));
        break;
      default:
        throw new WaError("Ação desconhecida");
    }
    return Response.json({ ok: true });
  } catch (e) {
    return jsonError(e);
  }
}

async function ensureOwnFile(affiliateId: string, fileId: string) {
  const { fileMeta } = await import("@/server/whatsapp/store");
  if (!(await fileMeta(affiliateId, fileId))) throw new WaError("Arquivo não encontrado");
}
