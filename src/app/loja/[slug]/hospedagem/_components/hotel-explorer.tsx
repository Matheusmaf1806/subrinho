"use client";

/**
 * Resultado da busca de hotéis em três vistas (grade, lista, mapa) com filtros que respondem na hora: a lista
 * inteira já está no navegador, nada é consultado de novo. O estado fica no endereço para voltar igual.
 */
import dynamic from "next/dynamic";
import { startTransition, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useModal } from "@/components/use-modal";
import { createPortal } from "react-dom";
import { ChevronDown, LayoutGrid, List, Map as MapIcon, SlidersHorizontal, X } from "lucide-react";
import { cn } from "@/components/ui";
import { activeCount, applyPatch, FILTER_KEYS, filterHotels, filterParams, inBox, mainBox, NO_FILTERS, sortHotels, valueScores, type Box, type HotelFilters, type HotelPatch, type HotelSort, type HotelView, type HotelVM } from "@/lib/hotel-filters";
import type { Landmark } from "@/lib/hotel-places";
import type { QuickCtx } from "../../_components/quick-add";
import { FilterPanel } from "./filter-panel";
import { GridCard, ListRow, MapRow, money } from "./hotel-cards";

const HotelMap = dynamic(() => import("./hotel-map").then((m) => m.HotelMap), { ssr: false, loading: () => <div className="skeleton h-full w-full bg-surface-2" /> });

const PAGE = 24;
const VIEWS: { key: HotelView; label: string; icon: typeof List }[] = [
  { key: "grade", label: "Grade", icon: LayoutGrid },
  { key: "lista", label: "Lista", icon: List },
  { key: "mapa", label: "Mapa", icon: MapIcon },
];

type Props = { hotels: HotelVM[]; /** a lista completa, quando a página abriu só com parte dela */ more?: Promise<HotelPatch> | null; initial: HotelFilters; landmarks: Landmark[]; nights: number; pix: boolean; quick: QuickCtx; summary: string };

const orders = (near: boolean): [HotelSort, string][] => [["recomendados", "Recomendados"], ["preco", "Menor preço"], ["preco-desc", "Maior preço"], ["estrelas", "Mais estrelas"], ...(near ? [["perto", "Mais perto"] as [HotelSort, string]] : [])];

