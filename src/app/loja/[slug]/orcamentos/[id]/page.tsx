/** Editor do orçamento (agência). */
import { flightSearchMode } from "@/server/flights/google-flights";
import Link from "next/link";
import { notFound } from "next/navigation";
import { buttonClass } from "@/components/ui";
import { ConfirmSubmit } from "@/components/ui-client";
import { DuplicateButton } from "../_components/duplicate-button";
import { brl, date, dateTime } from "@/lib/format";
import { callName, resolveSelection } from "@/lib/quote";
import { addDays, todayLocal } from "@/lib/tz";
import { activeSupplierCodes } from "@/server/catalog";
import { whatsappLink } from "@/server/cart/reminders";
import { db } from "@/server/db";
import type { Category } from "@/server/db/schema";
import { installmentPlan } from "@/server/pricing/engine";
import { d, money, sum } from "@/server/pricing/money";
import { boughtItems, type BoughtItem } from "@/server/quotes/paid";
import { getQuote, knownClients, lastConditions, listQuoteItems, pixTotal, priceQuoteItems, quoteState, typedItems } from "@/server/quotes/service";
import { adaptersFor } from "@/server/suppliers/registry";
import { toAgencyItemVMs, toSavedItems } from "../../_components/quote-vm";
import { requireAgency } from "../../_lib/agency";
import { storeInsight } from "../../_lib/insight";
import { getStorePricing, storeBase, storeUrl } from "../../_lib/store";
import { archiveQuoteAction, duplicateQuoteAction, type CatalogKind } from "../actions";
import { QuoteEditor } from "../_components/editor";
import { StateBadge } from "../_components/state-badge";

export const metadata = { title: "Orçamento", robots: { index: false } };

const KINDS: [CatalogKind, Category][] = [
  ["lodging", "LODGING"],
  ["houses", "HOUSES"],
  ["tickets", "TICKETS"],
  ["insurance", "INSURANCE"],
];

