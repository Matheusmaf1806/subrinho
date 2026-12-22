"use client";

/** O dia a dia como um filme: no computador a rolagem anda pelos dias; no celular, desliza com o dedo. */
import { ChevronLeft, ChevronRight } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { cn } from "@/components/ui";
import { formatDateBr } from "@/components/date-picker";
import { formatClock } from "@/lib/clock";
import { daySky, type StoryDay } from "@/lib/quote-view";
import { glideTo } from "./jump";
import { iconOf } from "./pieces";
import { useStageProgress } from "./use-stage";

const short = (iso: string) => formatDateBr(iso, { year: false });

export function DayFilm({ days, photos, line }: { days: StoryDay[]; photos: Map<string, string>; line?: string | null }) {
  const root = useRef<HTMLDivElement>(null);
  const rail = useRef<HTMLOListElement>(null);
  const [run, setRun] = useState(0);
  // quanto a fita precisa andar para o último dia aparecer
  useEffect(() => {
    const el = rail.current;
    if (!el) return;
    const pinned = matchMedia("(min-width: 1024px) and (prefers-reduced-motion: no-preference)");
    const measure = () => setRun(pinned.matches ? Math.max(0, el.scrollWidth - el.clientWidth) : 0);
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    const first = requestAnimationFrame(() => mark(el.scrollLeft, el.scrollWidth - el.clientWidth));
    pinned.addEventListener("change", measure);
    return () => {
      ro.disconnect();
      cancelAnimationFrame(first);
      pinned.removeEventListener("change", measure);
    };
  }, [days]);
  // dias inteiros na tela (no celular, um; no computador, dois ou três) e se a fita chegou ao fim
  const [seenDays, setSeenDays] = useState({ from: 0, to: 0, end: false });
  const chips = useRef<HTMLDivElement>(null);
  // no celular nem todo dia cabe na faixa: o atual fica à vista
  useEffect(() => {
    const box = chips.current;
    const chip = box?.children[seenDays.from] as HTMLElement | undefined;
    if (box && chip) box.scrollLeft = chip.offsetLeft - (box.clientWidth - chip.offsetWidth) / 2;
  }, [seenDays.from]);
  const kids = () => [...(rail.current?.children ?? [])] as HTMLElement[];
  const mark = (x: number, max: number) => {
    const el = rail.current;
    if (!el) return;
    const all = kids();
    const pos = all.map((k) => k.offsetLeft - all[0].offsetLeft);
    const from = Math.max(0, pos.findIndex((s) => s >= x - 40));
    const to = Math.max(from, pos.findLastIndex((s, i) => s + all[i].offsetWidth <= x + el.clientWidth));
    const end = x >= max - 4;
    setSeenDays((o) => (o.from === from && o.to === to && o.end === end ? o : { from, to, end }));
  };
  useStageProgress(root, (p, el) => {
    el.style.setProperty("--run", String(p));
    if (run) mark(p * run, run);
  });
  const go = (i: number) => {
    const el = rail.current;
    const box = root.current;
    if (!el || !box) return;
    const all = kids();
    if (!all[i]) return;
    const x = all[i].offsetLeft - all[0].offsetLeft;
    if (!run) return glideTo(x, { rail: el });
    // preso na tela: cada ponto da fita é um ponto de rolagem da página
    const top = Number.parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--store-top")) || 72;
    glideTo(box.getBoundingClientRect().top + window.scrollY - top + Math.min(run, x));
  };
  // toques seguidos somam: conta a partir do dia para onde a fita já está indo
  const goal = useRef<{ i: number; t: number } | null>(null);
  const step = (d: number) => {
    const from = goal.current && performance.now() - goal.current.t < 700 ? goal.current.i : seenDays.from;
    const i = Math.min(days.length - 1, Math.max(0, from + d));
    goal.current = { i, t: performance.now() };
    go(i);
  };
  const on = (i: number) => i >= seenDays.from && i <= seenDays.to;
  const seen = new Set<string>();
  return (
    <div ref={root} style={{ "--film": `${run}px` } as React.CSSProperties} className="film relative">
      <div className="film-stage flex flex-col">
        <div className="mx-auto flex w-full max-w-[110rem] flex-wrap items-end justify-between gap-x-10 gap-y-3 px-4 pb-5 sm:px-8 sm:pb-6">
          <h2 className="display text-[clamp(2.75rem,8vw,6rem)]">Dia a dia</h2>
          {line && <p className="max-w-[36ch] pb-1 text-[17px] leading-snug text-muted">{line}</p>}
        </div>
        <div className="mx-auto flex w-full max-w-[110rem] items-center gap-3 px-4 pb-4 sm:px-8 sm:pb-5">
          <div ref={chips} role="group" aria-label="Ir para o dia" className="no-scrollbar relative flex min-w-0 flex-1 gap-1 overflow-x-auto">
            {days.map((d, i) => (
              <button key={i} type="button" onClick={() => go(i)} aria-pressed={on(i)} aria-label={d.kind === "free" ? (d.count === 1 ? `Dia livre, ${short(d.from)}` : `Dias livres, ${short(d.from)} a ${short(d.to)}`) : `Dia ${d.n}, ${short(d.date)}`} className={cn("h-11 min-w-11 shrink-0 rounded-full px-3.5 text-[15px] font-semibold tabular transition-colors", on(i) ? "bg-ink text-white" : "text-ink/65 hover:bg-surface hover:text-ink")}>
                {d.kind === "free" ? (d.count === 1 ? "Livre" : `${d.count} livres`) : d.n}
              </button>
            ))}
          </div>
          <button type="button" onClick={() => step(-1)} disabled={seenDays.from === 0} aria-label="Dia anterior" className="grid h-12 w-12 shrink-0 place-items-center rounded-full bg-surface hover:bg-surface-2 disabled:opacity-35">
            <ChevronLeft className="h-5 w-5" />
          </button>
          <button type="button" onClick={() => step(1)} disabled={seenDays.end} aria-label="Próximo dia" className="grid h-12 w-12 shrink-0 place-items-center rounded-full bg-ink text-white disabled:opacity-35">
            <ChevronRight className="h-5 w-5" />
          </button>
        </div>
        <ol ref={rail} onScroll={(e) => !run && mark(e.currentTarget.scrollLeft, e.currentTarget.scrollWidth - e.currentTarget.clientWidth)} tabIndex={0} aria-label="Dias da viagem" className="film-rail no-scrollbar flex min-h-0 flex-1 gap-3 px-4 sm:gap-4 sm:px-8 2xl:px-[max(2rem,calc((100vw-110rem)/2+2rem))]">
          {days.map((d) => {
            if (d.kind === "free")
              return (
                <li key={`f${d.from}`} className="film-day sky-noon relative flex w-[62vw] shrink-0 flex-col justify-between overflow-hidden rounded-[2rem] p-6 text-ink sm:w-80 sm:p-8">
                  <span className="film-sun" aria-hidden />
                  <p className="relative text-[clamp(2rem,3.4vw,3rem)] font-semibold leading-[0.95] tracking-[-0.05em]">{d.count === 1 ? "Dia livre" : `${d.count} dias livres`}</p>
                  <p className="relative text-[17px] font-medium leading-snug">
                    {d.count === 1 ? short(d.from) : `${short(d.from)} a ${short(d.to)}`}
                    <span className="block font-normal">para aproveitar no seu ritmo</span>
                  </p>
                </li>
              );
            const cover = d.events.map((e) => e.itemId).find((id) => photos.has(id) && !seen.has(id));
            if (cover) seen.add(cover);
            const sky = daySky(d.events.find((e) => e.time)?.time);
            const light = !cover && sky !== "night";
            return (
              <li key={d.date} className={cn("film-day relative isolate flex w-[82vw] shrink-0 flex-col justify-between overflow-hidden rounded-[2rem] p-6 sm:w-[34rem] sm:p-10", cover ? "bg-ink text-white" : `sky-${sky}`, light && "text-ink", !cover && !light && "text-white")}>
                {cover && (
                  <>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={photos.get(cover)} alt="" loading="lazy" className="absolute inset-0 -z-10 h-full w-full object-cover" />
                    <span className="absolute inset-0 -z-10 bg-gradient-to-t from-black/90 via-black/35 to-black/35" aria-hidden />
                  </>
                )}
                <p className="flex items-start justify-between gap-4">
                  <span className="text-[clamp(5rem,11vw,9rem)] font-semibold leading-[0.78] tracking-[-0.07em] tabular">{d.n}</span>
                  <span className="text-[17px] font-medium">{short(d.date)}</span>
                </p>
                <ul className="space-y-4 pt-8">
                  {d.events.map((e, i) => {
                    const Icon = iconOf(e.category);
                    return (
                      <li key={i} className="flex gap-3.5">
                        <Icon className="mt-1 h-5 w-5 shrink-0 opacity-80" strokeWidth={1.8} aria-hidden />
                        <p className="min-w-0 text-[18px] font-semibold leading-snug tracking-[-0.02em] sm:text-[20px]">
                          {e.time && <span className="tabular">{formatClock(e.time)} </span>}
                          {e.title}
                          {e.detail && <span className="mt-0.5 block text-[15px] font-normal tracking-normal opacity-80">{e.detail}</span>}
                        </p>
                      </li>
                    );
                  })}
                </ul>
              </li>
            );
          })}
        </ol>
      </div>
    </div>
  );
}
