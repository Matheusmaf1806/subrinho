/**
 * Ações em várias conversas de uma vez (caixa de entrada com volume): atribuir, adiar, encerrar, reabrir,
 * marcar como lida, pôr etiqueta e mudar a etapa do funil. Cada conversa passa pela mesma regra de acesso
 * e pelas mesmas funções da ação individual, então histórico, automações e avisos continuam iguais.
 */
import { assertConversation, type WaCtx } from "./access";
import { afterClose } from "./automations";
import { addTag, setStage } from "./crm";
import { assign, closeConversation, markConversationRead, reopenConversation, senderName, snooze } from "./inbox";
import { WaError } from "./store";

export const BULK_MAX = 1000;

export type BulkAction =
  | { action: "assign"; userId: string | null }
  | { action: "snooze"; until: string }
  | { action: "close"; category?: string | null }
  | { action: "reopen" }
  | { action: "read" }
  | { action: "tag"; tagId: string }
  | { action: "stage"; stageId: string | null };

export type BulkResult = { done: number; failed: number; firstError: string | null; closedIds: string[] };

export async function bulkConversations(ctx: WaCtx, ids: string[], a: BulkAction, opts: { deadline?: number } = {}): Promise<BulkResult> {
  const unique = [...new Set(ids)].filter((x) => /^[0-9a-f-]{36}$/i.test(x));
  if (!unique.length) throw new WaError("Nenhuma conversa escolhida");
  if (unique.length > BULK_MAX) throw new WaError(`No máximo ${BULK_MAX.toLocaleString("pt-BR")} conversas por vez`);
  if (a.action === "snooze") {
    const until = new Date(a.until);
    if (Number.isNaN(until.getTime()) || until.getTime() < Date.now() + 60_000) throw new WaError("Escolha um horário no futuro");
  }
  const actor = await senderName(ctx.userId);
  const deadline = opts.deadline ?? Date.now() + 50_000;
  const res: BulkResult = { done: 0, failed: 0, firstError: null, closedIds: [] };
  const queue = [...unique];

  async function one(id: string) {
    const conv = await assertConversation(ctx, id);
    switch (a.action) {
      case "assign":
        if (conv.assigneeId !== a.userId) await assign(id, a.userId, actor);
        break;
      case "snooze":
        if (conv.status !== "CLOSED") await snooze(id, new Date(a.until), actor);
        break;
      case "close":
        if (conv.status !== "CLOSED" && (await closeConversation(id, actor, { category: a.category ?? null }))) res.closedIds.push(id);
        break;
      case "reopen":
        if (conv.status !== "OPEN") await reopenConversation(id, actor);
        break;
      case "read":
        if (conv.unreadCount > 0) await markConversationRead(id);
        break;
      case "tag":
        await addTag(ctx.affiliateId, conv.contactId, a.tagId, actor);
        break;
      case "stage":
        await setStage(ctx.affiliateId, conv.contactId, a.stageId, actor);
        break;
      default:
        throw new WaError("Ação desconhecida");
    }
  }

  // algumas ao mesmo tempo: 500 conversas levam segundos, não minutos
  await Promise.all(
    Array.from({ length: Math.min(6, queue.length) }, async () => {
      for (let id = queue.shift(); id; id = queue.shift()) {
        if (Date.now() > deadline) {
          res.failed++;
          res.firstError ??= "Tempo esgotado: repita para as que faltaram";
          continue;
        }
        try {
          await one(id);
          res.done++;
        } catch (e) {
          res.failed++;
          res.firstError ??= e instanceof Error ? e.message : String(e);
        }
      }
    }),
  );
  return res;
}

/** Depois de encerrar em massa: dispara as automações de "conversa encerrada" (pesquisa etc.). */
export async function afterBulkClose(ids: string[]): Promise<void> {
  for (const id of ids) await afterClose(id).catch(() => undefined);
}
