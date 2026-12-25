import Link from "next/link";
import { db } from "@/server/db";
import { productRef } from "@/server/suppliers/refs";
import { searchCatalog } from "@/server/catalog";
import { adaptersFor } from "@/server/suppliers/registry";
import { SupplierError } from "@/server/suppliers/types";
import { Alert, ButtonLink } from "@/components/ui";
import { date } from "@/lib/format";
import { addDays, daysBetween } from "@/lib/tz";
import { categoryAvailable } from "../_lib/categories";
import { ComingSoon } from "../_components/coming-soon";
import { getStore, getStorePricing, storeBase } from "../_lib/store";
import { explicitFrom, quickContext } from "../_lib/quick";
import { storeInsight } from "../_lib/insight";
import { LodgingSearch } from "../_components/search-forms";
import { parseSearch, supplierParams, toQuery } from "../_components/search-params";
import { ListingHeader, NoResults } from "../_components/listing";
import { ProductCard } from "../_components/product-card";
import { Faq } from "../_components/faq";
import { FilterChip } from "../_components/filter-chip";
import { JsonLd } from "../_components/json-ld";
import { housesFaq } from "../_lib/faqs";
import { pixOn } from "../_lib/pay";
import { breadcrumbLd, listLd, pageMeta } from "../_lib/seo";
import { photo } from "@/lib/images";
import { getSettings } from "@/server/settings";
import { MobileSearchToggle } from "../_components/search-toggle";

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }) {
  const store = await getStore((await params).slug);
  return pageMeta(store, {
    path: "/casas",
    title: "Casas de temporada em Orlando com piscina",
    description: "Casas de temporada em Orlando e região para famílias e grupos: cozinha, piscina privativa e preço em reais já com limpeza, taxas e impostos.",
    image: photo("villaPool", 1200, 630),
  });
}
// Cotação de todas as casas disponíveis nas datas (a administradora calcula aluguel + taxas + impostos).
export const maxDuration = 60;

const PAGE_SIZE = 24;
const shortDate = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString("pt-BR", { day: "2-digit", month: "short", timeZone: "UTC" }).replace(".", "");

type Filters = { ordem: "preco" | "preco-desc" | "quartos"; quartos: number; piscina: boolean };

function parseFilters(raw: Record<string, string>): Filters {
  const ordem = raw.ordem === "preco-desc" || raw.ordem === "quartos" ? raw.ordem : "preco";
  const quartos = [2, 3, 4, 5, 6].includes(Number(raw.quartos_min)) ? Number(raw.quartos_min) : 0;
  return { ordem, quartos, piscina: raw.piscina === "1" };
}

