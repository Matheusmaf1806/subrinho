/** Orçamento que o cliente recebe (link com código; fora dos buscadores). */
import { eq } from "drizzle-orm";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { date, paxSummary } from "@/lib/format";
import { callName } from "@/lib/quote";
import { photo } from "@/lib/images";
import { daysBetween, todayLocal } from "@/lib/tz";
import { whatsappLink } from "@/server/cart/reminders";
import { productStory } from "@/server/catalog";
import { db } from "@/server/db";
import { affiliateUsers } from "@/server/db/schema";
import { boughtItems } from "@/server/quotes/paid";
import { getQuote, listQuoteItems, priceQuoteItems, quoteState } from "@/server/quotes/service";
import { isManualSupplier } from "@/server/suppliers/manual/adapter";
import { getStore, getStorePricing, storeBase, storePublicUrl, viewerFor } from "../../_lib/store";
import { toQuoteItemVMs } from "../../_components/quote-vm";
import { StoreMark } from "../../_components/store-mark";
import { TrackView } from "../../_components/track-view";
import { trackQuoteViewAction } from "./actions";
import { Opening } from "./opening";
import { Proposal } from "./proposal";

type P = { params: Promise<{ slug: string; token: string }> };

async function load(params: P["params"]) {
  const { slug, token } = await params;
  const store = await getStore(slug);
  const [quote, viewer] = await Promise.all([getQuote(db, store.id, { token }), viewerFor(store)]);
  const agency = viewer?.kind === "AFFILIATE";
  // rascunho e arquivado: só a agência abre
  if (!quote || (!agency && (quote.status === "DRAFT" || quote.status === "ARCHIVED"))) return { slug, store, quote: null, agency };
  return { slug, store, quote, agency };
}

export async function generateMetadata({ params }: P): Promise<Metadata> {
  const { quote, store } = await load(params);
  const robots = { index: false, follow: false };
  if (!quote) return { title: "Orçamento", robots };
  const description = `Orçamento de viagem preparado pela ${store.name}.`;
  // a imagem da prévia vem de opengraph-image.ts
  return { title: quote.title, description, robots, openGraph: { title: `${callName(quote.clientName)}, olha lá fora`, description: `${quote.title}. ${description}` } };
}

