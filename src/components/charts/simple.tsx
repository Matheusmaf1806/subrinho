/** Gráficos simples do painel, sem JavaScript no navegador: variação, mini colunas, barras e funil. */
import { ArrowDownRight, ArrowUpRight, Minus } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "@/components/ui";
import { CountUp } from "@/components/count-up";

/** Variação contra o período anterior, com seta e texto (nunca só a cor). */
export function Delta({ value, vs, unit = "%" }: { value: number | null; vs: string; unit?: string }) {
  if (value === null) return <span className="text-muted in-[.cockpit]:text-white/60">Sem vendas nos {vs}</span>;
  const Icon = value > 0 ? ArrowUpRight : value < 0 ? ArrowDownRight : Minus;
  return (
    <span className="inline-flex flex-wrap items-center gap-x-2 gap-y-1 text-muted in-[.cockpit]:text-white/60">
      <span className={cn("inline-flex items-center gap-0.5 rounded-full px-2 py-0.5 font-semibold", value > 0 ? "bg-emerald-50 text-emerald-700" : value < 0 ? "bg-red-50 text-red-700" : "bg-surface text-ink/70")}>
        <Icon className="h-3.5 w-3.5" aria-hidden />
        {value > 0 ? "+" : ""}
        {value.toLocaleString("pt-BR")}
        {unit}
      </span>
      vs. {vs}
    </span>
  );
}

function MiniColumns({ values }: { values: number[] }) {
  const max = Math.max(...values, 0);
  return (
    <div className="flex h-9 items-end gap-[3px]" aria-hidden>
      {values.map((v, i) => (
        <span key={i} className={cn("w-[5px] rounded-t-[2px]", v > 0 ? (i === values.length - 1 ? "bg-brand" : "bg-brand-200") : "bg-line")} style={{ height: v > 0 && max > 0 ? `${Math.max(14, (v / max) * 100)}%` : 3 }} />
      ))}
    </div>
  );
}

/** Indicador: número, variação e mini gráfico do período. */
export function Kpi({ label, value, foot, trend, icon }: { label: string; value: string; foot: ReactNode; trend?: number[]; icon: ReactNode }) {
  return (
    <div className="ui-card flex flex-col justify-between rounded-3xl bg-white p-5 ring-1 ring-inset ring-black/[0.06]">
      <p className="flex items-center gap-2 text-[13px] font-medium text-muted">
        <span className="grid h-7 w-7 place-items-center rounded-lg bg-brand-50 text-brand-ink [&>svg]:h-4 [&>svg]:w-4" aria-hidden>
          {icon}
        </span>
        {label}
      </p>
      <div className="mt-5 flex items-end justify-between gap-3">
        <p className="min-w-0 text-[1.6rem] font-semibold leading-none tracking-[-0.04em] text-ink">
          <CountUp text={value} />
        </p>
        {trend && <MiniColumns values={trend} />}
      </div>
      <div className="mt-3 text-xs">{foot}</div>
    </div>
  );
}

/** Barras horizontais, da maior para a menor: um valor por barra. */
export function BarList({ rows }: { rows: { key: string; label: string; value: number; display: string; hint?: string }[] }) {
  const max = Math.max(...rows.map((r) => r.value), 1);
  return (
    <ul className="space-y-4">
      {rows.map((r, i) => (
        <li key={r.key} title={r.hint}>
          <div className="flex items-baseline justify-between gap-3 text-sm">
            <span className="min-w-0 truncate font-medium text-ink">{r.label}</span>
            <span className="shrink-0 font-semibold tabular text-ink">{r.display}</span>
          </div>
          <div className="mt-1.5 h-2.5 rounded-r-[4px] bg-surface">
            <div className="chart-bar h-full rounded-r-[4px] bg-brand" style={{ width: `${Math.max(1.5, (r.value / max) * 100)}%`, animationDelay: `${i * 70}ms` }} />
          </div>
          {r.hint && <p className="mt-1 text-xs text-muted">{r.hint}</p>}
        </li>
      ))}
    </ul>
  );
}

/** Funil: cada etapa em proporção à primeira, com a quantidade e a parcela que chegou até ali. */
export function Funnel({ steps }: { steps: { label: string; value: number }[] }) {
  const first = steps[0]?.value ?? 0;
  return (
    <ol className="space-y-3.5">
      {steps.map((s, i) => {
        const share = first ? Math.round((s.value / first) * 100) : 0;
        return (
          <li key={s.label}>
            <div className="flex items-baseline justify-between gap-3 text-sm">
              <span className="font-medium text-ink">{s.label}</span>
              <span className="tabular text-muted">
                <strong className="font-semibold text-ink">{s.value}</strong> · {share}%
              </span>
            </div>
            <div className="mt-1.5 h-2.5 rounded-r-[4px] bg-surface">
              {s.value > 0 && <div className="chart-bar h-full rounded-r-[4px] bg-brand" style={{ width: `${Math.max(1.5, share)}%`, animationDelay: `${i * 80}ms` }} />}
            </div>
          </li>
        );
      })}
    </ol>
  );
}
