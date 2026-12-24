import { db } from "@/server/db";
import { productRef } from "@/server/suppliers/refs";
import { searchCatalog, type PricedSummary } from "@/server/catalog";
import { adaptersFor } from "@/server/suppliers/registry";
import { POPULAR_DESTINATIONS } from "@/server/suppliers/hotels/popular";
import { SupplierError } from "@/server/suppliers/types";
import { Alert } from "@/components/ui";
import { date, paxSummary } from "@/lib/format";
import { daysBetween } from "@/lib/tz";
import { parseHotelFilters, type HotelVM } from "@/lib/hotel-filters";
import { HOTEL_PLACES, placeOf } from "@/lib/hotel-places";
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
import { MobileSearchToggle } from "../_components/search-toggle";

const shortDate = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString("pt-BR", { day: "2-digit", month: "short", timeZone: "UTC" }).replace(".", "");

export const metadata = { title: "Hospedagem" };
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
  const results =
    searched || !live
      ? await searchCatalog(db, ctx, "LODGING", supplierParams(d, "lodging"), {
      reveal,
          onError: (code, e) => failures.push({ code, message: e instanceof SupplierError && !("detail" in e) ? e.message : null }),
        })
      : [];
  const nights = daysBetween(d.checkin, d.checkout);
  const q = lodgingQuery(d);
  const destinations = [...new Set(adaptersFor("LODGING").flatMap((a) => a.destinations().map((x) => x.name)))];
  const note = `${nights} noite${nights > 1 ? "s" : ""} · ${paxSummary({ rooms: d.quartos, adults: d.adultos, children: d.criancas })}`;
  const place = placeOf(d.dest, d.destino);
  const hotels = results.map((r) => toVM(r, nights, (ref) => `${base}/${ref}?${q}`));
  const withPhoto = new Set(HOTEL_PLACES.map((p) => p.id));
  const userMessage = failures.find((f) => f.message)?.message;

  return (
    <main>
      {searched ? (
        <ListingHeader eyebrow="Hospedagem" compact title={d.destino ? `Hotéis em ${d.destino.split(",")[0]}` : "Hotéis"}>
          <MobileSearchToggle summary={d.destino || "Hotéis"} detail={`${shortDate(d.checkin)} – ${shortDate(d.checkout)} · ${note}`}>
            <LodgingSearch action={base} d={d} destinations={destinations} minDate={minDate} />
          </MobileSearchToggle>
        </ListingHeader>
      ) : (
        <ListingHeader eyebrow="Hospedagem" image="palmPool" title="Hotéis no mundo todo." subtitle="Comparamos as tarifas e mostramos o melhor preço para a sua estadia.">
          <LodgingSearch action={base} d={d} destinations={destinations} minDate={minDate} />
        </ListingHeader>
      )}
      <div className="mx-auto max-w-[1440px] px-4 pb-8 pt-6 sm:px-8 sm:pt-10">
        {!searched && live ? (
          <DestinationExplorer base={base} query={lodgingQuery(d, { destino: "", dest: "" })} others={POPULAR_DESTINATIONS.filter((p) => !withPhoto.has(p.id)).map((p) => ({ id: p.id, label: p.label }))} />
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
            <HotelExplorer key={q} hotels={hotels} initial={parseHotelFilters(raw)} landmarks={place?.landmarks ?? []} nights={nights} pix={pixOn()} quick={quick} summary={`${date(d.checkin)} a ${date(d.checkout)} · ${note}`} />
          </>
        )}
      </div>
    </main>
  );
}
