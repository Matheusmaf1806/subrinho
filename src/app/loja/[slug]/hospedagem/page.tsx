import { db } from "@/server/db";
import { productRef } from "@/server/suppliers/refs";
import { searchCatalogLive, type PricedSummary } from "@/server/catalog";
import { adaptersFor } from "@/server/suppliers/registry";
import { POPULAR_DESTINATIONS } from "@/server/suppliers/hotels/popular";
import { SupplierError } from "@/server/suppliers/types";
import { Alert } from "@/components/ui";
import { date, paxSummary } from "@/lib/format";
import { daysBetween } from "@/lib/tz";
import { parseHotelFilters, patchFor, type HotelVM } from "@/lib/hotel-filters";
import { HOTEL_PLACES, hotelsOffered, placeOf } from "@/lib/hotel-places";
import { pixOn, shown } from "../_lib/pay";
import { DestinationExplorer } from "./_components/destination-explorer";
import { HotelExplorer } from "./_components/hotel-explorer";
import { categoryAvailable } from "../_lib/categories";
import { ComingSoon } from "../_components/coming-soon";
import { getStore, getStorePricing, storeBase } from "../_lib/store";
import { explicitFrom, quickContext } from "../_lib/quick";
import { storeInsight } from "../_lib/insight";
import { LodgingSearch } from "../_components/search-forms";
import { lodgingQuery, parseSearch, supplierParams } from "../_components/search-params";
import { ListingHeader, NoResults } from "../_components/listing";
import { photo } from "@/lib/images";
import { getSettings } from "@/server/settings";
import { Faq } from "../_components/faq";
import { JsonLd } from "../_components/json-ld";
import { lodgingFaq } from "../_lib/faqs";
import { breadcrumbLd, listLd, pageMeta } from "../_lib/seo";
import { MobileSearchToggle } from "../_components/search-toggle";

const shortDate = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString("pt-BR", { day: "2-digit", month: "short", timeZone: "UTC" }).replace(".", "");

/** Destino do buscador: só os que conhecemos (o resto continua funcionando, sem página própria). */
const known = (raw: Record<string, string>) => {
  const p = raw.dest || raw.destino ? placeOf(raw.dest ?? "", raw.destino ?? "") : null;
  return p ? (HOTEL_PLACES.find((x) => x.id === p.id) ?? null) : null;
};
const placePath = (p: { id: string; name: string }) => `/hospedagem?${new URLSearchParams({ destino: p.name, dest: `p:${p.id}` })}`;

export async function generateMetadata({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<Record<string, string>> }) {
  const store = await getStore((await params).slug);
  const raw = await searchParams;
  const p = known(raw);
  return p
    ? pageMeta(store, { path: placePath(p), title: `Hotéis em ${p.name}`, description: `Hotéis em ${p.name}, ${p.country}, com preço em reais por noite e total: mapa, filtros, distância dos pontos turísticos e pagamento parcelado.`, image: photo(p.image, 1200, 630) })
    : pageMeta(store, { path: "/hospedagem", title: "Hotéis no mundo todo", description: "Hotéis no mundo todo com preço em reais: compare por noite e pelo total, veja no mapa, filtre por estrelas, café da manhã e cancelamento, e parcele.", image: photo("palmPool", 1200, 630), index: !(raw.dest || raw.destino) });
}
// Busca em vários fornecedores em paralelo (a GGT pode levar até ~15 s em destinos grandes).
export const maxDuration = 60;

/** O que cada cartão precisa: preço já no valor que a loja mostra; fornecedor nunca vai para o navegador. */
function toVM(p: PricedSummary, nights: number, hrefOf: (ref: string) => string): HotelVM {
  const ref = productRef(p.supplierCode, p.productId);
  const total = Number(shown(p.price).toString());
  const c = p.price.commission;
  return {
    ref,
    href: hrefOf(ref),
    title: p.title,
    area: p.area ?? null,
    destination: p.destination,
    image: p.imageUrl ?? null,
    stars: p.stars ?? null,
    rating: p.rating ?? null,
    breakfast: !!p.perks?.breakfast,
    refundable: !!p.perks?.refundable,
    total,
    night: total / Math.max(1, nights),
    plan: { count: p.price.plan.count, value: Number(p.price.plan.installment.toString()) },
    geo: p.geo ?? null,
    ...(c ? { commission: { amount: Number(c.amount.toString()), pct: Number(c.pct.toString()) } } : {}),
  };
}

