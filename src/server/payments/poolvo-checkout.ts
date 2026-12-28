/**
 * Confirmação do Pix da Poolvo (webhook). O evento só aponta o pagamento: o estado é sempre relido
 * na API da Poolvo com a nossa chave, e só confirma o pedido se o pagamento for do link que este
 * pedido criou. Idempotente: o mesmo evento pode chegar mais de uma vez.
 *
 * Pagamento de pedido cancelado, ou de carrinho já pago em outro pedido, não confirma nada: fica
 * registrado no histórico do pedido para a equipe devolver o dinheiro.
 */
import { eq } from "drizzle-orm";
import type { DB } from "@/server/db";
import { carts, orderEvents, orders } from "@/server/db/schema";
import { markOrderPaid } from "@/server/checkout/service";
import { getPoolvoPayment, POOLVO_PAID_STATUSES, PoolvoApiError, type PoolvoConfig, type PoolvoPayment } from "./poolvo";
import type { PixCharge } from "./provider";

export type PoolvoEvent = { id?: string; type?: string; data?: { payment?: Partial<PoolvoPayment> & { id?: string } } };
export type PoolvoResult = { handled: boolean; note: string; orderId?: string };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function handlePoolvoEvent(db: DB, event: PoolvoEvent, cfg: PoolvoConfig): Promise<PoolvoResult> {
  const type = event.type ?? "";
  const paymentId = event.data?.payment?.id;
  if (!/^payment\./.test(type)) return { handled: false, note: `evento ${type || "sem tipo"} ignorado` };
  if (!paymentId) return { handled: false, note: "evento sem pagamento" };

  const payment = await getPoolvoPayment(cfg, paymentId).catch((e) => {
    if (e instanceof PoolvoApiError && e.status === 404) return null;
    throw e;
  });
  if (!payment) return { handled: false, note: "pagamento não encontrado na Poolvo" };
  const orderId = payment.reference;
  if (!orderId || !UUID.test(orderId)) return { handled: false, note: "pagamento sem referência de pedido" };

  const [o] = await db.select().from(orders).where(eq(orders.id, orderId));
  if (!o) return { handled: false, note: "pedido não encontrado" };
  const pix = (o.paymentData as { pix?: PixCharge } | null)?.pix;
  if (pix?.gateway !== "poolvo" || !pix.linkId || payment.link_id !== pix.linkId) return { handled: false, note: "pagamento de outro link", orderId: o.id };

  const summary = {
    eventId: event.id ?? null,
    paymentId: payment.id,
    linkId: payment.link_id,
    status: payment.status,
    gross: payment.gross_amount ?? null,
    grossCurrency: payment.gross_currency ?? null,
    fee: payment.fee_amount ?? null,
    feeCurrency: payment.fee_currency ?? null,
    net: payment.net_amount ?? null,
    netCurrency: payment.net_currency ?? null,
    feeHandling: payment.fee_handling ?? null,
  };

  if (!POOLVO_PAID_STATUSES.has(payment.status)) {
    if (type === "payment.failed" || type === "payment.cancelled") {
      await db.insert(orderEvents).values({ orderId: o.id, type: "PAYMENT_DECLINED", data: { gateway: "poolvo", ...summary } });
      return { handled: true, note: "pagamento não concluído", orderId: o.id };
    }
    return { handled: false, note: `pagamento ainda ${payment.status}`, orderId: o.id };
  }

  return db.transaction(async (tx) => {
    const [cur] = await tx.select().from(orders).where(eq(orders.id, o.id)).for("update");
    if (cur.status === "PAID") return { handled: true, note: "já estava pago", orderId: o.id };
    const [cart] = await tx.select({ status: carts.status, convertedOrderId: carts.convertedOrderId }).from(carts).where(eq(carts.id, cur.cartId));
    const paidElsewhere = cart?.status === "CONVERTED" && !!cart.convertedOrderId && cart.convertedOrderId !== cur.id;
    if (cur.status !== "PENDING_PAYMENT" || paidElsewhere) {
      await tx.insert(orderEvents).values({
        orderId: cur.id,
        type: "PAYMENT_MISMATCH",
        data: { gateway: "poolvo", reason: paidElsewhere ? "carrinho já pago em outro pedido" : `pedido ${cur.status}`, action: "devolver o valor ao cliente", ...summary },
      });
      return { handled: true, note: "pago, mas o pedido não aceita mais pagamento", orderId: cur.id };
    }
    await markOrderPaid(tx, cur.id, { paidAt: new Date(), ref: payment.id, data: { pix: { ...pix, paymentId: payment.id }, poolvo: summary } });
    await tx.insert(orderEvents).values({ orderId: cur.id, type: "PIX_PAID", data: { gateway: "poolvo", ...summary } });
    return { handled: true, note: "PAID", orderId: cur.id };
  });
}
