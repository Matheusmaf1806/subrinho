import type { Metadata } from "next";
import Link from "next/link";
import { Download, FileText, Landmark, Wallet } from "lucide-react";
import { PayoutColumns, type PayoutColumn } from "@/components/charts/payout-columns";
import { PayoutHero } from "../../_components/payout-hero";
import { Alert, Badge, Card, CardBody, CardHeader, DetailRow, EmptyState, HelpDetails, PageHeader, Table, Td, Th, THead, Tr, buttonClass } from "@/components/ui";
import { brl, date, dateTime, PAYOUT_STATUS_LABEL } from "@/lib/format";
import { db } from "@/server/db";
import { requireAffiliateUser } from "@/server/auth/session";
import { affiliatePayoutsOverview, recentFortnights } from "@/server/afiliado/payouts";
import { fileHref, fortnightLabel, monthShort, reportHref } from "../../_lib/helpers";
import { and, desc, eq, gt, inArray } from "drizzle-orm";
import { payouts } from "@/server/db/schema";
import { invoicesForPayouts } from "@/server/invoices";
import { Modal } from "@/components/ui-client";
import { InvoiceForm } from "@/components/invoice-form";
import { InvoiceList } from "@/components/invoice-list";
import { todayLocal } from "@/lib/tz";
import { sendPayoutInvoiceAction } from "./actions";

export const metadata: Metadata = { title: "Financeiro" };

function ReportLink({ periodStart, compact }: { periodStart: string; compact?: boolean }) {
  return (
    <a href={reportHref(periodStart)} className={buttonClass("outline", "sm")} download>
      <Download className="h-3.5 w-3.5" aria-hidden /> {compact ? "CSV" : "Relatório CSV"}
    </a>
  );
}

const kb = (bytes: number) => (bytes < 1024 ? `${bytes} B` : `${Math.round(bytes / 1024)} KB`);

