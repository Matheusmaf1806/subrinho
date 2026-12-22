import { jsonError, waContext } from "@/server/whatsapp/access";
import { contactsCsv, type ContactFilter } from "@/server/whatsapp/admin";

/** Exporta os contatos (com o filtro da tela) em CSV para Excel. Só gerente. */
export async function GET(req: Request) {
  try {
    const ctx = await waContext({ admin: true });
    const p = new URL(req.url).searchParams;
    const f: ContactFilter = { q: p.get("q") ?? undefined, tagId: p.get("tag") ?? undefined, stageId: p.get("stage") ?? undefined, status: (p.get("status") as ContactFilter["status"]) ?? "all" };
    const csv = await contactsCsv(ctx.affiliateId, f);
    const day = new Date().toISOString().slice(0, 10);
    return new Response(csv, { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="contatos-whatsapp-${day}.csv"`, "Cache-Control": "no-store" } });
  } catch (e) {
    return jsonError(e);
  }
}
