import type { Metadata } from "next";
import { Suspense } from "react";
import Link from "next/link";
import { db } from "@/server/db";
import { productRef } from "@/server/suppliers/refs";
import { searchCatalog, type PricedSummary } from "@/server/catalog";
import { brl } from "@/lib/format";
import { adaptersFor } from "@/server/suppliers/registry";
import { INSURANCE_REGIONS } from "@/server/suppliers/mock/single-page";
import { cn } from "@/components/ui";
import { photo, type PhotoKey } from "@/lib/images";
import { noEmDash } from "@/lib/text";
import { getStore, getStorePricing, storeBase, storeBrand } from "./_lib/store";
import { quickContext } from "./_lib/quick";
import { storeInsight } from "./_lib/insight";
import { storeCategories } from "./_lib/categories";
import { ChipSearch, InsuranceSearch, LodgingSearch, TicketsSearch } from "./_components/search-forms";
import { StoreHero } from "./_components/store-hero";
import type { Category } from "@/server/db/schema";
import { paymentProvider } from "@/server/payments/provider";
import { getSettings } from "@/server/settings";
import { MessageCircle } from "lucide-react";
import { SectionTitle } from "./_components/journal";
import { parseSearch, supplierParams, toQuery } from "./_components/search-params";
import { ProductCard } from "./_components/product-card";
import { CategoryBento } from "./_components/home/category-bento";
import { DestinationStage, type StageCity } from "./_components/home/destination-stage";
import { Faq } from "./_components/faq";
import { JsonLd } from "./_components/json-ld";
import { homeFaq } from "./_lib/faqs";
import { agencyLd, pageMeta } from "./_lib/seo";
import { iconicFirst } from "./_lib/tickets";
import { HousesShowcase } from "./_components/home/houses-showcase";
import { TrustBento } from "./_components/home/trust-bento";
import { guideOf } from "@/lib/destinations";
import { HOTEL_PLACES, kmBetween } from "@/lib/hotel-places";
import { HowItWorks } from "./_components/home/how-it-works";

/** Cidades do palco "Para onde vamos?" (nome igual ao da busca). */
const DESTINATIONS: { name: string; image: PhotoKey; country: string; tz: string; hotel: string }[] = [
  { name: "Roma", image: "colosseum", country: "Itália", tz: "Europe/Rome", hotel: "roma" },
  { name: "Orlando", image: "castle2", country: "Estados Unidos", tz: "America/New_York", hotel: "orlando" },
  { name: "Paris", image: "eiffel", country: "França", tz: "Europe/Paris", hotel: "paris" },
  { name: "Lisboa", image: "lisbon", country: "Portugal", tz: "Europe/Lisbon", hotel: "lisboa" },
  { name: "Nova York", image: "nycSkyline", country: "Estados Unidos", tz: "America/New_York", hotel: "nova-york" },
  { name: "Florença", image: "florence", country: "Itália", tz: "Europe/Rome", hotel: "florenca" },
];
/** Vitrine curta: no celular desliza de lado (a página não vira uma coluna sem fim); depois, grade. */
const ROW = "no-scrollbar -mx-4 flex snap-x scroll-px-4 gap-4 overflow-x-auto px-4 pb-4 sm:mx-0 sm:grid sm:grid-cols-2 sm:gap-x-5 sm:gap-y-10 sm:overflow-visible sm:p-0 lg:grid-cols-4 max-sm:[&>*]:w-[80%] max-sm:[&>*]:shrink-0 max-sm:[&>*]:snap-start";
const SAO_PAULO = { lat: -23.55, lng: -46.63 };

const OFFER: Partial<Record<Category, string>> = { TICKETS: "ingressos", LODGING: "hotéis", HOUSES: "casas de temporada", INSURANCE: "seguro viagem", CHIP: "chip internacional" };

/** "Ingressos, hotéis e casas de temporada no mesmo carrinho…" — só o que a loja vende (descrição da página). */
function defaultSubtitle(name: string, live: Category[]) {
  const items = live.map((c) => OFFER[c]).filter((x): x is string => !!x);
  const list = items.length > 1 ? `${items.slice(0, -1).join(", ")} e ${items.at(-1)}` : (items[0] ?? "Sua viagem");
  return `${list.charAt(0).toUpperCase()}${list.slice(1)} no mesmo carrinho, com preço confirmado na hora e o atendimento da ${name}.`;
}

/** Descrição da página inicial (Google e link compartilhado): o subtítulo da agência ou um resumo do que a loja vende. */
export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const store = await getStore((await params).slug);
  const cats = await storeCategories();
  const description = noEmDash(store.heroSubtitle?.trim()) || defaultSubtitle(store.name, cats.live.map((c) => c.category));
  const sells = cats.live.map((c) => OFFER[c.category]).filter((x): x is string => !!x);
  const list = sells.length > 1 ? `${sells.slice(0, -1).join(", ")} e ${sells.at(-1)}` : (sells[0] ?? "viagens");
  return pageMeta(store, { path: "", title: `${store.name}: ${list}`, absolute: true, description, image: store.heroImageUrl });
}

