"use client";

/** Busca no catálogo da loja (preço real) e escolha do quarto/ingresso que entra no orçamento. */
import { ArrowLeft, ArrowRight, Check, Loader2, Search } from "lucide-react";
import { useEffect, useRef, useState, useTransition } from "react";
import { DateInput, DateRange } from "@/components/date-picker";
import { Alert, buttonClass, cn } from "@/components/ui";
import { insuranceRegion } from "@/lib/airports";
import { brl } from "@/lib/format";
import { DestinationField } from "../../_components/destination-field";
import { GuestsField } from "../../_components/guests-field";
import { PaxStepper } from "../../_components/pax-stepper";
import { quickOptionsAction, type QuickOption } from "../../actions";
import { addCatalogItemAction, searchQuoteCatalogAction, type CatalogHit, type CatalogKind, type TripQuery } from "../actions";
import type { TripDefaults } from "./manual-form";

const cell = "rounded-2xl bg-surface px-4 py-3";

export function CatalogPicker({ slug, quoteId, kind, trip, minDate, destinations, onAdded }: { slug: string; quoteId: string; kind: CatalogKind; trip: TripDefaults; minDate: string; destinations: string[]; onAdded: (title: string) => void }) {
  const [hits, setHits] = useState<CatalogHit[] | null>(null);
  const [query, setQuery] = useState<TripQuery | null>(null);
  const [picked, setPicked] = useState<CatalogHit | null>(null);
  const [options, setOptions] = useState<QuickOption[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  // depois de incluir a janela fica aberta: dá para pôr vários hotéis para o cliente comparar sem buscar de novo
  const [added, setAdded] = useState<string[]>([]);
  const [searching, search] = useTransition();
  const stay = kind === "lodging" || kind === "houses";
  // seguro é por região, não por cidade: sugere a do destino, se o fornecedor trabalha com ela
  const guess = kind === "insurance" ? insuranceRegion(trip.destination) : null;
  const region = guess && destinations.includes(guess) ? guess : "";

  const onSearch = (fd: FormData) =>
    search(async () => {
      setError(null);
      setPicked(null);
      try {
        const r = await searchQuoteCatalogAction(slug, kind, fd);
        setHits(r.hits);
        setQuery(r.query ?? null);
        if (r.error) setError(r.error);
      } catch {
        setError("Não conseguimos buscar agora. Tente de novo.");
      }
    });

  // destino e datas já vieram da viagem: abre com os preços na tela, sem precisar clicar em Buscar
  const form = useRef<HTMLFormElement>(null);
  const ran = useRef(false);
  const ready = !!trip.destination && !!trip.startDate && (kind !== "insurance" || (!!region && !!trip.endDate)) && (!stay || !!trip.endDate) && trip.pax.children === (trip.pax.childrenAges?.length ?? 0);
  useEffect(() => {
    if (!ready || ran.current) return;
    ran.current = true;
    form.current?.requestSubmit();
  }, [ready]);

  const open = async (h: CatalogHit) => {
    if (!query) return;
    if (h.optionId) return add(h.ref, h.optionId, h.ref, h);
    setPicked(h);
    setOptions(null);
    setError(null);
    try {
      const r = await quickOptionsAction(slug, h.ref, { date: query.data, checkin: query.checkin, checkout: query.checkout, adults: query.adultos, children: query.criancas, ages: query.idades, rooms: query.quartos });
      setOptions(r.options);
      if (r.error) setError(r.error);
    } catch {
      setOptions([]);
      setError("Não conseguimos consultar agora. Tente de novo.");
    }
  };

  const add = async (ref: string, optionId: string, key: string, hit: CatalogHit) => {
    if (!query) return;
    setBusy(key);
    setError(null);
    try {
      const r = await addCatalogItemAction(slug, quoteId, kind, ref, optionId, query);
      if (r.error) setError(r.error);
      else {
        setAdded((a) => [...a, hit.ref]);
        setPicked(null);
        onAdded(hit.title);
      }
    } catch {
      setError("Não conseguimos incluir agora. Tente de novo.");
    } finally {
      setBusy(null);
    }
  };

  return (
    <div>
      <form
        ref={form}
        className={cn("grid gap-2 sm:grid-cols-2", picked && "hidden")}
        onSubmit={(e) => {
          // já barrado = idade de criança faltando (o campo de hóspedes abriu e avisou)
          const blocked = e.nativeEvent.defaultPrevented;
          e.preventDefault();
          if (!blocked) onSearch(new FormData(e.currentTarget));
        }}
      >
        {kind === "insurance" ? (
          <DestinationField value={region} options={destinations} general={false} placeholder="Escolha a região da viagem" className={cn(cell, "sm:col-span-2")} />
        ) : (
          <DestinationField value={trip.destination} {...(kind === "lodging" ? {} : { options: destinations })} placeholder="Para onde?" className={cn(cell, "sm:col-span-2")} />
        )}
        {stay ? (
          <DateRange names={["checkin", "checkout"]} labels={["Check-in", "Check-out"]} defaultValues={[trip.startDate || undefined, trip.endDate || undefined]} min={minDate} variant="bar" unit="noite" cellClassName={["bg-surface", "bg-surface"]} />
        ) : kind === "insurance" ? (
          <DateRange names={["ida", "volta"]} labels={["Ida", "Volta"]} defaultValues={[trip.startDate || undefined, trip.endDate || undefined]} min={minDate} variant="bar" unit="dia" cellClassName={["bg-surface", "bg-surface"]} />
        ) : (
          <DateInput name="data" label="Data" defaultValue={trip.startDate} min={minDate} variant="bar" className="bg-surface" />
        )}
        {kind === "insurance" ? (
          <div className="rounded-2xl bg-surface px-5 py-1.5 sm:col-span-2 [&_button]:bg-white">
            <PaxStepper name="adultos" label="Viajantes" hint="Crianças e adultos até 64 anos" max={20} defaultValue={trip.pax.adults + trip.pax.children} />
            <PaxStepper name="seniores" label="Seniores" hint="65 anos ou mais" max={10} />
          </div>
        ) : (
        <GuestsField people={kind === "tickets"} adults={trip.pax.adults} ages={trip.pax.childrenAges ?? []} rooms={1} className={cn("bg-surface", kind !== "tickets" && "sm:col-span-2")} />
        )}
        <button type="submit" disabled={searching} className={buttonClass("primary", "lg", "sm:col-span-2")}>
          {searching ? <Loader2 className="h-5 w-5 animate-spin" /> : <Search className="h-5 w-5" />} {searching ? "Consultando preços…" : "Buscar"}
        </button>
      </form>

      {picked && (
        <button type="button" onClick={() => (setPicked(null), setError(null))} className="inline-flex items-center gap-2 text-[14px] font-semibold text-muted hover:text-ink">
          <ArrowLeft className="h-4 w-4" /> Voltar aos resultados
        </button>
      )}
      {error && (
        <Alert tone="warning" className="mt-4">
          {error}
        </Alert>
      )}

      <div aria-live="polite" aria-busy={searching}>
        {!picked && hits && !hits.length && !error && !searching && <p className="mt-6 text-[15px] text-muted">Nada encontrado para este destino e datas. Tente outra busca ou digite o item.</p>}
        {!picked && !!hits?.length && (
          <ul className={cn("mt-6 divide-y divide-line transition-opacity", searching && "opacity-40")}>
            {hits.map((h) => (
              <li key={h.ref}>
                <button type="button" disabled={!!busy} onClick={() => void open(h)} className="group flex w-full items-center gap-4 py-3 text-left disabled:opacity-60">
                  <span className="relative h-16 w-20 shrink-0 overflow-hidden rounded-2xl bg-surface-2">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    {h.imageUrl && <img src={h.imageUrl} alt="" loading="lazy" className="absolute inset-0 h-full w-full object-cover" />}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="line-clamp-2 text-[15px] font-semibold leading-snug text-ink">{h.title}</span>
                    <span className="block truncate text-[13px] text-muted">{[h.stars ? `${h.stars} estrelas` : null, h.place, h.subtitle].filter(Boolean).join(" · ")}</span>
                    {/* no celular o preço desce, para o nome do hotel caber */}
                    <span className="mt-0.5 block text-[15px] font-semibold tabular sm:hidden">{brl(h.pix)}</span>
                  </span>
                  <span className="shrink-0 text-right max-sm:hidden">
                    <span className="block text-[12px] text-muted">{kind === "insurance" ? "total" : "a partir de"}</span>
                    <span className="block text-[15px] font-semibold tabular">{brl(h.pix)}</span>
                  </span>
                  {busy === h.ref ? <Loader2 className="h-5 w-5 shrink-0 animate-spin text-muted" /> : added.includes(h.ref) ? <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-ink px-2.5 py-1 text-[12px] font-semibold text-white"><Check className="h-3.5 w-3.5" /> Incluído</span> : <ArrowRight className="h-5 w-5 shrink-0 text-muted transition group-hover:translate-x-1 group-hover:text-ink" />}
                </button>
              </li>
            ))}
          </ul>
        )}

        {picked && (
          <div className="mt-5">
            <h3 className="text-[19px] font-semibold tracking-[-0.02em]">{picked.title}</h3>
            <p className="text-[14px] text-muted">{picked.place}</p>
            {!options && (
              <p className="mt-6 flex items-center gap-2 text-[15px] text-muted">
                <Loader2 className="h-4 w-4 animate-spin" /> Consultando {stay ? "disponibilidade" : "ingressos"}…
              </p>
            )}
            {!!options?.length && (
              <ul className="mt-4 divide-y divide-line">
                {options.map((o) => {
                  const key = `${o.ref}|${o.optionId}`;
                  return (
                    <li key={key} className="flex flex-wrap items-center gap-x-5 gap-y-3 py-4">
                      <div className="min-w-0 flex-1 basis-60">
                        <p className="text-[15px] font-semibold">{o.title}</p>
                        <p className="text-[13px] text-muted">{[o.subtitle && !o.title.includes(o.subtitle) ? o.subtitle : null, o.freeCancel ? "Cancelamento grátis" : null].filter(Boolean).join(" · ")}</p>
                      </div>
                      <div className="text-right">
                        <p className="text-[16px] font-semibold tabular">{brl(o.total?.pix ?? o.pix)}</p>
                        {o.commission && <p className="text-[12px] text-muted">comissão {brl(o.commission)}</p>}
                        {!o.totalComplete && <p className="text-[12px] text-muted">criança calculada ao incluir</p>}
                      </div>
                      <button type="button" disabled={!o.available || !!busy} onClick={() => void add(o.ref, o.optionId, key, picked)} className={buttonClass("primary", "sm")}>
                        {busy === key ? "Incluindo…" : o.available ? "Incluir" : "Esgotado"}
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
