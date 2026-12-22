import { eq, inArray } from "drizzle-orm";
import type { Tx } from "@/server/db";
import { carts, orderItems, quotes } from "@/server/db/schema";

/** Pagamento confirmado: fecha o orçamento que gerou o carrinho (separado do serviço para não criar import circular). */
export async function markQuotePaid(tx: Tx, p: { cartId: string; orderId: string; paidAt: Date }) {
  const [c] = await tx.select({ quoteId: carts.quoteId }).from(carts).where(eq(carts.id, p.cartId));
  if (!c?.quoteId) return;
  await tx.update(quotes).set({ status: "PAID", paidAt: p.paidAt, paidOrderId: p.orderId, updatedAt: new Date() }).where(eq(quotes.id, c.quoteId));
}

export type BoughtItem = { charged: string; installment: string; commission: string };

/** O que foi comprado em cada orçamento pago, por item (o pedido manda: preços e margens mudam depois da venda). */
export async function boughtItems(tx: Tx, list: { paidOrderId: string | null }[]): Promise<Map<string, BoughtItem>> {
  const ids = list.flatMap((q) => (q.paidOrderId ? [q.paidOrderId] : []));
  const rows = ids.length ? await tx.select().from(orderItems).where(inArray(orderItems.orderId, ids)) : [];
  return new Map(
    rows.flatMap((r) => {
      const id = (r.details as { quoteItemId?: string }).quoteItemId;
      return id ? [[id, { charged: r.chargedAmount, installment: r.finalInstallment, commission: r.affiliateCommission }] as const] : [];
    }),
  );
}
