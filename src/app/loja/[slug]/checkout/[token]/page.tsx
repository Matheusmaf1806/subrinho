import { TrackEvent } from "../../_components/tracking";
import { DateInput } from "@/components/date-picker";
import { notFound, redirect } from "next/navigation";
import { Marked } from "../../_components/journal";
import { ChevronDown, Lock, ShieldCheck } from "lucide-react";
import { db } from "@/server/db";
import { loadCartView } from "@/server/cart/service";
import { getSettings } from "@/server/settings";
import { paymentProvider } from "@/server/payments/provider";
import { Alert, Input } from "@/components/ui";
import { ActionForm, SubmitButton } from "@/components/ui-client";
import { getStore, storeBase, viewerFor } from "../../_lib/store";
import { CartItemCard } from "../../_components/cart-item";
import { CartSummary } from "../../_components/cart-summary";
import { toItemVMs, totalsVM } from "../../_components/cart-vm";
import { storeInsight } from "../../_lib/insight";
import { TrackView } from "../../_components/track-view";
import { GuestFields } from "../../_components/guest-fields";
import { HelpLine } from "../../_components/help-line";
import { Cover } from "../../_components/cover";
import { brl, date } from "@/lib/format";
import Link from "next/link";
import { travelerPlan } from "@/lib/travelers";
import { PayerFields, PaymentFields, TravelerFields } from "../../_components/checkout-fields";
import {
  applyCouponAction,
  changePaxAction,
  placeOrderAction,
  removeCartItemAction,
  removeCouponAction,
  setMarginOverrideAction,
  trackCartViewAction,
} from "../../actions";

export const metadata = { title: "Finalizar compra", robots: { index: false, follow: false } };

const lab = "mb-2 block text-[14px] font-medium text-muted";

function Step({ n, title, subtitle, children }: { n: number; title: string; subtitle?: string; children: React.ReactNode }) {
  return (
    <section className="rounded-card bg-white p-6 ring-1 ring-inset ring-black/[0.06] sm:p-8">
      <div className="mb-6 flex items-start gap-4">
        <span aria-hidden className="serif text-[2.75rem] font-semibold leading-[0.8] tracking-[-0.06em] text-accent-ink tabular">{String(n).padStart(2, "0")}</span>
        <div>
          <h2 className="text-[1.9rem] font-semibold leading-tight tracking-[-0.035em] text-ink">{title}</h2>
          {subtitle && <p className="mt-1 text-[15px] text-muted">{subtitle}</p>}
        </div>
      </div>
      {children}
    </section>
  );
}

