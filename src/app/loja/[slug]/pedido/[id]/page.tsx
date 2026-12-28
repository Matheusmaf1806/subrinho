import { TrackEvent } from "../../_components/tracking";
import { isManualSupplier } from "@/server/suppliers/manual/adapter";
import { invoicesForOrder } from "@/server/invoices";
import { and, eq } from "drizzle-orm";
import { notFound, redirect } from "next/navigation";
import QRCode from "qrcode";
import { CircleCheck, Clock, CreditCard, QrCode } from "lucide-react";
import { db } from "@/server/db";
import { sortForTrip } from "@/lib/quote";
import { orderItems, orders } from "@/server/db/schema";
import { after } from "next/server";
import { isMockPayments, paymentProvider, type PixCharge } from "@/server/payments/provider";
import { paypalConfig } from "@/server/payments/paypal";
import { syncPaypalOrder, type PaypalData } from "@/server/payments/paypal-checkout";
import { autoIssueOrder, refreshItemBooking } from "@/server/bookings/service";
import { Alert, Badge, Button, buttonClass, Card, CardBody, CardHeader, statusTone } from "@/components/ui";
import { CopyButton } from "@/components/ui-client";
import { brl, date, dateTime, ORDER_STATUS_LABEL, orderNumber, paxSummary } from "@/lib/format";
import { formatDocument } from "@/lib/br";
import { getStore, storeBase, storeUrl, viewerFor } from "../../_lib/store";
import { HelpLine } from "../../_components/help-line";
import { orderKeyFor } from "../../_lib/order-access";
import { AutoRefresh } from "../../_components/auto-refresh";
import { categoryLabel } from "../../_components/category";
import { PaypalButtons } from "../../_components/paypal-buttons";
import { RubberStamp } from "../../_components/journal";
import { simulatePixPaymentAction } from "../../actions";

export const metadata = { title: "Pedido", robots: { index: false, follow: false } };

