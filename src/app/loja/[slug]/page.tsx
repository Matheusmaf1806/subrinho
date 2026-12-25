import type { Metadata } from "next";
import { Suspense } from "react";
import Link from "next/link";
import { db } from "@/server/db";
import { adaptersFor } from "@/server/suppliers/registry";
import { INSURANCE_REGIONS } from "@/server/suppliers/mock/single-page";
import { fit, photo } from "@/lib/images";
import { noEmDash } from "@/lib/text";
import { getStore, getStorePricing, storeBase, storeBrand } from "./_lib/store";
import { storeInsight } from "./_lib/insight";
import { storeCategories } from "./_lib/categories";
import { ChipSearch, InsuranceSearch, LodgingSearch, TicketsSearch } from "./_components/search-forms";
import { StoreHero } from "./_components/store-hero";
import type { Category } from "@/server/db/schema";
import { paymentProvider } from "@/server/payments/provider";
import { getSettings } from "@/server/settings";
import { parseSearch, supplierParams } from "./_components/search-params";
import { CityGrid } from "./_components/home/city-grid";
import { Agency } from "./_components/home/agency";
import { Manifesto } from "./_components/home/manifesto";
import { ShelfSkeleton } from "./_components/home/shelf";
import { HotelsShelf, HousesShelf, TicketsShelf, type ShelfCtx } from "./_components/home/shelves";
import { Faq } from "./_components/faq";
import { JsonLd } from "./_components/json-ld";
import { homeFaq } from "./_lib/faqs";
import { agencyLd, pageMeta } from "./_lib/seo";

/** Cidades que abrem as abas de ingressos (nome igual ao da busca). */
/** Respiro entre os blocos: menor que nas outras páginas, para sempre haver produto à vista. */
const GAP = "mt-14 sm:mt-20";
const CITIES = ["Paris", "Roma", "Orlando", "Lisboa", "Nova York", "Florença"];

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
  const dest = (cat: Parameters<typeof adaptersFor>[0]) => [...new Set(adaptersFor(cat).flatMap((a) => a.destinations().map((x) => x.name)))];

  const cats = await storeCategories();
  const live = new Set(cats.live.map((c) => c.category));
  const shelf: ShelfCtx = { store, ctx, reveal, sb, d, minDate };
  const pixAvailable = paymentProvider().pixAvailable;
  const settings = await getSettings(db);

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
    return { key: c.slug, label: c.short, icon: <Icon className="h-5 w-5" />, content };
  });

  return (
    <main>
      <JsonLd graph={agencyLd(store)} />
      {/* ───────── Topo: banner de fotos + busca ───────── */}
      <StoreHero base={sb} name={store.name} lines={brand.heroLines} tabs={tabs} pixAvailable={pixAvailable} maxInstallments={settings.maxInstallments} />

      {/* ───────── Produtos ───────── */}
      {live.has("TICKETS") && (
        <Suspense fallback={<ShelfSkeleton title="Ingressos e passeios" tabs className="mt-8 sm:mt-10" />}>
          <TicketsShelf s={shelf} first={CITIES} className="mt-8 sm:mt-10" />
        </Suspense>
      )}
      <Manifesto className={GAP} />
      {live.has("LODGING") && (
        <Suspense fallback={<ShelfSkeleton title="Hotéis" tabs className={GAP} />}>
          <HotelsShelf s={shelf} className={GAP} />
        </Suspense>
      )}
      <CityGrid base={sb} className={GAP} />
      {live.has("HOUSES") && (
        <Suspense fallback={<ShelfSkeleton title="Casas em Orlando" tabs={false} className={GAP} />}>
          <HousesShelf s={shelf} className={GAP} />
        </Suspense>
      )}
      {live.has("CHIP") && (
        <section aria-labelledby="internet" className={`mx-auto max-w-[1440px] px-4 sm:px-8 ${GAP}`}>
          <div className="group relative grid overflow-hidden rounded-card bg-ink text-white sm:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
            <div className="flex flex-col items-start justify-center p-6 sm:p-10">
              <h2 id="internet" className="max-w-[16ch] text-balance text-[clamp(1.85rem,3vw,2.6rem)] font-semibold leading-[1.02] tracking-[-0.035em]">Internet no celular durante a viagem</h2>
              <p className="mt-3 max-w-md text-[16px] leading-relaxed text-white/85 sm:text-[17px]">Um chip digital, sem trocar o seu. Você instala em casa e já chega conectado.</p>
              <Link href={`${sb}/chip`} className="mt-6 inline-flex h-12 items-center rounded-full bg-accent px-7 text-[16px] font-semibold text-accent-fg transition after:absolute after:inset-0 after:content-[''] hover:brightness-110">
                Ver planos de internet
              </Link>
            </div>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img {...fit(photo("phoneTrevi", 960, 560), "(max-width: 639px) 92vw, 700px", 1280)} alt="" loading="lazy" className="h-52 w-full object-cover transition duration-700 group-hover:scale-[1.03] max-sm:order-first sm:h-full sm:max-h-[340px]" />
          </div>
        </section>
      )}

      {/* ───────── A agência e as dúvidas ───────── */}
      <Agency name={store.name} whatsapp={store.whatsapp} max={settings.maxInstallments} pix={pixAvailable} className={GAP} />
      <Faq small title="Dúvidas de quem compra" items={homeFaq({ base: sb, max: settings.maxInstallments, pix: pixAvailable, chip: live.has("CHIP") })} className={GAP} />
    </main>
  );
}