export function HotelExplorer({ hotels: opening, more: coming = null, initial, landmarks, nights, pix, quick, summary }: Props) {
  const [hotels, setHotels] = useState(opening);
  const [searching, setSearching] = useState(!!coming);
  const [waiting, setWaiting] = useState<HotelPatch | null>(null);
  const [partial, setPartial] = useState(false);
  const mappable = useMemo(() => hotels.some((h) => h.geo), [hotels]);
  const [f, setF] = useState<HotelFilters>(() => ({ ...initial, vista: initial.vista === "mapa" && !mappable ? "grade" : initial.vista }));
  const [shown, setShown] = useState(PAGE);
  const [sheet, setSheet] = useState(false);
  const [active, setActive] = useState<string | null>(null);
  const [hover, setHover] = useState<string | null>(null);
  const [area, setArea] = useState<Box | null>(null);
  const [fit, setFit] = useState({ n: 0, all: false });
  const sheetBox = useRef<HTMLDivElement>(null);
  useModal(sheetBox, sheet);
  const top = useRef<HTMLDivElement>(null);
  const column = useRef<HTMLDivElement>(null);

  // lista completa: entra sozinha se a pessoa ainda está no alto; se já rolou, espera o toque (nada pula)
  useEffect(() => {
    if (!coming) return;
    let on = true;
    void coming.then(
      (p) => {
        if (!on) return;
        if (p.failed) setPartial(true);
        const reading = (top.current?.getBoundingClientRect().top ?? 0) < -240;
        if (reading && p.add.length + p.drop.length > 0) {
          setSearching(false);
          setWaiting(p);
        } else
          startTransition(() => {
            setHotels((cur) => applyPatch(cur, p));
            setSearching(false);
          });
      },
      () => on && setSearching(false),
    );
    return () => {
      on = false;
    };
  }, [coming]);
  const accept = () => {
    if (!waiting) return;
    setHotels((cur) => applyPatch(cur, waiting));
    setWaiting(null);
    top.current?.scrollIntoView({ block: "start", behavior: "auto" });
  };

  const near = useMemo(() => landmarks.find((l) => l.id === f.perto) ?? null, [landmarks, f.perto]);
  const scores = useMemo(() => valueScores(hotels, landmarks), [hotels, landmarks]);
  const matched = useMemo(() => sortHotels(filterHotels(hotels, f, near), f.ordem, near, scores), [hotels, f, near, scores]);
  const onMap = f.vista === "mapa";
  const visible = useMemo(() => (onMap && area ? matched.filter((h) => h.geo && inBox(h.geo, area)) : matched), [onMap, area, matched]);
  const box = useMemo(() => mainBox(hotels, fit.all), [hotels, fit.all]);
  const chosen = active ? (matched.find((h) => h.ref === active) ?? null) : null;
  const n = activeCount(f);

  const set = useCallback((patch: Partial<HotelFilters>) => {
    setF((cur) => ({ ...cur, ...patch }));
    setShown(PAGE);
  }, []);

  // o endereço acompanha os filtros (com uma pausa: arrastar o preço não grava a cada passo)
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    const t = setTimeout(() => {
      const sp = new URLSearchParams(window.location.search);
      for (const k of [...FILTER_KEYS, "pagina"]) sp.delete(k);
      for (const [k, v] of Object.entries(filterParams(f))) sp.set(k, v);
      window.history.replaceState(null, "", `?${sp}`);
    }, 250);
    return () => clearTimeout(t);
  }, [f]);

  const setView = (vista: HotelView) => {
    set({ vista });
    setActive(null);
    // trocar de vista começa do alto da lista, não do meio
    requestAnimationFrame(() => {
      const y = top.current?.getBoundingClientRect().top ?? 0;
      if (y < 0 || vista === "mapa") top.current?.scrollIntoView({ block: "start", behavior: vista === "mapa" ? "smooth" : "auto" });
    });
  };

  const pick = useCallback((ref: string | null) => {
    setActive(ref);
    if (ref) column.current?.querySelector(`[data-ref="${CSS.escape(ref)}"]`)?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, []);

  useEffect(() => {
    if (!sheet) return;
    const prev = document.documentElement.style.overflow;
    document.documentElement.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setSheet(false);
    window.addEventListener("keydown", onKey);
    return () => {
      document.documentElement.style.overflow = prev;
      window.removeEventListener("keydown", onKey);
    };
  }, [sheet]);

  const clear = () => set({ ...NO_FILTERS, vista: f.vista, ordem: f.ordem === "perto" ? "recomendados" : f.ordem });
  const chips: { label: string; off: Partial<HotelFilters> }[] = [
    ...(f.nome.trim() ? [{ label: `"${f.nome.trim()}"`, off: { nome: "" } }] : []),
    ...(near ? [{ label: f.km ? `Até ${f.km} km de ${near.name}` : `Perto de ${near.name}`, off: { perto: null, km: null, ordem: f.ordem === "perto" ? ("recomendados" as const) : f.ordem } }] : []),
    ...(f.min || f.max ? [{ label: f.min && f.max ? `${money(f.min, false)} a ${money(f.max, false)}` : f.min ? `Acima de ${money(f.min, false)}` : `Até ${money(f.max!, false)}`, off: { min: null, max: null } }] : []),
    ...f.estrelas.map((s) => ({ label: `${s} estrela${s > 1 ? "s" : ""}`, off: { estrelas: f.estrelas.filter((x) => x !== s) } })),
    ...(f.cafe ? [{ label: "Café da manhã", off: { cafe: false } }] : []),
    ...(f.reembolsavel ? [{ label: "Dá para cancelar", off: { reembolsavel: false } }] : []),
    ...f.bairros.map((b) => ({ label: b, off: { bairros: f.bairros.filter((x) => x !== b) } })),
  ];
  const panel = <FilterPanel all={hotels} f={f} near={near} landmarks={landmarks} set={set} />;
  const card = { nights, pix, quick, near };
  const away = onMap && area ? matched.length - visible.length : 0;
  const more = visible.length > shown && (
    <div className="mt-12 text-center">
      <button type="button" onClick={() => setShown(shown + PAGE)} className="inline-flex h-12 items-center rounded-full bg-ink px-7 text-[16px] font-semibold text-white transition hover:bg-ink-2">
        Mostrar mais {Math.min(PAGE, visible.length - shown)} hotéis
      </button>
      <p className="mt-3 text-[14px] text-muted tabular">
        {shown} de {visible.length}
      </p>
    </div>
  );
  const none = (
    <div className="rounded-card bg-surface p-10 text-center">
      <p className="text-xl font-semibold tracking-[-0.02em] text-ink">{away > 0 ? "Nenhum hotel nesta parte do mapa." : "Nenhum hotel com esses filtros."}</p>
      <button type="button" onClick={away > 0 ? () => setFit((x) => ({ n: x.n + 1, all: true })) : clear} className="mt-4 inline-flex h-11 items-center rounded-full bg-ink px-6 text-[15px] font-semibold text-white">
        {away > 0 ? `Mostrar os ${away} no mapa` : "Limpar filtros"}
      </button>
    </div>
  );

  return (
    <div ref={top} data-no-help={onMap ? "" : undefined} className={cn("scroll-mt-[var(--store-top,72px)]", onMap && "flex h-[calc(100dvh-var(--store-top,72px))] min-h-[500px] flex-col")}>
      {/* barra: quantidade, filtros, ordem e vista (sempre à mão) */}
      <div className="sticky shrink-0 top-[var(--store-top,72px)] z-30 -mx-4 border-b border-line bg-paper/95 px-4 py-3 backdrop-blur-xl sm:-mx-8 sm:px-8">
        <div className="flex items-center gap-2 sm:gap-3">
          <p className="mr-auto min-w-0 leading-tight" aria-live="polite">
            <span className="block truncate text-[17px] font-semibold tracking-[-0.03em] text-ink tabular sm:text-[19px]">
              {visible.length} {visible.length === 1 ? "hotel" : "hotéis"}
              {onMap && area ? <span className="font-medium text-muted max-sm:hidden"> à vista</span> : null}
            </span>
            {searching ? (
              <span className="flex items-center gap-1.5 truncate text-[14px] font-semibold text-accent-ink">
                <span aria-hidden className="h-3 w-3 shrink-0 animate-spin rounded-full border-2 border-current border-r-transparent" /> Atualizando preços
              </span>
            ) : (
              <span className="block truncate text-[14px] text-muted max-sm:hidden">{summary}</span>
            )}
          </p>
          <button type="button" onClick={() => setSheet(true)} className={cn("inline-flex h-11 shrink-0 items-center gap-2 rounded-full bg-surface px-4 text-[15px] font-semibold text-ink transition hover:bg-surface-2", !onMap && "lg:hidden")}>
            <SlidersHorizontal className="h-4 w-4" aria-hidden /> Filtros
            {n > 0 && <span className="grid h-5 min-w-5 place-items-center rounded-full bg-accent px-1 text-[14px] text-accent-fg">{n}</span>}
          </button>
          <label className="relative shrink-0 max-sm:hidden">
            <span className="sr-only">Ordenar por</span>
            <select value={f.ordem} onChange={(e) => set({ ordem: e.target.value as HotelSort })} className="h-11 cursor-pointer appearance-none rounded-full border-0 bg-surface pl-4 pr-10 text-[15px] font-semibold text-ink outline-none transition hover:bg-surface-2 focus-visible:ring-2 focus-visible:ring-ink">
              {orders(!!near).map(([k, label]) => (
                <option key={k} value={k}>
                  {label}
                </option>
              ))}
            </select>
            <ChevronDown aria-hidden className="pointer-events-none absolute right-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
          </label>
          <div role="group" aria-label="Como mostrar" className="flex shrink-0 rounded-full bg-surface p-1">
            {VIEWS.filter((v) => v.key !== "mapa" || mappable).map((v) => (
              <button key={v.key} type="button" aria-pressed={f.vista === v.key} onClick={() => setView(v.key)} className={cn("inline-flex h-10 items-center gap-1.5 rounded-full px-3 text-[14px] font-semibold transition sm:px-3.5", f.vista === v.key ? "bg-ink text-white" : "text-ink/75 hover:text-ink", v.key === "lista" && "max-md:hidden", v.key === "grade" && f.vista === "lista" && "max-md:bg-ink max-md:text-white")}>
                <v.icon className="h-4 w-4 max-md:hidden" aria-hidden />
                {/* no celular a grade já é uma lista: uma opção só */}
                {v.key === "grade" ? <><span className="md:hidden">Lista</span><span className="max-md:hidden">{v.label}</span></> : v.label}
              </button>
            ))}
          </div>
        </div>
        {chips.length > 0 && (
          <div className="no-scrollbar mt-2.5 flex items-center gap-1.5 overflow-x-auto">
            {chips.map((c) => (
              <button key={c.label} type="button" onClick={() => set(c.off)} className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full bg-brand-50 px-3 text-[14px] font-semibold text-accent-ink ring-1 ring-inset ring-brand-100 transition hover:bg-brand-100" aria-label={`Tirar filtro ${c.label}`}>
                {c.label} <X className="h-3.5 w-3.5" aria-hidden />
              </button>
            ))}
            <button type="button" onClick={clear} className="shrink-0 px-2 text-[14px] font-semibold text-muted underline-offset-4 hover:text-ink hover:underline">
              Limpar tudo
            </button>
          </div>
        )}
      </div>

      {onMap ? (
        <div className="relative -mx-4 min-h-0 flex-1 sm:-mx-8 lg:grid lg:grid-cols-[minmax(360px,440px)_minmax(0,1fr)] lg:grid-rows-[minmax(0,1fr)]">
          <div ref={column} className="order-1 space-y-2.5 bg-surface/50 p-4 max-lg:hidden lg:overflow-y-auto lg:overscroll-contain">
            {visible.slice(0, shown).map((h) => (
              <div key={h.ref} data-ref={h.ref} onMouseEnter={() => setHover(h.ref)} onMouseLeave={() => setHover(null)}>
                <MapRow h={h} {...card} on={h.ref === active} />
              </div>
            ))}
            {visible.length === 0 && none}
            {away > 0 && visible.length > 0 && (
              <button type="button" onClick={() => setFit((x) => ({ n: x.n + 1, all: true }))} className="w-full rounded-full py-3 text-[14px] font-semibold text-ink underline decoration-ink/25 underline-offset-4 hover:decoration-ink">
                Mais {away} fora do mapa. Mostrar todos
              </button>
            )}
            {visible.length > shown && (
              <button type="button" onClick={() => setShown(shown + PAGE)} className="h-11 w-full rounded-full bg-ink text-[15px] font-semibold text-white">
                Mostrar mais
              </button>
            )}
          </div>
          <div className="relative order-2 h-full overflow-hidden">
            <HotelMap hotels={matched} landmarks={landmarks} near={near} active={active} hover={hover} box={box} fit={fit.n} onActive={pick} onMove={setArea} />
            {/* cartão do hotel tocado; no celular, os hotéis à vista em carrossel */}
            {chosen ? (
              <div key={chosen.ref} className="price-in absolute inset-x-3 bottom-8 z-10 mx-auto max-w-[430px] rounded-[1.4rem] shadow-[0_30px_70px_-30px_rgba(10,10,20,0.7)] lg:hidden">
                <MapRow h={chosen} {...card} />
                <button type="button" onClick={() => setActive(null)} aria-label="Fechar" className="absolute -right-1.5 -top-3 z-10 grid h-9 w-9 place-items-center rounded-full bg-ink text-white">
                  <X className="h-4 w-4" />
                </button>
              </div>
            ) : (
              visible.length > 0 && (
                <div className="no-scrollbar absolute inset-x-0 bottom-8 z-10 flex snap-x snap-mandatory gap-2.5 overflow-x-auto px-3 lg:hidden">
                  {visible.slice(0, 20).map((h) => (
                    <div key={h.ref} className="w-[86%] max-w-[400px] shrink-0 snap-center">
                      <MapRow h={h} {...card} />
                    </div>
                  ))}
                </div>
              )
            )}
          </div>
        </div>
      ) : (
        <div className="mt-8 lg:grid lg:grid-cols-[264px_minmax(0,1fr)] lg:gap-10">
          <aside aria-label="Filtros" className="no-scrollbar sticky top-[calc(var(--store-top,72px)+92px)] max-h-[calc(100dvh-var(--store-top,72px)-110px)] self-start overflow-y-auto pb-6 pr-1 max-lg:hidden">
            {panel}
          </aside>
          <div className="min-w-0">
            <h2 className="sr-only">Hotéis encontrados</h2>
            {partial && <p className="mb-6 rounded-card bg-surface px-5 py-3.5 text-[15px] text-ink">Parte dos hotéis não carregou agora. Atualize em instantes para ver todos.</p>}
            {f.ordem === "recomendados" && visible.length > 1 && <p className="mb-5 text-[14px] text-muted">Recomendados: equilíbrio entre preço, estrelas, localização e o que está incluído.</p>}
            {visible.length === 0 ? (
              none
            ) : f.vista === "lista" ? (
              <div className="space-y-4">
                {visible.slice(0, shown).map((h, i) => (
                  <ListRow key={h.ref} h={h} {...card} eager={i < 2} />
                ))}
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-x-5 gap-y-6 sm:gap-y-12 sm:grid-cols-2 xl:grid-cols-3">
                {visible.slice(0, shown).map((h, i) => (
                  <GridCard key={h.ref} h={h} {...card} eager={i < 2} />
                ))}
              </div>
            )}
            {more}
          </div>
        </div>
      )}

      {waiting && (
        <div className="pointer-events-none fixed inset-x-0 bottom-6 z-40 flex justify-center px-4 max-sm:bottom-24" role="status">
          <button type="button" onClick={accept} className="price-in pointer-events-auto inline-flex h-12 items-center rounded-full bg-ink px-6 text-[15px] font-semibold text-white shadow-[0_20px_50px_-20px_rgba(10,10,20,0.8)]">
            Preços atualizados. Ver a lista nova
          </button>
        </div>
      )}

      {sheet &&
        createPortal(
          <div className="store-portal fixed inset-0 z-[90] flex items-end bg-black/45 sm:justify-end" onMouseDown={(e) => e.target === e.currentTarget && setSheet(false)}>
            <div ref={sheetBox} role="dialog" aria-modal="true" aria-label="Filtros" className="flex max-h-[90dvh] w-full flex-col rounded-t-card bg-paper sm:h-full sm:max-h-none sm:max-w-[420px] sm:rounded-none sm:rounded-l-card">
              <div className="flex items-center justify-between px-5 pb-3 pt-5">
                <p className="serif text-[1.7rem] font-semibold leading-none tracking-[-0.03em] text-ink">Filtros</p>
                <button type="button" autoFocus onClick={() => setSheet(false)} aria-label="Fechar filtros" className="grid h-10 w-10 place-items-center rounded-full bg-surface text-ink hover:bg-surface-2">
                  <X className="h-4 w-4" />
                </button>
              </div>
              <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pb-4">
                <div className="mb-5 sm:hidden">
                  <p className="mb-3 text-[15px] font-semibold text-ink">Ordenar</p>
                  <div className="flex flex-wrap gap-1.5">
                    {orders(!!near).map(([k, label]) => (
                      <button key={k} type="button" aria-pressed={f.ordem === k} onClick={() => set({ ordem: k })} className={cn("h-9 rounded-full px-3.5 text-[14px] font-semibold", f.ordem === k ? "bg-ink text-white" : "bg-surface text-ink")}>
                        {label}
                      </button>
                    ))}
                  </div>
                </div>
                {panel}
              </div>
              <div className="flex items-center gap-3 border-t border-line px-5 pb-[max(1rem,env(safe-area-inset-bottom))] pt-3">
                <button type="button" onClick={clear} className="h-12 px-3 text-[15px] font-semibold text-muted hover:text-ink">
                  Limpar
                </button>
                <button type="button" onClick={() => setSheet(false)} className="h-12 flex-1 rounded-full bg-accent text-[16px] font-semibold text-accent-fg">
                  Ver {matched.length} {matched.length === 1 ? "hotel" : "hotéis"}
                </button>
              </div>
            </div>
          </div>,
          document.body,
        )}
    </div>
  );
}
