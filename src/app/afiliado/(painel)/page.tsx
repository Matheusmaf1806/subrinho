import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, CheckCircle2, ChevronRight, Clock3, ExternalLink, Landmark, Percent, Plus, Receipt, ShieldCheck, ShoppingCart, Stamp, Tag, Wallet } from "lucide-react";
import type { ReactNode } from "react";
import { Badge, Card, CardBody, CardHeader, EmptyState, HelpDetails, statusTone } from "@/components/ui";
import { BarList, Delta, Funnel, Kpi } from "@/components/charts/simple";
import { Cockpit } from "@/components/charts/cockpit";
import { brl, dateTime, ORDER_STATUS_LABEL, orderNumber } from "@/lib/format";
import { monogram } from "@/lib/theme";
import { BUSINESS_TZ } from "@/lib/tz";
import { db } from "@/server/db";
import { requireAffiliateUser } from "@/server/auth/session";
import { agencyIssueQueue, listOrdersForAffiliate } from "@/server/orders/queries";
import { affiliateDepartures, affiliateDestinations, affiliateInsights, affiliateRecentSales, affiliateTodos, buckets, deltaPct, PERIODS, periodOf } from "@/server/afiliado/insights";
import { affiliatePayoutsOverview } from "@/server/afiliado/payouts";
import { CATEGORY_LABEL } from "@/server/suppliers/types";
import { Departures } from "../_components/departures";
import { SaleLive } from "../_components/sale-live";
import { PayoutHero } from "../_components/payout-hero";
import { firstName, firstParam, paymentLabel, storeHref } from "../_lib/helpers";

export const metadata: Metadata = { title: "Início" };

type Todo = { key: string; href: string; icon: ReactNode; title: string; text: string; urgent?: boolean };

