"use client";

/** Hotéis em cena aberta: um de cada vez, grande, com as opções lado a lado no topo para comparar preço. */
import { Columns2, Images, MapPin, Star } from "lucide-react";
import { Suspense, useState } from "react";
import { buttonClass, cn } from "@/components/ui";
import { brl } from "@/lib/format";
import type { QuoteItemVM } from "../../_components/quote-vm";
import { CompareStays } from "./compare-stays";
import { Amenities, ChooseBar, deltaText, Photos, StayFacts, type Choice, type Story } from "./pieces";

type Props = { items: QuoteItemVM[]; stories: Partial<Record<string, Story>>; choiceOf: (it: QuoteItemVM) => Choice; onOpen: (id: string) => void; /** Título na mesma linha das opções (computador). */ title?: string };

export function StayStage({ items, stories, choiceOf, onOpen, title }: Props) {
  const chosen = items.find((i) => choiceOf(i).on) ?? items[0];
  const [seen, setSeen] = useState<string | null>(null);
  const [comparing, setComparing] = useState(false);
  const it = items.find((i) => i.id === seen) ?? chosen;
  const c = choiceOf(it);
  const d = it.details;
  const story = stories[it.id];
  return (
    <article aria-label={it.title} className="">
      <div className="stay-head">
      {title && (
        <div className="stay-title mb-4 hidden items-end justify-between gap-8 lg:flex">
          <h2 className="display shrink-0 text-[clamp(2.75rem,6vw,5.25rem)]">{title}</h2>
          {items.length > 1 && (
            <button type="button" onClick={() => setComparing(true)} className={buttonClass("light", "md", "mb-1 !bg-surface !ring-0 hover:!bg-surface-2")}>
              <Columns2 className="h-5 w-5" /> <span>Comparar<span className="stay-extra"> lado a lado</span></span>
            </button>
          )}
        </div>
      )}
      {items.length > 1 && (
        <div role="group" aria-label="Opções de hospedagem" className="stay-tabs no-scrollbar -mx-4 mb-3 flex gap-2 overflow-x-auto px-4 sm:mx-0 sm:mb-4 sm:gap-3 sm:px-0 lg:mb-3">
          {items.map((o) => {
            const oc = choiceOf(o);
            const now = o.id === it.id;
            return (
              <button key={o.id} type="button" aria-pressed={now} onClick={() => setSeen(o.id)} className={cn("min-w-[13.5rem] flex-1 rounded-[1.5rem] px-5 py-4 text-left lg:flex lg:items-center lg:justify-between lg:gap-6 lg:py-3.5 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink", now ? "bg-ink text-white" : "bg-surface text-ink hover:bg-surface-2")}>
                <span className="line-clamp-2 text-[17px] leading-tight font-semibold tracking-[-0.025em]">{o.title}</span>
                <span className={cn("mt-0.5 block text-[15px] tabular lg:mt-0 lg:shrink-0", now ? "text-white/75" : "text-muted")}>
                  {oc.on ? "Sua escolha" : (deltaText(oc.delta) ?? brl(o.pix))}
                </span>
              </button>
            );
          })}
        </div>
      )}
      </div>
      {comparing && (
        <CompareStays
          items={items}
          stories={stories}
          choiceOf={choiceOf}
          onPick={(o) => {
            choiceOf(o).onToggle();
            setSeen(o.id);
          }}
          onClose={() => setComparing(false)}
        />
      )}
      <div className="stay-scene relative overflow-hidden rounded-[2rem] bg-surface sm:rounded-[2.5rem] lg:flex lg:min-h-[clamp(560px,calc(100svh-17.5rem),860px)] lg:justify-end lg:bg-ink">
        <div key={it.id} className="stage-in relative aspect-[4/5] sm:aspect-[16/10] lg:absolute lg:inset-0 lg:aspect-auto">
          <Photos it={it} story={story} onOpen={() => onOpen(it.id)} wide />
          <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/75 via-black/5 to-black/10 lg:bg-gradient-to-tr lg:from-black/80 lg:via-black/15" aria-hidden />
          <div className="pointer-events-none absolute inset-x-0 bottom-0 p-6 pb-20 text-white sm:p-10 sm:pb-20 lg:right-[30rem] lg:p-12 lg:pb-24">
            {!!d.stars && (
              <p className="mb-3 flex gap-1" aria-label={`${d.stars} estrelas`}>
                {Array.from({ length: d.stars }, (_, i) => (
                  <Star key={i} className="h-4 w-4 fill-current sm:h-5 sm:w-5" aria-hidden />
                ))}
              </p>
            )}
            <h3 className="display text-[clamp(2.4rem,6vw,5.5rem)]">{it.title}</h3>
            {it.location && (
              <p className="mt-4 flex items-start gap-1.5 text-[16px] sm:text-[18px]">
                <MapPin className="mt-1 h-4 w-4 shrink-0" /> {it.location}
              </p>
            )}
          </div>
        </div>
        <div className="stay-panel p-6 sm:p-8 lg:relative lg:m-4 lg:flex lg:w-[27rem] lg:p-7 lg:shrink-0 lg:flex-col lg:rounded-[2rem] lg:bg-white">
          <StayFacts it={it} />
          {story && (
            <Suspense fallback={null}>
              <Amenities story={story} max={6} board={d.board} />
            </Suspense>
          )}
          {d.description && <p className={cn("mt-5 whitespace-pre-line text-[15px] leading-relaxed text-muted", story && "line-clamp-4 ")}>{d.description}</p>}
          <div className="mt-auto pt-7 lg:pt-5">
            {story && (
              <button type="button" onClick={() => onOpen(it.id)} className={buttonClass("light", "md", "stay-inside mb-6 w-full lg:mb-4 lg:!bg-surface lg:!ring-0 lg:hover:!bg-surface-2 ")}>
                <Images className="h-4 w-4" /> Conhecer por dentro
              </button>
            )}
            <ChooseBar it={it} c={c} />
          </div>
        </div>
      </div>
    </article>
  );
}
