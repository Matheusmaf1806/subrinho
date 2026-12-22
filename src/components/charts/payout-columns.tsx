"use client";

/** Repasse de cada quinzena em colunas: cor cheia = já recebido; tom claro = a receber. */
import { useState } from "react";
import { compact, money, niceScale, useWidth } from "./shared";

export type PayoutColumn = { key: string; short: string; label: string; amount: number; received: boolean; note: string };
const H = 230;
const M = { top: 26, right: 8, bottom: 30, left: 44 };

export function PayoutColumns({ data }: { data: PayoutColumn[] }) {
  const { ref, width } = useWidth(640);
  const [on, setOn] = useState<string | null>(null);
  const max = Math.max(0, ...data.map((d) => d.amount));
  const { top, ticks } = niceScale(max);
  const band = (width - M.left - M.right) / data.length;
  const bw = Math.min(24, band * 0.6);
  const y = (v: number) => H - M.bottom - (v / top) * (H - M.top - M.bottom);
  const best = data.reduce((a, b) => (b.amount > a.amount ? b : a), data[0]);
  const active = data.findIndex((d) => d.key === on);
  const cx = (i: number) => M.left + band * i + band / 2;

  return (
    <div>
      <div ref={ref} className="relative">
        <svg width={width} height={H} className="block max-w-full" role="group" aria-label="Repasse por quinzena">
          {ticks.map((t) => (
            <g key={t}>
              <line x1={M.left} x2={width - M.right} y1={y(t)} y2={y(t)} className="stroke-line" />
              <text x={M.left - 8} y={y(t) + 4} textAnchor="end" className="fill-muted text-[11px] tabular">
                {compact(t)}
              </text>
            </g>
          ))}
          {data.map((d, i) => {
            const h = d.amount > 0 ? Math.max(3, y(0) - y(d.amount)) : 0;
            const r = Math.min(4, h);
            const x0 = cx(i) - bw / 2;
            const yt = y(0) - h;
            return (
              <g
                key={d.key}
                role="img"
                tabIndex={0}
                aria-label={`${d.label}: ${money(d.amount)}, ${d.note}`}
                className="outline-none"
                onPointerEnter={() => setOn(d.key)}
                onPointerDown={() => setOn(d.key)}
                onPointerLeave={() => setOn(null)}
                onFocus={() => setOn(d.key)}
                onBlur={() => setOn(null)}
              >
                <rect x={cx(i) - band / 2} y={0} width={band} height={H} fill="transparent" />
                {h > 0 && (
                  <path
                    d={`M${x0},${y(0)}V${yt + r}Q${x0},${yt} ${x0 + r},${yt}H${x0 + bw - r}Q${x0 + bw},${yt} ${x0 + bw},${yt + r}V${y(0)}Z`}
                    className={`chart-col transition-[filter] ${d.received ? "fill-brand" : "fill-brand-200"} ${on === d.key ? "brightness-90" : ""}`}
                    style={{ animationDelay: `${i * 45}ms` }}
                  />
                )}
                {best.amount > 0 && best.key === d.key && on === null && (
                  <text x={cx(i)} y={yt - 8} textAnchor={i === data.length - 1 ? "end" : "middle"} dx={i === data.length - 1 ? bw / 2 : 0} className="fill-ink text-[12px] font-semibold">
                    {compact(d.amount)}
                  </text>
                )}
                {(band > 44 || i % 2 === (data.length - 1) % 2) && (
                  <text x={cx(i)} y={H - 9} textAnchor="middle" className="fill-muted text-[11px]">
                    {d.short}
                  </text>
                )}
              </g>
            );
          })}
        </svg>
        {active >= 0 && (
          <div
            className="pointer-events-none absolute top-0 z-10 w-48 rounded-2xl bg-ink px-3.5 py-3 text-white shadow-[0_18px_40px_-18px_rgba(0,0,0,0.6)]"
            style={{ left: cx(active) > width / 2 ? cx(active) - bw / 2 - 200 : cx(active) + bw / 2 + 8 }}
          >
            <p className="text-[15px] font-semibold">{money(data[active].amount)}</p>
            <p className="mt-0.5 text-xs text-white/70">{data[active].label}</p>
            <p className="text-xs text-white/70">{data[active].note}</p>
          </div>
        )}
      </div>
      <div className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-xs text-muted">
        <span className="inline-flex items-center gap-2">
          <span className="h-2.5 w-2.5 rounded-[3px] bg-brand" aria-hidden /> Recebido
        </span>
        <span className="inline-flex items-center gap-2">
          <span className="h-2.5 w-2.5 rounded-[3px] bg-brand-200" aria-hidden /> A receber
        </span>
      </div>
    </div>
  );
}
