"use client";

import { useState } from "react";
import { BadgeCheck, Check, Coffee, MapPin, Plane, Search, X } from "lucide-react";
import { cn } from "@/components/ui";
import { areasOf, filterHotels, priceBands, type HotelFilters, type HotelVM } from "@/lib/hotel-filters";
import type { Landmark } from "@/lib/hotel-places";
import { money } from "./hotel-cards";

type Props = { all: HotelVM[]; f: HotelFilters; near: Landmark | null; landmarks: Landmark[]; set: (patch: Partial<HotelFilters>) => void };

function Group({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="border-t border-line py-5 first:border-0 first:pt-0">
      <h2 className="mb-3 text-[1.2rem] leading-none font-semibold tracking-[-0.01em] text-ink">{title}</h2>
      {children}
    </section>
  );
}

function Tick({ on, onChange, n, children }: { on: boolean; onChange: () => void; n: number; children: React.ReactNode }) {
  return (
    <label className={cn("flex cursor-pointer items-center gap-3 rounded-xl py-1.5 text-[14px] text-ink", !on && n === 0 && "opacity-60")}>
      <input type="checkbox" className="peer sr-only" checked={on} onChange={onChange} />
      <span aria-hidden className={cn("grid h-5 w-5 shrink-0 place-items-center rounded-md transition peer-focus-visible:ring-2 peer-focus-visible:ring-accent peer-focus-visible:ring-offset-2", on ? "bg-accent text-accent-fg" : "ring-[1.5px] ring-inset ring-ink/25")}>
        {on && <Check className="h-3.5 w-3.5" strokeWidth={3} />}
      </span>
      <span className="flex min-w-0 flex-1 items-center gap-1.5 truncate">{children}</span>
      <span className="text-[12px] text-muted tabular">{n}</span>
    </label>
  );
}

function PriceRange({ all, f, near, set }: Omit<Props, "landmarks">) {
  // o gráfico não muda com o próprio filtro de preço, só com os outros
  const bands = priceBands(all);
  const others = filterHotels(all, f, near, "preco");
  if (!bands) return null;
  const { low, high } = bands;
  const step = (high - low) / 100;
  const counts = Array<number>(bands.counts.length).fill(0);
  for (const h of others) counts[Math.min(counts.length - 1, Math.max(0, Math.floor(((h.night - low) / (high - low)) * counts.length)))]++;
  const peak = Math.max(1, ...counts);
  const from = Math.min(Math.max(f.min ?? low, low), high);
  const to = Math.min(Math.max(f.max ?? high, low), high);
  const at = (v: number) => ((v - low) / (high - low)) * 100;
  return (
    <Group title="Preço por noite">
      <div className="flex h-16 items-end gap-[2px] px-2.5" aria-hidden>
        {counts.map((c, i) => {
          const mid = low + ((i + 0.5) / counts.length) * (high - low);
          return <span key={i} className={cn("flex-1 rounded-t-[3px] transition-all duration-300", mid >= from && mid <= to ? "bg-accent" : "bg-surface-2")} style={{ height: `${c ? 8 + (c / peak) * 92 : 3}%` }} />;
        })}
      </div>
      <div className="relative h-6">
        <span aria-hidden className="absolute inset-x-2.5 top-1/2 h-1 -translate-y-1/2 rounded-full bg-surface-2" />
        <span aria-hidden className="absolute top-1/2 h-1 -translate-y-1/2 rounded-full bg-accent" style={{ left: `calc(10px + (100% - 20px) * ${at(from) / 100})`, right: `calc(10px + (100% - 20px) * ${1 - at(to) / 100})` }} />
        <input type="range" aria-label="Preço mínimo por noite" className="range-thumb" min={low} max={high} step={step} value={from} onChange={(e) => { const v = Math.min(Number(e.target.value), to - step * 4); set({ min: v <= low + step / 2 ? null : Math.round(v) }); }} />
        <input type="range" aria-label="Preço máximo por noite" className="range-thumb" min={low} max={high} step={step} value={to} onChange={(e) => { const v = Math.max(Number(e.target.value), from + step * 4); set({ max: v >= high - step / 2 ? null : Math.round(v) }); }} />
      </div>
      <p className="mt-1.5 flex justify-between text-[13px] font-semibold text-ink tabular">
        <span>{money(from, false)}</span>
        <span>
          {money(to, false)}
          {f.max ? "" : " ou mais"}
        </span>
      </p>
    </Group>
  );
}

const KM = [2, 5, 10, 20];

