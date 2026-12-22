import { jsonError, waContext } from "@/server/whatsapp/access";
import { sendMessage, senderName, startConversation } from "@/server/whatsapp/inbox";
import { counts, listConversations } from "@/server/whatsapp/queries";
import type { WaTemplateParams } from "@/server/db/whatsapp-schema";

/** Lista de conversas com filtros (visão, situação, busca, etiqueta, etapa, número). */
export async function GET(req: Request) {
  try {
    const ctx = await waContext();
    const p = new URL(req.url).searchParams;
    const ids = p.get("ids")?.split(",").filter((x) => /^[0-9a-f-]{36}$/i.test(x));
    const list = await listConversations(ctx, {
      view: p.get("view") ?? "all",
      status: p.get("status") ?? "OPEN",
      q: p.get("q") ?? undefined,
      accountId: p.get("account") || undefined,
      tagId: p.get("tag") || undefined,
      stageId: p.get("stage") || undefined,
      unreplied: p.get("unreplied") === "1",
      sort: (p.get("sort") as "newest" | "oldest" | "waiting") || "newest",
      offset: Number(p.get("offset") ?? 0) || 0,
      ids: ids?.length ? ids : undefined,
    });
    const withCounts = p.get("counts") === "1" ? await counts(ctx) : undefined;
    return Response.json({ ...list, counts: withCounts }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    return jsonError(e);
  }
}

/** Nova conversa: número + (opcional) primeiro modelo. */
export async function POST(req: Request) {
  try {
    const ctx = await waContext();
    const b = (await req.json()) as { accountId: string; phone: string; name?: string; templateId?: string; params?: WaTemplateParams };
    const r = await startConversation(ctx.affiliateId, b.accountId, b.phone ?? "", b.name?.trim() || null, { id: ctx.userId, name: ctx.userName });
    let sent: { ok: boolean; error?: string } | null = null;
    if (b.templateId) {
      const s = await sendMessage({ conversationId: r.conversationId, content: { type: "template", templateId: b.templateId, params: b.params ?? {} }, actor: await senderName(ctx.userId), source: "AGENT" });
      sent = { ok: s.ok, error: s.error };
    }
    return Response.json({ ...r, sent });
  } catch (e) {
    return jsonError(e);
  }
}
