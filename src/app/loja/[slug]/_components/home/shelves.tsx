/** As fileiras da página inicial. Cada uma busca o que mostra, e some se não houver o que vender. */
import { addDays, daysBetween } from "@/lib/tz";
import { fit, photo } from "@/lib/images";
import { HOTEL_PLACES, hotelsOffered } from "@/lib/hotel-places";
import { valueScores, type HotelVM } from "@/lib/hotel-filters";
import { db } from "@/server/db";
import { searchCatalog, searchCatalogReady, type PricedSummary, type Reveal } from "@/server/catalog";
import { productRef } from "@/server/suppliers/refs";
import { quickContext } from "../../_lib/quick";
import { shown } from "../../_lib/pay";
import type { Store, getStorePricing } from "../../_lib/store";
import { iconicFirst } from "../../_lib/tickets";
import { lodgingQuery, supplierParams, toQuery, type parseSearch } from "../search-params";
import { Shelf, type ShelfTab } from "./shelf";
import { ShelfCard } from "./shelf-card";

export type ShelfCtx = {
  store: Store;
  ctx: Awaited<ReturnType<typeof getStorePricing>>;
  reveal: Reveal;
  /** Endereço da loja ("" no domínio próprio). */
  sb: string;
  d: ReturnType<typeof parseSearch>["d"];
  minDate: string;
};

const PER_TAB = 9;
/** Menos que isso não enche a fileira no computador. */
const MIN_TAB = 4;
const refOf = (p: PricedSummary) => productRef(p.supplierCode, p.productId);

/** Só com foto, e sem repetir a mesma. */
function withPhoto(list: PricedSummary[]) {
  const seen = new Set<string>();
  return list.filter((p) => p.imageUrl && !seen.has(p.imageUrl) && seen.add(p.imageUrl));
}

/** Ingressos: os lugares famosos primeiro e, nas outras abas, as cidades com mais opções. */
export async function TicketsShelf({ s, first, className }: { s: ShelfCtx; /** Cidades que abrem a lista de abas. */ first: string[]; className?: string }) {
  const [list, quick] = await Promise.all([searchCatalog(db, s.ctx, "TICKETS", supplierParams(s.d, "tickets"), { reveal: s.reveal }), quickContext(s.store, s.d, s.minDate)]);
  const all = withPhoto(list);
  const base = `${s.sb}/ingressos`;
  const cards = (items: PricedSummary[]) => iconicFirst(items).slice(0, PER_TAB).map((p) => ({ key: refOf(p), node: <ShelfCard p={p} href={`${base}/${refOf(p)}`} quick={quick} /> }));
  const cities = new Map<string, PricedSummary[]>();
  for (const p of all) if (p.destination) cities.set(p.destination, [...(cities.get(p.destination) ?? []), p]);
  const at = (name: string) => (first.includes(name) ? first.indexOf(name) : first.length);
  const top = [...cities].filter(([, l]) => l.length >= MIN_TAB).sort((a, b) => at(a[0]) - at(b[0]) || b[1].length - a[1].length).slice(0, 7);
  const tabs: ShelfTab[] = [
    { key: "famosos", label: "Mais famosos", href: base, more: "Ver todos os ingressos", cards: cards(all) },
    ...(top.length > 1 ? top.map(([name, l]) => ({ key: name, label: name, href: `${base}?${toQuery({ destino: name })}`, more: `Ver todos em ${name}`, cards: cards(l) })) : []),
  ].filter((t) => t.cards.length > 0);
  return <Shelf title="Ingressos e passeios" note={tabs.length > 1 ? "Histórias para contar na volta. Escolha a cidade." : "Histórias para contar na volta."} tabs={tabs} className={className} />;
}

const HOTEL_CITIES = ["orlando", "paris", "roma", "lisboa", "nova-york"];