export function FilterPanel({ all, f, near, landmarks, set }: Props) {
  const [more, setMore] = useState(false);
  const count = (except: Parameters<typeof filterHotels>[3], ok: (h: HotelVM) => boolean) => filterHotels(all, f, near, except).filter(ok).length;
  const areas = areasOf(all);
  const inArea = new Map(areasOf(filterHotels(all, f, near, "bairros")).map((a) => [a.name, a.n]));
  const shown = more ? areas : areas.filter((a, i) => i < 6 || f.bairros.includes(a.name));
  const stars = [5, 4, 3, 2, 1].filter((n) => all.some((h) => Math.floor(h.stars ?? 0) === n));
  const toggle = <T,>(list: T[], v: T) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);
  return (
    <div>
      <Group title="Nome do hotel">
        <div className="flex h-11 items-center gap-2 rounded-full bg-surface px-4 transition focus-within:ring-2 focus-within:ring-inset focus-within:ring-ink">
          <Search className="h-4 w-4 shrink-0 text-muted" aria-hidden />
          <input value={f.nome} onChange={(e) => set({ nome: e.target.value.slice(0, 60) })} placeholder="Ex.: Hilton" aria-label="Nome do hotel" className="w-full min-w-0 border-0 bg-transparent p-0 text-[14px] text-ink outline-none placeholder:text-muted focus:ring-0" />
          {f.nome && (
            <button type="button" onClick={() => set({ nome: "" })} aria-label="Limpar nome" className="-mr-2 grid h-8 w-8 shrink-0 place-items-center text-muted hover:text-ink">
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
      </Group>
      {landmarks.length > 0 && all.some((h) => h.geo) && (
        <Group title="Perto de">
          <div className="flex flex-wrap gap-1.5">
            {landmarks.map((l) => {
              const on = f.perto === l.id;
              const Icon = l.kind === "airport" ? Plane : MapPin;
              return (
                <button key={l.id} type="button" aria-pressed={on} onClick={() => set(on ? { perto: null, km: null, ordem: f.ordem === "perto" ? "recomendados" : f.ordem } : { perto: l.id, ordem: "perto" })} className={cn("inline-flex h-9 items-center gap-1.5 rounded-full px-3 text-[13px] font-semibold transition", on ? "bg-ink text-white" : "bg-surface text-ink hover:bg-surface-2")}>
                  <Icon className="h-3.5 w-3.5" aria-hidden /> {l.name}
                </button>
              );
            })}
          </div>
          {near && (
            <div className="mt-3 grid grid-cols-5 gap-1 rounded-full bg-surface p-1">
              {[null, ...KM].map((k) => (
                <button key={k ?? "todos"} type="button" aria-pressed={f.km === k} onClick={() => set({ km: k })} className={cn("h-8 rounded-full text-[12px] font-semibold transition", f.km === k ? "bg-white text-ink shadow-sm" : "text-muted hover:text-ink")}>
                  {k ? `${k} km` : "Todos"}
                </button>
              ))}
            </div>
          )}
        </Group>
      )}
      <PriceRange all={all} f={f} near={near} set={set} />
      {stars.length > 1 && (
        <Group title="Estrelas">
          {stars.map((n) => (
            <Tick key={n} on={f.estrelas.includes(n)} onChange={() => set({ estrelas: toggle(f.estrelas, n).sort() })} n={count("estrelas", (h) => Math.floor(h.stars ?? 0) === n)}>
              <span className="tracking-[0.06em] text-amber-700" aria-hidden>
                {"★".repeat(n)}
              </span>
              <span className="sr-only">{n} estrelas</span>
            </Tick>
          ))}
        </Group>
      )}
      <Group title="Na reserva">
        <Tick on={f.cafe} onChange={() => set({ cafe: !f.cafe })} n={count("cafe", (h) => h.breakfast)}>
          <Coffee className="h-4 w-4 text-muted" aria-hidden /> Café da manhã
        </Tick>
        <Tick on={f.reembolsavel} onChange={() => set({ reembolsavel: !f.reembolsavel })} n={count("reembolsavel", (h) => h.refundable)}>
          <BadgeCheck className="h-4 w-4 text-muted" aria-hidden /> Tarifa reembolsável
        </Tick>
      </Group>
      {areas.length > 1 && (
        <Group title="Bairro ou região">
          {shown.map((a) => (
            <Tick key={a.name} on={f.bairros.includes(a.name)} onChange={() => set({ bairros: toggle(f.bairros, a.name) })} n={inArea.get(a.name) ?? 0}>
              <span className="truncate">{a.name}</span>
            </Tick>
          ))}
          {areas.length > shown.length || more ? (
            <button type="button" onClick={() => setMore(!more)} className="mt-1.5 min-h-8 text-[13px] font-semibold text-ink underline decoration-ink/25 underline-offset-4 hover:decoration-ink">
              {more ? "Mostrar menos" : `Ver todos os ${areas.length}`}
            </button>
          ) : null}
        </Group>
      )}
    </div>
  );
}
