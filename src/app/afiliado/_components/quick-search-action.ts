"use server";

import { requireAffiliateUser } from "@/server/auth/session";
import { db } from "@/server/db";
import { listOrdersForAffiliate } from "@/server/orders/queries";
import { brl, ORDER_STATUS_LABEL, orderNumber } from "@/lib/format";

/** Pedidos da própria agência que combinam com o texto (busca rápida do painel). */
export async function quickSearchAction(raw: string): Promise<{ id: string; title: string; text: string }[]> {
  const { affiliate } = await requireAffiliateUser();
  const q = String(raw ?? "").trim().slice(0, 80);
  if (q.length < 2) return [];
  const rows = await listOrdersForAffiliate(db, affiliate.id, { q, limit: 6 });
  return rows.map((o) => ({ id: o.id, title: o.customerName, text: `${orderNumber(o.number)} · ${brl(o.amountPaid)} · ${ORDER_STATUS_LABEL[o.status] ?? o.status}` }));
}
