"use client";

/**
 * Evolução das vendas: acumulado do período (área na cor da agência) contra o período anterior (linha
 * cinza), no mesmo eixo. Passe o mouse, toque ou use as setas do teclado para ver cada dia.
 */
import { useId, useMemo, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import { cn } from "@/components/ui";
import { CountUp } from "@/components/count-up";
import type { DayPoint } from "@/server/afiliado/insights";
import { compact, dayLabel, money, niceScale, useWidth } from "./shared";

type Metric = "sales" | "commission" | "orders";
const METRICS: { key: Metric; label: string }[] = [
  { key: "sales", label: "Vendas" },
  { key: "commission", label: "Comissão" },
  { key: "orders", label: "Pedidos" },
];
const H = 260;
const M = { top: 14, right: 14, bottom: 28, left: 46 };

const accumulate = (points: DayPoint[], k: Metric) => {
  let acc = 0;
  return points.map((p) => (acc += p[k]));
};

export function SalesChart({ current, previous, periodLabel, delta }: { current: DayPoint[]; previous: DayPoint[]; periodLabel: string; delta: Record<Metric, ReactNode> }) {
  const [metric, setMetric] = useState<Metric>("sales");
  const [at, setAt] = useState<number | null>(null);
  const { ref, width } = useWidth();
  const uid = useId();
  const n = current.length;
  const cur = useMemo(() => accumulate(current, metric), [current, metric]);
  const prev = useMemo(() => accumulate(previous, metric), [previous, metric]);
  const hasPrev = prev[n - 1] > 0;
  const total = cur[n - 1] ?? 0;
  const empty = total === 0 && !hasPrev;
  const { top, ticks } = niceScale(Math.max(total, prev[n - 1] ?? 0), metric === "orders");
  const fmt = (v: number) => (metric === "orders" ? `${v} pedido${v === 1 ? "" : "s"}` : money(v));

  const x = (i: number) => M.left + (n > 1 ? i / (n - 1) : 1) * (width - M.left - M.right);
  const y = (v: number) => H - M.bottom - (v / top) * (H - M.top - M.bottom);
  const line = (vs: number[]) => vs.map((v, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join("");
  const step = Math.max(1, Math.ceil((n - 1) / (width < 480 ? 3 : 6)));
  // do último dia para trás; a primeira marca só entra se não encostar no eixo
  const xTicks = Array.from({ length: Math.floor((n - 1) / step) + 1 }, (_, k) => n - 1 - k * step);

  const move = (e: PointerEvent<SVGSVGElement>) => {
    const px = e.clientX - e.currentTarget.getBoundingClientRect().left;
    setAt(Math.min(n - 1, Math.max(0, Math.round(((px - M.left) / (width - M.left - M.right)) * (n - 1)))));
  };
  const key = (e: KeyboardEvent) => {
    if (e.key === "Escape") return setAt(null);
    const go = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (!go) return;
    e.preventDefault();
    setAt((v) => Math.min(n - 1, Math.max(0, (v ?? n - 1) + go)));
  };

  return (
    <div>
      <div className="flex flex-wrap items-start justify-between gap-4 px-6 pt-5 sm:px-9">
        <div>
          <p className="text-[13px] font-medium text-white/60">
            {metric === "sales" ? "Vendas pagas" : metric === "commission" ? "Sua comissão" : "Pedidos pagos"} · {periodLabel}
          </p>
          <p className="mt-1.5 text-[2.6rem] font-semibold leading-none tracking-[-0.055em] sm:text-[4.5rem]">
            <CountUp key={metric} text={metric === "orders" ? String(total) : money(total)} />
          </p>
          <div className="mt-2.5 text-[13px]">{delta[metric]}</div>
        </div>
        <div role="group" aria-label="O que mostrar no gráfico" className="inline-flex gap-0.5 rounded-full bg-white/[0.08] p-1">
          {METRICS.map((m) => (
            <button
              key={m.key}
              type="button"
              aria-pressed={metric === m.key}
              onClick={() => setMetric(m.key)}
              className={cn("rounded-full px-3.5 py-1.5 text-[13px] font-semibold transition", metric === m.key ? "bg-white/[0.16] text-white" : "text-white/55 hover:text-white")}
            >
              {m.label}
            </button>
          ))}
        </div>
      </div>

      <div ref={ref} className="relative mx-3 mt-4 sm:mx-6">
        <svg
          width={width}
          height={H}
          className="block max-w-full touch-pan-y outline-none focus-visible:rounded-2xl focus-visible:ring-2 focus-visible:ring-white/40"
          role="img"
          tabIndex={empty ? undefined : 0}
          aria-label={`Acumulado de ${METRICS.find((m) => m.key === metric)!.label.toLowerCase()} em ${periodLabel}: ${fmt(total)}. Período anterior: ${fmt(prev[n - 1] ?? 0)}. Use as setas para ver cada dia.`}
          onPointerMove={empty ? undefined : move}
          onPointerDown={empty ? undefined : move}
          onPointerLeave={() => setAt(null)}
          onKeyDown={empty ? undefined : key}
          onBlur={() => setAt(null)}
        >
          <defs>
            <linearGradient id={`${uid}-f`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" className="[stop-color:var(--glow)]" stopOpacity="0.38" />
              <stop offset="1" className="[stop-color:var(--glow)]" stopOpacity="0" />
            </linearGradient>
          </defs>
          {ticks.map((t) => (
            <g key={t}>
              <line x1={M.left} x2={width - M.right} y1={y(t)} y2={y(t)} className="stroke-white/10" strokeWidth="1" />
              <text x={M.left - 8} y={y(t) + 4} textAnchor="end" className="fill-white/50 text-[11px] tabular">
                {compact(t)}
              </text>
            </g>
          ))}
          {xTicks
            .filter((i) => x(i) > M.left + 14)
            .map((i) => (
              <text key={i} x={x(i)} y={H - 8} textAnchor={i === n - 1 ? "end" : "middle"} className="fill-white/50 text-[11px]">
                {i === n - 1 ? "hoje" : dayLabel(current[i].day)}
              </text>
            ))}
          {!empty && (
            <g key={`${metric}-${n}`} className="chart-in">
              {hasPrev && <path d={line(prev)} fill="none" className="stroke-white/35" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />}
              <path d={`${line(cur)}L${x(n - 1)},${y(0)}L${x(0)},${y(0)}Z`} fill={`url(#${uid}-f)`} />
              <path d={line(cur)} fill="none" className="stroke-[var(--glow)]" strokeWidth="3" strokeLinejoin="round" strokeLinecap="round" />
              {at === null && <circle cx={x(n - 1)} cy={y(total)} r="5" className="fill-[var(--glow)] stroke-[#0b0b0f]" strokeWidth="2" />}
            </g>
          )}
          {at !== null && !empty && (
            <g pointerEvents="none">
              <line x1={x(at)} x2={x(at)} y1={M.top} y2={H - M.bottom} className="stroke-white/40" strokeWidth="1" />
              {hasPrev && <circle cx={x(at)} cy={y(prev[at])} r="4.5" className="fill-[#8d8d95] stroke-[#0b0b0f]" strokeWidth="2" />}
              <circle cx={x(at)} cy={y(cur[at])} r="5" className="fill-[var(--glow)] stroke-[#0b0b0f]" strokeWidth="2" />
            </g>
          )}
        </svg>
        {empty && (
          <div className="absolute inset-0 grid place-items-center pb-6 pl-8 text-center">
            <p className="max-w-[16rem] text-sm text-white/60">Nenhuma venda paga neste período. Compartilhe sua loja para começar.</p>
          </div>
        )}
        {at !== null && !empty && (
          <div
            role="status"
            className="pointer-events-none absolute top-1 z-10 w-52 rounded-2xl bg-white px-3.5 py-3 text-ink shadow-[0_18px_40px_-18px_rgba(0,0,0,0.6)]"
            style={{ left: x(at) > width / 2 ? x(at) - 222 : x(at) + 14 }}
          >
            <p className="text-[11px] text-muted">Até {dayLabel(current[at].day)}</p>
            <p className="mt-1 text-[15px] font-semibold">{fmt(cur[at])}</p>
            {current[at][metric] > 0 && <p className="text-xs text-muted">+ {fmt(current[at][metric])} no dia</p>}
            {hasPrev && (
              <p className="mt-2 flex items-center gap-2 border-t border-line pt-2 text-xs text-muted">
                <span className="h-0.5 w-3 shrink-0 rounded-full bg-[#8d8d95]" aria-hidden /> antes: {fmt(prev[at])}
              </p>
            )}
          </div>
        )}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-x-5 gap-y-2 px-6 pb-7 pt-2 text-xs text-white/60 sm:px-9">
        <div className="flex flex-wrap gap-x-5 gap-y-1">
          <span className="inline-flex items-center gap-2">
            <span className="h-[3px] w-4 rounded-full bg-[var(--glow)]" aria-hidden /> Este período (acumulado)
          </span>
          {hasPrev && (
            <span className="inline-flex items-center gap-2">
              <span className="h-[3px] w-4 rounded-full bg-white/35" aria-hidden /> Período anterior
            </span>
          )}
        </div>
        <details className="group relative">
          <summary className="cursor-pointer list-none font-semibold text-white/75 hover:text-white [&::-webkit-details-marker]:hidden">Ver em tabela</summary>
          <div className="absolute bottom-7 right-0 z-20 max-h-64 w-72 overflow-y-auto rounded-2xl bg-white p-3 shadow-[0_20px_60px_-20px_rgba(20,20,40,0.45)] ring-1 ring-black/[0.08]">
            <table className="w-full text-left text-xs">
              <thead className="text-muted">
                <tr>
                  <th className="py-1 font-medium">Dia</th>
                  <th className="py-1 text-right font-medium">Pedidos</th>
                  <th className="py-1 text-right font-medium">Vendas</th>
                </tr>
              </thead>
              <tbody>
                {current
                  .filter((p) => p.orders > 0)
                  .reverse()
                  .map((p) => (
                    <tr key={p.day} className="border-t border-line text-ink">
                      <td className="py-1.5">{dayLabel(p.day)}</td>
                      <td className="py-1.5 text-right tabular">{p.orders}</td>
                      <td className="py-1.5 text-right tabular">{money(p.sales)}</td>
                    </tr>
                  ))}
              </tbody>
            </table>
            {total === 0 && <p className="py-2 text-xs text-muted">Sem vendas no período.</p>}
          </div>
        </details>
      </div>
    </div>
  );
}