/** Hotéis: usa a lista já guardada de cada cidade (preparada todo dia), sem esperar o fornecedor. */
export async function HotelsShelf({ s, className }: { s: ShelfCtx; className?: string }) {
  const nights = daysBetween(s.d.checkin, s.d.checkout);
  const base = `${s.sb}/hospedagem`;
  const quick = await quickContext(s.store, s.d, s.minDate);
  const found = await Promise.all(
    HOTEL_PLACES.filter((p) => HOTEL_CITIES.includes(p.id) && hotelsOffered(p.id)).map(async (place): Promise<ShelfTab> => {
      const q = lodgingQuery(s.d, { destino: place.name, dest: `p:${place.id}` });
      const list = withPhoto(await searchCatalogReady(db, s.ctx, "LODGING", supplierParams({ ...s.d, destino: place.name, dest: `p:${place.id}` }, "lodging"), { reveal: s.reveal }));
      // a mesma ordem "Recomendados" da página de hotéis
      const score = valueScores(
        list.map((p): HotelVM => {
          const total = Number(shown(p.price).toString());
          return { ref: refOf(p), href: "", title: p.title, area: null, destination: p.destination, image: p.imageUrl ?? null, stars: p.stars ?? null, rating: null, breakfast: !!p.perks?.breakfast, refundable: !!p.perks?.refundable, total, night: total / nights, plan: { count: 1, value: total }, geo: p.geo ?? null };
        }),
        place.landmarks,
      );
      const best = [...list].sort((a, b) => (score.get(refOf(b)) ?? 0) - (score.get(refOf(a)) ?? 0)).slice(0, PER_TAB);
      return { key: place.id, label: place.name, href: `${base}?${q}`, more: `Ver todos em ${place.name}`, cards: best.map((p) => ({ key: refOf(p), node: <ShelfCard p={p} href={`${base}/${refOf(p)}?${q}`} quick={quick} nights={nights} /> })) };
    }),
  );
  const tabs = found.filter((t) => t.cards.length >= MIN_TAB).sort((a, b) => HOTEL_CITIES.indexOf(a.key) - HOTEL_CITIES.indexOf(b.key));
  return <Shelf title="Hotéis" note={`Lugares para acordar sem pressa. Preços para 2 adultos, ${nights} noites a partir de ${dayMonth(s.d.checkin)}.`} tabs={tabs} className={className} />;
}

const dayMonth = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString("pt-BR", { day: "numeric", month: "long", timeZone: "UTC" });
const HOUSE_NIGHTS = 7;

/** Casas em Orlando: entre as mais em conta, primeiro as com piscina e mais quartos. */
export async function HousesShelf({ s, className }: { s: ShelfCtx; className?: string }) {
  const d = { ...s.d, checkout: addDays(s.d.checkin, HOUSE_NIGHTS), destino: "Orlando" };
  const [list, quick] = await Promise.all([searchCatalog(db, s.ctx, "HOUSES", supplierParams(d, "houses"), { onError: () => {}, reveal: s.reveal }).catch(() => [] as PricedSummary[]), quickContext(s.store, d, s.minDate)]);
  const best = withPhoto(list)
    .slice(0, 18)
    .sort((a, b) => Number(b.house?.privatePool ?? 0) - Number(a.house?.privatePool ?? 0) || (b.house?.bedrooms ?? 0) - (a.house?.bedrooms ?? 0))
    .slice(0, PER_TAB);
  if (best.length < 3) return null;
  const base = `${s.sb}/casas`;
  const q = toQuery({ checkin: d.checkin, checkout: d.checkout, adultos: d.adultos, criancas: d.criancas });
  const tab: ShelfTab = { key: "orlando", label: "Orlando", href: `${base}?${toQuery({ destino: "Orlando", checkin: d.checkin, checkout: d.checkout, adultos: d.adultos })}`, more: "Ver todas as casas", cards: best.map((p) => ({ key: refOf(p), node: <ShelfCard p={p} href={`${base}/${refOf(p)}?${q}`} quick={quick} nights={HOUSE_NIGHTS} /> })) };
  const cover = (
    <>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img {...fit(photo("villaPool", 1600, 760), "(max-width: 1440px) 100vw, 1376px")} alt="" loading="lazy" className="absolute inset-0 -z-20 h-full w-full object-cover object-[50%_72%]" />
      <span aria-hidden className="absolute inset-0 -z-10 bg-[linear-gradient(to_right,rgba(0,0,0,.8),rgba(0,0,0,.5)_38%,transparent_72%)] max-sm:bg-[linear-gradient(to_top,rgba(0,0,0,.85),rgba(0,0,0,.6)_60%,rgba(0,0,0,.1))]" />
      <span className="absolute right-4 top-3 text-[14px] text-white [text-shadow:0_1px_6px_rgb(0_0_0/.9)]">Foto ilustrativa</span>
    </>
  );
  return <Shelf title="Em Orlando, a família inteira na mesma casa." note={`Casas inteiras, preços para ${HOUSE_NIGHTS} noites a partir de ${dayMonth(d.checkin)}.`} tabs={[tab]} cover={cover} className={className} />;
}
