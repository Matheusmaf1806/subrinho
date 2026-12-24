import type { Metadata } from "next";
import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import { GUIDES } from "@/lib/destinations";
import { HOTEL_PLACES, REGIONS } from "@/lib/hotel-places";
import { fit, photo } from "@/lib/images";
import { JsonLd } from "../_components/json-ld";
import { ListingHeader } from "../_components/listing";
import { breadcrumbLd, pageMeta } from "../_lib/seo";
import { storeCategories } from "../_lib/categories";
import { db } from "@/server/db";
import { getSettings } from "@/server/settings";
import { getStore, storeBase, storePublicUrl } from "../_lib/store";

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const store = await getStore((await params).slug);
  return pageMeta(store, { path: "/destinos", title: "Destinos: quando ir, quantos dias ficar e o que ver", description: `Guia rápido de ${GUIDES.length} destinos no mundo: melhor época, dias ideais, moeda, tomada e o que não perder, com ingressos e hotéis para reservar.` });
}

export default async function DestinationsPage({ params }: { params: Promise<{ slug: string }> }) {
  const store = await getStore((await params).slug);
  const sb = await storeBase(store);
  const [{ live }, settings] = await Promise.all([storeCategories(), getSettings(db)]);
  const places = HOTEL_PLACES.filter((p) => GUIDES.some((g) => g.id === p.id));
  return (
    <main>
      <JsonLd
        graph={[
          breadcrumbLd(store, [{ name: "Destinos", path: "/destinos" }]),
          { "@type": "ItemList", name: "Destinos", numberOfItems: places.length, itemListElement: places.map((p, i) => ({ "@type": "ListItem", position: i + 1, name: p.name, url: storePublicUrl(store, `/destinos/${p.id}`) })) },
        ]}
      />
      <ListingHeader image="vernazza" title="Para onde agora?" subtitle="Quando ir, quantos dias ficar e o que não perder em cada lugar. Direto ao ponto." />
      <div className="mx-auto max-w-[1440px] space-y-20 px-4 pb-8 pt-14 sm:px-8 sm:pt-20">
        {REGIONS.map((r) => {
          const list = places.filter((p) => p.region === r);
          if (!list.length) return null;
          return (
            <section key={r} aria-labelledby={`r-${r}`}>
              <h2 id={`r-${r}`} className="text-[clamp(2.2rem,4.4vw,4rem)] font-semibold leading-none tracking-[-0.045em] text-ink">
                {r}
              </h2>
              <ul className="mt-6 grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
                {list.map((p, i) => (
                  <li key={p.id} data-reveal style={{ "--i": i % 4 } as React.CSSProperties} className="group relative aspect-[4/5] overflow-hidden rounded-card bg-ink">
                    <Link href={`${sb}/destinos/${p.id}`} className="absolute inset-0 text-white">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img {...fit(photo(p.image, 800, 1000), "(max-width: 1023px) 50vw, 340px", 640)} alt="" loading="lazy" className="h-full w-full object-cover transition duration-[1.2s] ease-out group-hover:scale-[1.06]" />
                      <span aria-hidden className="absolute inset-0 bg-[linear-gradient(to_top,rgba(0,0,0,.78),rgba(0,0,0,.06)_60%)]" />
                      <ArrowUpRight aria-hidden className="absolute right-4 top-4 h-6 w-6 opacity-80 transition duration-300 group-hover:-translate-y-1 group-hover:translate-x-1" />
                      <span className="absolute inset-x-4 bottom-4 sm:inset-x-6 sm:bottom-6">
                        <span className="block text-[1.35rem] font-semibold leading-[1.05] tracking-[-0.04em] sm:text-[1.9rem]">{p.name}</span>
                        <span className="mt-1.5 block text-[13px] text-white/85">{GUIDES.find((g) => g.id === p.id)!.days} · guia, ingressos e hotéis</span>
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          );
        })}
        <section className="grid items-center gap-6 rounded-card bg-ink px-6 py-10 text-white sm:px-12 sm:py-14 lg:grid-cols-[1fr_auto]">
          <div>
            <h2 className="text-[clamp(2.2rem,4.4vw,4rem)] font-semibold leading-none tracking-[-0.045em]">Já sabe para onde vai?</h2>
            <p className="mt-4 max-w-xl text-[17px] text-white/85">Escolha as datas e veja os preços em reais, em até {settings.maxInstallments}x sem juros.</p>
          </div>
          <div className="flex flex-wrap gap-3">
            {live.slice(0, 2).map((c, i) => (
              <Link key={c.slug} href={`${sb}/${c.slug}`} className={`inline-flex h-14 items-center rounded-full px-7 text-[16px] font-semibold transition hover:brightness-110 ${i === 0 ? "bg-accent text-accent-fg" : "bg-white text-ink"}`}>
                Ver {c.short.toLowerCase()}
              </Link>
            ))}
          </div>
        </section>
      </div>
    </main>
  );
}
