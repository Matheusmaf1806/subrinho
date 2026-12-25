import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ArrowRight, BedDouble, CalendarDays, Clock, Coins, House, Languages, Lightbulb, Plug, Smartphone, Sun, Ticket, type LucideIcon } from "lucide-react";
import { GUIDES, guideOf } from "@/lib/destinations";
import { HOTEL_PLACES, hotelsOffered, kmBetween } from "@/lib/hotel-places";
import { fit, photo } from "@/lib/images";
import { db } from "@/server/db";
import { searchCatalog } from "@/server/catalog";
import { productRef } from "@/server/suppliers/refs";
import { Faq, type FaqItem } from "../../_components/faq";
import { SectionTitle } from "../../_components/journal";
import { JsonLd } from "../../_components/json-ld";
import { ProductCard } from "../../_components/product-card";
import { parseSearch, supplierParams, toQuery } from "../../_components/search-params";
import { storeCategories } from "../../_lib/categories";
import { breadcrumbLd, pageMeta } from "../../_lib/seo";
import { getStore, getStorePricing, storeBase, storePublicUrl } from "../../_lib/store";
import { quickContext } from "../../_lib/quick";
import { storeInsight } from "../../_lib/insight";
import { iconicFirst } from "../../_lib/tickets";

export const maxDuration = 60;

type Params = { params: Promise<{ slug: string; id: string }> };
const find = (id: string) => {
  const guide = guideOf(id);
  const place = HOTEL_PLACES.find((p) => p.id === id);
  return guide && place ? { guide, place } : null;
};
const lower = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { slug, id } = await params;
  const store = await getStore(slug);
  const hit = find(id);
  if (!hit) notFound();
  const { guide: g, place: p } = hit;
  return pageMeta(store, { path: `/destinos/${id}`, title: `${p.name}: quando ir, quantos dias e o que fazer`, description: `${p.name}, ${p.country}: ideal ficar ${g.days}. Melhor época: ${lower(g.when)}. Veja o que não perder, moeda, tomada, ingressos e hotéis.`, image: photo(p.image, 1200, 630) });
}

async function Tickets({ name, slug }: { name: string; slug: string }) {
  const store = await getStore(slug);
  const [sb, ctx, reveal] = await Promise.all([storeBase(store), getStorePricing(store.id), storeInsight(store.id)]);
  const { d, minDate } = parseSearch({ destino: name });
  const [list, quick] = await Promise.all([searchCatalog(db, ctx, "TICKETS", supplierParams(d, "tickets"), { reveal }), quickContext(store, d, minDate)]);
  if (!list.length) return null;
  const q = toQuery({ destino: name });
  return (
    <section className="mx-auto mt-28 max-w-[1440px] px-4 sm:px-8">
      <SectionTitle title={`Ingressos em ${name}`} mark={name} href={`${sb}/ingressos?${q}`} />
      <div className="grid gap-x-5 gap-y-6 sm:grid-cols-2 sm:gap-y-12 lg:grid-cols-4">
        {iconicFirst(list).slice(0, 8).map((p) => (
          <ProductCard key={productRef(p.supplierCode, p.productId)} p={p} href={`${sb}/ingressos/${productRef(p.supplierCode, p.productId)}?${q}`} note="por adulto" quick={quick} compact />
        ))}
      </div>
    </section>
  );
}

