/**
 * Números do painel do afiliado: evolução de vendas, comparação com o período anterior, categorias,
 * funil dos carrinhos e pendências. Só dados da própria agência (valor pago e comissão dela), nunca
 * custo, câmbio ou margem da Subrinho. Vendas contam pela data do PAGAMENTO, no fuso do negócio.
 */
import { and, asc, desc, eq, gte, inArray, isNotNull, lt, sql } from "drizzle-orm";
import type { Tx } from "@/server/db";
import { carts, orderItems, orders } from "@/server/db/schema";
import { addDays, BUSINESS_TZ, daysBetween, startOfLocalDay, todayLocal } from "@/lib/tz";
import { placeOf, type Place } from "@/lib/places";
import { REAL_PAYMENT } from "@/server/payouts/service";

export const PERIODS = [
  { key: "7", label: "7 dias", days: 7 },
  { key: "30", label: "30 dias", days: 30 },
  { key: "90", label: "90 dias", days: 90 },
  { key: "365", label: "12 meses", days: 365 },
] as const;
export type PeriodKey = (typeof PERIODS)[number]["key"];

export function periodOf(raw: string | undefined) {
  return PERIODS.find((p) => p.key === raw) ?? PERIODS[1];
}

/** Totais de um dia (reais como número: só para desenhar e somar em tela). */
export type DayPoint = { day: string; sales: number; commission: number; orders: number };
export type Totals = Omit<DayPoint, "day">;

/** Série com todos os dias do intervalo (dias sem venda ficam em zero). */
export function fillDays(rows: DayPoint[], from: string, days: number): DayPoint[] {
  const by = new Map(rows.map((r) => [r.day, r]));
  return Array.from({ length: days }, (_, i) => {
    const day = addDays(from, i);
    return by.get(day) ?? { day, sales: 0, commission: 0, orders: 0 };
  });
}

const cents = (v: number) => Math.round(v * 100) / 100;

export function totalsOf(points: DayPoint[]): Totals {
  const t = points.reduce((a, p) => ({ sales: a.sales + p.sales, commission: a.commission + p.commission, orders: a.orders + p.orders }), { sales: 0, commission: 0, orders: 0 });
  return { sales: cents(t.sales), commission: cents(t.commission), orders: t.orders };
}

/** Variação em % sobre o período anterior; null quando não há base de comparação. */
export function deltaPct(current: number, previous: number): number | null {
  if (previous <= 0) return null;
  return Math.round(((current - previous) / previous) * 100);
}

/** Agrupa a série em `n` blocos iguais (mini gráfico dos indicadores). */
export function buckets(points: DayPoint[], n: number, pick: (p: DayPoint) => number): number[] {
  const size = points.length / Math.min(n, points.length || 1);
  const out: number[] = Array(Math.min(n, points.length)).fill(0);
  points.forEach((p, i) => (out[Math.min(out.length - 1, Math.floor(i / size))] += pick(p)));
  return out;
}

export async function affiliateInsights(tx: Tx, affiliateId: string, days: number, today = todayLocal()) {
  const from = addDays(today, 1 - days);
  const prevFrom = addDays(from, -days);
  const start = startOfLocalDay(from);
  const end = startOfLocalDay(addDays(today, 1));
  const paidIn = (a: Date, b: Date) => and(eq(orders.affiliateId, affiliateId), eq(orders.status, "PAID"), REAL_PAYMENT, gte(orders.paidAt, a), lt(orders.paidAt, b));

  const day = sql<string>`to_char(${orders.paidAt} at time zone '${sql.raw(BUSINESS_TZ)}', 'YYYY-MM-DD')`;
  const [daily, categories, funnel] = await Promise.all([
    tx
      .select({
        day,
        sales: sql<number>`sum(${orders.amountCharged})::float8`,
        commission: sql<number>`sum(${orders.affiliateCommission})::float8`,
        orders: sql<number>`count(*)::int`,
      })
      .from(orders)
      .where(paidIn(startOfLocalDay(prevFrom), end))
      .groupBy(sql`1`),
    tx
      .select({ category: orderItems.category, sales: sql<number>`sum(${orderItems.chargedAmount})::float8`, items: sql<number>`count(*)::int` })
      .from(orderItems)
      .innerJoin(orders, eq(orders.id, orderItems.orderId))
      .where(paidIn(start, end))
      .groupBy(orderItems.category)
      .orderBy(sql`2 desc`),
    cartFunnel(tx, affiliateId, start, end),
  ]);

  const split = daily.filter((d) => d.day < from);
  const current = fillDays(daily.filter((d) => d.day >= from), from, days);
  const previous = fillDays(split, prevFrom, days);
  return { from, to: today, prevFrom, prevTo: addDays(from, -1), current, previous, totals: totalsOf(current), before: totalsOf(previous), categories, funnel };
}
export type AffiliateInsights = Awaited<ReturnType<typeof affiliateInsights>>;