function greeting() {
  const h = Number(new Intl.DateTimeFormat("en-US", { timeZone: BUSINESS_TZ, hour: "2-digit", hourCycle: "h23" }).format(new Date()));
  return h < 5 ? "Boa noite" : h < 12 ? "Bom dia" : h < 18 ? "Boa tarde" : "Boa noite";
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export default async function AfiliadoDashboardPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { user, affiliate } = await requireAffiliateUser();
  const isAdmin = user.role === "ADMIN";
  const period = periodOf(firstParam((await searchParams).periodo));

  const [ins, latest, payouts, toIssue, todo, destinations, trips, sales] = await Promise.all([
    affiliateInsights(db, affiliate.id, period.days),
    listOrdersForAffiliate(db, affiliate.id, { limit: 6 }),
    affiliatePayoutsOverview(db, affiliate.id),
    agencyIssueQueue(db, affiliate.id),
    affiliateTodos(db, affiliate.id),
    affiliateDestinations(db, affiliate.id, period.days),
    affiliateDepartures(db, affiliate.id),
    affiliateRecentSales(db, affiliate.id),
  ]);

  const { totals, before, funnel } = ins;
  const vs = `${period.label} anteriores`;
  const ticket = totals.orders ? totals.sales / totals.orders : 0;
  const ticketBefore = before.orders ? before.sales / before.orders : 0;
  const conversion = funnel.filled ? Math.round((funnel.paid / funnel.filled) * 100) : 0;

  // frase de abertura: o que há de mais importante nos números, sem inventar
  const lead = destinations[0];
  const growth = deltaPct(totals.sales, before.sales);
  const insight = !totals.orders
    ? `Nenhuma venda paga nos últimos ${period.label}. Que tal mandar um orçamento hoje?`
    : growth !== null && growth > 0
      ? `Você vendeu ${growth}% mais que nos ${vs}.`
      : lead
        ? `${lead.name} é o destino que mais vendeu nos últimos ${period.label}: ${brl(lead.sales)}.`
        : `${plural(totals.orders, "pedido pago", "pedidos pagos")} nos últimos ${period.label}.`;

  const todos: Todo[] = [
    ...toIssue.slice(0, 3).map((i) => ({
      key: i.itemId,
      href: `/afiliado/pedidos/${i.orderId}`,
      icon: <Stamp />,
      title: `Emitir ${i.title}`,
      text: `Pedido ${orderNumber(i.number)} · ${i.customerName} já pagou`,
      urgent: true,
    })),
    ...(toIssue.length > 3 ? [{ key: "issue-more", href: "/afiliado/pedidos?status=PAID", icon: <Stamp />, title: `Mais ${plural(toIssue.length - 3, "item", "itens")} para emitir`, text: "Veja nos pedidos pagos", urgent: true }] : []),
    ...(!affiliate.pixKey && !affiliate.bankAccount
      ? [{ key: "bank", href: "/afiliado/loja#dados-bancarios", icon: <Landmark />, title: "Cadastre onde receber", text: "Sem chave Pix ou conta, o repasse não sai", urgent: true }]
      : []),
    ...(todo.pending.n > 0
      ? [{ key: "pending", href: "/afiliado/pedidos?status=PENDING_PAYMENT", icon: <Clock3 />, title: `${plural(todo.pending.n, "pedido aguarda", "pedidos aguardam")} pagamento`, text: `${brl(todo.pending.amount)} para confirmar` }]
      : []),
    ...(todo.idleCarts > 0
      ? [{ key: "carts", href: "/afiliado/carrinhos?status=OPEN", icon: <ShoppingCart />, title: `${plural(todo.idleCarts, "carrinho parado", "carrinhos parados")}`, text: "Mande um lembrete no WhatsApp" }]
      : []),
    ...(isAdmin && !user.totpEnabledAt ? [{ key: "2fa", href: "/afiliado/seguranca", icon: <ShieldCheck />, title: "Proteja o seu acesso", text: "Ligue a verificação em duas etapas" }] : []),
  ];

  return (
    <>
      <SaleLive
        agency={affiliate.id}
        color={affiliate.brandColor}
        sales={sales.map((x) => ({ ...x, customer: firstName(x.customer) }))}
      />
      <div className="rise-in">
      <Cockpit
        title={`${greeting()}, ${firstName(user.name)}`}
        insight={insight}
        actions={
          <>
            <a href={storeHref(affiliate)} target="_blank" rel="noopener noreferrer" className="inline-flex h-11 items-center gap-2 whitespace-nowrap rounded-full bg-white/10 px-4 sm:px-5 text-sm font-semibold text-white transition hover:bg-white/20">
              <ExternalLink className="h-4 w-4" aria-hidden /> Abrir loja
            </a>
            <a href={`${storeHref(affiliate)}/orcamentos`} className="inline-flex h-11 items-center gap-2 whitespace-nowrap rounded-full bg-brand px-4 sm:px-5 text-sm font-semibold text-brand-fg transition hover:brightness-110">
              <Plus className="h-4 w-4" aria-hidden /> Novo orçamento
            </a>
          </>
        }
        periods={PERIODS.map((p) => ({ key: p.key, label: p.label, href: p.key === "30" ? "/afiliado" : `/afiliado?periodo=${p.key}`, active: p.key === period.key }))}
        destinations={destinations}
        current={ins.current}
        previous={ins.previous}
        periodLabel={`últimos ${period.label}`}
        delta={{
          sales: <Delta value={deltaPct(totals.sales, before.sales)} vs={vs} />,
          commission: <Delta value={deltaPct(totals.commission, before.commission)} vs={vs} />,
          orders: <Delta value={deltaPct(totals.orders, before.orders)} vs={vs} />,
        }}
      />

      <div className="mt-4 grid gap-4 xl:grid-cols-3">
        <PayoutHero upcoming={payouts.upcoming} toReceive={payouts.toReceive} received={payouts.receivedTotal} link />
        <Card className="min-w-0">
          <CardHeader title="Para fazer agora" subtitle={todos.length ? "O que destrava venda e repasse" : undefined} />
          {todos.length === 0 ? (
            <EmptyState icon={<CheckCircle2 aria-hidden />} title="Tudo em dia" description="Nenhuma pendência por aqui." />
          ) : (
            <ul className="px-3 pb-3">
              {todos.map((t) => (
                <li key={t.key}>
                  <Link href={t.href} className="flex items-center gap-3 rounded-2xl px-3 py-2.5 transition hover:bg-surface">
                    <span className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl [&>svg]:h-[18px] [&>svg]:w-[18px] ${t.urgent ? "bg-brand text-brand-fg" : "bg-surface text-ink/70"}`} aria-hidden>
                      {t.icon}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-semibold leading-snug text-ink">{t.title}</span>
                      <span className="block text-xs text-muted">{t.text}</span>
                    </span>
                    <ChevronRight className="h-4 w-4 shrink-0 text-ink/35" aria-hidden />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Departures trips={trips} />
      </div>

      <section aria-label="Indicadores" className="mt-4 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Kpi icon={<Wallet />} label="Sua comissão" value={brl(totals.commission)} trend={buckets(ins.current, 10, (p) => p.commission)} foot={<Delta value={deltaPct(totals.commission, before.commission)} vs={vs} />} />
        <Kpi icon={<Receipt />} label="Pedidos pagos" value={String(totals.orders)} trend={buckets(ins.current, 10, (p) => p.orders)} foot={<Delta value={deltaPct(totals.orders, before.orders)} vs={vs} />} />
        <Kpi icon={<Tag />} label="Valor médio por pedido" value={brl(ticket)} foot={<Delta value={totals.orders ? deltaPct(ticket, ticketBefore) : null} vs={vs} />} />
        <Kpi icon={<Percent />} label="Carrinhos que viraram venda" value={`${conversion}%`} foot={<span className="text-muted">{funnel.paid} de {plural(funnel.filled, "carrinho", "carrinhos")} do período</span>} />
      </section>

      <div className="mt-4 grid gap-4 xl:grid-cols-2">
        <Card className="min-w-0">
          <CardHeader title="O que mais vende" subtitle={`Vendas por categoria, últimos ${period.label}`} />
          {ins.categories.length === 0 ? (
            <EmptyState icon={<Tag aria-hidden />} title="Sem vendas no período" description="Escolha um período maior para comparar as categorias." />
          ) : (
            <CardBody>
              <BarList
                rows={ins.categories.map((c) => ({
                  key: c.category,
                  label: CATEGORY_LABEL[c.category as keyof typeof CATEGORY_LABEL] ?? c.category,
                  value: c.sales,
                  display: brl(c.sales),
                  hint: `${plural(c.items, "item", "itens")} · ${totals.sales && c.sales / totals.sales < 0.01 ? "menos de 1" : Math.round((c.sales / (totals.sales || 1)) * 100)}% das vendas`,
                }))}
              />
            </CardBody>
          )}
        </Card>

        <Card className="min-w-0">
          <CardHeader title="Do carrinho à venda" subtitle={`Carrinhos criados nos últimos ${period.label}`} />
          {funnel.filled === 0 ? (
            <EmptyState icon={<ShoppingCart aria-hidden />} title="Nenhum carrinho no período" description="Monte um carrinho na loja e envie o link ao cliente." />
          ) : (
            <CardBody>
              <Funnel
                steps={[
                  { label: "Com itens", value: funnel.filled },
                  { label: "Foi ao checkout", value: funnel.checkout },
                  { label: "Fez o pedido", value: funnel.ordered },
                  { label: "Pagou", value: funnel.paid },
                ]}
              />
            </CardBody>
          )}
        </Card>
      </div>

      <Card className="mt-4">
        <CardHeader
          title="Últimos pedidos"
          actions={
            <Link href="/afiliado/pedidos" className="inline-flex items-center gap-1 text-sm font-semibold text-brand-ink hover:underline">
              Ver todos <ArrowRight className="h-4 w-4" aria-hidden />
            </Link>
          }
        />
        {latest.length === 0 ? (
          <EmptyState icon={<Receipt aria-hidden />} title="Nenhum pedido ainda" description="Compartilhe sua loja e os links de carrinho com seus clientes para começar a vender." />
        ) : (
          <ul className="px-3 pb-3">
            {latest.map((o) => (
              <li key={o.id}>
                <Link href={`/afiliado/pedidos/${o.id}`} className="flex items-center gap-3 rounded-2xl px-3 py-3 transition hover:bg-surface">
                  <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-brand-50 text-[13px] font-semibold text-brand-ink" aria-hidden>
                    {monogram(o.customerName)}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold text-ink">{o.customerName}</span>
                    <span className="block truncate text-xs text-muted">
                      {orderNumber(o.number)} · {o.paidAt ? dateTime(o.paidAt) : dateTime(o.createdAt)} · {paymentLabel(o.paymentMethod, o.installments)}
                    </span>
                  </span>
                  <Badge tone={statusTone(o.status)} className="max-sm:hidden">
                    {ORDER_STATUS_LABEL[o.status] ?? o.status}
                  </Badge>
                  <span className="w-28 shrink-0 text-right">
                    <span className="block text-sm font-semibold tabular text-ink">{brl(o.amountPaid)}</span>
                    {o.status === "PAID" ? (
                      <span className="block text-xs font-medium tabular text-success">+ {brl(o.commission)}</span>
                    ) : (
                      <span className="block text-xs text-muted sm:hidden">{ORDER_STATUS_LABEL[o.status] ?? o.status}</span>
                    )}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <HelpDetails title={isAdmin ? "Como fazer um preço especial para um cliente" : "Como montar um carrinho para o cliente"} className="mt-4">
        {isAdmin ? (
          <>
            Entre na <strong>sua loja</strong> com o mesmo e-mail e senha deste painel e ative o <strong>modo ADMIN</strong>: no checkout você pode alterar a
            sua margem de cada item somente naquele carrinho.
          </>
        ) : (
          <>
            Entre na sua loja com o seu acesso da agência, monte o carrinho e compartilhe o link com o cliente: o carrinho nunca expira. Somente usuários{" "}
            <strong>ADMIN</strong> podem alterar margens no checkout.
          </>
        )}
      </HelpDetails>
      </div>
    </>
  );
}
