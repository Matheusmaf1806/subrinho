"use client";

/** Abertura do painel da agência: vendas do período, evolução e o globo com os destinos vendidos. */
import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";
import { cn } from "@/components/ui";
import type { DayPoint, Destination } from "@/server/afiliado/insights";
import { Globe } from "./globe";
import { SalesChart } from "./sales-chart";
import { money } from "./shared";

export function Cockpit({
  title,
  insight,
  actions,
  periods,
  destinations,
  ...chart
}: {
  title: string;
  insight: string;
  actions: ReactNode;
  periods: { key: string; label: string; href: string; active: boolean }[];
  destinations: Destination[];
  current: DayPoint[];
  previous: DayPoint[];
  periodLabel: string;
  delta: Record<"sales" | "commission" | "orders", ReactNode>;
}) {
  const top = destinations.slice(0, 6);
  const [focus, setFocus] = useState(0);
  const [touched, setTouched] = useState(false);
  // passeio automático pelos destinos, até a pessoa escolher um
  useEffect(() => {
    if (touched || top.length < 2 || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const t = setInterval(() => setFocus((f) => (f + 1) % top.length), 5500);
    return () => clearInterval(t);
  }, [touched, top.length]);
  const at = Math.min(focus, Math.max(0, top.length - 1));

  return (
    <section aria-label="Desempenho" className="cockpit relative overflow-hidden rounded-[32px] bg-[#0b0b0f] text-white lg:rounded-[40px]">
      <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-4 px-5 pt-7 sm:px-9 sm:pt-9">
        <div className="min-w-0">
          <h1 className="text-[1.75rem] font-semibold leading-tight tracking-[-0.04em] sm:text-[2.1rem]">{title}</h1>
          <p className="mt-1 max-w-xl text-[15px] text-white/65">{insight}</p>
        </div>
        <div className="flex flex-wrap gap-2">{actions}</div>
      </div>

      <div className="grid lg:grid-cols-[minmax(0,1.12fr)_minmax(0,1fr)]">
        <div className="min-w-0 max-lg:order-2">
          <nav aria-label="Período" className="no-scrollbar mx-6 mt-6 flex gap-1 overflow-x-auto sm:mx-9">
            {periods.map((p) => (
              <Link
                key={p.key}
                href={p.href}
                scroll={false}
                aria-current={p.active ? "true" : undefined}
                className={cn("whitespace-nowrap rounded-full px-3.5 py-1.5 text-[13px] font-semibold transition", p.active ? "bg-white text-[#0b0b0f]" : "text-white/60 hover:bg-white/10 hover:text-white")}
              >
                {p.label}
              </Link>
            ))}
          </nav>
          <SalesChart {...chart} />
        </div>

        <div className="relative flex min-w-0 flex-col items-center justify-center px-4 pb-2 lg:pb-8 lg:pl-0">
          <Globe points={top.map((d) => ({ name: d.name, lat: d.lat, lon: d.lon, weight: d.sales }))} focus={at} className="aspect-square w-full max-w-[350px] lg:max-w-[540px]" />
          {top.length > 0 ? (
            <ul aria-label="Destinos vendidos no período" className="flex max-w-md flex-wrap justify-center gap-1.5">
              {top.map((d, i) => (
                <li key={d.name}>
                  <button
                    type="button"
                    aria-pressed={i === at}
                    onClick={() => {
                      setTouched(true);
                      setFocus(i);
                    }}
                    className={cn("rounded-full px-3 py-1.5 text-[13px] transition", i === at ? "bg-white font-semibold text-[#0b0b0f]" : "bg-white/[0.08] text-white/75 hover:bg-white/15 hover:text-white")}
                  >
                    {d.name}
                    <span className={cn("ml-1.5 tabular", i === at ? "opacity-70" : "sr-only")}>{money(d.sales)}</span>
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="max-w-[17rem] text-center text-sm text-white/60">Cada destino vendido acende aqui no mapa.</p>
          )}
        </div>
      </div>
    </section>
  );
}
