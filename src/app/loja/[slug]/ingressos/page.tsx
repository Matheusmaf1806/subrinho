import Link from "next/link";
import { db } from "@/server/db";
import { productRef } from "@/server/suppliers/refs";
import { searchCatalog } from "@/server/catalog";
import { adaptersFor } from "@/server/suppliers/registry";
import { SupplierError } from "@/server/suppliers/types";
import { Alert, ButtonLink } from "@/components/ui";
import { categoryAvailable } from "../_lib/categories";
import { ComingSoon } from "../_components/coming-soon";
import { getStore, getStorePricing, storeBase } from "../_lib/store";
import { explicitFrom, quickContext } from "../_lib/quick";
import { storeInsight } from "../_lib/insight";
import { TicketsSearch } from "../_components/search-forms";
import { parseSearch, supplierParams, toQuery } from "../_components/search-params";
import { ListingHeader, NoResults } from "../_components/listing";
import { ProductCard } from "../_components/product-card";
import { Faq } from "../_components/faq";
import { FilterChip } from "../_components/filter-chip";
import { JsonLd } from "../_components/json-ld";
import { ticketsFaq } from "../_lib/faqs";
import { breadcrumbLd, listLd, pageMeta } from "../_lib/seo";
import { iconicFirst, THEMES } from "../_lib/tickets";
import { photo } from "@/lib/images";
import { getSettings } from "@/server/settings";
import { MobileSearchToggle } from "../_components/search-toggle";
import { date } from "@/lib/format";
import { pixOn } from "../_lib/pay";

type Props = { params: Promise<{ slug: string }>; searchParams: Promise<Record<string, string>> };

/** Cidade da busca, só quando existe no catálogo (endereço inventado não vira página no buscador). */
const knownCity = (text: string | undefined) => {
  const q = text?.split(",")[0].trim().toLowerCase();
  return q ? (adaptersFor("TICKETS").flatMap((a) => a.destinations()).find((x) => x.name.toLowerCase() === q)?.name ?? null) : null;
};

export async function generateMetadata({ params, searchParams }: Props) {
  const store = await getStore((await params).slug);
  const asked = (await searchParams).destino;
  const city = knownCity(asked);
  return city
    ? pageMeta(store, { path: `/ingressos?destino=${encodeURIComponent(city)}`, title: `Ingressos em ${city}: museus, passeios e atrações`, description: `Compre ingressos e passeios em ${city} com preço em reais: museus, tours e atrações com data marcada, voucher no celular e pagamento parcelado.` })
    : pageMeta(store, { path: "/ingressos", title: "Ingressos e passeios no mundo todo", description: "Ingressos de museus, passeios e atrações em Roma, Paris, Nova York, Lisboa e mais, com preço em reais, data marcada e voucher no celular.", image: photo("colosseumArches", 1200, 630), index: !asked });
}
// Catálogo do fornecedor (cache de horas) + preço da temporada da data escolhida.
export const maxDuration = 60;

const PAGE_SIZE = 24;

