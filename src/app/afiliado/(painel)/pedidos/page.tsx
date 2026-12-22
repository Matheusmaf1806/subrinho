import { DateInput } from "@/components/date-picker";
import type { Metadata } from "next";
import Link from "next/link";
import { Receipt, Search } from "lucide-react";
import { Badge, ButtonLink, Card, EmptyState, Input, LinkTabs, PageHeader, Table, Td, Th, THead, Tr, buttonClass, statusTone } from "@/components/ui";
import { brl, date, dateTime, ORDER_STATUS_LABEL, orderNumber, PAYOUT_STATUS_LABEL } from "@/lib/format";
import { db } from "@/server/db";
import { requireAffiliateUser } from "@/server/auth/session";
import { listOrdersForAffiliate, orderTotalsForAffiliate } from "@/server/orders/queries";
import { monogram } from "@/lib/theme";
import { firstParam, isIsoDate, paymentLabel } from "../../_lib/helpers";

export const metadata: Metadata = { title: "Pedidos" };

const PAGE_SIZE = 30;

type SP = Promise<Record<string, string | string[] | undefined>>;

export default async function AfiliadoPedidosPage({ searchParams }: { searchParams: SP }) {
  const { affiliate } = await requireAffiliateUser();
  const sp = await searchParams;

  const rawStatus = firstParam(sp.status) ?? "ALL";
  const status = rawStatus in ORDER_STATUS_LABEL ? rawStatus : "ALL";
  const de = firstParam(sp.de);
  const ate = firstParam(sp.ate);
  const from = isIsoDate(de) ? de : undefined;
  const to = isIsoDate(ate) ? ate : undefined;
  const q = (firstParam(sp.q) ?? "").trim().slice(0, 80);
  const page = Math.max(1, Number.parseInt(firstParam(sp.pagina) ?? "1", 10) || 1);

  const search = { from, to, q: q || undefined };
  const [rows, totals] = await Promise.all([
    listOrdersForAffiliate(db, affiliate.id, { ...search, status, limit: PAGE_SIZE + 1, offset: (page - 1) * PAGE_SIZE }),
    orderTotalsForAffiliate(db, affiliate.id, search),
  ]);
  const hasNext = rows.length > PAGE_SIZE;
  const list = rows.slice(0, PAGE_SIZE);
  const paid = totals.get("PAID");
  const pending = totals.get("PENDING_PAYMENT");
  const count = [...totals.values()].reduce((a, t) => a + t.n, 0);
  const filtered = status !== "ALL" || !!from || !!to || !!q;

  const qs = (p: number, st = status) => {
    const u = new URLSearchParams();
    if (st !== "ALL") u.set("status", st);
    if (from) u.set("de", from);
    if (to) u.set("ate", to);
    if (q) u.set("q", q);
    if (p > 1) u.set("pagina", String(p));
    const s = u.toString();
    return `/afiliado/pedidos${s ? `?${s}` : ""}`;
  };

  return (
    <>
      <PageHeader title="Pedidos" subtitle="Todas as vendas da sua loja, a sua comissão e a data do repasse." />

      <section aria-label="Resumo" className="mb-6 grid grid-cols-2 gap-3 sm:grid-cols-3">
        {[
          { label: "Vendas pagas", value: brl(paid?.amount ?? 0), hint: `${paid?.n ?? 0} pedido${paid?.n === 1 ? "" : "s"}` },
          { label: "Sua comissão", value: brl(paid?.commission ?? 0), hint: "dos pedidos pagos" },
          { label: "Aguardando pagamento", value: brl(pending?.amount ?? 0), hint: `${pending?.n ?? 0} pedido${pending?.n === 1 ? "" : "s"}` },
        ].map((k) => (
          <Card key={k.label} className="px-5 py-4 max-sm:first:col-span-2">
            <p className="text-[13px] font-medium text-muted">{k.label}</p>
            <p className="mt-1.5 text-xl font-semibold leading-none sm:text-2xl tracking-[-0.035em] text-ink">{k.value}</p>
            <p className="mt-1.5 text-xs text-muted">{k.hint}</p>
          </Card>
        ))}
      </section>

      <LinkTabs
        active={status}
        tabs={[["ALL", "Todos", count] as const, ...Object.entries(ORDER_STATUS_LABEL).map(([k, v]) => [k, v, totals.get(k)?.n ?? 0] as const)].map(([key, label, n]) => ({
          key,
          href: qs(1, key),
          label: (
            <>
              {label} <span className="ml-1 font-medium opacity-60">{n}</span>
            </>
          ),
        }))}
      />

      <form method="get" action="/afiliado/pedidos" className="mb-4 grid gap-2 sm:grid-cols-2 xl:grid-cols-[minmax(0,1.8fr)_minmax(0,1fr)_minmax(0,1fr)_auto]">
        {status !== "ALL" && <input type="hidden" name="status" value={status} />}
        <div className="sm:col-span-2 xl:col-span-1">
          <Input name="q" type="search" aria-label="Buscar pedido" defaultValue={q} placeholder="Buscar por cliente, pagador, CPF ou nº do pedido" />
        </div>
        <DateInput name="de" defaultValue={from ?? ""} placeholder="Desde o início" />
        <DateInput name="ate" defaultValue={to ?? ""} placeholder="Até hoje" />
        <div className="flex gap-2 sm:col-span-2 xl:col-span-1">
          <button type="submit" className={buttonClass("dark", "md", "h-12 flex-1 xl:flex-none")}>
            <Search className="h-4 w-4" aria-hidden /> Buscar
          </button>
          {(from || to || q) && (
            <ButtonLink href={status === "ALL" ? "/afiliado/pedidos" : `/afiliado/pedidos?status=${status}`} variant="ghost" className="h-12">
              Limpar
            </ButtonLink>
          )}
        </div>
      </form>

      <Card>
        {list.length === 0 ? (
          <EmptyState
            icon={<Receipt className="h-10 w-10" aria-hidden />}
            title={filtered ? "Nenhum pedido encontrado" : "Nenhum pedido ainda"}
            description={filtered ? "Ajuste os filtros para ver outros pedidos." : "Quando seus clientes comprarem na sua loja, os pedidos aparecem aqui."}
          />
        ) : (
          <>
            <Table stack>
              <THead>
                <tr>
                  <Th>Pedido</Th>
                  <Th>Cliente</Th>
                  <Th>Pagamento</Th>
                  <Th className="text-right">Valor pago</Th>
                  <Th className="text-right">Comissão</Th>
                  <Th>Repasse</Th>
                </tr>
              </THead>
              <tbody>
                {list.map((o) => (
                  <Tr key={o.id}>
                    <Td>
                      <Link href={`/afiliado/pedidos/${o.id}`} className="font-semibold text-brand-ink hover:text-brand-700 hover:underline">
                        {orderNumber(o.number)}
                      </Link>
                      <div className="mt-1">
                        <Badge tone={statusTone(o.status)}>{ORDER_STATUS_LABEL[o.status] ?? o.status}</Badge>
                        {o.toIssue > 0 && (
                          <Badge tone="warning" className="ml-1">
                            Emitir {o.toIssue}
                          </Badge>
                        )}
                      </div>
                    </Td>
                    <Td label="Cliente">
                      <span className="flex items-center gap-2.5 font-semibold">
                        <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-brand-50 text-[11px] text-brand-ink" aria-hidden>
                          {monogram(o.customerName)}
                        </span>
                        {o.customerName}
                      </span>
                      {o.payerName !== o.customerName && <span className="block text-xs text-muted">pago por {o.payerName}</span>}
                    </Td>
                    <Td label="Pagamento">
                      {paymentLabel(o.paymentMethod, o.installments)}
                      <span className="block text-xs text-muted">{o.paidAt ? `pago em ${dateTime(o.paidAt)}` : "ainda não pago"}</span>
                    </Td>
                    <Td label="Valor pago" className="text-right font-semibold tabular whitespace-nowrap">{brl(o.amountPaid)}</Td>
                    <Td label="Comissão" className="text-right font-semibold tabular whitespace-nowrap text-success">{brl(o.commission)}</Td>
                    <Td label="Repasse" className="whitespace-nowrap">
                      {o.status === "PAID" ? (
                        <>
                          <span className="font-semibold">{date(o.payoutDate)}</span>
                          <div className="mt-1">
                            <Badge tone={o.payoutStatus === "PAID" ? "success" : o.payoutStatus === "SCHEDULED" ? "info" : "warning"}>
                              {PAYOUT_STATUS_LABEL[o.payoutStatus ?? "OPEN"] ?? o.payoutStatus}
                            </Badge>
                          </div>
                        </>
                      ) : (
                        <span className="text-muted">-</span>
                      )}
                    </Td>
                  </Tr>
                ))}
              </tbody>
            </Table>
            {(page > 1 || hasNext) && (
              <nav aria-label="Paginação" className="flex items-center justify-between gap-2 border-t border-line px-6 py-3">
                {page > 1 ? (
                  <ButtonLink href={qs(page - 1)} variant="outline" size="sm">
                    ← Anteriores
                  </ButtonLink>
                ) : (
                  <span />
                )}
                <span className="text-sm text-muted">Página {page}</span>
                {hasNext ? (
                  <ButtonLink href={qs(page + 1)} variant="outline" size="sm">
                    Próximos →
                  </ButtonLink>
                ) : (
                  <span />
                )}
              </nav>
            )}
          </>
        )}
      </Card>
    </>
  );
}
