"use client";

/**
 * Busca do voo no Google Flights dentro do formulário: ida → volta → quem vende. Ao escolher, preenche os
 * trechos, a bagagem e o preço da companhia (com taxas, para todos os passageiros).
 */
import { ArrowLeft, Check, Loader2, Search } from "lucide-react";
import { useState, useTransition, type ReactNode } from "react";
import { Alert, buttonClass, cn, Select } from "@/components/ui";
import { AirlineLogos } from "@/components/airline-logo";
import { AIRPORTS, resolveAirport } from "@/lib/airports";
import { brl } from "@/lib/format";
import { durationLabel, segmentFromLeg } from "@/lib/flight-price";
import { airportCode, type FlightSegment } from "@/lib/quote";
import type { BookingOffer, FlightLeg, FlightOption, FlightQuery } from "@/server/flights/google-flights";
import { DateField } from "./date-fields";

export const CABINS = ["Econômica", "Premium Economy", "Executiva", "Primeira classe"];

export type FlightPick = { segments: FlightSegment[]; publicPrice: string; baggage: string; seller: string };
type Answer<T> = { data?: T; error?: string };
export type FlightSearchApi = {
  options: (q: FlightQuery, departureToken?: string) => Promise<Answer<FlightOption[]>>;
  offers: (q: FlightQuery, bookingToken: string) => Promise<Answer<BookingOffer[]>>;
};

// a agência quase sempre vende saindo da mesma cidade: a última origem já vem preenchida
const ORIGIN = "subrinho:orcamento:origem";
const lastOrigin = () => {
  try {
    return localStorage.getItem(ORIGIN) ?? "";
  } catch {
    return "";
  }
};
export const rememberOrigin = (v: string) => {
  try {
    localStorage.setItem(ORIGIN, v);
  } catch {
    // navegador sem armazenamento: só não lembra
  }
};

const lab = "mb-2 block text-[13px] font-medium text-muted";
const clock = (t: string) => t.slice(11, 16);
const dayShift = (a: string, b: string) => Math.round((Date.parse(b.slice(0, 10)) - Date.parse(a.slice(0, 10))) / 86_400_000);
const brMoney = (v: string) => Number(v).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

function LegLine({ leg, aside }: { leg: FlightLeg; aside?: ReactNode }) {
  const plus = dayShift(leg.departs, leg.arrives);
  return (
    <div className="flex min-w-0 flex-1 items-center gap-3">
      <AirlineLogos codes={leg.codes} names={leg.airlines} size={32} />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-baseline justify-between gap-x-3">
          <p className="whitespace-nowrap text-[16px] font-semibold tabular tracking-[-0.01em]">
            {clock(leg.departs)} → {clock(leg.arrives)}
            {plus > 0 && <sup className="ml-0.5 text-[11px] font-semibold text-accent-ink">+{plus}</sup>}
          </p>
          {aside}
        </div>
        <p className="truncate text-[13px] text-muted">
          {airportCode(leg.from)} → {airportCode(leg.to)} · {durationLabel(leg.minutes)} · {leg.stops.length ? `${leg.stops.length} ${leg.stops.length > 1 ? "paradas" : "parada"} (${leg.stops.map((s) => s.code).join(", ")})` : "Direto"}
        </p>
        <p className="truncate text-[13px] text-muted">{[leg.airlines.join(" + "), leg.flights.join(" · ")].filter(Boolean).join(" · ")}</p>
      </div>
    </div>
  );
}