export default async function TicketsPage({ params, searchParams }: Props) {
  const store = await getStore((await params).slug);
  const sb = await storeBase(store);
  // categoria sem fornecedor com API real: nada de catálogo de exemplo
  if (!(await categoryAvailable("TICKETS"))) return <ComingSoon title="Ingressos" base={(sb || "/")} />;
  const ctx = await getStorePricing(store.id);
  const reveal = await storeInsight(store.id);
  const raw = await searchParams;
  const { d, minDate } = parseSearch(raw);
  const quick = await quickContext(store, d, minDate, explicitFrom(raw));
  const failures: { message: string | null }[] = [];
  const results = await searchCatalog(db, ctx, "TICKETS", supplierParams(d, "tickets"), {
      reveal,
    onError: (_code, e) => failures.push({ message: e instanceof SupplierError && !("detail" in e) ? e.message : null }),
  });
  const base = `${sb}/ingressos`;
  const q = toQuery({ destino: d.destino, data: d.data, adultos: d.adultos, criancas: d.criancas });
  const destinations = [...new Set(adaptersFor("TICKETS").flatMap((a) => a.destinations().map((x) => x.name)))];
  const searched = !!(raw.destino || raw.data);
  // ordem e tema: na abertura vêm os lugares mais famosos
  const ordem = raw.ordem === "preco" || raw.ordem === "preco-desc" ? raw.ordem : "destaques";
  const theme = THEMES.find((t) => t.id === raw.tema) ?? null;
  const themed = theme ? results.filter((r) => theme.test.test(r.title)) : results;
  const sorted = ordem === "destaques" ? iconicFirst(themed) : [...themed].sort((a, b) => (ordem === "preco" ? 1 : -1) * a.price.pix.comparedTo(b.price.pix));
  const link = (o: { ordem?: string; tema?: string | null }) => {
    const next = { ordem, tema: theme?.id ?? null, ...o };
    return `${base}?${q}${next.ordem !== "destaques" ? `&ordem=${next.ordem}` : ""}${next.tema ? `&tema=${next.tema}` : ""}`;
  };
  // cidades com mais opções: atalho para quem ainda não buscou
  const byCity = new Map<string, number>();
  for (const r of results) if (r.destination) byCity.set(r.destination, (byCity.get(r.destination) ?? 0) + 1);
  const cities = d.destino ? [] : [...byCity.entries()].sort((a, b) => b[1] - a[1]).slice(0, 12);
  const pages = Math.max(1, Math.ceil(sorted.length / PAGE_SIZE));
  const page = Math.min(pages, Math.max(1, Number(raw.pagina) || 1));
  const shown = sorted.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  const userMessage = failures.find((f) => f.message)?.message;
  const search = <TicketsSearch action={base} d={d} destinations={destinations} minDate={minDate} />;
  return (
    <main>
      <JsonLd graph={[breadcrumbLd(store, [{ name: "Ingressos", path: "/ingressos" }, ...(knownCity(d.destino) ? [{ name: knownCity(d.destino)!, path: `/ingressos?destino=${encodeURIComponent(knownCity(d.destino)!)}` }] : [])]), ...(shown.length ? [listLd(store, "Ingressos e passeios", "ingressos", shown)] : [])]} />
      {searched ? (
        <ListingHeader compact crumb={{ href: `${sb}/ingressos`, label: "Ingressos" }} title={d.destino ? `Ingressos em ${d.destino.split(",")[0]}` : "Ingressos e experiências"}>
          <MobileSearchToggle summary={d.destino || "Ingressos"} detail={`visita em ${date(d.data)} · ${d.adultos + d.criancas} ${d.adultos + d.criancas === 1 ? "pessoa" : "pessoas"}`}>
            {search}
          </MobileSearchToggle>
        </ListingHeader>
      ) : (
        <ListingHeader image="colosseumArches" title="Um dia desses vale por anos." subtitle={`Parques, museus e passeios com data marcada, ${pixOn() ? "no Pix ou " : ""}em até 10x sem juros.`}>
          {search}
        </ListingHeader>
      )}
      <div className="mx-auto max-w-[1440px] px-4 pb-8 pt-8 sm:px-8 sm:pt-12">
        {results.length > 1 && (
          <div className="mb-8 space-y-3">
            {cities.length > 1 && (
              <nav aria-label="Cidades" className="no-scrollbar -mx-4 flex gap-2 overflow-x-auto px-4 sm:mx-0 sm:flex-wrap sm:px-0">
                {cities.map(([c, n]) => (
                  <Link key={c} href={`${base}?${toQuery({ destino: c })}`} className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-full px-4 text-[15px] font-semibold text-ink ring-1 ring-inset ring-ink/15 transition hover:bg-ink hover:text-white active:scale-[0.97]">
                    {c} <span className="opacity-75">{n}</span>
                  </Link>
                ))}
              </nav>
            )}
            <div role="group" aria-label="Ordenar e filtrar" className="no-scrollbar -mx-4 flex items-center gap-2 overflow-x-auto px-4 sm:mx-0 sm:flex-wrap sm:px-0">
              {([["destaques", "Destaques"], ["preco", "Menor preço"], ["preco-desc", "Maior preço"]] as const).map(([id, label]) => (
                <FilterChip key={id} href={link({ ordem: id })} active={ordem === id}>
                  {label}
                </FilterChip>
              ))}
              <span className="mx-1 h-5 w-px shrink-0 bg-line" aria-hidden />
              {THEMES.map((t) => ({ t, n: results.filter((r) => t.test.test(r.title)).length }))
                .filter(({ t, n }) => n > 0 && (n < results.length || theme?.id === t.id))
                .map(({ t, n }) => (
                  <FilterChip key={t.id} href={link({ tema: theme?.id === t.id ? null : t.id })} active={theme?.id === t.id}>
                    {t.label} <span className="opacity-75">{n}</span>
                  </FilterChip>
                ))}
            </div>
          </div>
        )}
        <p className="mb-8 text-[16px] text-muted">
          {sorted.length} {sorted.length === 1 ? "experiência" : "experiências"}
          {d.destino ? ` em “${d.destino}”` : ""} · visita em {date(d.data)} · preços por adulto
          {pages > 1 ? ` · página ${page} de ${pages}` : ""}
        </p>
        {results.length === 0 ? (
          failures.length > 0 && !userMessage ? (
            <Alert tone="warning">Não conseguimos consultar os ingressos agora. Tente novamente em instantes.</Alert>
          ) : userMessage ? (
            <Alert tone="warning">{userMessage}</Alert>
          ) : (
            <NoResults what="ingresso" />
          )
        ) : (
          <>
          <h2 className="sr-only">Ingressos e passeios disponíveis</h2>
          <div className="grid gap-x-5 gap-y-6 sm:gap-y-12 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {shown.map((p, i) => (
              <ProductCard key={productRef(p.supplierCode, p.productId)} p={p} href={`${base}/${productRef(p.supplierCode, p.productId)}?${q}`} note="por adulto" quick={quick} compact eager={i < 2} />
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
      <Faq title="Antes de comprar o ingresso." mark="o ingresso." sub="Respostas curtas para comprar com calma." items={ticketsFaq({ base: sb, max: (await getSettings(db)).maxInstallments, pix: pixOn() })} className="mt-20" />
    </main>
  );
}