export default async function AfiliadoFinanceiroPage() {
  const { user, affiliate } = await requireAffiliateUser();
  const ov = await affiliatePayoutsOverview(db, affiliate.id);
  const fortnights = recentFortnights(6);
  // últimas 8 quinzenas, da mais antiga para a atual
  const columns: PayoutColumn[] = recentFortnights(8)
    .reverse()
    .map((f) => {
      const paid = ov.received.find((p) => p.periodStart === f.start);
      const due = ov.upcoming.filter((p) => p.periodStart === f.start);
      const amount = Number(paid?.amount ?? 0) || due.reduce((a, p) => a + Number(p.amount), 0);
      const when = due.find((p) => p.date)?.date;
      return {
        key: f.start,
        short: `${f.half}ª ${monthShort(f.start)}`,
        label: fortnightLabel(f.start, f.end),
        amount,
        received: !!paid,
        note: paid ? `recebido em ${date(paid.paidAt)}` : amount > 0 && when ? `previsto para ${date(when)}` : "sem repasse",
      };
    });
  const hasBank = !!(affiliate.pixKey || affiliate.bankAccount);
  const payoutRows = await db
    .select()
    .from(payouts)
    .where(and(eq(payouts.affiliateId, affiliate.id), inArray(payouts.status, ["SCHEDULED", "PAID"]), gt(payouts.amount, "0")))
    .orderBy(desc(payouts.periodStart))
    .limit(12);
  const payoutInvoices = await invoicesForPayouts(db, payoutRows.map((p) => p.id));

  return (
    <>
      <PageHeader title="Financeiro" subtitle="Seus repasses, comprovantes e relatórios de quinzena." />

      <section aria-label="Resumo financeiro" className="grid gap-4 xl:grid-cols-3">
        <PayoutHero upcoming={ov.upcoming} toReceive={ov.toReceive} received={ov.receivedTotal} />
        <Card className="min-w-0 xl:col-span-2">
          <CardHeader title="Repasse por quinzena" subtitle="As últimas 8 quinzenas" />
          <CardBody>
            <PayoutColumns data={columns} />
          </CardBody>
        </Card>
      </section>

      <HelpDetails title="Como funciona o repasse" className="mt-4">
        Vendas <strong>pagas do dia 1 ao 15</strong> são repassadas no <strong>5º dia útil após o dia 15</strong>. Vendas pagas{" "}
        <strong>do dia 16 em diante</strong> são repassadas no <strong>5º dia útil do mês seguinte</strong>. A quinzena fecha nos dias 16 e 1º, quando a
        Subrinho gera o relatório e agenda o seu repasse. Depois de pagar, a Subrinho anexa o comprovante aqui. Itens de orçamento que{" "}
        <strong>a sua agência emite</strong> entram no repasse com o custo que você informou, além da comissão.
      </HelpDetails>

      <div className="mt-4 space-y-4">
        <div className="min-w-0 space-y-4">
          <Card>
            <CardHeader title="Próximos repasses" subtitle="Quinzenas em aberto e repasses já agendados" />
            {ov.upcoming.length === 0 ? (
              <EmptyState icon={<Wallet className="h-10 w-10" aria-hidden />} title="Nenhum repasse previsto" description="Assim que uma venda for paga, ela entra no próximo repasse." />
            ) : (
              <Table stack>
                <THead>
                  <tr>
                    <Th>Período</Th>
                    <Th className="text-right">Pedidos</Th>
                    <Th className="text-right">Vendas</Th>
                    <Th className="text-right">Seu repasse</Th>
                    <Th>Data do repasse</Th>
                    <Th>Status</Th>
                    <Th>Relatório</Th>
                  </tr>
                </THead>
                <tbody>
                  {ov.upcoming.map((p) => (
                    <Tr key={p.key}>
                      <Td className="whitespace-nowrap font-semibold">{fortnightLabel(p.periodStart, p.periodEnd)}</Td>
                      <Td label="Pedidos" className="text-right tabular">{p.orders}</Td>
                      <Td label="Vendas" className="text-right tabular whitespace-nowrap">{brl(p.grossSales)}</Td>
                      <Td label="Seu repasse" className="text-right font-semibold tabular whitespace-nowrap">
                        {brl(p.amount)}
                        {Number(p.agencyCost) > 0 && (
                          <span className="block text-xs font-normal text-muted">
                            comissão {brl(Number(p.amount) - Number(p.agencyCost))} + custo de itens seus {brl(p.agencyCost)}
                          </span>
                        )}
                      </Td>
                      <Td label="Data do repasse" className="whitespace-nowrap font-semibold">{p.date ? date(p.date) : "-"}</Td>
                      <Td label="Status">
                        <Badge tone={p.status === "SCHEDULED" ? "info" : "warning"}>{PAYOUT_STATUS_LABEL[p.status]}</Badge>
                      </Td>
                      <Td>{p.periodStart ? <ReportLink periodStart={p.periodStart} compact /> : <span className="text-muted">-</span>}</Td>
                    </Tr>
                  ))}
                </tbody>
              </Table>
            )}
          </Card>

          <Card>
            <CardHeader title="Repasses recebidos" subtitle="Com os comprovantes enviados pela Subrinho" />
            {ov.received.length === 0 ? (
              <EmptyState icon={<FileText className="h-10 w-10" aria-hidden />} title="Nenhum repasse recebido ainda" />
            ) : (
              <Table stack>
                <THead>
                  <tr>
                    <Th>Período</Th>
                    <Th className="text-right">Pedidos</Th>
                    <Th className="text-right">Vendas</Th>
                    <Th className="text-right">Valor repassado</Th>
                    <Th>Previsto</Th>
                    <Th>Pago em</Th>
                    <Th>Comprovantes</Th>
                    <Th>Relatório</Th>
                  </tr>
                </THead>
                <tbody>
                  {ov.received.map((p) => (
                    <Tr key={p.id}>
                      <Td className="whitespace-nowrap font-semibold">{fortnightLabel(p.periodStart, p.periodEnd)}</Td>
                      <Td label="Pedidos" className="text-right tabular">{p.ordersCount}</Td>
                      <Td label="Vendas" className="text-right tabular whitespace-nowrap">{brl(p.grossSales)}</Td>
                      <Td label="Valor repassado" className="text-right font-semibold tabular whitespace-nowrap text-success">
                        {brl(p.amount)}
                        {Number(p.agencyCost) > 0 && (
                          <span className="block text-xs font-normal text-muted">
                            comissão {brl(Number(p.amount) - Number(p.agencyCost))} + custo de itens seus {brl(p.agencyCost)}
                          </span>
                        )}
                      </Td>
                      <Td label="Previsto" className="whitespace-nowrap text-muted">{date(p.scheduledDate)}</Td>
                      <Td label="Pago em" className="whitespace-nowrap">
                        {p.paidAt ? dateTime(p.paidAt) : "-"}
                        {p.notes && <span className="block text-xs text-muted">{p.notes}</span>}
                      </Td>
                      <Td label="Comprovantes">
                        {p.proofs.length === 0 ? (
                          <span className="text-xs text-muted">Aguardando comprovante</span>
                        ) : (
                          <ul className="max-w-[16rem] space-y-1">
                            {p.proofs.map((pr) => (
                              <li key={pr.id}>
                                <a
                                  href={fileHref(pr.fileId)}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex max-w-full items-center gap-1.5 text-sm font-semibold text-brand-ink hover:text-brand-700 hover:underline"
                                  title={pr.filename}
                                >
                                  <FileText className="h-4 w-4 shrink-0" aria-hidden />
                                  <span className="truncate">{pr.filename}</span>
                                  <span className="shrink-0 text-xs font-semibold text-muted">({kb(pr.size)})</span>
                                </a>
                              </li>
                            ))}
                          </ul>
                        )}
                      </Td>
                      <Td>
                        <ReportLink periodStart={p.periodStart} compact />
                      </Td>
                    </Tr>
                  ))}
                </tbody>
              </Table>
            )}
          </Card>
        </div>

        <div className="grid min-w-0 items-start gap-4 lg:grid-cols-2">
          <Card>
            <CardHeader
              title={
                <span className="inline-flex items-center gap-2">
                  <Landmark className="h-4 w-4 text-brand-ink" aria-hidden /> Dados para repasse
                </span>
              }
              subtitle="Conta onde a Subrinho deposita o seu repasse"
            />
            <CardBody>
              {!hasBank && (
                <Alert tone="warning" className="mb-3">
                  Cadastre uma chave Pix ou conta bancária para receber seus repasses.
                </Alert>
              )}
              <dl>
                <DetailRow label="Favorecido">{affiliate.legalName || affiliate.name}</DetailRow>
                <DetailRow label="CPF/CNPJ">{affiliate.document || "-"}</DetailRow>
                <DetailRow label="Chave Pix">{affiliate.pixKey ? <span className="break-all">{affiliate.pixKey}</span> : "-"}</DetailRow>
                <DetailRow label="Banco">{affiliate.bankName || "-"}</DetailRow>
                <DetailRow label="Agência">{affiliate.bankAgency || "-"}</DetailRow>
                <DetailRow label="Conta">{affiliate.bankAccount || "-"}</DetailRow>
              </dl>
              {user.role === "ADMIN" ? (
                <Link href="/afiliado/loja#dados-bancarios" className="mt-3 inline-flex text-sm font-semibold text-brand-ink hover:text-brand-700">
                  Alterar dados bancários →
                </Link>
              ) : (
                <p className="mt-3 text-xs text-muted">Somente usuários ADMIN podem alterar estes dados.</p>
              )}
            </CardBody>
          </Card>

          <Card>
            <CardHeader title="Relatórios de quinzena" subtitle="Vendas pagas em cada quinzena, item a item (CSV)" />
            <ul className="divide-y divide-line">
              {fortnights.map((f, i) => (
                <li key={f.start} className="flex items-center justify-between gap-3 px-6 py-3">
                  <div>
                    <p className="text-sm font-semibold text-ink">{fortnightLabel(f.start, f.end)}</p>
                    <p className="text-xs text-muted">{i === 0 ? "Quinzena atual (parcial)" : `${f.half}ª quinzena`}</p>
                  </div>
                  <ReportLink periodStart={f.start} compact />
                </li>
              ))}
            </ul>
          </Card>
        </div>
      </div>

      <Card className="mt-4">
        <CardHeader title="Notas fiscais da comissão" subtitle="Envie a nota de cada repasse (PDF e, se tiver, o XML). A equipe Subrinho confere por aqui." />
        {payoutRows.length === 0 ? (
          <EmptyState icon={<FileText className="h-10 w-10" aria-hidden />} title="Nenhum repasse ainda" description="Os repasses aparecem aqui depois do fechamento de cada quinzena." />
        ) : (
          <Table stack>
            <THead>
              <tr>
                <Th>Período</Th>
                <Th>Repasse</Th>
                <Th className="text-right">Comissão</Th>
                <Th>Nota fiscal</Th>
              </tr>
            </THead>
            <tbody>
              {payoutRows.map((p) => {
                const list = payoutInvoices.filter((i) => i.payoutId === p.id);
                const issued = list.some((i) => i.status === "ISSUED");
                return (
                  <Tr key={p.id}>
                    <Td className="whitespace-nowrap font-semibold">{fortnightLabel(p.periodStart, p.periodEnd)}</Td>
                    <Td label="Repasse">
                      <Badge tone={p.status === "PAID" ? "success" : "info"}>{PAYOUT_STATUS_LABEL[p.status] ?? p.status}</Badge>
                      <span className="block text-xs text-muted">{date(p.scheduledDate)}</span>
                    </Td>
                    <Td label="Comissão" className="text-right tabular whitespace-nowrap">{brl(Number(p.amount) - Number(p.agencyCost))}</Td>
                    <Td className="min-w-[16rem]">
                      <InvoiceList list={list} fileHref={fileHref} />
                      {!issued && <span className="text-xs text-muted">Aguardando a nota da agência</span>}
                      {user.role === "ADMIN" && (
                        <div className="mt-2">
                          <Modal trigger={issued ? "Enviar outra nota" : "Enviar nota fiscal"} triggerClassName={buttonClass(issued ? "ghost" : "outline", "sm")} title={`Nota da comissão: ${fortnightLabel(p.periodStart, p.periodEnd)}`} size="lg">
                            <InvoiceForm action={sendPayoutInvoiceAction} hidden={{ payoutId: p.id }} amount={(Number(p.amount) - Number(p.agencyCost)).toFixed(2)} today={todayLocal()} submitLabel="Enviar nota" />
                          </Modal>
                        </div>
                      )}
                    </Td>
                  </Tr>
                );
              })}
            </tbody>
          </Table>
        )}
      </Card>
    </>
  );
}