export default async function DestinationPage({ params }: Params) {
  const { slug, id } = await params;
  const store = await getStore(slug);
  const hit = find(id);
  if (!hit) notFound();
  const { guide: g, place: p } = hit;
  const [sb, cats] = await Promise.all([storeBase(store), storeCategories()]);
  const live = new Set(cats.live.map((c) => c.category));
  const km = kmBetween({ lat: -23.55, lng: -46.63 }, p);
  const abroad = p.country !== "Brasil";
  const facts: { icon: LucideIcon; label: string; value: string }[] = [
    { icon: CalendarDays, label: "Quantos dias", value: g.days },
    { icon: Sun, label: "Melhor época", value: g.when },
    { icon: Coins, label: "Moeda", value: g.currency },
    { icon: Languages, label: "Idioma", value: g.language },
    { icon: Plug, label: "Tomada", value: g.plug },
    { icon: Clock, label: "Distância de São Paulo", value: `${Math.round(km).toLocaleString("pt-BR")} km em linha reta` },
  ];
  const buy: { icon: LucideIcon; label: string; text: string; href: string }[] = [
    ...(live.has("LODGING") && hotelsOffered(p.id) ? [{ icon: BedDouble, label: `Hotéis em ${p.name}`, text: "Com mapa, filtros e distância dos pontos turísticos", href: `${sb}/hospedagem?${new URLSearchParams({ destino: p.name, dest: `p:${p.id}` })}` }] : []),
    ...(live.has("TICKETS") ? [{ icon: Ticket, label: "Ingressos e passeios", text: "Com data marcada e ingresso no celular", href: `${sb}/ingressos?${toQuery({ destino: p.name })}` }] : []),
    ...(live.has("HOUSES") && p.id === "orlando" ? [{ icon: House, label: "Casas em Orlando", text: "Cozinha, piscina e espaço para o grupo", href: `${sb}/casas` }] : []),
    ...(live.has("CHIP") && abroad ? [{ icon: Smartphone, label: "Internet para a viagem", text: "Chip digital (eSIM): chegue já conectado", href: `${sb}/chip?${toQuery({ destino: p.country })}` }] : []),
  ];
  const faq: FaqItem[] = [
    { q: `Quantos dias ficar em ${p.name}?`, a: `O ideal é ficar ${g.days}, tempo para ver ${g.see.slice(0, 3).join(", ")} sem correria.` },
    { q: `Qual é a melhor época para ir a ${p.name}?`, a: `${g.when}.` },
    { q: `Qual é a moeda e o idioma em ${p.name}?`, a: `Moeda: ${lower(g.currency)}. Idioma: ${lower(g.language)}.` },
    { q: `Preciso de adaptador de tomada em ${p.name}?`, a: `Em ${p.name} a tomada é: ${g.plug}. ${abroad ? "O plugue brasileiro é o tipo N: leve um adaptador universal e confira a voltagem do seu aparelho." : "É o padrão brasileiro, não precisa de adaptador."}` },
    { q: `O que não pode faltar no roteiro de ${p.name}?`, a: `${g.see.join("; ")}.` },
  ];
  const others = GUIDES.filter((x) => x.id !== id && HOTEL_PLACES.find((h) => h.id === x.id)?.region === p.region).slice(0, 6);
  return (
    <main>
      <JsonLd
        graph={[
          breadcrumbLd(store, [{ name: "Destinos", path: "/destinos" }, { name: p.name, path: `/destinos/${id}` }]),
          { "@type": "TouristDestination", name: p.name, description: g.intro, url: storePublicUrl(store, `/destinos/${id}`), image: photo(p.image, 1200, 630), geo: { "@type": "GeoCoordinates", latitude: p.lat, longitude: p.lng }, containedInPlace: { "@type": "Country", name: p.country }, includesAttraction: g.see.map((name) => ({ "@type": "TouristAttraction", name })) },
        ]}
      />
      <section data-cover="" className="relative">
        {/* fora da foto: a sombra do topo (globals.css) passaria por cima do texto */}
        <nav aria-label="Você está em" className="absolute left-4 top-[calc(var(--store-top,var(--top0))+16px)] z-[2] sm:left-8 rounded-full bg-black/55 px-4 text-[15px] font-semibold text-white backdrop-blur-sm">
          <Link href={`${sb}/destinos`} className="inline-flex min-h-9 items-center underline-offset-4 hover:underline">
            Destinos
          </Link>{" "}
          <span aria-hidden>/</span> {p.country}
        </nav>
        <div className="relative isolate flex min-h-[min(92svh,860px)] flex-col justify-end overflow-hidden bg-ink px-4 pb-10 pt-[calc(var(--store-top,var(--top0))+16px)] text-white sm:px-8 sm:pb-14">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img {...fit(photo(p.image, 1600, 1000), "100vw")} alt={`${p.name}, ${p.country}`} fetchPriority="high" className="absolute inset-0 -z-20 h-full w-full object-cover" />
          <div aria-hidden className="absolute inset-0 -z-10 bg-[linear-gradient(to_top,rgba(0,0,0,.86),rgba(0,0,0,.3)_45%,transparent_70%,rgba(0,0,0,.45))]" />
          <h1 data-enter className="display mt-36 text-[clamp(4.5rem,18vw,17rem)] !leading-[0.8]">
            {p.name}
          </h1>
          <p data-enter style={{ "--d": "120ms" } as React.CSSProperties} className="mt-4 max-w-2xl text-[17px] leading-relaxed text-white/90 sm:text-[20px]">
            {g.intro}
          </p>
        </div>
      </section>

      <div className="mx-auto mt-10 max-w-[1440px] px-4 sm:px-8">
        <dl className="grid gap-px overflow-hidden rounded-card bg-line ring-1 ring-line sm:grid-cols-2 lg:grid-cols-3">
          {facts.map((f) => (
            <div key={f.label} className="bg-white p-6">
              <dt className="flex items-center gap-2.5 text-[15px] text-muted">
                <f.icon className="h-5 w-5 text-accent-ink" aria-hidden /> {f.label}
              </dt>
              <dd className="mt-2 text-[17px] font-semibold leading-snug tracking-[-0.02em] text-ink">{f.value}</dd>
            </div>
          ))}
        </dl>

        <div className="mt-24 grid gap-x-16 gap-y-10 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]">
          <section data-reveal>
            <h2 className="text-[clamp(2.4rem,5.2vw,4.75rem)] font-semibold leading-[1.02] tracking-[-0.045em] text-ink">
              O que não <span className="marker whitespace-nowrap">perder</span>
            </h2>
            <ol className="mt-8 border-t border-line">
              {g.see.map((s, i) => (
                <li key={s} className="flex items-baseline gap-6 border-b border-line py-4 text-[clamp(1.15rem,2vw,1.5rem)] font-semibold leading-snug tracking-[-0.025em] text-ink">
                  <span aria-hidden className="w-6 shrink-0 text-[16px] tabular text-accent-ink">
                    {i + 1}
                  </span>
                  {s}
                </li>
              ))}
            </ol>
            <p className="mt-7 flex gap-3.5 rounded-card bg-brand-50 p-5 text-[16px] leading-relaxed text-ink">
              <Lightbulb className="mt-0.5 h-5 w-5 shrink-0 text-accent-ink" aria-hidden /> {g.tip}
            </p>
          </section>
          {buy.length > 0 && (
            <section data-reveal style={{ "--i": 1 } as React.CSSProperties} className="self-start rounded-card bg-ink p-6 text-white sm:p-8">
              <h2 className="text-[2.3rem] font-semibold leading-tight tracking-[-0.04em]">Monte a viagem</h2>
              <ul className="mt-5">
                {buy.map((b) => (
                  <li key={b.label} className="border-t border-white/12">
                    <Link href={b.href} className="group flex items-center gap-4 py-4">
                      <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-white/12" aria-hidden>
                        <b.icon className="h-5 w-5" />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-[17px] font-semibold tracking-[-0.02em]">{b.label}</span>
                        <span className="mt-0.5 block text-[15px] text-white/70">{b.text}</span>
                      </span>
                      <ArrowRight className="h-5 w-5 shrink-0 transition group-hover:translate-x-1" aria-hidden />
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      </div>

      {live.has("TICKETS") && (
        <Suspense fallback={null}>
          <Tickets name={p.name} slug={slug} />
        </Suspense>
      )}

      <Faq title={`${p.name}, sem dúvida.`} mark="sem dúvida." sub="O que todo mundo pergunta antes de fechar a viagem." items={faq} />

      {others.length > 0 && (
        <nav aria-label="Outros destinos" className="mx-auto mt-24 max-w-[1440px] px-4 sm:px-8">
          <h2 className="text-[clamp(1.9rem,3vw,2.75rem)] font-semibold tracking-[-0.035em] text-ink">Combina com</h2>
          <ul className="mt-4 flex flex-wrap gap-2">
            {others.map((o) => (
              <li key={o.id}>
                <Link href={`${sb}/destinos/${o.id}`} className="inline-flex h-11 items-center rounded-full bg-surface px-5 text-[16px] font-semibold text-ink transition hover:bg-ink hover:text-white">
                  {HOTEL_PLACES.find((h) => h.id === o.id)!.name}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      )}
    </main>
  );
}
