"use client";

/**
 * Navegação do orçamento, sempre à mão: no computador as partes ficam no topo da loja; no celular, no botão
 * "Menu" da barra de baixo, perto do polegar. O menu também é o resumo: o que está em cada parte e o valor.
 */
import { ArrowRight, CalendarDays, Flag, List, PlaneTakeoff, type LucideIcon } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { buttonClass, cn } from "@/components/ui";
import { Dialog } from "../../orcamentos/_components/dialog";
import { jumpTo, jumpToStart } from "./jump";

export type Stop = { id: string; label: string; icon: LucideIcon; line: string; price: string | null };
export const DAYS_ICON = CalendarDays;
export const END_ICON = Flag;

const lastKey = (token: string) => `orcamento:${token}:parte`;

/** Última parte que o cliente viu neste aparelho (para "Continuar em…"). */
export function lastSeen(token: string): string | null {
  try {
    return localStorage.getItem(lastKey(token));
  } catch {
    return null;
  }
}

/** Parte que está na tela (nenhuma durante a abertura e o globo) e se a abertura já passou. */
export function useWhere(token: string, ids: string[]) {
  const [at, setAt] = useState<string | null>(null);
  const [past, setPast] = useState(false);
  const list = ids.join();
  useEffect(() => {
    let frame = 0;
    const look = () => {
      frame = 0;
      const line = window.innerHeight * 0.4;
      const seen = list
        .split(",")
        .map((id) => ({ id, top: document.getElementById(id)?.getBoundingClientRect().top ?? Infinity }))
        .filter((s) => s.top <= line);
      // partes lado a lado têm a mesma altura: vale a que foi pedida, senão a primeira
      const row = seen.filter((s) => Math.abs(s.top - seen[seen.length - 1].top) < 4);
      setAt((row.find((s) => location.hash === `#${s.id}`) ?? row[0])?.id ?? null);
      const opening = document.querySelector("[data-opening]")?.getBoundingClientRect();
      setPast(!opening || opening.bottom <= window.innerHeight * 0.5);
    };
    const ask = () => {
      frame ||= requestAnimationFrame(look);
    };
    look();
    window.addEventListener("scroll", ask, { passive: true });
    window.addEventListener("resize", ask);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", ask);
      window.removeEventListener("resize", ask);
    };
  }, [list]);
  useEffect(() => {
    if (!at) return;
    try {
      localStorage.setItem(lastKey(token), at);
    } catch {
      // navegação privada: só não lembra onde parou
    }
  }, [at, token]);
  return { at, past };
}

/** Computador: as partes no topo da loja, no lugar do menu de vitrine. */
export function TopNav({ stops, at, past, onMenu, children }: { onMenu: () => void; stops: Stop[]; at: string | null; past: boolean; children: ReactNode }) {
  const [slot, setSlot] = useState<Element | null>(null);
  const rail = useRef<HTMLElement>(null);
  // o lugar fica no topo da loja, que é montado pelo servidor
  useEffect(() => setSlot(document.querySelector("[data-header-slot]")), []);
  // em tela estreita a parte atual entra na faixa sem mexer na rolagem da página
  useEffect(() => {
    const box = rail.current;
    const tab = box?.querySelector<HTMLElement>("[aria-current]");
    if (box && tab) box.scrollLeft = tab.offsetLeft - (box.clientWidth - tab.offsetWidth) / 2;
  }, [at, slot]);
  // partes demais para a largura: em vez de cortar nomes, vira um botão com a parte atual, que abre o menu
  const [fold, setFold] = useState(false);
  useEffect(() => {
    const box = rail.current;
    if (!box) return;
    const measure = () => setFold(box.scrollWidth > box.clientWidth + 1);
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(box);
    return () => ro.disconnect();
  }, [slot, stops.length]);
  if (!slot) return null;
  return createPortal(
    <div className="trip-top hidden min-w-0 flex-1 items-center gap-2 lg:flex xl:gap-5">
      <div className="relative flex min-w-0 flex-1 justify-center">
      {fold && (
        <button type="button" onClick={onMenu} aria-haspopup="dialog" className="absolute inset-y-0 z-10 flex h-11 items-center gap-2 rounded-full bg-surface px-5 text-[15px] font-semibold hover:bg-surface-2">
          <List className="h-4 w-4" aria-hidden /> {stops.find((t) => t.id === at)?.label ?? "Partes da viagem"}
        </button>
      )}
      <nav ref={rail} aria-label="Partes da viagem" className={cn("no-scrollbar relative flex min-w-0 flex-1 gap-0.5 overflow-x-auto", fold && "invisible")}>
        {stops.map((t) => (
          <a
            key={t.id}
            href={`#${t.id}`}
            aria-current={at === t.id ? "true" : undefined}
            onClick={(e) => {
              e.preventDefault();
              jumpTo(t.id);
            }}
            className={cn("flex h-11 shrink-0 items-center rounded-full px-2 text-[14px] font-semibold transition-colors xl:px-3.5 xl:text-[15px] first:ml-auto last:mr-auto focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ink", at === t.id ? "bg-ink text-white" : "text-ink/70 hover:bg-surface hover:text-ink")}
          >
            {t.label}
          </a>
        ))}
      </nav>
      </div>
      <div className="trip-total flex shrink-0 items-center gap-1 xl:gap-4" data-off={past ? undefined : ""} inert={!past}>
        {children}
      </div>
    </div>,
    slot,
  );
}