export default async function CheckoutPage({ params }: { params: Promise<{ slug: string; token: string }> }) {
  const { slug, token } = await params;
  const store = await getStore(slug);
  const sb = await storeBase(store);
  const [view, viewer, settings] = await Promise.all([loadCartView(db, token, store.id), viewerFor(store), getSettings(db)]);
  const provider = paymentProvider();
  if (!view) notFound();
  if (view.cart.status !== "OPEN" || view.items.length === 0 || view.removedNotices.length > 0) redirect(`${sb}/carrinho/${token}`);

  const adminMode = viewer?.kind === "AFFILIATE" && viewer.adminMode;
  const reveal = await storeInsight(store.id);
  const items = toItemVMs(view, { adminMode, reveal });
  const t = totalsVM(view, reveal);
  const next = `${sb}/checkout/${token}`;
  // Viajantes: adultos e crianças (hotéis pedem nome de todos, com a idade das crianças).
  const people = travelerPlan(view.items);

  return (
    <main data-checkout="" className="mx-auto max-w-[1440px] px-4 py-10 sm:px-8">
      <TrackView action={trackCartViewAction.bind(null, slug, token, "checkout")} />
      <TrackEvent name="begin_checkout" params={{ value: Number(view.priced.totals.pix), items: view.items.length }} />
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4 sm:mb-10">
        <h1 data-enter className="display text-[clamp(2.75rem,7vw,6rem)] text-ink">
          <Marked text="Finalizar compra" mark="compra" />
        </h1>
        <span className="inline-flex h-9 items-center gap-1.5 rounded-full bg-surface px-4 text-[14px] font-semibold text-ink">
          <Lock className="h-4 w-4" aria-hidden /> Ambiente seguro
        </span>
      </div>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_420px] xl:gap-10">
        <div className="min-w-0 space-y-4">
          {/* resumo curto: o formulário vem logo, e os itens abrem para ajustar */}
          <details open={adminMode || undefined} className="group rounded-card bg-white ring-1 ring-inset ring-black/[0.06]">
            <summary className="flex cursor-pointer list-none items-center gap-4 p-4 sm:px-6">
              <Cover title={items[0].title} category={items[0].category} imageUrl={items[0].imageUrl} className="h-16 w-16 shrink-0" rounded="rounded-card" />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[16px] font-semibold text-ink">{items.length === 1 ? items[0].title : `${items.length} itens na sua viagem`}</span>
                <span className="mt-0.5 block truncate text-[15px] text-muted">
                  {items.length === 1 ? [items[0].serviceDate && !items[0].subtitle?.includes(date(items[0].serviceDate)) ? date(items[0].serviceDate) : null, items[0].subtitle].filter(Boolean).join(" · ") : items.map((i) => i.title).join(", ")}
                </span>
                <span className="mt-1 inline-flex items-center gap-1 text-[14px] font-semibold text-accent-ink">
                  Ver e ajustar <ChevronDown className="h-4 w-4 transition group-open:rotate-180" aria-hidden />
                </span>
              </span>
              <span className="shrink-0 text-right">
                <span className="block text-[14px] text-muted">Total</span>
                <span className="block text-[18px] font-semibold text-ink tabular">{brl(provider.pixAvailable ? t.pix : t.installment)}</span>
              </span>
            </summary>
            <div className="space-y-3 px-4 pb-4 sm:px-6 sm:pb-6">
              {adminMode && <Alert tone="info">Modo ADMIN ativo: você pode alterar a margem da agência em cada item (somente neste carrinho, nunca abaixo de 0%).</Alert>}
              {items.map((item) => (
                <CartItemCard
                  key={item.id}
                  item={item}
                  editable
                  removeAction={removeCartItemAction.bind(null, slug, token, item.id)}
                  paxAction={changePaxAction.bind(null, slug, token)}
                  marginAction={adminMode ? setMarginOverrideAction.bind(null, slug, token) : undefined}
                  maxMarginPct={settings.maxAffiliateMarginPct}
                />
              ))}
            </div>
          </details>

          <ActionForm action={placeOrderAction.bind(null, slug, token)} className="space-y-4">
            <Step
              n={1}
              title={viewer?.kind === "AFFILIATE" ? "Dados do cliente" : "Seus dados"}
              subtitle={viewer?.kind === "AFFILIATE" ? "Você está finalizando pela agência: informe o cliente (a conta é criada/encontrada pelo e-mail)." : !viewer ? "Não precisa criar conta para comprar." : undefined}
            >
              {!viewer ? (
                <>
                  <p className="-mt-2 mb-5 text-[15px] text-muted">
                    Já comprou aqui?{" "}
                    <Link href={`${sb}/entrar?next=${encodeURIComponent(next)}`} className="inline-flex min-h-6 items-center font-semibold text-ink underline underline-offset-4">
                      Entre na sua conta
                    </Link>
                  </p>
                  <GuestFields />
                </>
              ) : viewer.kind === "CUSTOMER" ? (
                  <div className="rounded-card bg-surface p-4 text-[16px]">
                    <p className="font-semibold text-ink">{viewer.customer.name}</p>
                    <p className="text-[15px] text-muted">
                      {viewer.customer.email} · {viewer.customer.phone ?? "sem telefone"} · CPF {viewer.customer.document ?? "-"}
                    </p>
                  </div>
                ) : (
                  <div className="grid gap-3 sm:grid-cols-2">
                    <label className="block sm:col-span-2">
                      <span className={lab}>Nome completo do cliente</span>
                      <Input name="customerName" required />
                    </label>
                    <label className="block">
                      <span className={lab}>E-mail</span>
                      <Input name="customerEmail" type="email" required />
                    </label>
                    <label className="block">
                      <span className={lab}>Celular</span>
                      <Input name="customerPhone" required inputMode="tel" />
                    </label>
                    <label className="block">
                      <span className={lab}>CPF</span>
                      <Input name="customerDocument" required inputMode="numeric" />
                    </label>
                    <label className="block">
                      <span className={lab}>Nascimento</span>
                      <DateInput name="customerBirthDate" birth placeholder="Escolha a data" />
                    </label>
                  </div>
                )}
              <div className="mt-5 border-t border-line pt-5">
                <PayerFields sameLabel={viewer?.kind === "AFFILIATE" ? "O pagador é o próprio cliente" : "Quem paga sou eu"} />
              </div>
            </Step>

              <Step n={2} title="Quem vai viajar">
                <TravelerFields adults={people.adults} childAges={people.childAges} hotel={people.hotel} flight={people.flight} firstName={viewer?.kind === "CUSTOMER" ? viewer.customer.name : undefined} />
                {people.hotel && (
                  <label className="mt-4 block">
                    <span className={lab}>Pedido especial ao hotel (opcional)</span>
                    <textarea
                      name="specialRequests"
                      maxLength={500}
                      rows={2}
                      placeholder="Ex.: chegada após as 22h, cama de casal, andar alto…"
                      className="block w-full rounded-card border-0 bg-surface px-4 py-3 text-[16px] text-ink ring-1 ring-inset ring-transparent placeholder:text-muted/70 focus:ring-2 focus:ring-ink"
                    />
                    <span className="mt-1 block text-[14px] text-muted">Repassamos ao hotel junto com a reserva. Pedidos especiais dependem de disponibilidade e não são garantidos.</span>
                  </label>
                )}
              </Step>

              <Step n={3} title="Pagamento">
                <PaymentFields
                  pix={Number(t.pix)}
                  installment={Number(t.installment)}
                  maxInstallments={settings.maxInstallments}
                  cardCheckout={provider.cardCheckout}
                  pixAvailable={provider.pixAvailable}
                  simulated={provider.name === "mock"}
                />
                <SubmitButton variant="accent" size="lg" className="mt-6 h-16 w-full text-base" pendingText={provider.cardCheckout === "paypal" ? "Confirmando preços…" : "Processando pagamento…"}>
                  {provider.cardCheckout === "paypal" ? "Continuar para o pagamento →" : "Pagar e concluir →"}
                </SubmitButton>
                <p className="mt-3 inline-flex items-center gap-1.5 text-[14px] text-muted">
                  <ShieldCheck className="h-4 w-4" /> Antes de cobrar, confirmamos o preço e a disponibilidade de cada item.
                </p>
                <p className="mt-2 text-[14px] text-muted">
                  Ao concluir, você concorda com os{" "}
                  <a href={`${sb}/termos`} target="_blank" className="underline underline-offset-2 hover:text-ink">
                    termos de uso
                  </a>{" "}
                  e a{" "}
                  <a href={`${sb}/privacidade`} target="_blank" className="underline underline-offset-2 hover:text-ink">
                    política de privacidade
                  </a>
                  .
                </p>
              </Step>
          </ActionForm>
        </div>
        <aside className="space-y-3 lg:sticky lg:top-[calc(var(--store-top,72px)+24px)] lg:self-start">
          <CartSummary t={t} couponAction={applyCouponAction.bind(null, slug, token)} removeCoupon={(layer) => removeCouponAction.bind(null, slug, token, layer)} />
          <HelpLine store={store} text={`Olá! Estou finalizando uma compra na ${store.name} e fiquei com uma dúvida.`} />
        </aside>
      </div>
    </main>
  );
}