export default async function HousesPage({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<Record<string, string>> }) {
  const store = await getStore((await params).slug);
  const sb = await storeBase(store);
  // categoria sem fornecedor com API real: nada de catálogo de exemplo
  if (!(await categoryAvailable("HOUSES"))) return <ComingSoon title="Casas" base={(sb || "/")} />;
  const ctx = await getStorePricing(store.id);
  const reveal = await storeInsight(store.id);
  const raw = await searchParams;
  const parsed = parseSearch(raw);
  const quick = await quickContext(store, parsed.d, parsed.minDate, explicitFrom(raw));
  // Casas: estadia padrão de 7 noites
  const d = { ...parsed.d, checkout: raw.checkout ? parsed.d.checkout : addDays(parsed.d.checkin, 7) };
  const failures: { code: string; message: string | null }[] = [];
  const results = await searchCatalog(db, ctx, "HOUSES", supplierParams(d, "houses"), {
      reveal,
    onError: (code, e) => failures.push({ code, message: e instanceof SupplierError && !("detail" in e) ? e.message : null }),
  });
  const base = `${sb}/casas`;
  const nights = daysBetween(d.checkin, d.checkout);
  const guests = d.adultos + d.criancas;
  const q = toQuery({ destino: d.destino, checkin: d.checkin, checkout: d.checkout, adultos: d.adultos, criancas: d.criancas });
  const destinations = [...new Set(adaptersFor("HOUSES").flatMap((a) => a.destinations().map((x) => x.name)))];
  const searched = !!(raw.checkin || raw.destino);
  const f = parseFilters(raw);
  const filtered = results
    .filter((r) => (!f.quartos || (r.house?.bedrooms ?? 0) >= f.quartos) && (!f.piscina || r.house?.privatePool))
    .sort((a, b) =>
      f.ordem === "preco-desc" ? b.price.pix.comparedTo(a.price.pix) : f.ordem === "quartos" ? (b.house?.bedrooms ?? 0) - (a.house?.bedrooms ?? 0) || a.price.pix.comparedTo(b.price.pix) : a.price.pix.comparedTo(b.price.pix),
    );
  const pages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const page = Math.min(pages, Math.max(1, Number(raw.pagina) || 1));
  const shown = filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  const link = (patch: Partial<Filters>) => {
    const g = { ...f, ...patch };
    const extra = new URLSearchParams();
    if (g.ordem !== "preco") extra.set("ordem", g.ordem);
    if (g.quartos) extra.set("quartos_min", String(g.quartos));
    if (g.piscina) extra.set("piscina", "1");
    const e = extra.toString();
    return `${base}?${q}${e ? `&${e}` : ""}`;
  };
  const count = (pred: (r: (typeof results)[number]) => boolean) => results.filter(pred).length;
  const userMessage = failures.find((x) => x.message)?.message;
  const note = `${nights} noite${nights > 1 ? "s" : ""} · ${guests} hóspede${guests > 1 ? "s" : ""}`;
  const search = <LodgingSearch action={base} d={d} destinations={destinations} minDate={parsed.minDate} houses />;

  return (
    <main>
      <JsonLd graph={[breadcrumbLd(store, [{ name: "Casas", path: "/casas" }]), ...(shown.length ? [listLd(store, "Casas de temporada", "casas", shown)] : [])]} />
      {searched ? (
        <ListingHeader compact crumb={{ href: `${sb}/casas`, label: "Casas" }} title={d.destino ? `Casas em ${d.destino.split(",")[0]}` : "Casas de temporada"}>
          <MobileSearchToggle summary={d.destino || "Casas de temporada"} detail={`${shortDate(d.checkin)} – ${shortDate(d.checkout)} · ${note}`}>
            {search}
          </MobileSearchToggle>
        </ListingHeader>
      ) : (
        <ListingHeader image="villaPool" title="Uma casa inteira em Orlando." subtitle="Perto dos parques, com espaço, cozinha e piscina para a família e os amigos.">
          {search}
        </ListingHeader>
      )}
      <div className="mx-auto max-w-[1440px] px-4 pb-8 pt-8 sm:px-8 sm:pt-12">
        <p className="mb-8 text-[16px] text-muted">
          {filtered.length} {filtered.length === 1 ? "casa disponível" : "casas disponíveis"}
          {d.destino ? ` em “${d.destino}”` : ""} · {date(d.checkin)} a {date(d.checkout)} · {note}
          {pages > 1 ? ` · página ${page} de ${pages}` : ""}
        </p>
        {failures.length > 0 && results.length > 0 && <Alert tone="info" className="mb-8">Parte das casas não carregou agora. Atualize em instantes para ver todas.</Alert>}
        {results.length > 1 && (
          <div className="no-scrollbar -mx-4 mb-8 flex items-center gap-2 overflow-x-auto px-4 sm:mx-0 sm:flex-wrap sm:px-0">
            <span className="mr-1 shrink-0 text-[14px] font-semibold text-muted">Ordenar</span>
            <FilterChip href={link({ ordem: "preco" })} active={f.ordem === "preco"}>
              Menor preço
            </FilterChip>
            <FilterChip href={link({ ordem: "preco-desc" })} active={f.ordem === "preco-desc"}>
              Maior preço
            </FilterChip>
            <FilterChip href={link({ ordem: "quartos" })} active={f.ordem === "quartos"}>
              Mais quartos
            </FilterChip>
            <span className="mx-1 h-5 w-px shrink-0 bg-line" aria-hidden />
            {(f.piscina || count((r) => !!r.house?.privatePool) > 0) && (
              <FilterChip href={link({ piscina: !f.piscina })} active={f.piscina}>
                Piscina privativa <span className="opacity-75">{count((r) => !!r.house?.privatePool)}</span>
              </FilterChip>
            )}
            {[3, 4, 5, 6]
              .filter((n) => f.quartos === n || count((r) => (r.house?.bedrooms ?? 0) >= n) > 0)
              .map((n) => (
                <FilterChip key={n} href={link({ quartos: f.quartos === n ? 0 : n })} active={f.quartos === n}>
                  {n}+ quartos <span className="opacity-75">{count((r) => (r.house?.bedrooms ?? 0) >= n)}</span>
                </FilterChip>
              ))}
            {(f.piscina || f.quartos > 0) && (
              <Link href={link({ piscina: false, quartos: 0 })} scroll={false} className="inline-flex h-10 shrink-0 items-center px-2 text-[15px] font-semibold text-muted underline-offset-2 hover:underline">
                Limpar filtros
              </Link>
            )}
          </div>
        )}
        {results.length > 0 && filtered.length === 0 ? (
          <div className="rounded-card bg-surface p-8 text-center">
            <p className="text-lg font-semibold text-ink">Nenhuma casa com esses filtros.</p>
            <Link href={link({ piscina: false, quartos: 0 })} className="mt-2 inline-block text-[15px] font-semibold text-accent-ink underline">
              Limpar filtros
            </Link>
          </div>
        ) : results.length === 0 ? (
          failures.length > 0 && !userMessage ? (
            <Alert tone="warning">Não conseguimos consultar as casas agora. Tente novamente em instantes.</Alert>
          ) : userMessage ? (
            <Alert tone="warning">{userMessage}</Alert>
          ) : (
            <div className="space-y-4">
              <NoResults what="casa" />
              <p className="text-center text-[15px] text-muted">Casas costumam ter estadia mínima: tente outras datas, mais noites ou menos hóspedes.</p>
            </div>
          )
        ) : (
          <>
          <h2 className="sr-only">Casas disponíveis</h2>
          <div className="grid gap-x-5 gap-y-6 sm:gap-y-12 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {shown.map((p, i) => (
              <ProductCard key={productRef(p.supplierCode, p.productId)} p={p} href={`${base}/${productRef(p.supplierCode, p.productId)}?${q}`} note="taxas inclusas" nights={nights} quick={quick} compact eager={i < 2} />
            ))}
          </div>
          </>
        )}
        {pages > 1 && (
          <nav className="mt-14 flex items-center justify-center gap-2" aria-label="Páginas">
            {page > 1 && (
              <ButtonLink href={`${link({})}&pagina=${page - 1}`} variant="outline">
                ← Anterior
              </ButtonLink>
            )}
            <span className="px-3 text-[15px] font-semibold text-muted tabular">
              {page} / {pages}
            </span>
            {page < pages && (
              <ButtonLink href={`${link({})}&pagina=${page + 1}`} variant="outline">
                Próxima →
              </ButtonLink>
            )}
          </nav>
        )}
      </div>
      <Faq title="Casa alugada, sem surpresa." mark="sem surpresa." sub="O que vale saber antes de reservar." items={housesFaq({ base: sb, max: (await getSettings(db)).maxInstallments, pix: pixOn() })} className="mt-20" />
    </main>
  );
}
