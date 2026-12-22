import { assertConversation, jsonError, waContext } from "@/server/whatsapp/access";
import { messagesOf } from "@/server/whatsapp/queries";

/** Mensagens mais antigas (rolagem para cima). */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const ctx = await waContext();
    await assertConversation(ctx, id);
    const before = new URL(req.url).searchParams.get("before");
    return Response.json(await messagesOf(id, { before }), { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    return jsonError(e);
  }
}
