"use client";

/**
 * Montador do plano: dias → internet → cartão do eSIM pronto para comprar. Substitui a parede de cartões:
 * abre já com a melhor opção para a viagem e muda na hora, sem recarregar.
 */
import { useMemo, useState } from "react";
import { Check, ChevronDown, Coins, RefreshCw, Signal, Wifi } from "lucide-react";
import { cn } from "@/components/ui";
import { fit, photo, type PhotoKey } from "@/lib/images";
import type { ActionState } from "@/components/ui-client";
import { AddToCartForm } from "../../_components/add-to-cart";
import { PaxStepper } from "../../_components/pax-stepper";
import { bestDays, bestPlan, dayOptions, gb, usage, type ChipPlan } from "../_lib/plans";

const fmt = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const plural = (n: number) => `${n} dia${n === 1 ? "" : "s"}`;

export function PlanPicker({
  plans,
  countries,
  trip,
  qty,
  startDaily,
  destination,
  image,
  pixAvailable,
  add,
}: {
  plans: ChipPlan[];
  countries: string[][];
  /** Dias da viagem informados na busca (0 = não informou). */
  trip: number;
  qty: number;
  startDaily: boolean;
  destination: string;
  image: PhotoKey;
  pixAvailable: boolean;
  add: (prev: ActionState, fd: FormData) => Promise<ActionState>;
}) {
  const hasDaily = plans.some((p) => p.daily);
  const hasTotal = plans.some((p) => !p.daily);
  const [daily, setDaily] = useState(hasDaily && (startDaily || !hasTotal));
  const pool = useMemo(() => plans.filter((p) => p.daily === daily), [plans, daily]);
  const [days, setDays] = useState(() => bestDays(pool, trip));
  const [ref, setRef] = useState<string | null>(null);

  const options = pool.filter((p) => p.days === days).sort((a, b) => a.dataMb - b.dataMb);
  const best = bestPlan(pool, days, trip);
  const chosen = options.find((p) => p.ref === ref) ?? best ?? options[0];
  if (!chosen) return null;

  const perDay = (p: ChipPlan) => (p.daily ? p.dataMb : p.dataMb / p.days);
  const pickDays = (d: number) => {
    setDays(d);
    setRef(null);
  };
  const mode = (v: boolean) => {
    setDaily(v);
    setDays(bestDays(plans.filter((p) => p.daily === v), days));
    setRef(null);
  };

  return (
    <div className="grid items-start gap-8 lg:grid-cols-[minmax(0,1fr)_400px] xl:gap-14">
      <div>
        <fieldset>
          <legend className="text-[1.6rem] font-semibold tracking-[-0.04em] text-ink">Por quantos dias?</legend>
          <div className="mt-5 flex flex-wrap gap-2">
            {dayOptions(pool).map((d) => (
              <label key={d} className="cursor-pointer">
                <input type="radio" name="dias-plano" className="peer sr-only" checked={d === days} onChange={() => pickDays(d)} />
                <span className="flex h-16 min-w-16 flex-col items-center justify-center rounded-2xl bg-surface px-4 leading-none text-ink transition hover:bg-surface-2 peer-checked:bg-ink peer-checked:text-white peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-accent">
                  <span className="text-[1.5rem] font-semibold tracking-[-0.04em] tabular">{d}</span>
                  <span className="mt-1 text-[12px] opacity-65">{d === 1 ? "dia" : "dias"}</span>
                </span>
              </label>
            ))}
          </div>
          {trip > 0 && days < trip && (
            <p className="mt-4 rounded-2xl bg-amber-50 px-4 py-3 text-[14px] text-amber-950" role="status">
              Este plano acaba antes da sua viagem de {plural(trip)}.
            </p>
          )}
        </fieldset>

        <fieldset className="mt-11">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <legend className="float-left text-[1.6rem] font-semibold tracking-[-0.04em] text-ink">Quanta internet?</legend>
            {hasDaily && hasTotal && (
              <div className="inline-flex rounded-full bg-surface p-1 text-[14px] font-semibold" role="group" aria-label="Tipo de franquia">
                {[false, true].map((v) => (
                  <button key={String(v)} type="button" aria-pressed={daily === v} onClick={() => daily !== v && mode(v)} className={cn("rounded-full px-4 py-2 transition", daily === v ? "bg-white text-ink shadow-sm" : "text-muted hover:text-ink")}>
                    {v ? "Renova todo dia" : "Total da viagem"}
                  </button>
                ))}
              </div>
            )}
          </div>
          <div className="mt-5 grid gap-2.5 sm:grid-cols-2">
            {options.map((p) => {
              const on = p.ref === chosen.ref;
              return (
                <label key={p.ref} className="cursor-pointer">
                  <input type="radio" name="franquia-plano" className="peer sr-only" checked={on} onChange={() => setRef(p.ref)} />
                  <span className="relative flex h-full items-center justify-between gap-3 rounded-[1.5rem] bg-surface p-5 transition duration-300 hover:bg-surface-2 peer-checked:bg-white peer-checked:shadow-[inset_0_0_0_2px_var(--color-ink),0_24px_44px_-30px_rgba(10,10,20,.5)] peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-accent">
                    <span className="min-w-0">
                      <span className="flex flex-wrap items-center gap-2">
                        <span className="text-[1.9rem] font-semibold leading-none tracking-[-0.05em] text-ink">{gb(p.dataMb)}</span>
                        {p.ref === best?.ref && <span className="rounded-full bg-accent px-2.5 py-1 text-[11px] font-semibold text-accent-fg">Ideal{trip > 0 && days >= trip ? ` para ${plural(trip)}` : ""}</span>}
                      </span>
                      <span className="mt-2 block text-[13px] leading-snug text-muted">
                        {p.daily ? "por dia" : `cerca de ${gb(Math.round(perDay(p) / 10) * 10 || 10)} por dia`}
                        <span className="block">{usage(perDay(p))}</span>
                      </span>
                    </span>
                    <span className="shrink-0 text-right text-[17px] font-semibold tracking-[-0.03em] text-ink tabular">{fmt(p.price)}</span>
                  </span>
                </label>
              );
            })}
          </div>
        </fieldset>
      </div>

      <aside className="lg:sticky lg:top-[calc(var(--store-top,72px)+24px)]" aria-label="Seu eSIM">
        <div className="overflow-hidden rounded-[2rem] bg-white shadow-[0_0_0_1px_rgba(10,10,20,.07),0_40px_80px_-44px_rgba(10,10,20,.5)]">
          {/* o eSIM: foto do destino, recorte de chip e os números escolhidos */}
          <div className="relative isolate h-[clamp(140px,22svh,214px)] overflow-hidden text-white">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img {...fit(photo(image, 900, 520), "(max-width: 639px) 92vw, 600px", 960)} loading="lazy" alt="" className="absolute inset-0 -z-10 h-full w-full object-cover" />
            <div aria-hidden className="absolute inset-0 -z-10 bg-[linear-gradient(to_top,rgba(0,0,0,.8),rgba(0,0,0,.12)_70%,rgba(0,0,0,.35))]" />
            <div className="flex items-start justify-between p-5">
              <span>
                <span className="block text-[13px] text-white/80">eSIM</span>
                <span className="block text-[1.25rem] font-semibold leading-tight tracking-[-0.03em]">{destination}</span>
              </span>
              <SimMark />
            </div>
            <p className="absolute inset-x-5 bottom-4 flex items-end justify-between gap-3" aria-live="polite">
              <span key={chosen.ref} className="pop text-[3.1rem] font-semibold leading-none tracking-[-0.06em]">
                {gb(chosen.dataMb)}
                {chosen.daily && <span className="ml-1.5 text-[15px] tracking-normal text-white/80">por dia</span>}
              </span>
              <span className="pb-1 text-[17px] font-semibold">{plural(chosen.days)}</span>
            </p>
          </div>

          <div className="p-5 sm:p-6">
            <ul className="flex flex-wrap gap-x-5 gap-y-2 text-[14px] font-medium text-ink">
              <li className="inline-flex items-center gap-1.5">
                <Signal className="h-4 w-4 text-accent-ink" aria-hidden /> Rede {chosen.network}
              </li>
              {chosen.tethering && (
                <li className="inline-flex items-center gap-1.5">
                  <Wifi className="h-4 w-4 text-accent-ink" aria-hidden /> Compartilha com outros aparelhos
                </li>
              )}
              {chosen.topup && (
                <li className="inline-flex items-center gap-1.5">
                  <RefreshCw className="h-4 w-4 text-accent-ink" aria-hidden /> Recarregável
                </li>
              )}
            </ul>
            <Coverage coverage={chosen.coverage} countries={countries[chosen.countries] ?? []} operators={chosen.operators} />
            {chosen.throttle && <p className="mt-2 text-[13px] text-muted">{chosen.throttle}</p>}

            <div className="mt-5 border-t border-line pt-5">
              <p className="flex items-baseline gap-2">
                <span className="text-[2.4rem] font-semibold leading-none tracking-[-0.05em] text-ink tabular">{fmt(chosen.price)}</span>
                <span className="text-[14px] font-semibold text-accent-ink">{pixAvailable ? "no Pix" : "por chip"}</span>
              </p>
              <p className="mt-1.5 text-[14px] text-muted tabular">
                {pixAvailable ? "ou " : ""}
                {chosen.installments}x de {fmt(chosen.installment)} sem juros{pixAvailable ? ", por chip" : ""}
              </p>
              {chosen.commission && (
                <p className="mt-3 inline-flex items-center gap-1.5 rounded-full bg-emerald-600 px-3 py-1.5 text-[12px] font-semibold text-white tabular">
                  <Coins className="h-3.5 w-3.5" aria-hidden /> Comissão {fmt(chosen.commission.amount)} · {chosen.commission.pct.toLocaleString("pt-BR", { maximumFractionDigits: 2 })}%
                </p>
              )}
            </div>
            <AddToCartForm action={add} hidden={{ ref: chosen.ref, optionId: chosen.optionId, destino: destination }} className="mt-4">
              <div className="rounded-2xl bg-surface px-4 py-0.5 [&_button]:bg-white">
                <PaxStepper name="units" label="Chips" hint="Um para cada celular" min={1} max={20} defaultValue={qty} />
              </div>
            </AddToCartForm>
            <ul className="mt-4 space-y-1.5 text-[13px] text-muted">
              {["QR Code logo depois do pagamento", "Os dias só contam quando você conecta lá"].map((t) => (
                <li key={t} className="flex items-center gap-2">
                  <Check className="h-3.5 w-3.5 shrink-0 text-success" strokeWidth={3} aria-hidden /> {t}
                </li>
              ))}
            </ul>
          </div>
        </div>
      </aside>
    </div>
  );
}

