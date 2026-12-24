/**
 * Topo da página inicial: uma cena de cinema de borda a borda. A cada 6 s troca o lugar, com o nome dele
 * gigante e uma frase que dá vontade de ir. A busca fica na base da cena. O título da agência fica no
 * código para leitores de tela e buscadores. O nome do lugar leva ao guia dele.
 */
import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import type { CSSProperties, ReactNode } from "react";
import { fit, photo, type PhotoKey } from "@/lib/images";
import { LateImage } from "./late-image";
import { PauseScope } from "./pause-scope";
import { SearchTabs } from "./search-tabs";

type Tab = { key: string; label: string; icon: ReactNode; content: ReactNode };

/** Quatro cenas de 6 s (o ciclo de 24 s está em `.slide` e `.scene`, no globals.css). */
const SCENES: { key: PhotoKey; /** Guia em /destinos. */ id: string; lead: string; name: string }[] = [
  { key: "venice", id: "veneza", lead: "O dia termina devagar em", name: "Veneza" },
  { key: "colosseum", id: "roma", lead: "Quase três mil anos esperam por você em", name: "Roma" },
  { key: "eiffel", id: "paris", lead: "Uma noite nunca é suficiente em", name: "Paris" },
  { key: "santorini", id: "santorini", lead: "Acorde de frente para o mar em", name: "Santorini" },
];
const delay = (i: number) => ({ "--slide-delay": `${i * 6}s` }) as CSSProperties;

function Shot({ k, first }: { k: PhotoKey; first: boolean }) {
  const wide = fit(photo(k, 1600, 940), "100vw");
  const tall = fit(photo(k, 800, 1160), "100vw", 960);
  return (
    <picture>
      <source media="(max-width: 639px)" srcSet={tall.srcSet} sizes="100vw" />
      {first ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img {...wide} alt="" className="h-full w-full object-cover" loading="eager" fetchPriority="high" />
      ) : (
        <LateImage {...wide} alt="" className="h-full w-full object-cover" />
      )}
    </picture>
  );
}

export function StoreHero({ base, name, lines, tabs, pixAvailable, maxInstallments }: { base: string; name: string; lines: string[]; tabs: Tab[]; pixAvailable: boolean; maxInstallments: number }) {
  const trust = [`Até ${maxInstallments}x sem juros`, pixAvailable ? "Desconto no Pix" : null, "Preço confirmado antes de pagar"].filter((t): t is string => !!t);
  return (
    <PauseScope data-cover="" className="relative isolate z-20 bg-ink text-white" label="a troca de fotos">
      <h1 className="sr-only">
        {name}: {lines.join(" ")}
      </h1>
      <div aria-hidden className="absolute inset-0 -z-10 overflow-hidden">
        {SCENES.map((s, i) => (
          <div key={s.key} className="slide absolute inset-0" style={delay(i)}>
            <Shot k={s.key} first={i === 0} />
          </div>
        ))}
        <div className="absolute inset-0 bg-[linear-gradient(to_bottom,rgba(0,0,0,.5),transparent_22%,rgba(0,0,0,.12)_34%,rgba(0,0,0,.42)_52%,rgba(0,0,0,.8))] max-sm:bg-[linear-gradient(to_bottom,transparent_16%,rgba(0,0,0,.2)_24%,rgba(0,0,0,.56)_40%,rgba(0,0,0,.5)_60%,rgba(0,0,0,.8))]" />
      </div>

      <div className="mx-auto flex min-h-[820px] max-w-[1440px] flex-col justify-end px-4 pb-5 pt-36 sm:min-h-[760px] sm:px-8 sm:pb-8 lg:h-[100svh] lg:max-h-[1080px] lg:min-h-[640px]">
        <div className="relative mb-8 h-[clamp(7.5rem,21vw,20rem)] sm:mb-14 lg:mb-[clamp(2.5rem,3.6vw,4.5rem)]">
          {SCENES.map((s, i) => (
            <Link key={s.key} href={`${base}/destinos/${s.id}`} aria-label={`Conheça ${s.name}`} className="scene group absolute bottom-0 left-0 block w-fit" style={delay(i)}>
              <span className="block max-w-[24ch] text-[clamp(1.1rem,1.9vw,1.75rem)] font-medium leading-tight sm:max-w-none">{s.lead}</span>
              <span className="display mt-2 flex items-center gap-[0.14em] whitespace-nowrap text-[clamp(3.6rem,14.5vw,14rem)] !leading-[0.86] sm:mt-5">
                {s.name}
                <ArrowUpRight aria-hidden strokeWidth={1.25} className="h-[0.42em] w-[0.42em] transition duration-500 group-hover:-translate-y-[0.06em] group-hover:translate-x-[0.06em]" />
              </span>
            </Link>
          ))}
        </div>
        {tabs.length > 0 ? <SearchTabs tabs={tabs} aside={trust.join("  ·  ")} /> : <p className="rounded-card bg-paper px-6 py-8 text-center text-[15px] text-muted">Em breve, produtos para a sua viagem.</p>}
      </div>
    </PauseScope>
  );
}