/** Celular: menu, total e reservar, numa barra só. */
export function BottomBar({ past, onMenu, children }: { past: boolean; onMenu: () => void; children: ReactNode }) {
  return (
    <div className="pay-bar fixed inset-x-0 bottom-0 z-40 flex items-center gap-3 border-t border-line bg-white/95 px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3 backdrop-blur lg:hidden" data-off={past ? undefined : ""} inert={!past}>
      <button type="button" onClick={onMenu} aria-haspopup="dialog" className={buttonClass("light", "md", "!h-12 shrink-0 !px-4")}>
        <List className="h-5 w-5" aria-hidden /> Menu
      </button>
      {children}
    </div>
  );
}

export function TripMenu({ title, stops, at, onClose, footer }: { title: string; stops: Stop[]; at: string | null; onClose: () => void; footer?: ReactNode }) {
  // fecha antes de andar: com a janela aberta a página está travada
  const go = (move: () => void) => {
    onClose();
    setTimeout(move);
  };
  return (
    <Dialog title={title} onClose={onClose} footer={footer}>
      <ul className="-mx-2">
        {stops.map((s) => (
          <li key={s.id}>
            <button type="button" aria-current={at === s.id ? "true" : undefined} onClick={() => go(() => jumpTo(s.id))} className={cn("flex min-h-[4.25rem] w-full items-center gap-4 rounded-2xl px-3 py-2.5 text-left", at === s.id ? "bg-surface" : "hover:bg-surface")}>
              <span className={cn("grid h-11 w-11 shrink-0 place-items-center rounded-full", at === s.id ? "bg-ink text-white" : "bg-surface")}>
                <s.icon className="h-5 w-5" strokeWidth={1.8} aria-hidden />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-[17px] font-semibold leading-tight tracking-[-0.02em]">{s.label}</span>
                <span className="mt-0.5 line-clamp-1 text-[14px] text-muted">{s.line}</span>
              </span>
              {s.price && <span className="shrink-0 text-[15px] font-semibold tabular">{s.price}</span>}
            </button>
          </li>
        ))}
      </ul>
      <button type="button" onClick={() => go(jumpToStart)} className="mt-2 inline-flex h-12 items-center gap-2.5 px-1 text-[15px] font-semibold text-ink/70 hover:text-ink">
        <PlaneTakeoff className="h-5 w-5" aria-hidden /> Rever a abertura
      </button>
    </Dialog>
  );
}

/** No fim de cada parte: a próxima, a um toque. */
export function NextStop({ stop, className }: { stop?: Stop; className?: string }) {
  if (!stop) return null;
  return (
    <p className={cn("flex justify-end pt-6", className)}>
      <a
        href={`#${stop.id}`}
        onClick={(e) => {
          e.preventDefault();
          jumpTo(stop.id);
        }}
        className="group inline-flex h-12 items-center gap-2.5 text-[17px] font-semibold tracking-[-0.02em]"
      >
        <span className="font-normal text-muted">A seguir</span> {stop.label}
        <ArrowRight className="h-5 w-5 transition-transform group-hover:translate-x-1 motion-reduce:transition-none" aria-hidden />
      </a>
    </p>
  );
}
