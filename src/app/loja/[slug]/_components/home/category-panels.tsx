/**
 * As categorias que a loja vende em painéis altos, de borda a borda, sem espaço entre eles. No computador,
 * o painel em foco se abre e mostra a frase, o preço real "a partir de" e os atalhos de cidade; no celular,
 * viram faixas empilhadas com tudo à vista.
 */
import Link from "next/link";
import { cn } from "@/components/ui";
import { fit, photo, type PhotoKey } from "@/lib/images";
import type { StoreCategory } from "../../_lib/categories";
import { toQuery } from "../search-params";

const PANEL: Record<string, { image: PhotoKey; line: string; at?: string }> = {
  ingressos: { image: "fireworks", line: "O castelo, o museu, a noite de fogos. Com data marcada." },
  hospedagem: { image: "infinityPool", line: "O tipo de lugar que faz você esquecer o celular.", at: "&crop=focalpoint&fp-x=.42&fp-y=.66&fp-z=1.7" },
  casas: { image: "housePool", line: "Todo mundo junto, piscina só de vocês." },
  "seguro-viagem": { image: "planeWing", line: "Para só pensar no que importa." },
  chip: { image: "phoneTrevi", line: "Pousou, já dá para mandar a foto." },
};

export function CategoryPanels({ base, categories, prices, cities }: { base: string; categories: StoreCategory[]; prices: Record<string, string | null>; cities: Record<string, string[]> }) {
  // o nome cabe inteiro no painel fechado: menos painéis, letra maior
  const size = categories.length >= 5 ? "lg:text-[clamp(2rem,2.7vw,3.2rem)]" : "lg:text-[clamp(2.4rem,3.4vw,4.2rem)]";
  return (
    <ul className="panels flex flex-col lg:h-[min(86vh,820px)] lg:flex-row">
      {categories.slice(0, 5).map((c) => {
        const t = PANEL[c.slug];
        const href = `${base}/${c.slug}`;
        const links = (cities[c.slug] ?? []).slice(0, 3);
        return (
          <li key={c.slug} className="group relative isolate min-h-[340px] min-w-0 overflow-hidden bg-ink text-white">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img {...fit(photo(t.image, 960, 1100) + (t.at ?? ""), "(max-width: 1023px) 90vw, 620px", 1280)} alt="" loading="lazy" className="absolute inset-0 -z-20 h-full w-full object-cover transition duration-[1.6s] ease-out group-hover:scale-[1.04]" />
            <div aria-hidden className="absolute inset-0 -z-10 bg-[linear-gradient(to_top,rgba(0,0,0,.85),rgba(0,0,0,.55)_55%,rgba(0,0,0,.05))] lg:bg-[linear-gradient(to_top,rgba(0,0,0,.85),rgba(0,0,0,.5)_34%,rgba(0,0,0,.08)_62%)]" />
            <div className="absolute inset-x-0 bottom-0 p-5 lg:p-6">
              <div className="more w-[min(20rem,calc(100vw-2.5rem))]">
                <p className="text-[17px] leading-snug">{t.line}</p>
                {prices[c.slug] && <p className="mt-2 text-[15px] font-semibold tabular">A partir de {prices[c.slug]}</p>}
                {links.length > 0 && (
                  <ul className="mt-3 flex gap-5 text-[15px] font-semibold" aria-label={`${c.short} por destino`}>
                    {links.map((city) => (
                      <li key={city}>
                        <Link href={`${href}?${toQuery({ destino: city })}`} className="relative z-10 inline-flex min-h-9 items-center underline decoration-white/50 underline-offset-[5px] hover:decoration-white">
                          {city}
                        </Link>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
              <h3 className={cn("serif mt-3 text-[3.4rem]", size, "font-semibold leading-[0.9] tracking-[-0.045em]")}>
                <Link href={href} className="after:absolute after:inset-0 after:content-['']">
                  {c.short}
                </Link>
              </h3>
            </div>
          </li>
        );
      })}
    </ul>
  );
}