function Coverage({ coverage, countries, operators }: { coverage: string; countries: string[]; operators: string[] }) {
  const ops = operators.length > 0 && <p className="mt-2 text-[13px] text-muted">Operadoras: {operators.slice(0, 3).join(", ")}</p>;
  if (countries.length <= 1)
    return (
      <>
        <p className="mt-3 text-[14px] text-muted">Funciona em {coverage}</p>
        {ops}
      </>
    );
  return (
    <>
      <details className="group mt-3 text-[14px]">
        <summary className="inline-flex cursor-pointer list-none items-center gap-1.5 text-muted hover:text-ink">
          Funciona em {coverage} <ChevronDown className="h-4 w-4 transition group-open:rotate-180" aria-hidden />
        </summary>
        <p className="mt-2 max-h-40 overflow-y-auto leading-relaxed text-muted">{countries.join(", ")}</p>
      </details>
      {ops}
    </>
  );
}

function SimMark() {
  return (
    <svg viewBox="0 0 44 34" className="h-9 w-12" fill="none" aria-hidden>
      <rect x="1" y="1" width="42" height="32" rx="8" fill="#fff" fillOpacity=".92" />
      <path d="M1 12h12v10H1M43 12H31v10h12M13 1v32M31 1v32M13 17h18" stroke="#0a0a0b" strokeOpacity=".45" strokeWidth="1.4" />
    </svg>
  );
}
