/**
 * Topo da página inicial: uma cena de cinema de borda a borda. A cada 6 s troca o lugar, com o nome dele
 * gigante e uma frase que dá vontade de ir. A busca fica na base da cena. O título da agência fica no
 * código para leitores de tela e buscadores (a cena é decorativa).
 */
import type { CSSProperties, ReactNode } from "react";
import { fit, photo, type PhotoKey } from "@/lib/images";
import { LateImage } from "./late-image";
import { PauseScope } from "./pause-scope";
import { SearchTabs } from "./search-tabs";

type Tab = { key: string; label: string; icon: ReactNode; content: ReactNode };

/** Quatro cenas de 6 s (o ciclo de 24 s está em `.slide` e `.scene`, no globals.css). */
const SCENES: { key: PhotoKey; lead: string; name: string }[] = [
  { key: "vernazza", lead: "O dia termina devagar em", name: "Cinque Terre" },
  { key: "colosseum", lead: "Quase três mil anos esperam por você em", name: "Roma" },
  { key: "eiffel", lead: "Uma noite nunca é suficiente em", name: "Paris" },
  { key: "santorini", lead: "Acorde de frente para o mar em", name: "Santorini" },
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

export function StoreHero({ name, lines, tabs, pixAvailable, maxInstallments }: { name: string; lines: string[]; tabs: Tab[]; pixAvailable: boolean; maxInstallments: number }) {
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
        <div className="absolute inset-0 bg-[linear-gradient(to_bottom,rgba(0,0,0,.5),transparent_22%,rgba(0,0,0,.12)_34%,rgba(0,0,0,.42)_52%,rgba(0,0,0,.8))]" />
      </div>

      <div className="mx-auto flex min-h-[820px] max-w-[1440px] flex-col justify-end px-4 pb-5 pt-36 sm:min-h-[760px] sm:px-8 sm:pb-8 lg:h-[100svh] lg:max-h-[1080px] lg:min-h-[640px]">
        <div aria-hidden className="relative mb-8 h-[clamp(7.5rem,21vw,20rem)] sm:mb-14 lg:mb-[clamp(2.5rem,3.6vw,4.5rem)]">
          {SCENES.map((s, i) => (
            <div key={s.key} className="scene absolute inset-x-0 bottom-0" style={delay(i)}>
              <p className="max-w-[24ch] text-[clamp(1.1rem,1.9vw,1.75rem)] font-medium leading-tight sm:max-w-none">{s.lead}</p>
              <p className="display mt-2 whitespace-nowrap text-[clamp(3.6rem,14.5vw,14rem)] !leading-[0.86] sm:mt-5">{s.name}</p>
            </div>
          ))}
        </div>
        {tabs.length > 0 ? <SearchTabs tabs={tabs} aside={trust.join("  ·  ")} /> : <p className="rounded-card bg-paper px-6 py-8 text-center text-[15px] text-muted">Em breve, produtos para a sua viagem.</p>}
      </div>
    </PauseScope>
  );
}
