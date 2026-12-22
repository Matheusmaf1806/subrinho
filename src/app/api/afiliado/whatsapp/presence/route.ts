import { jsonError, touchPresence, waContext } from "@/server/whatsapp/access";

/** Disponível / ausente (o rodízio só distribui para quem está disponível). */
export async function POST(req: Request) {
  try {
    const ctx = await waContext();
    const b = (await req.json()) as { away?: boolean };
    await touchPresence(ctx, !!b.away);
    return Response.json({ ok: true });
  } catch (e) {
    return jsonError(e);
  }
}