export default async function StoreHome({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const store = await getStore(slug);
  const sb = await storeBase(store);
  const ctx = await getStorePricing(store.id);
  const reveal = await storeInsight(store.id);
  const base = (sb || "/");
  const brand = storeBrand(store);
  const { d, minDate } = parseSearch({});
  const quick = await quickContext(store, d, minDate);
  const dest = (cat: Parameters<typeof adaptersFor>[0]) => [...new Set(adaptersFor(cat).flatMap((a) => a.destinations().map((x) => x.name)))];

  const cats = await storeCategories();
  const live = new Set(cats.live.map((c) => c.category));
  const [tickets, hotels] = await Promise.all([
    live.has("TICKETS") ? searchCatalog(db, ctx, "TICKETS", supplierParams(d, "tickets"), { reveal }) : Promise.resolve([]),
    live.has("LODGING") ? searchCatalog(db, ctx, "LODGING", supplierParams(d, "lodging"), { reveal }) : Promise.resolve([]),
  ]);

  const pixAvailable = paymentProvider().pixAvailable;
  const settings = await getSettings(db);

  // blocos das categorias: menor preço da busca que já está na página, e atalhos só para cidades que a categoria atende
  const show = (p?: PricedSummary) => (p ? brl(pixAvailable ? p.price.pix : p.price.installment) : null);
  const from: Record<string, string | null> = { ingressos: show(tickets[0]), hospedagem: show(hotels[0]) };
  const names = DESTINATIONS.map((x) => x.name);
  const served = (cat: "TICKETS" | "HOUSES") => {
    const known = dest(cat);
    return names.filter((n) => known.includes(n));
  };
  const cities: Record<string, string[]> = { ingressos: served("TICKETS"), hospedagem: names, casas: served("HOUSES") };

  // palco: cada cidade só mostra o que a loja vende e atende lá
  const stage: StageCity[] = DESTINATIONS.map((x) => {
    const place = HOTEL_PLACES.find((p) => p.id === x.hotel)!;
    return {
      name: x.name,
      country: x.country,
      image: x.image,
      tz: x.tz,
      km: kmBetween(SAO_PAULO, place),
      links: [
        ...(live.has("TICKETS") && cities.ingressos.includes(x.name) ? [{ label: "Ver ingressos", href: `${sb}/ingressos?${toQuery({ destino: x.name })}` }] : []),
        ...(live.has("LODGING") ? [{ label: "Hotéis", href: `${sb}/hospedagem?${new URLSearchParams({ destino: x.name, dest: `p:${x.hotel}` })}` }] : []),
        ...(live.has("HOUSES") && cities.casas.includes(x.name) ? [{ label: "Casas", href: `${sb}/casas?${toQuery({ destino: x.name })}` }] : []),
        ...(guideOf(x.hotel) ? [{ label: "Guia", href: `${sb}/destinos/${x.hotel}` }] : []),
      ],
    };
  }).filter((x) => x.links.length > 0);

  const tabs = cats.live.map((c) => {
    const Icon = c.icon;
    const action = `${base}/${c.slug}`;
    const content =
      c.category === "TICKETS" ? (
        <TicketsSearch action={action} d={d} destinations={dest("TICKETS")} minDate={minDate} />
      ) : c.category === "LODGING" ? (
        <LodgingSearch action={action} d={d} destinations={dest("LODGING")} minDate={minDate} />
      ) : c.category === "HOUSES" ? (
        <LodgingSearch action={action} d={d} destinations={dest("HOUSES")} minDate={minDate} houses />
      ) : c.category === "INSURANCE" ? (
        <InsuranceSearch action={action} d={d} regions={INSURANCE_REGIONS} minDate={minDate} />
      ) : (
        <ChipSearch action={action} d={d} destinations={dest("CHIP")} />
      );
    return { key: c.slug, label: c.short, icon: <Icon className="h-4 w-4" />, content };
  });

  return (
    <main>
      <JsonLd graph={agencyLd(store)} />
      {/* ───────── Topo: banner de fotos + busca ───────── */}
      <StoreHero name={store.name} lines={brand.heroLines} tabs={tabs} pixAvailable={pixAvailable} maxInstallments={settings.maxInstallments} />

      {/* ───────── Categorias (bento) ───────── */}
      <section className="mx-auto mt-24 max-w-[1440px] px-4 sm:px-8">
        <SectionTitle eyebrow="Monte a viagem" title="Tudo para a viagem, em um só carrinho." mark="um só carrinho." />
        <CategoryBento base={sb} categories={cats.live} prices={from} cities={cities} />
      </section>

      {/* ───────── Para onde vamos? ───────── */}
      {stage.length > 1 && (
        <section aria-label="Para onde vamos?" className="mx-auto mt-24 max-w-[1440px] px-4 sm:px-8">
          <DestinationStage cities={stage} />
        </section>
      )}

      {/* ───────── Ingressos ───────── */}
      {tickets.length > 0 && (
        <section className="mx-auto mt-28 max-w-[1440px] px-4 sm:px-8">
          <SectionTitle eyebrow="Para começar" title="Ingressos e experiências" mark="experiências" href={`${base}/ingressos`} />
          <div className={ROW}>
            {iconicFirst(tickets).slice(0, 4).map((p, i) => (
              <div key={productRef(p.supplierCode, p.productId)} data-reveal style={{ "--i": i } as React.CSSProperties}>
                <ProductCard p={p} href={`${base}/ingressos/${productRef(p.supplierCode, p.productId)}`} note="adulto" quick={quick} />
              </div>
            ))}
          </div>
        </section>
      )}

      {/* ───────── Casas em Orlando (chega depois, sem segurar a página) ───────── */}
      {live.has("HOUSES") && (
        <Suspense fallback={null}>
          <HousesShowcase ctx={ctx} d={d} base={`${sb}/casas`} />
        </Suspense>
      )}

      {/* ───────── Hotéis (com API real, a vitrine precisa de destino: a seção some) ───────── */}
      {hotels.length > 0 && (
        <section className="mx-auto mt-28 max-w-[1440px] px-4 sm:px-8">
          <SectionTitle eyebrow="Onde ficar" title="Hotéis em destaque" mark="destaque" href={`${base}/hospedagem`} />
          <div className={ROW}>
            {hotels.slice(0, 4).map((p, i) => (
              <div key={productRef(p.supplierCode, p.productId)} data-reveal style={{ "--i": i } as React.CSSProperties}>
                <ProductCard p={p} href={`${base}/hospedagem/${productRef(p.supplierCode, p.productId)}`} note="5 noites" quick={quick} />
              </div>
            ))}
          </div>
        </section>
      )}

      {/* ───────── Parcelas, atendimento e conferência ───────── */}
      <section className="mx-auto mt-28 max-w-[1440px] px-4 sm:px-8">
        <SectionTitle title="Viajar é bom. Comprar também devia ser." mark="devia ser." />
        <TrustBento store={store.name} max={settings.maxInstallments} pix={pixAvailable} />
      </section>

      {/* ───────── Como funciona ───────── */}
      <section className="mx-auto mt-28 max-w-[1440px] px-4 sm:px-8">
        <SectionTitle eyebrow="Como funciona" title="Da busca ao embarque em 4 passos." mark="4 passos." />
        <HowItWorks max={settings.maxInstallments} pix={pixAvailable} />
      </section>

      {/* ───────── Dúvidas ───────── */}
      <Faq title="Antes de fazer as malas." mark="as malas." sub={`As dúvidas mais comuns de quem compra na ${store.name}.`} items={homeFaq({ base: sb, max: settings.maxInstallments, pix: pixAvailable, chip: live.has("CHIP") })} />

      {/* ───────── Fale com a agência ───────── */}
      {store.whatsapp && (
        <section className="mx-auto mt-28 max-w-[1440px] px-4 sm:px-8">
          <div data-reveal className="relative overflow-hidden rounded-[2.5rem] bg-ink px-8 py-12 text-white sm:px-14 sm:py-16">
            <div className="grid-paper grid-paper-light pointer-events-none absolute inset-0 [--fade-at:80%_40%]" aria-hidden />
            <div className="pointer-events-none absolute -right-20 -top-20 h-80 w-80 rounded-full bg-accent opacity-25 blur-[90px]" aria-hidden />
            {/* fotos quadradas sobrepostas em leque */}
            <div className="pointer-events-none absolute right-12 top-1/2 hidden h-64 w-[380px] -translate-y-1/2 lg:block xl:right-20" aria-hidden>
              {(["vernazza", "colosseum", "eiffel"] as const).map((k, i) => (
                <div
                  key={k}
                  className={cn(
                    "absolute top-1/2 h-44 w-44 -translate-y-1/2 overflow-hidden rounded-2xl bg-white p-1.5 shadow-[0_30px_60px_-25px_rgba(0,0,0,0.8)] transition duration-500",
                    ["left-0 -rotate-[8deg]", "left-[100px] z-10 rotate-[2deg] scale-110", "left-[205px] rotate-[9deg]"][i],
                  )}
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={photo(k, 320, 320)} alt="" className="h-full w-full rounded-xl object-cover" loading="lazy" />
                </div>
              ))}
            </div>
            <div className="relative max-w-2xl">
              <p className="text-[13px] font-semibold uppercase tracking-[0.16em] text-white/50">Atendimento {store.name}</p>
              <p className="mt-4 text-[clamp(2rem,4.2vw,3.5rem)] font-semibold leading-[1.02] tracking-[-0.045em]">
                Quer ajuda para montar a viagem? <span className="text-accent">A gente monta junto.</span>
              </p>
              <a
                href={`https://wa.me/${store.whatsapp.replace(/\D/g, "")}`}
                target="_blank"
                rel="noreferrer"
                className="shine mt-8 inline-flex h-14 items-center gap-2 rounded-full bg-accent px-7 text-[15px] font-semibold text-accent-fg transition hover:brightness-110"
              >
                <MessageCircle className="h-5 w-5" aria-hidden /> Falar no WhatsApp
              </a>
            </div>
          </div>
        </section>
      )}
    </main>
  );
}
