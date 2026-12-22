import { and, eq } from "drizzle-orm";
import { db } from "@/server/db";
import { waCalls } from "@/server/db/whatsapp-schema";
import { assertConversation, jsonError, waContext } from "@/server/whatsapp/access";
import { answerCall, endCall, liveCalls, rejectCall, requestCallPermission, startCall } from "@/server/whatsapp/calls";
import { senderName } from "@/server/whatsapp/inbox";
import { WaError } from "@/server/whatsapp/store";

/** Ligações tocando ou em andamento que a pessoa pode ver. */
export async function GET() {
  try {
    const ctx = await waContext();
    const all = await liveCalls(ctx.affiliateId);
    const visible = [];
    for (const c of all) {
      try {
        await assertConversation(ctx, c.conversationId);
        visible.push(c);
      } catch {
        // conversa de outra equipe
      }
    }
    return Response.json({ calls: visible }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    return jsonError(e);
  }
}

type Body =
  | { action: "answer"; callId: string; sdp: string }
  | { action: "reject"; callId: string }
  | { action: "end"; callId: string }
  | { action: "start"; conversationId: string; sdp: string }
  | { action: "permission"; conversationId: string };

/** Atender, recusar, desligar, ligar para o cliente e pedir permissão para ligar. */
export async function POST(req: Request) {
  try {
    const ctx = await waContext();
    const b = (await req.json()) as Body;
    const actor = await senderName(ctx.userId);
    const agent = { id: ctx.userId, name: actor.name ?? ctx.userName };
    const sdp = "sdp" in b ? String(b.sdp ?? "").slice(0, 20000) : "";
    if ("callId" in b) {
      if (!/^[0-9a-f-]{36}$/i.test(String(b.callId))) throw new WaError("Ligação não encontrada", "NOT_FOUND");
      const [c] = await db.select({ conversationId: waCalls.conversationId }).from(waCalls).where(and(eq(waCalls.id, b.callId), eq(waCalls.affiliateId, ctx.affiliateId)));
      if (!c) throw new WaError("Ligação não encontrada", "NOT_FOUND");
      await assertConversation(ctx, c.conversationId);
    } else {
      await assertConversation(ctx, String(b.conversationId));
    }
    switch (b.action) {
      case "answer":
        await answerCall(ctx.affiliateId, b.callId, agent, sdp);
        return Response.json({ ok: true });
      case "reject":
        await rejectCall(ctx.affiliateId, b.callId, agent);
        return Response.json({ ok: true });
      case "end":
        await endCall(ctx.affiliateId, b.callId);
        return Response.json({ ok: true });
      case "start":
        return Response.json({ ok: true, ...(await startCall(ctx.affiliateId, b.conversationId, agent, sdp)) });
      case "permission":
        await requestCallPermission(ctx.affiliateId, b.conversationId, agent);
        return Response.json({ ok: true });
      default:
        throw new WaError("Ação inválida");
    }
  } catch (e) {
    return jsonError(e);
  }
}
