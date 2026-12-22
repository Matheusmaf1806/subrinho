import { after } from "next/server";
import { jsonError, waContext } from "@/server/whatsapp/access";
import { afterBulkClose, BULK_MAX, bulkConversations, type BulkAction } from "@/server/whatsapp/bulk";
import { listConversationIds } from "@/server/whatsapp/queries";

export const maxDuration = 60;

/** "Marcar todas" busca até este tanto de conversas de uma vez. */
const FILTER_MAX = 10_000;

type Filter = { view?: string; status?: string; q?: string; account?: string; tag?: string; stage?: string; unreplied?: boolean };

/**
 * Ações em massa na caixa de entrada.
 *   { ids: [...], ...ação }                  conversas escolhidas uma a uma
 *   { filter: {...}, ...ação }               todas que batem com o filtro da lista (até 1.000)
 *   { filter: {...}, count: true }           quantas batem e os ids (até 10.000), para o "Marcar todas as N"
 */
export async function POST(req: Request) {
  try {
    const ctx = await waContext();
    const b = (await req.json()) as BulkAction & { ids?: string[]; filter?: Filter; count?: boolean };
    let ids = Array.isArray(b.ids) ? b.ids.map(String) : [];
    if (b.filter) {
      const f = b.filter;
      const r = await listConversationIds(
        ctx,
        { view: f.view ?? "all", status: f.q?.trim() ? "ALL" : (f.status ?? "OPEN"), q: f.q, accountId: f.account || undefined, tagId: f.tag || undefined, stageId: f.stage || undefined, unreplied: !!f.unreplied },
        b.count ? FILTER_MAX : BULK_MAX,
      );
      // a tela pega os ids e manda em partes, com progresso (vale para listas maiores que uma chamada)
      if (b.count) return Response.json({ total: r.total, ids: r.ids, max: FILTER_MAX });
      ids = r.ids;
    }
    const res = await bulkConversations(ctx, ids, b);
    if (res.closedIds.length) after(() => afterBulkClose(res.closedIds));
    return Response.json({ done: res.done, failed: res.failed, error: res.firstError });
  } catch (e) {
    return jsonError(e);
  }
}
