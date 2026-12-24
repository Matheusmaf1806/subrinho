/**
 * "Tudo para a viagem": as categorias que a loja vende, num mosaico que fecha sem buraco com qualquer
 * quantidade (1 a 5). Os blocos largos levam atalhos de destino; o preço "a partir de" é o real da busca.
 */
import Link from "next/link";
import type { CSSProperties } from "react";
import { ArrowUpRight } from "lucide-react";
import { cn } from "@/components/ui";
import { photo, type PhotoKey } from "@/lib/images";
import type { StoreCategory } from "../../_lib/categories";
import { toQuery } from "../search-params";
import { SignalRings } from "./signal-rings";

const TILE: Record<string, { image: PhotoKey | null; line: string }> = {
  ingressos: { image: "colosseumAerial", line: "Parques, museus e passeios com data marcada" },
  hospedagem: { image: "tropicalResort", line: "Do hotel no centro ao resort pé na areia" },
  casas: { image: "villaPool", line: "Piscina e espaço para a família toda" },
  "seguro-viagem": { image: "planeWing", line: "Planos para o mundo todo" },
  chip: { image: null, line: "Pousou, já tem internet no celular" },
};

/** Largura de cada bloco (de 12 colunas) por quantidade de categorias: a soma sempre fecha as linhas. */
const SPANS: Record<number, string[]> = {
  1: ["lg:col-span-12"],
  2: ["lg:col-span-6", "lg:col-span-6"],
  3: ["lg:col-span-7 lg:row-span-2", "lg:col-span-5", "lg:col-span-5"],
  4: ["lg:col-span-6 lg:row-span-2", "lg:col-span-6", "lg:col-span-3", "lg:col-span-3"],
  5: ["lg:col-span-6 lg:row-span-2", "lg:col-span-3", "lg:col-span-3", "lg:col-span-3", "lg:col-span-3"],
};
/** No celular são 2 colunas; o bloco ocupa a linha toda quando sobraria um buraco. */
const fullOnMobile = (i: number, n: number) => i === 0 || n <= 2 || (n === 4 && i === 1);

export function CategoryBento({ base, categories, prices, cities }: { base: string; categories: StoreCategory[]; prices: Record<string, string | null>; cities: Record<string, string[]> }) {
  const n = Math.min(5, categories.length);
  return (
    <ul className="grid auto-rows-[210px] grid-cols-2 gap-3 sm:auto-rows-[250px] sm:gap-4 lg:auto-rows-[clamp(220px,36svh,270px)] lg:grid-cols-12">
      {categories.slice(0, 5).map((c, i) => {
        const t = TILE[c.slug];
        const Icon = c.icon;
        const span = SPANS[n][i];
        const hero = span.includes("row-span-2");
        const wide = hero || /span-(5|6|12)/.test(span);
        const href = `${base}/${c.slug}`;
        const links = wide ? (cities[c.slug] ?? []).slice(0, hero ? 5 : 3) : [];
        return (
          <li
            key={c.slug}
            data-reveal
            style={{ "--i": i } as CSSProperties}
            className={cn("group relative isolate overflow-hidden rounded-[1.75rem] sm:rounded-[2rem]", t.image ? "bg-ink text-white" : "bg-accent text-accent-fg", fullOnMobile(i, n) && "col-span-2", span)}
          >
            {t.image ? (
              <>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={photo(t.image, wide ? 1500 : 800)} alt="" loading="lazy" className="absolute inset-0 -z-10 h-full w-full object-cover transition duration-[1.4s] ease-out group-hover:scale-[1.06]" />
                <div aria-hidden className="absolute inset-0 -z-10 bg-[linear-gradient(to_top,rgba(0,0,0,.82)_0%,rgba(0,0,0,.5)_34%,rgba(0,0,0,.06)_68%,rgba(0,0,0,.18)_100%)]" />
              </>
            ) : (
              <SignalRings className="absolute -right-24 -top-24 -z-10 h-[360px] w-[360px] opacity-90" />
            )}
            <span className={cn(hero && "max-sm:hidden", "absolute left-4 top-4 grid h-10 w-10 place-items-center rounded-2xl backdrop-blur-md sm:left-6 sm:top-6 sm:h-11 sm:w-11", t.image ? "bg-white/20 ring-1 ring-inset ring-white/25" : "bg-current/15")} aria-hidden>
              <Icon className="h-5 w-5" />
            </span>
            <ArrowUpRight aria-hidden className="absolute right-5 top-5 h-6 w-6 opacity-80 transition duration-300 group-hover:-translate-y-1 group-hover:translate-x-1 group-hover:opacity-100 sm:right-7 sm:top-7" />
            <div className="absolute inset-x-0 bottom-0 p-4 sm:p-6 lg:p-7">
              <h3 className={cn("font-semibold leading-none tracking-[-0.045em]", hero ? "text-[clamp(2.5rem,4.6vw,4.25rem)]" : wide ? "text-[clamp(1.9rem,2.8vw,2.5rem)]" : "text-[1.5rem] sm:text-[1.75rem]")}>
                {/* o link cobre o bloco; os atalhos de destino ficam por cima */}
                <Link href={href} className="after:absolute after:inset-0 after:content-['']">
                  {c.short}
                </Link>
              </h3>
              <p className={cn("mt-2 max-w-md leading-snug", hero ? "text-[15px] sm:text-[17px]" : "text-[13px] sm:text-[15px]", t.image ? "text-white/85" : "opacity-85")}>
                {t.line}
                {prices[c.slug] && <span className="mt-1 block whitespace-nowrap font-semibold">a partir de {prices[c.slug]}</span>}
              </p>
              {links.length > 0 && (
                <ul className={cn("mt-4 flex flex-wrap gap-2", !hero && "max-sm:hidden")} aria-label={`${c.short} por destino`}>
                  {links.map((city, n) => (
                    <li key={city} className={cn(n > 2 && "max-sm:hidden")}>
                      <Link href={`${href}?${toQuery({ destino: city })}`} className="relative z-10 inline-flex h-9 items-center rounded-full bg-white/18 px-4 text-[13px] font-semibold ring-1 ring-inset ring-white/25 backdrop-blur-md transition hover:bg-white hover:text-ink">
                        {city}
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </li>
        );
      })}
    </ul>
  );
}