export function FlightSearch({
  api,
  defaults,
  pax,
  cabin,
  onCabin,
  minDate,
  onPick,
}: {
  api: FlightSearchApi;
  defaults: { from: string; to: string; outbound: string; inbound: string };
  pax: { adults: number; children: number };
  cabin: string;
  onCabin: (cabin: string) => void;
  minDate: string;
  onPick: (p: FlightPick) => void;
}) {
  // o destino da viagem vem como cidade ("Orlando"): já entra com a sigla que o Google precisa
  const [f, setF] = useState(() => ({ ...defaults, from: resolveAirport(defaults.from || lastOrigin()), to: resolveAirport(defaults.to) }));
  const [oneWay, setOneWay] = useState(!defaults.inbound);
  const [step, setStep] = useState<{ kind: "OUT"; list: FlightOption[] } | { kind: "BACK"; out: FlightOption; list: FlightOption[] } | { kind: "OFFERS"; out: FlightOption; back: FlightOption | null; list: BookingOffer[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [, start] = useTransition();
  const query: FlightQuery = { from: airportCode(resolveAirport(f.from)), to: airportCode(resolveAirport(f.to)), outbound: f.outbound, inbound: oneWay ? null : f.inbound || null, adults: pax.adults, children: pax.children, cabin };

  const go = <T,>(key: string, call: () => Promise<Answer<T>>, then: (v: T) => void) =>
    start(async () => {
      setBusy(key);
      setError(null);
      try {
        const r = await call();
        if (r.error) setError(r.error);
        else then(r.data as T);
      } catch {
        setError("Não conseguimos buscar no Google Flights agora. Tente de novo.");
      } finally {
        setBusy(null);
      }
    });

  const search = () =>
    go("search", () => api.options(query), (list) => {
      rememberOrigin(resolveAirport(f.from));
      setStep({ kind: "OUT", list });
    });
  const pickOut = (o: FlightOption) =>
    o.next.kind === "DEPARTURE"
      ? go(o.next.token, () => api.options(query, o.next.token), (list) => setStep({ kind: "BACK", out: o, list }))
      : go(o.next.token, () => api.offers(query, o.next.token), (list) => setStep({ kind: "OFFERS", out: o, back: null, list }));
  const pickBack = (out: FlightOption, b: FlightOption) => go(b.next.token, () => api.offers(query, b.next.token), (list) => setStep({ kind: "OFFERS", out, back: b, list }));
  const use = (out: FlightOption, back: FlightOption | null, offer: BookingOffer) =>
    onPick({
      segments: [segmentFromLeg(out.leg, "IDA"), ...(back ? [segmentFromLeg(back.leg, "VOLTA")] : [])],
      publicPrice: brMoney(offer.price),
      baggage: offer.baggage.join(" · ").slice(0, 160),
      seller: offer.seller,
    });

  const list = (opts: FlightOption[], onClick: (o: FlightOption) => void) =>
    opts.length ? (
      <ul className="divide-y divide-line overflow-hidden rounded-[1.25rem] bg-white">
        {opts.map((o) => (
          <li key={o.next.token}>
            <button type="button" disabled={!!busy} onClick={() => onClick(o)} className="flex w-full px-4 py-3.5 text-left transition hover:bg-surface disabled:opacity-60">
              <LegLine
                leg={o.leg}
                aside={
                  busy === o.next.token ? (
                    <Loader2 className="h-5 w-5 shrink-0 animate-spin text-muted" aria-label="Carregando" />
                  ) : (
                    o.price && <span className="shrink-0 whitespace-nowrap text-[16px] font-semibold tabular tracking-[-0.02em]">{brl(o.price)}</span>
                  )
                }
              />
            </button>
          </li>
        ))}
      </ul>
    ) : (
      <p className="rounded-[1.25rem] bg-white px-4 py-5 text-[14px] text-muted">Nenhum voo encontrado para essas datas. Tente outro dia ou outro aeroporto.</p>
    );

  const total = query.inbound ? "ida e volta, todos" : "todos os passageiros";

  return (
    <section aria-label="Buscar no Google Flights" className="rounded-[1.5rem] bg-surface p-4 sm:p-5 [&_.ui-input]:bg-white [&_button[aria-haspopup]]:bg-white">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h3 className="text-[16px] font-semibold tracking-[-0.02em]">Buscar no Google Flights</h3>
        <p className="text-[13px] text-muted">
          {pax.adults} {pax.adults === 1 ? "adulto" : "adultos"}
          {pax.children ? ` · ${pax.children} ${pax.children === 1 ? "criança" : "crianças"}` : ""} · {cabin || "Econômica"}
        </p>
      </div>

      {!step && (
        <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
          <datalist id="fs-airports">
            {AIRPORTS.map((a) => (
              <option key={a} value={a} />
            ))}
          </datalist>
          {(["from", "to"] as const).map((k) => (
            <label key={k} className="col-span-2 block min-w-0">
              <span className={lab}>{k === "from" ? "De" : "Para"}</span>
              <input
                className="ui-input h-12 w-full rounded-2xl bg-white px-4 text-[15px] outline-none"
                list="fs-airports"
                placeholder={k === "from" ? "São Paulo (GRU)" : "Orlando (MCO)"}
                value={f[k]}
                onChange={(e) => setF({ ...f, [k]: e.target.value })}
                onBlur={() => setF((c) => ({ ...c, [k]: resolveAirport(c[k]) }))}
                onKeyDown={(e) => {
                  if (e.key !== "Enter") return;
                  e.preventDefault(); // Enter busca o voo; não envia o item pela metade
                  search();
                }}
              />
            </label>
          ))}
          <DateField wrap="col-span-2 sm:col-span-1" name="fs-out" label="Ida" value={f.outbound} onChange={(outbound) => setF({ ...f, outbound })} min={minDate} />
          <DateField wrap="col-span-2 sm:col-span-1" name="fs-back" label="Volta" value={oneWay ? "" : f.inbound} onChange={(inbound) => (setOneWay(false), setF({ ...f, inbound }))} min={f.outbound || minDate} placeholder={oneWay ? "Só ida" : "Escolha"} />
          <label className="block min-w-0">
            <span className={lab}>Classe</span>
            <Select value={cabin} onChange={(e) => onCabin(e.target.value)}>
              {CABINS.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </Select>
          </label>
          <label className="flex items-center gap-2 self-end pb-3 text-[14px] font-medium">
            <input type="checkbox" checked={oneWay} onChange={(e) => setOneWay(e.target.checked)} className="h-4 w-4 accent-[var(--color-ink)]" /> Só ida
          </label>
          <button type="button" disabled={!!busy} onClick={search} className={buttonClass("primary", "md", "col-span-2 sm:col-span-4")}>
            {busy === "search" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4" />} {busy === "search" ? "Buscando, leva alguns segundos…" : "Buscar voos"}
          </button>
        </div>
      )}

      {step && (
        <div className="mt-4 space-y-3">
          <button type="button" disabled={!!busy} onClick={() => setStep(null)} className="inline-flex items-center gap-1.5 text-[14px] font-semibold text-muted hover:text-ink">
            <ArrowLeft className="h-4 w-4" /> Mudar a busca
          </button>
          {step.kind === "OUT" && (
            <>
              <p className="text-[14px] font-semibold">
                Escolha a ida · {query.from} → {query.to}
                <span className="block text-[13px] font-normal text-muted">{query.inbound ? "Preço da ida e volta, a partir de, para todos os passageiros" : "Preço para todos os passageiros"}</span>
              </p>
              {list(step.list, pickOut)}
            </>
          )}
          {step.kind === "BACK" && (
            <>
              <div className="rounded-[1.25rem] bg-white px-4 py-3">
                <p className="mb-2 text-[12px] font-semibold uppercase tracking-[0.1em] text-muted">Ida escolhida</p>
                <LegLine leg={step.out.leg} />
              </div>
              <p className="pt-1 text-[14px] font-semibold">
                Escolha a volta<span className="block text-[13px] font-normal text-muted">Preço da ida e volta, para todos os passageiros</span>
              </p>
              {list(step.list, (b) => pickBack(step.out, b))}
            </>
          )}
          {step.kind === "OFFERS" && (
            <>
              <div className="space-y-3 rounded-[1.25rem] bg-white px-4 py-3">
                <LegLine leg={step.out.leg} />
                {step.back && <LegLine leg={step.back.leg} />}
              </div>
              <p className="pt-1 text-[14px] font-semibold">Quem vende ({total})</p>
              {step.list.length ? (
                <ul className="space-y-2">
                  {step.list.map((o, n) => (
                    <li key={n} className={cn("flex flex-wrap items-center justify-between gap-3 rounded-[1.25rem] bg-white px-4 py-3.5", o.airline && "ring-2 ring-ink")}>
                      <div className="min-w-0">
                        <p className="text-[15px] font-semibold">
                          {o.seller}
                          {o.airline && <span className="ml-2 rounded-full bg-ink px-2 py-0.5 align-middle text-[11px] font-semibold text-white">Site da companhia</span>}
                        </p>
                        <p className="text-[13px] text-muted">{[o.title, ...o.baggage].filter(Boolean).join(" · ") || "Tarifa com taxas"}</p>
                      </div>
                      <div className="flex items-center gap-3">
                        <span className="text-[17px] font-semibold tabular tracking-[-0.02em]">{brl(o.price)}</span>
                        <button type="button" onClick={() => use(step.out, step.back, o)} className={buttonClass(o.airline ? "primary" : "outline", "sm")}>
                          <Check className="h-4 w-4" /> Usar
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="rounded-[1.25rem] bg-white px-4 py-5 text-[14px] text-muted">O Google não mostrou quem vende este voo. Escolha outro ou digite os dados abaixo.</p>
              )}
            </>
          )}
        </div>
      )}
      {error && (
        <Alert tone="danger" className="mt-3">
          {error}
        </Alert>
      )}
      <p className="mt-3 text-[12px] text-muted">Preço do Google Flights, com taxas. Confira no site da companhia antes de mandar ao cliente: tarifa aérea muda rápido.</p>
    </section>
  );
}