export default async function LodgingPage({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<Record<string, string>> }) {
  const store = await getStore((await params).slug);
  const sb = await storeBase(store);
  // categoria sem fornecedor com API real: nada de catálogo de exemplo
  if (!(await categoryAvailable("LODGING"))) return <ComingSoon title="Hospedagem" base={(sb || "/")} />;
  const ctx = await getStorePricing(store.id);
  const reveal = await storeInsight(store.id);
  const raw = await searchParams;
  const { d, minDate } = parseSearch(raw);
  const quick = await quickContext(store, d, minDate, explicitFrom(raw));
  const base = `${sb}/hospedagem`;
  const live = adaptersFor("LODGING").some((a) => a.live);
  const searched = !!(d.destino || d.dest);
  const failures: { code: string; message: string | null }[] = [];
  const { first: results, rest } =
    searched || !live
      ? await searchCatalogLive(db, ctx, "LODGING", supplierParams(d, "lodging"), {
      reveal,
          onError: (code, e) => failures.push({ code, message: e instanceof SupplierError && !("detail" in e) ? e.message : null }),
        })
      : { first: [], rest: null };
  const nights = daysBetween(d.checkin, d.checkout);
  const q = lodgingQuery(d);
  const destinations = [...new Set(adaptersFor("LODGING").flatMap((a) => a.destinations().map((x) => x.name)))];
  const note = `${nights} noite${nights > 1 ? "s" : ""} · ${paxSummary({ rooms: d.quartos, adults: d.adultos, children: d.criancas })}`;
  const place = placeOf(d.dest, d.destino);
  const vm = (r: PricedSummary) => toVM(r, nights, (ref) => `${base}/${ref}?${q}`);
  const hotels = results.map(vm);
  // a página abre com o que já existe; a lista completa e atual chega depois, sem recarregar
  const more = rest?.then((full) => patchFor(hotels, full.map(vm), failures.length > 0)) ?? null;
  const withPhoto = new Set(HOTEL_PLACES.map((p) => p.id));
  const userMessage = failures.find((f) => f.message)?.message;

  return (
    <main>
      <JsonLd graph={[breadcrumbLd(store, [{ name: "Hospedagem", path: "/hospedagem" }, ...(known(raw) ? [{ name: known(raw)!.name, path: placePath(known(raw)!) }] : [])]), ...(results.length ? [listLd(store, "Hotéis", "hospedagem", results.slice(0, 24))] : [])]} />
      {searched ? (
        <ListingHeader compact crumb={{ href: `${sb}/hospedagem`, label: "Hospedagem" }} title={d.destino ? `Hotéis em ${d.destino.split(",")[0]}` : "Hotéis"}>
          <MobileSearchToggle summary={d.destino || "Hotéis"} detail={`${shortDate(d.checkin)} – ${shortDate(d.checkout)} · ${note}`}>
            <LodgingSearch action={base} d={d} destinations={destinations} minDate={minDate} />
          </MobileSearchToggle>
        </ListingHeader>
      ) : (
        <ListingHeader image="infinityPool" title="Acorde em outro lugar." subtitle="Hotéis no mundo todo, com as tarifas comparadas para mostrar o melhor preço da sua estadia.">
          <LodgingSearch action={base} d={d} destinations={destinations} minDate={minDate} />
        </ListingHeader>
      )}
      <div className="mx-auto max-w-[1440px] px-4 pb-8 pt-6 sm:px-8 sm:pt-10">
        {!searched && live ? (
          <DestinationExplorer base={base} query={lodgingQuery(d, { destino: "", dest: "" })} others={POPULAR_DESTINATIONS.filter((p) => !withPhoto.has(p.id) && hotelsOffered(p.id)).map((p) => ({ id: p.id, label: p.label }))} />
        ) : results.length === 0 ? (
          failures.length > 0 && !userMessage ? (
            <Alert tone="warning">Não conseguimos consultar os hotéis agora. Tente novamente em instantes.</Alert>
          ) : userMessage ? (
            <Alert tone="warning">{userMessage}</Alert>
          ) : (
            <NoResults what="hotel" />
          )
        ) : (
          <>
            {failures.length > 0 && <Alert tone="info" className="mb-6">Parte dos hotéis não carregou agora. Atualize em instantes para ver todos.</Alert>}
            <HotelExplorer key={q} hotels={hotels} more={more} initial={parseHotelFilters(raw)} landmarks={place?.landmarks ?? []} nights={nights} pix={pixOn()} quick={quick} summary={`${date(d.checkin)} a ${date(d.checkout)} · ${note}`} />
          </>
        )}
      </div>
      <Faq title="Reserve sabendo de tudo." mark="de tudo." sub="As respostas que evitam surpresa na recepção." items={lodgingFaq({ base: sb, max: (await getSettings(db)).maxInstallments, pix: pixOn() })} className="mt-20" />
    </main>
  );
}