export default async function QuoteEditorPage({ params, searchParams }: { params: Promise<{ slug: string; id: string }>; searchParams: Promise<{ copia?: string }> }) {
  const { slug, id } = await params;
  const { store, viewer } = await requireAgency(slug, `/orcamentos/${id}`);
  const quote = await getQuote(db, store.id, { id });
  if (!quote) notFound();
  const [base, items, ctx, reveal, active, publicUrl, known, typed, conditions, sp] = await Promise.all([storeBase(store), listQuoteItems(db, quote.id), getStorePricing(store.id), storeInsight(store.id), activeSupplierCodes(db), storeUrl(store, `/orcamento/${quote.token}`), knownClients(db, store.id), typedItems(db, store.id), lastConditions(db, store.id, quote.id), searchParams]);
  const priced = priceQuoteItems(ctx, items);
  const bought = quote.status === "PAID" ? await boughtItems(db, [quote]) : new Map<string, BoughtItem>();
  const paid = [...bought.values()];
  const chosen = resolveSelection(items, []);
  const installment = sum(chosen.map((i) => priced.get(i.id)!.final.finalInstallment));
  const plan = installmentPlan(installment, ctx.maxInstallments);
  const state = quoteState(quote);
  const today = todayLocal();
  const first = callName(quote.clientName);
  return (
    <main className="mx-auto max-w-[1280px] px-4 pt-8 sm:px-8 sm:pt-12">
      <Link href={`${base}/orcamentos`} className="text-[14px] font-semibold text-muted hover:text-ink">
        ← Orçamentos
      </Link>
      <div className="mb-10 mt-4 flex flex-wrap items-end justify-between gap-5">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[14px] text-muted">
            <StateBadge state={state} /> <span>Orçamento {quote.number}</span>
            {quote.viewCount > 0 && <span>aberto {quote.viewCount === 1 ? "1 vez" : `${quote.viewCount} vezes`}, a última em {dateTime(quote.lastViewedAt)}</span>}
          </div>
          <h1 className="display mt-3 text-[clamp(2rem,4vw,3.5rem)] text-ink">{quote.title}</h1>
          <p className="mt-2 text-[16px] text-muted">{[quote.clientName, quote.startDate && quote.endDate ? `${date(quote.startDate)} a ${date(quote.endDate)}` : null, quote.validUntil ? `vale até ${date(quote.validUntil)}` : null].filter(Boolean).join(" · ")}</p>
        </div>
        <div className="flex gap-2">
          <DuplicateButton key={quote.id} action={duplicateQuoteAction.bind(null, slug, quote.id)} title={quote.title} startDate={quote.startDate} minDate={addDays(today, 1)} known={known} className={buttonClass("secondary", "sm")}>
            Duplicar
          </DuplicateButton>
          {state !== "PAID" && (
            <form action={archiveQuoteAction.bind(null, slug, quote.id, state !== "ARCHIVED")}>
              {state === "ARCHIVED" ? (
                <button className={buttonClass("secondary", "sm")}>Reabrir</button>
              ) : (
                <ConfirmSubmit message="Arquivar este orçamento? O link do cliente para de funcionar até você reabrir." className={buttonClass("ghost", "sm")}>
                  Arquivar
                </ConfirmSubmit>
              )}
            </form>
          )}
        </div>
      </div>
      {state === "PAID" && (
        <p className="mb-10 rounded-[1.5rem] bg-surface px-6 py-5 text-[15px]">
          {first} pagou em {dateTime(quote.paidAt)}. A emissão segue no pedido. <Link href="/afiliado/pedidos" className="font-semibold underline underline-offset-4">Ver pedidos da agência</Link>
        </p>
      )}
      <QuoteEditor
        key={quote.id}
        welcome={sp.copia === "datas" ? "Cópia pronta na nova data. Os preços da loja já foram consultados de novo; confira os itens que a sua agência emite, porque o preço deles veio do original." : sp.copia ? "Cópia pronta. Confira os itens e mande para o cliente." : null}
        known={known}
        saved={toSavedItems(typed)}
        lastConditions={conditions}
        slug={slug}
        id={quote.id}
        number={quote.number}
        state={state}
        items={toAgencyItemVMs(items, priced, { commission: reveal.commission, margin: viewer.adminMode, bought })}
        total={paid.length ? { pix: money(sum(paid.map((b) => d(b.charged)))), plan: null, commission: reveal.commission ? money(sum(paid.map((b) => d(b.commission)))) : null } : { pix: pixTotal(priced, chosen), plan: `${plan.count}x de ${brl(plan.installment.toFixed(2))}`, commission: reveal.commission ? money(sum(chosen.map((i) => priced.get(i.id)!.final.affiliateCommission))) : null }}
        catalog={KINDS.map(([kind, category]) => ({ kind, adapters: adaptersFor(category, active) }))
          .filter((k) => k.adapters.length)
          .map((k) => ({ kind: k.kind, destinations: [...new Set(k.adapters.flatMap((a) => a.destinations().map((d) => d.name)))] }))}
        minDate={addDays(today, 1)}
        today={today}
        flightSearch={flightSearchMode() !== null}
        publicUrl={publicUrl}
        whatsappUrl={whatsappLink(quote.clientPhone, `Oi, ${first}! Seu orçamento está pronto: ${quote.title}.\nVeja os detalhes, escolha as opções e reserve por aqui: ${publicUrl}`)}
        form={{
          title: quote.title,
          clientName: quote.clientName,
          clientEmail: quote.clientEmail ?? "",
          clientPhone: quote.clientPhone ?? "",
          destination: quote.destination ?? "",
          startDate: quote.startDate ?? "",
          endDate: quote.endDate ?? "",
          pax: quote.pax,
          coverUrl: quote.coverUrl ?? "",
          message: quote.message ?? "",
          conditions: quote.conditions ?? "",
          validUntil: quote.validUntil ?? "",
          showItemPrices: quote.showItemPrices,
        }}
      />
    </main>
  );
}