export default async function QuotePublicPage({ params }: P) {
  const { slug, store, quote, agency } = await load(params);
  if (!quote) notFound();
  const [base, items, ctx, author] = await Promise.all([storeBase(store), listQuoteItems(db, quote.id), getStorePricing(store.id), authorName(quote.createdByAffiliateUserId)]);
  const state = quoteState(quote);
  const vms = toQuoteItemVMs(items, priceQuoteItems(ctx, items), state === "PAID" ? await boughtItems(db, [quote]) : undefined);
  const first = callName(quote.clientName);
  const today = todayLocal();
  const toGo = quote.startDate ? daysBetween(today, quote.startDate) : 0;
  const left = quote.validUntil ? daysBetween(today, quote.validUntil) : null;
  const short = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("pt-BR", { day: "numeric", month: "short", timeZone: "UTC" }).replace(" de ", " ").replace(".", "");
  const facts: [string, string][] = [
    ...(quote.startDate && quote.endDate ? [["Quando", `${short(quote.startDate)} a ${short(quote.endDate)} ${quote.endDate.slice(0, 4)}`] as [string, string]] : []),
    ["Quem vai", paxSummary(quote.pax)],
    ...(quote.destination ? [["Para onde", quote.destination] as [string, string]] : []),
    ...(toGo > 0 && (state === "SENT" || state === "PAID") ? [["Contagem", toGo === 1 ? "É amanhã" : `Faltam ${toGo} dias`] as [string, string]] : []),
  ];
  const by = author ? `Preparada por ${author}, da ${store.name}` : `Preparada pela ${store.name}`;
  const signature = author ? `${author}, ${store.name}` : store.name;
  // fotos e textos do catálogo chegam depois, em paralelo: a página abre sem esperar fornecedor
  const stories = Object.fromEntries(
    items
      .filter((i) => ["LODGING", "HOUSES", "TICKETS"].includes(i.category) && !isManualSupplier(i.supplierCode) && vms.some((v) => v.id === i.id))
      .map((i) => [i.id, productStory(i.supplierCode, i.productId, { date: i.serviceDate ?? undefined, checkIn: i.serviceDate ?? undefined, checkOut: i.serviceEndDate ?? undefined, pax: i.pax })]),
  );
  return (
    <main data-quote className="pb-24 lg:pb-0">
      {state === "SENT" && !agency && <TrackView action={trackQuoteViewAction.bind(null, slug, quote.token)} />}
      {agency && (
        <p className="mx-auto max-w-[110rem] px-4 pb-3 pt-1 text-[14px] text-muted sm:px-8">
          {state === "DRAFT" ? "Prévia: o cliente só abre depois que você liberar." : "É assim que o cliente vê."}{" "}
          <Link href={`${base}/orcamentos/${quote.id}`} className="font-semibold text-ink underline underline-offset-4">
            Voltar para a edição
          </Link>
        </p>
      )}
      <Opening
        token={quote.token}
        cover={quote.coverUrl || photo("planeWing", 1800)}
        name={first}
        by={by}
        title={quote.title}
        facts={facts}
        paid={state === "PAID"}
      />
      {quote.message && (
        <div className="mx-auto max-w-[110rem] px-5 py-24 sm:px-12 sm:py-40">
          <Letter text={quote.message} />
          <p className="mt-6 text-[16px] text-muted">{signature}</p>
        </div>
      )}
      <Proposal
        key={quote.updatedAt.getTime()}
        slug={slug}
        token={quote.token}
        version={quote.updatedAt.getTime()}
        title={quote.title}
        cover={quote.coverUrl || photo("planeWing", 1200)}
        destination={quote.destination}
        name={first}
        traveler={quote.clientName}
        people={(quote.pax.adults ?? 0) + (quote.pax.children ?? 0)}
        number={quote.number}
        items={vms}
        stories={stories}
        showItemPrices={quote.showItemPrices}
        maxInstallments={ctx.maxInstallments}
        canPay={state === "SENT"}
        paid={state === "PAID"}
        accountUrl={`${base}/minha-conta`}
        closedText={state === "DRAFT" ? "Prévia do rascunho: o pagamento abre quando você liberar." : state === "EXPIRED" ? "Este orçamento venceu. Peça para a agência atualizar os preços." : state === "PAID" ? "Viagem paga. O pedido e os vouchers estão na sua conta, aqui na loja." : state === "ARCHIVED" ? "Orçamento arquivado." : null}
        validText={state === "SENT" && quote.validUntil ? `${left === 0 ? "Vale só até hoje" : left === 1 ? "Vale até amanhã" : `Reserve até ${date(quote.validUntil)}`}. Preços sujeitos a confirmação na hora da reserva.` : null}
        whatsapp={store.whatsapp ? whatsappLink(store.whatsapp, "") : null}
        conditions={quote.conditions}
        paper={{
          mark: (
            <>
              <StoreMark store={store} /> {!store.logoUrl && store.name}
            </>
          ),
          store: store.name,
          contact: [store.phone || store.whatsapp, store.email].filter(Boolean).join(" · ") || null,
          by,
          message: quote.message,
          signature,
          facts,
          url: storePublicUrl(store, `/orcamento/${quote.token}`),
        }}
      />
    </main>
  );
}

/** Recado da agência: as palavras acendem conforme a leitura (sem suporte no navegador, o texto fica normal). */
function Letter({ text }: { text: string }) {
  const parts = text.split(/(\s+)/);
  return (
    <p className="letter max-w-[26ch] whitespace-pre-line text-[clamp(1.9rem,5vw,4.25rem)] font-medium leading-[1.12] tracking-[-0.045em]">
      {parts.map((w, i) => (w.trim() && parts.length < 240 ? <span key={i}>{w}</span> : w))}
    </p>
  );
}

/** Primeiro nome de quem montou o orçamento. */
async function authorName(id: string | null): Promise<string | null> {
  if (!id) return null;
  const [u] = await db.select({ name: affiliateUsers.name }).from(affiliateUsers).where(eq(affiliateUsers.id, id));
  return u ? callName(u.name) : null;
}