/** Carrinhos criados no período e até onde chegaram. Cada etapa contém a seguinte (quem comprou conta em todas). */
async function cartFunnel(tx: Tx, affiliateId: string, start: Date, end: Date) {
  const r = await tx.execute<{ filled: number; checkout: number; ordered: number; paid: number }>(sql`
    with c as (
      select
        exists(select 1 from cart_items i where i.cart_id = ${carts.id}) as has_items,
        exists(select 1 from cart_views v where v.cart_id = ${carts.id} and v.page = 'checkout') as saw_checkout,
        exists(select 1 from orders o where o.cart_id = ${carts.id}) as has_order,
        exists(select 1 from orders o where o.cart_id = ${carts.id} and o.status = 'PAID') as is_paid
      from ${carts}
      where ${and(eq(carts.affiliateId, affiliateId), gte(carts.createdAt, start), lt(carts.createdAt, end))}
    )
    select
      count(*) filter (where has_items or has_order)::int as filled,
      count(*) filter (where saw_checkout or has_order)::int as checkout,
      count(*) filter (where has_order)::int as ordered,
      count(*) filter (where is_paid)::int as paid
    from c`);
  return r.rows[0] ?? { filled: 0, checkout: 0, ordered: 0, paid: 0 };
}

/** Pendências para a lista "Para fazer agora". */
export async function affiliateTodos(tx: Tx, affiliateId: string, now = new Date()) {
  const ago = (d: number) => new Date(now.getTime() - d * 86_400_000);
  const [[pending], [idle]] = await Promise.all([
    tx
      .select({ n: sql<number>`count(*)::int`, amount: sql<string>`coalesce(sum(${orders.amountCharged}), 0)::text` })
      .from(orders)
      .where(and(eq(orders.affiliateId, affiliateId), inArray(orders.status, ["PENDING_PAYMENT"]), gte(orders.createdAt, ago(7)))),
    tx
      .select({ n: sql<number>`count(*)::int` })
      .from(carts)
      .where(
        and(
          eq(carts.affiliateId, affiliateId),
          eq(carts.status, "OPEN"),
          gte(carts.updatedAt, ago(30)),
          lt(carts.updatedAt, ago(1)),
          sql`exists(select 1 from cart_items i where i.cart_id = ${carts.id} and i.status = 'ACTIVE')`,
          sql`not exists(select 1 from orders o where o.cart_id = ${carts.id})`,
        ),
      ),
  ]);
  return { pending, idleCarts: idle.n };
}

/** Quanto da quinzena já passou (0 a 1). */
export function fortnightProgress(f: { start: string; end: string }, today = todayLocal()): number {
  const total = daysBetween(f.start, f.end) + 1;
  return Math.min(1, Math.max(0, (daysBetween(f.start, today) + 1) / total));
}

export type Destination = Place & { sales: number; items: number };

/** Soma as vendas por destino reconhecido, do que mais vende para o que menos vende. */
export function groupDestinations(rows: { location: string | null; title: string; sales: number }[]): Destination[] {
  const by = new Map<string, Destination>();
  for (const r of rows) {
    const place = placeOf(r.location, r.title);
    if (!place) continue;
    const d = by.get(place.name) ?? { ...place, sales: 0, items: 0 };
    d.sales = cents(d.sales + r.sales);
    d.items += 1;
    by.set(place.name, d);
  }
  return [...by.values()].sort((a, b) => b.sales - a.sales);
}

/** Destinos vendidos no período (globo da página inicial). */
export async function affiliateDestinations(tx: Tx, affiliateId: string, days: number, today = todayLocal()) {
  const rows = await tx
    .select({ location: orderItems.location, title: orderItems.title, sales: sql<number>`${orderItems.chargedAmount}::float8` })
    .from(orderItems)
    .innerJoin(orders, eq(orders.id, orderItems.orderId))
    .where(and(eq(orders.affiliateId, affiliateId), eq(orders.status, "PAID"), REAL_PAYMENT, gte(orders.paidAt, startOfLocalDay(addDays(today, 1 - days)))));
  return groupDestinations(rows);
}

/** Próximas viagens de clientes com pedido pago: uma por pedido, da mais próxima em diante. */
export async function affiliateDepartures(tx: Tx, affiliateId: string, limit = 4, today = todayLocal()) {
  const rows = await tx
    .select({ orderId: orders.id, number: orders.number, customer: orders.customerData, title: orderItems.title, location: orderItems.location, day: orderItems.serviceDate })
    .from(orderItems)
    .innerJoin(orders, eq(orders.id, orderItems.orderId))
    .where(and(eq(orders.affiliateId, affiliateId), eq(orders.status, "PAID"), REAL_PAYMENT, gte(orderItems.serviceDate, today)))
    .orderBy(asc(orderItems.serviceDate), asc(orders.number))
    .limit(60);
  const seen = new Map<string, { orderId: string; number: number; customer: string; title: string; place: string | null; day: string; inDays: number }>();
  for (const r of rows) {
    const place = placeOf(r.location, r.title)?.name ?? null;
    const first = seen.get(r.orderId);
    if (first) first.place ??= place;
    else seen.set(r.orderId, { orderId: r.orderId, number: r.number, customer: r.customer.name, title: r.title, place, day: r.day!, inDays: daysBetween(today, r.day!) });
  }
  return [...seen.values()].slice(0, limit);
}

/** Últimos pedidos pagos, pela data do PAGAMENTO (aviso de venda nova). */
export async function affiliateRecentSales(tx: Tx, affiliateId: string, limit = 10) {
  const rows = await tx
    .select({ id: orders.id, paidAt: orders.paidAt, customer: orders.customerData, commission: sql<number>`${orders.affiliateCommission}::float8` })
    .from(orders)
    .where(and(eq(orders.affiliateId, affiliateId), eq(orders.status, "PAID"), REAL_PAYMENT, isNotNull(orders.paidAt)))
    .orderBy(desc(orders.paidAt))
    .limit(limit);
  return rows.map((r) => ({ id: r.id, paidAt: r.paidAt!.getTime(), customer: r.customer.name, commission: r.commission }));
}
