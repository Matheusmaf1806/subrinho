"use client";

/**
 * Fileira de produtos da página inicial: título simples, abas por cidade e cartões que deslizam de lado
 * (dedo no celular, setas no computador). Os cartões vêm prontos do servidor; a aba só troca qual aparece.
 */
import Link from "next/link";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { cn } from "@/components/ui";

export type ShelfTab = { key: string; label: string; /** "Ver todos" desta aba. */ href: string; more: string; cards: { key: string; node: ReactNode }[] };

const CARD = "w-[clamp(218px,62vw,264px)] shrink-0 snap-start lg:w-[calc((100%-4rem)/5)]";

function Row({ tab, label }: { tab: ShelfTab; label: string }) {
  const row = useRef<HTMLUListElement>(null);
  const [edge, setEdge] = useState({ start: true, end: false });
  useEffect(() => {
    const el = row.current;
    if (!el) return;
    const on = () => setEdge({ start: el.scrollLeft < 8, end: el.scrollLeft + el.clientWidth > el.scrollWidth - 8 });
    on();
    el.addEventListener("scroll", on, { passive: true });
    const size = new ResizeObserver(on);
    size.observe(el);
    return () => {
      el.removeEventListener("scroll", on);
      size.disconnect();
    };
  }, []);
  const go = (dir: 1 | -1) => row.current?.scrollBy({ left: dir * row.current.clientWidth * 0.85, behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  const arrow = "absolute top-[78px] z-20 hidden h-12 w-12 place-items-center rounded-full bg-white text-ink shadow-[0_10px_30px_-8px_rgba(0,0,0,.45)] ring-1 ring-black/10 transition hover:bg-ink hover:text-white sm:grid";
  return (
    <div className="relative">
      <ul ref={row} aria-label={label} className="no-scrollbar -mx-4 flex snap-x scroll-px-4 gap-4 overflow-x-auto px-4 pb-2 sm:mx-0 sm:scroll-px-0 sm:px-0">
        {tab.cards.map((c) => (
          <li key={c.key} className={CARD}>
            {c.node}
          </li>
        ))}
        <li className={cn(CARD, "flex")}>
          <Link href={tab.href} className="group flex w-full flex-col items-start justify-end gap-4 rounded-card bg-surface p-6 text-[1.35rem] font-semibold leading-tight tracking-[-0.02em] text-ink transition hover:bg-surface-2">
            {tab.more}
            <span aria-hidden className="grid h-12 w-12 place-items-center rounded-full bg-accent text-accent-fg transition group-hover:translate-x-1">
              <ChevronRight className="h-6 w-6" />
            </span>
          </Link>
        </li>
      </ul>
      {!edge.start && (
        <button type="button" onClick={() => go(-1)} aria-label={`${label}: voltar`} className={cn(arrow, "-left-3")}>
          <ChevronLeft className="h-6 w-6" aria-hidden />
        </button>
      )}
      {!edge.end && (
        <button type="button" onClick={() => go(1)} aria-label={`${label}: ver mais`} className={cn(arrow, "-right-3")}>
          <ChevronRight className="h-6 w-6" aria-hidden />
        </button>
      )}
    </div>
  );
}

export function Shelf({ title, note, tabs, cover, className }: { title: string; note?: string; tabs: ShelfTab[]; /** Foto que abre a fileira, com o título por cima. */ cover?: ReactNode; className?: string }) {
  const [active, setActive] = useState(tabs[0]?.key);
  const id = useId();
  const tab = tabs.find((t) => t.key === active) ?? tabs[0];
  const strip = useRef<HTMLDivElement>(null);
  if (!tab) return null;
  const move = (e: React.KeyboardEvent) => {
    const step = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    const next = (tabs.indexOf(tab) + step + tabs.length) % tabs.length;
    setActive(tabs[next].key);
    (strip.current?.children[next] as HTMLElement | undefined)?.focus();
  };
  return (
    <section aria-labelledby={id} className={cn("mx-auto max-w-[1440px] px-4 sm:px-8", className)}>
      <div className={cn("flex items-end justify-between gap-4", !!cover && "relative isolate min-h-[300px] overflow-hidden rounded-card bg-ink p-5 text-white max-sm:flex-col max-sm:items-start max-sm:justify-end sm:min-h-[360px] sm:p-10")}>
        {cover}
        <div>
          <h2 id={id} className={cn("font-semibold", cover ? "max-w-[14ch] text-balance text-[clamp(2.4rem,4.2vw,4rem)] leading-[0.98] tracking-[-0.04em]" : "text-[clamp(1.85rem,3vw,2.6rem)] leading-[1.02] tracking-[-0.035em] text-ink")}>
            {title}
          </h2>
          {note && <p className={cn("text-[15px] sm:text-[16px]", cover ? "mt-3 text-white/90" : "mt-1.5 text-muted")}>{note}</p>}
        </div>
        <Link href={tab.href} aria-label={tab.more} className={cn("inline-flex shrink-0 items-center text-[16px] font-semibold", cover ? "h-12 rounded-full bg-white px-6 text-ink transition hover:bg-white/90" : "min-h-11 text-ink underline decoration-accent decoration-2 underline-offset-[6px]")}>
          {cover ? tab.more : "Ver todos"}
        </Link>
      </div>
      {tabs.length > 1 && (
        <div ref={strip} role="tablist" aria-label={`${title}: escolha a cidade`} onKeyDown={move} className="no-scrollbar -mx-4 mt-4 flex gap-2 overflow-x-auto px-4 py-0.5 sm:mx-0 sm:px-0.5">
          {tabs.map((t) => (
            <button
              key={t.key}
              id={`${id}-${t.key}`}
              type="button"
              role="tab"
              aria-selected={t === tab}
              aria-controls={`${id}-painel-${t.key}`}
              tabIndex={t === tab ? 0 : -1}
              onClick={() => setActive(t.key)}
              className={cn("inline-flex h-11 shrink-0 items-center rounded-full px-5 text-[15px] font-semibold transition", t === tab ? "bg-ink text-white" : "bg-surface text-ink hover:bg-surface-2")}
            >
              {t.label}
            </button>
          ))}
        </div>
      )}
      {tabs.map((t) => (
        <div key={t.key} hidden={t !== tab} className="mt-5" {...(tabs.length > 1 ? { role: "tabpanel", id: `${id}-painel-${t.key}`, "aria-labelledby": `${id}-${t.key}` } : {})}>
          <Row tab={t} label={tabs.length > 1 ? `${title}, ${t.label}` : title} />
        </div>
      ))}
    </section>
  );
}

/** Espaço da fileira enquanto os preços chegam (mesma altura, a página não pula). */
export function ShelfSkeleton({ title, tabs, className }: { title: string; tabs: boolean; className?: string }) {
  return (
    <section aria-busy="true" className={cn("mx-auto max-w-[1440px] px-4 sm:px-8", className)}>
      <h2 className="text-[clamp(1.85rem,3vw,2.6rem)] font-semibold leading-[1.02] tracking-[-0.035em] text-ink">{title}</h2>
      <p className="mt-1.5 text-[15px] text-muted sm:text-[16px]">Buscando os preços…</p>
      {tabs && <div className="mt-4 h-12" />}
      <div aria-hidden className="mt-5 flex gap-4 overflow-hidden pb-2">
        {Array.from({ length: 5 }, (_, i) => (
          <div key={i} className={CARD}>
            <div className="skeleton h-[200px] rounded-[0.35rem]" />
            <div className="skeleton mt-4 h-6 w-4/5 rounded" />
            <div className="skeleton mt-3 h-4 w-1/2 rounded" />
            <div className="mt-[150px]" />
          </div>
        ))}
      </div>
    </section>
  );
}