export default async function OrderPage({ params, searchParams }: { params: Promise<{ slug: string; id: string }>; searchParams: Promise<{ k?: string }> }) {
  const { slug, id } = await params;
  const { k } = await searchParams;
  const store = await getStore(slug);
  const sb = await storeBase(store);
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const viewer = await viewerFor(store);
  // link do e-mail (?k=) ou compra feita neste aparelho: abre este pedido sem login
  const access = await orderKeyFor(id, k);
  const linkKey = access && access === k ? access : null;
  if (!viewer && !access) redirect(`${sb}/entrar?next=${encodeURIComponent(`${sb}/pedido/${id}`)}`);
  let [order] = await db.select().from(orders).where(and(eq(orders.id, id), eq(orders.affiliateId, store.id)));
  if (!order || (!access && viewer?.kind === "CUSTOMER" && order.customerId !== viewer.customer.id)) notFound();
  const keyQs = linkKey ? `?k=${encodeURIComponent(linkKey)}` : "";
  // PayPal: confere o pedido no PayPal (cliente aprovou e fechou a janela antes da confirmação)
  const paypalInfo = (order.paymentData as { paypal?: PaypalData } | null)?.paypal ?? null;
  let paypalNote: string | null = null;
  if (order.status === "PENDING_PAYMENT" && order.paymentProvider === "paypal" && paypalInfo?.orderId) {
    const r = await syncPaypalOrder(db, order.id).catch((e) => {
      console.error("[paypal] conferência:", e instanceof Error ? e.message : e);
      return null;
    });
    if (r?.state === "PAID") {
      order = r.order;
      after(() => autoIssueOrder(id));
    } else if (r && r.state !== "WAITING") paypalNote = r.message;
  }
  const paypalClientId = order.paymentProvider === "paypal" ? (paypalConfig()?.clientId ?? null) : null;
  let items = await db.select().from(orderItems).where(eq(orderItems.orderId, id));
  const orderInvoices = (await invoicesForOrder(db, id)).filter((i) => i.kind === "ORDER" && i.status === "ISSUED");
  // eSIM em emissão: consulta o fornecedor ao abrir (o QR Code costuma ficar pronto em segundos)
  const esimPending = (list: typeof items) => list.filter((i) => i.category === "CHIP" && i.supplierStatus === "PENDING" && !!i.supplierBookingRef);
  if (order.status === "PAID" && esimPending(items).length) {
    await Promise.all(esimPending(items).map((i) => Promise.race([refreshItemBooking(i.id).catch(() => null), new Promise((r) => setTimeout(r, 6_000))])));
    items = await db.select().from(orderItems).where(eq(orderItems.orderId, id));
  }
  const preparingEsim = order.status === "PAID" && esimPending(items).length > 0;

  // na ordem da viagem: o banco devolve os itens sem ordem definida
  items = sortForTrip(items);

  const pix = (order.paymentData as { pix?: PixCharge }).pix;
  const card = (order.paymentData as { card?: { brand: string; last4: string; installments: number } }).card;
  const pending = order.status === "PENDING_PAYMENT";
  const pixExpired = pix ? new Date(pix.expiresAt) < new Date() : false;
  const qrSvg = pending && pix?.brCode && !pixExpired ? await QRCode.toString(pix.brCode, { type: "svg", margin: 1, width: 240, color: { dark: "#2A0A1F", light: "#FFFFFF" } }) : null;

  // quem comprou sem conta volta por este link; antes de pagar, ele fica depois do pagamento
  const saveLink = access && !linkKey && (
        <Card>
          <CardBody className="flex flex-wrap items-center justify-between gap-4 pt-6">
            <div className="max-w-xl">
              <p className="text-[16px] font-semibold text-ink">Guarde o link deste pedido</p>
              <p className="mt-1 text-[15px] text-muted">É por ele que você volta aqui de qualquer aparelho para ver os ingressos e as reservas. Quem tem o link vê o pedido: não publique.</p>
            </div>
            <CopyButton text={await storeUrl(store, `/pedido/${order.id}?k=${encodeURIComponent(access)}`)} label="Copiar link" className={buttonClass("dark", "md")} />
          </CardBody>
        </Card>
      );

  return (
    <main data-page="" className="mx-auto max-w-[1100px] space-y-4 px-4 py-10 sm:px-8">
      {order.status === "PAID" && <TrackEvent name="purchase" once={`purchase-${order.id}`} params={{ value: Number(order.amountCharged), id: String(order.number), items: items.length }} />}
      {pending && pix && !pixExpired && <AutoRefresh seconds={5} />}
      {pending && paypalInfo?.status === "PENDING" && <AutoRefresh seconds={15} />}
      {preparingEsim && <AutoRefresh seconds={8} />}
      <div className="flex flex-wrap items-end justify-between gap-4 pb-4">
        <div>
          <p className="text-[14px] font-semibold text-muted">Pedido {orderNumber(order.number)}</p>
          <h1 data-enter className="display mt-3 max-w-3xl text-balance text-[clamp(2.75rem,6vw,5.25rem)] text-ink">
            {order.status === "PAID" ? "Pagamento confirmado!" : pending ? "Falta pouco: conclua o pagamento" : ORDER_STATUS_LABEL[order.status]}
          </h1>
        </div>
        <div className="flex items-center gap-4">
          {order.status === "PAID" && (
            <div data-drop style={{ "--d": "350ms" } as React.CSSProperties} className="hidden -rotate-12 sm:block">
              <RubberStamp top="Pagamento" main="Pago" bottom={orderNumber(order.number)} className="text-success opacity-85 mix-blend-multiply" />
            </div>
          )}
          <Badge tone={statusTone(order.status)}>{ORDER_STATUS_LABEL[order.status]}</Badge>
        </div>
      </div>

      {order.status === "PAID" && (
        <Alert tone="success" title="Tudo certo com a sua compra">
          <CircleCheck className="mr-1 inline h-4 w-4" /> Pago em {dateTime(order.paidAt)}. Os ingressos e as reservas aparecem nesta página assim que cada reserva for confirmada.
        </Alert>
      )}

      {!pending && saveLink}

      {orderInvoices.length > 0 && (
        <Card>
          <CardHeader heading="h2" title="Nota fiscal" />
          <CardBody>
            <ul className="flex flex-wrap gap-2">
              {orderInvoices.map((inv) => (
                <li key={inv.id} className="flex flex-wrap items-center gap-2 rounded-full bg-surface px-4 py-2 text-[15px]">
                  <span className="font-semibold">NF {inv.number}</span>
                  {inv.fileId && (
                    <a href={`${sb}/pedido/${order.id}/nota/${inv.fileId}${keyQs}`} target="_blank" rel="noopener noreferrer" className="font-semibold underline">
                      Baixar PDF
                    </a>
                  )}
                  {inv.xmlFileId && (
                    <a href={`${sb}/pedido/${order.id}/nota/${inv.xmlFileId}${keyQs}`} target="_blank" rel="noopener noreferrer" className="underline">
                      XML
                    </a>
                  )}
                  {inv.url && (
                    <a href={inv.url} target="_blank" rel="noopener noreferrer" className="underline">
                      Consultar
                    </a>
                  )}
                </li>
              ))}
            </ul>
          </CardBody>
        </Card>
      )}

      {pending && order.paymentMethod === "CARD" && order.paymentProvider === "paypal" && (
        <Card>
          <CardHeader
            heading="h2"
            title={<span className="inline-flex items-center gap-2"><CreditCard className="h-5 w-5 text-accent-ink" /> Pague com cartão ou PayPal</span>}
            subtitle={`Valor: ${brl(order.amountCharged)} · em até ${order.installments}x no cartão`}
          />
          <CardBody className="space-y-4">
            {paypalNote && <Alert tone={paypalInfo?.status === "PENDING" ? "info" : "warning"}>{paypalNote}</Alert>}
            {paypalInfo?.status === "PENDING" ? null : paypalClientId ? (
              <div className="max-w-md">
                <PaypalButtons clientId={paypalClientId} slug={slug} orderId={order.id} accessKey={linkKey} />
              </div>
            ) : (
              <Alert tone="warning">Pagamento com cartão indisponível no momento. Tente novamente em instantes.</Alert>
            )}
          </CardBody>
        </Card>
      )}

      {pending && order.paymentMethod === "PIX" && pix && (
        <Card>
          <CardHeader heading="h2" title={<span className="inline-flex items-center gap-2"><QrCode className="h-5 w-5 text-accent-ink" /> Pague com Pix</span>} subtitle={`Valor: ${brl(order.amountCharged)}`} />
          <CardBody>
            {pixExpired ? (
              <Alert tone="warning" title="Este Pix expirou">
                Volte ao checkout para gerar um novo código.{" "}
                <a className="font-semibold underline" href={`${sb}/carrinho`}>
                  Ir para o carrinho
                </a>
              </Alert>
            ) : pix.checkoutUrl ? (
              <div className="space-y-4">
                <p className="text-[15px] text-muted">
                  O Pix é gerado na página segura de pagamento. Lá você vê o QR Code e o código copia e cola{pix.feeHandling === "pass_through" ? ", com o valor final (a taxa do Pix é somada ao total)" : ""}.
                </p>
                <div>
                  <a href={pix.checkoutUrl} target="_blank" rel="noopener noreferrer" className={buttonClass("dark", "md")}>
                    <QrCode className="h-4 w-4" /> Pagar com Pix
                  </a>
                </div>
                <p className="flex items-center gap-1 text-[14px] text-muted">
                  <Clock className="h-3.5 w-3.5" /> Válido até {dateTime(pix.expiresAt)}. Depois de pagar, esta página confirma sozinha.
                </p>
              </div>
            ) : (
              <div className="grid gap-5 sm:grid-cols-[240px_1fr] sm:items-center">
                <div className="mx-auto overflow-hidden rounded-card border border-line bg-white" dangerouslySetInnerHTML={{ __html: qrSvg ?? "" }} />
                <div className="space-y-3">
                  <p className="text-[15px] text-muted">Abra o app do seu banco, escolha Pix → Ler QR Code, ou use o código copia e cola:</p>
                  <textarea readOnly value={pix.brCode ?? ""} className="h-24 w-full rounded-card border border-line bg-surface p-3 font-mono text-[14px]" aria-label="Pix copia e cola" />
                  <div className="flex flex-wrap items-center gap-2">
                    <CopyButton text={pix.brCode ?? ""} label="Copiar código Pix" />
                    <span className="inline-flex items-center gap-1 text-[14px] text-muted">
                      <Clock className="h-3.5 w-3.5" /> Válido até {dateTime(pix.expiresAt)}
                    </span>
                  </div>
                  {!isMockPayments() && !paymentProvider().pixAutoConfirm && (
                    <p className="text-[14px] text-muted">Depois de pagar, a confirmação é feita pela nossa equipe. Esta página atualiza sozinha.</p>
                  )}
                  {isMockPayments() && (
                    <form action={simulatePixPaymentAction.bind(null, slug, order.id)}>
                      <Button variant="dark" size="sm">
                        Simular pagamento (ambiente de testes)
                      </Button>
                    </form>
                  )}
                </div>
              </div>
            )}
          </CardBody>
        </Card>
      )}

      {pending && saveLink}

      <Card>
        <CardHeader heading="h2" title="Itens" />
        <ul className="divide-y divide-line">
          {items.map((i) => (
            <li key={i.id} className="flex items-start justify-between gap-4 px-6 py-5">
              <div>
                <p className="text-[14px] font-semibold uppercase tracking-wide text-muted">{categoryLabel(i.category)}</p>
                <p className="serif text-[1.35rem] font-semibold leading-tight tracking-[-0.02em] text-ink">{i.title}</p>
                {i.subtitle && <p className="text-[15px] text-muted">{i.subtitle}</p>}
                <p className="text-[14px] text-muted">
                  {i.serviceDate ? `${date(i.serviceDate)}${i.serviceEndDate ? ` a ${date(i.serviceEndDate)}` : ""} · ` : ""}
                  {paxSummary(i.pax)}
                </p>
                {i.supplierStatus === "CONFIRMED" && i.supplierBookingRef ? (
                  <p className="mt-1 flex flex-wrap items-center gap-2 text-[14px] font-semibold text-success">
                    Reserva confirmada · localizador {i.supplierBookingRef}
                    {(i.category === "LODGING" || i.category === "HOUSES" || i.category === "TICKETS" || i.category === "CHIP" || isManualSupplier(i.supplierCode)) && (
                      <a href={`${sb}/pedido/${order.id}/voucher/${i.id}${keyQs}`} className="rounded-full bg-ink px-4 py-2 text-[14px] font-semibold text-white hover:bg-ink-2">
                        {i.category === "CHIP" ? "Ver QR Code da internet" : i.category === "TICKETS" ? "Ver ingresso" : "Ver reserva"}
                      </a>
                    )}
                  </p>
                ) : i.category === "CHIP" && i.supplierStatus === "PENDING" && order.status === "PAID" ? (
                  <p className="mt-1 text-[14px] font-semibold text-muted">Preparando a sua internet, o QR Code aparece aqui em instantes</p>
                ) : i.supplierStatus === "CANCELLED" ? (
                  <p className="mt-1 text-[14px] font-semibold text-red-700">Reserva cancelada</p>
                ) : order.status === "PAID" && (order.paymentData as { simulated?: boolean } | null)?.simulated ? (
                  <p className="mt-1 text-[14px] font-semibold text-amber-800">Pagamento de teste: nenhuma reserva é feita</p>
                ) : order.status === "PAID" ? (
                  <p className="mt-1 text-[14px] font-semibold text-muted">Reserva em processamento, você recebe a confirmação em breve</p>
                ) : null}
              </div>
              <p className="font-semibold text-ink tabular">{brl(i.chargedAmount)}</p>
            </li>
          ))}
        </ul>
        <div className="border-t border-line px-6 py-5 text-[15px]">
          {Number(order.totalSubrinhoDiscount) + Number(order.totalAffiliateDiscount) > 0 && (
            <div className="flex justify-between text-success">
              <span>Descontos</span>
              <span className="font-semibold tabular">− {brl(Number(order.totalSubrinhoDiscount) + Number(order.totalAffiliateDiscount))}</span>
            </div>
          )}
          <div className="flex justify-between text-base">
            <span className="font-semibold">
              Total {order.paymentMethod === "PIX" ? "no Pix" : order.paymentProvider === "paypal" ? `no cartão ou PayPal (em até ${order.installments}x)` : `no cartão (${order.installments}x sem juros)`}
            </span>
            <span className="font-semibold tabular">{brl(order.amountCharged)}</span>
          </div>
          {card && <p className="mt-1 text-[14px] text-muted">{card.brand} final {card.last4}</p>}
          {order.status === "PAID" && paypalInfo?.method && <p className="mt-1 text-[14px] text-muted">Pago com {paypalInfo.method} via PayPal</p>}
        </div>
      </Card>

      <div className="grid gap-4 sm:grid-cols-2">
        <Card>
          <CardHeader heading="h2" title="Quem comprou" />
          <CardBody className="text-[15px]">
            <p className="font-semibold">{order.customerData.name}</p>
            <p className="text-muted">{order.customerData.email}</p>
          </CardBody>
        </Card>
        <Card>
          <CardHeader heading="h2" title="Pagador" />
          <CardBody className="text-[15px]">
            <p className="font-semibold">{order.payerData.name}</p>
            <p className="text-muted">
              {formatDocument(order.payerData.document)} · {order.payerData.email}
            </p>
          </CardBody>
        </Card>
      </div>
      {order.travelers.length > 0 && (
        <Card>
          <CardHeader heading="h2" title="Viajantes" />
          <CardBody className="text-[15px]">
            <ul className="space-y-1">
              {order.travelers.map((t, i) => (
                <li key={i}>
                  <span className="font-semibold">{t.name}</span> {t.document ? <span className="text-muted">· {formatDocument(t.document)}</span> : null}
                </li>
              ))}
            </ul>
            {order.specialRequests && (
              <p className="mt-4 rounded-2xl bg-surface px-4 py-3 text-[14px] text-ink/80">
                <span className="font-semibold text-ink">Pedido especial ao hotel:</span> {order.specialRequests}
                <span className="block text-muted">Sujeito à disponibilidade do hotel.</span>
              </p>
            )}
          </CardBody>
        </Card>
      )}
      <HelpLine store={store} text={`Olá! Preciso de ajuda com o pedido ${orderNumber(order.number)} na ${store.name}.`} />
    </main>
  );
}
