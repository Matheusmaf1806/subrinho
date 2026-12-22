import { jsonError, touchPresence, waContext } from "@/server/whatsapp/access";
import { bootstrap, counts } from "@/server/whatsapp/queries";

/** Dados iniciais da caixa de entrada (equipe, etiquetas, funil, modelos, respostas rápidas, contadores). */
export async function GET() {
  try {
    const ctx = await waContext();
    await touchPresence(ctx);
    const [b, c] = await Promise.all([bootstrap(ctx), counts(ctx)]);
    return Response.json({ ...b, counts: c }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    return jsonError(e);
  }
}
