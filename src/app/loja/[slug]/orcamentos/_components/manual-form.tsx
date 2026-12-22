"use client";

/** Item digitado pela agência: voo, hotel, experiência, seguro ou carro, com prévia do preço de venda. */
import { ChevronDown, ClipboardPaste, Pencil, Plus, RotateCcw, Search, Trash2 } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { Alert, buttonClass, cn, Input, Select, Textarea } from "@/components/ui";
import { AIRPORTS, resolveAirport } from "@/lib/airports";
import { brl } from "@/lib/format";
import { AirlineLogos } from "@/components/airline-logo";
import { formatDateBr } from "@/components/date-picker";
import { airportCode, arrivesNextDay, legLabel, QUOTE_CATEGORY_LABEL, type FlightSegment, type ManualItemInput, type QuoteCategory } from "@/lib/quote";
import type { PaxConfig } from "@/server/db/schema";
import type { PricePreview } from "../actions";
import { parseFlightText } from "@/lib/flight-text";
import { addDays } from "@/lib/tz";
import type { SavedItem } from "../../_components/quote-vm";
import { PasteBox } from "./paste-box";
import { DateField, DateRangeField } from "./date-fields";
import { PhotoButton } from "./photo-field";
import { CABINS, FlightSearch, type FlightSearchApi } from "./flight-search";
import { airlineCodes, FLIGHT_DISCOUNT_TIERS, pctLabel } from "@/lib/flight-price";

const lab = "mb-2 block text-[13px] font-medium text-muted";

export type TripDefaults = { startDate: string; endDate: string; destination: string; pax: PaxConfig };

const segment = (leg: FlightSegment["leg"], date: string, from = "", to = ""): FlightSegment => ({ leg, airline: "", flight: "", from, to, date, departs: "", arrivalDate: "", arrives: "", stops: "" });

export function emptyItem(category: QuoteCategory, t: TripDefaults): ManualItemInput {
  const flight = category === "FLIGHT";
  const arrival = resolveAirport(t.destination);
  return {
    category,
    title: "",
    location: category === "LODGING" || category === "TICKETS" ? t.destination : "",
    imageUrl: "",
    description: "",
    startDate: t.startDate,
    endDate: category === "TICKETS" ? "" : t.endDate,
    startTime: "",
    endTime: "",
    adults: t.pax.adults,
    children: t.pax.children,
    segments: flight ? [segment("IDA", t.startDate, "", t.destination), segment("VOLTA", t.endDate, t.destination, "")] : [],
    cabin: flight ? "Econômica" : "",
    baggage: "",
    room: "",
    board: "",
    stars: 0,
    medical: "",
    luggage: "",
    carModel: "",
    pickup: category === "CAR_RENTAL" && /\([A-Z]{3}\)$/.test(arrival) ? `Aeroporto de ${arrival}` : "",
    dropoff: "",
    coverage: "",
    cancellation: "",
    internalNote: "",
    priceUntilDate: "",
    priceUntilTime: "",
    price: { mode: flight ? "PERSON" : "TOTAL", currency: "BRL", adult: "", child: "", fees: "", total: "", public: "" },
  };
}

function Txt({ label, value, onChange, className, ...p }: { label: string; value: string; onChange: (v: string) => void; className?: string } & Omit<React.ComponentProps<"input">, "value" | "onChange">) {
  return (
    <label className={cn("block", className)}>
      <span className={lab}>{label}</span>
      <Input {...p} value={value} onChange={(e) => onChange(e.target.value)} />
    </label>
  );
}

function Group({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <section className="border-t border-line pt-6 first:border-0 first:pt-0">
      <h3 className="text-[16px] font-semibold tracking-[-0.02em]">{title}</h3>
      {hint && <p className="mt-0.5 text-[13px] text-muted">{hint}</p>}
      <div className="mt-4 grid gap-4 sm:grid-cols-2">{children}</div>
    </section>
  );
}

const plain = (t: string) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();

/** O que a agência já digitou antes, primeiro o que é do mesmo destino. Escrever o nome filtra a lista. */
function SavedItems({ items, query, near, onPick }: { items: SavedItem[]; query: string; near: string; onPick: (s: SavedItem) => void }) {
  const q = plain(query);
  const place = plain(near);
  const here = (s: SavedItem) => !!place && plain(`${s.form.location} ${s.form.pickup}`).includes(place);
  const list = items.filter((s) => !q || plain(s.form.title).includes(q)).sort((a, b) => Number(here(b)) - Number(here(a))).slice(0, 4);
  if (!list.length) return null;
  return (
    <section aria-label="Usar de novo">
      <h3 className="text-[16px] font-semibold tracking-[-0.02em]">Usar de novo</h3>
      <ul className="mt-3 grid gap-2 sm:grid-cols-2">
        {list.map((s) => (
          <li key={s.key} className="min-w-0">
            <button type="button" onClick={() => onPick(s)} className="flex h-full w-full items-center gap-3 rounded-2xl bg-surface px-4 py-3 text-left transition hover:bg-surface-2">
              <RotateCcw className="h-4 w-4 shrink-0 text-muted" />
              <span className="min-w-0">
                <span className="block truncate text-[15px] font-semibold">{s.form.title}</span>
                <span className="block truncate text-[13px] text-muted">{[s.form.location || s.form.pickup, s.form.room || s.form.medical || s.form.carModel].filter(Boolean).join(" · ") || "Já usado em outro orçamento"}</span>
              </span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function ManualForm({
  id,
  value: v,
  onChange,
  onSubmit,
  error,
  minDate,
  upload,
  preview,
  flights,
  onWaiting,
  saved = [],
}: {
  id: string;
  value: ManualItemInput;
  onChange: (v: ManualItemInput) => void;
  onSubmit: () => void;
  error: string | null;
  minDate: string;
  upload: (fd: FormData) => Promise<{ url?: string; error?: string }>;
  preview: (i: Pick<ManualItemInput, "category" | "adults" | "children" | "price">) => Promise<PricePreview>;
  /** Busca no Google Flights (só quando a plataforma tem a chave configurada). */
  flights?: FlightSearchApi;
  /** Ainda na busca do voo: não há o que incluir. */
  onWaiting?: (waiting: boolean) => void;
  /** O que a agência já digitou nesta categoria. */
  saved?: SavedItem[];
}) {
  const [reused, setReused] = useState<SavedItem | null>(null);
  const [pasting, setPasting] = useState(false);
  const [unread, setUnread] = useState(false);
  const readFlight = (text: string) => {
    if (!text.trim()) return setUnread(false);
    const segments = parseFlightText(text, addDays(minDate, -1));
    setUnread(!segments.length);
    if (!segments.length) return;
    set({ segments });
    setPicked({ from: "texto que você colou" });
    setSearching(false);
    setPasting(false);
    setTyping(!flights);
  };
  const set = (p: Partial<ManualItemInput>) => onChange({ ...v, ...p });
  const setPrice = (p: Partial<ManualItemInput["price"]>) => set({ price: { ...v.price, ...p } });
  const setSeg = (n: number, p: Partial<FlightSegment>) => {
    const next = v.segments.map((s, i) => (i === n ? { ...s, ...p } : s));
    const [out, back] = v.segments;
    // ida e volta simples: a volta acompanha a ida enquanto ninguém mexer nela
    if (n === 0 && v.segments.length === 2 && out.leg === "IDA" && back.leg === "VOLTA") {
      const follow = { ...next[1] };
      if (p.from !== undefined && back.to === out.from) follow.to = p.from;
      if (p.to !== undefined && back.from === out.to) follow.from = p.to;
      if (p.airline !== undefined && back.airline === out.airline) follow.airline = p.airline;
      next[1] = follow;
    }
    set({ segments: next });
  };
  const [sale, setSale] = useState<PricePreview>(null);
  const [searching, setSearching] = useState(!v.id && !v.segments.some((s) => s.airline || s.flight));
  const [picked, setPicked] = useState<{ from: string; detail?: string } | null>(null);
  const flight = v.category === "FLIGHT";
  // com a busca ligada, os trechos só aparecem se a agência quiser digitar ou conferir
  const [typing, setTyping] = useState(!flights || !!v.id);
  useEffect(() => {
    if (!error) return;
    setTyping(true);
    // só depois de a mensagem entrar na tela, senão ela fica escondida acima da rolagem
    const f = requestAnimationFrame(() => document.getElementById(id)?.scrollIntoView({ block: "start" }));
    return () => cancelAnimationFrame(f);
  }, [error, id]);
  const waiting = flight && !!flights && searching && !typing;
  useEffect(() => onWaiting?.(waiting), [waiting, onWaiting]);
  // só no começo: não pode fechar sozinho enquanto a agência digita
  const [extras] = useState(() => !!(v.priceUntilDate || v.description || v.cancellation || v.imageUrl || v.internalNote));

  // preço de venda ao vivo (com uma pausa para não consultar a cada tecla)
  const key = JSON.stringify([v.price, v.adults, v.children]);
  useEffect(() => {
    let on = true;
    const t = setTimeout(async () => {
      const p = await preview({ category: v.category, adults: v.adults, children: v.children, price: v.price }).catch(() => null);
      if (on) setSale(p);
    }, 450);
    return () => {
      on = false;
      clearTimeout(t);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  const people = (
    <>
      <Txt label="Adultos" type="number" min={0} max={30} value={String(v.adults)} onChange={(x) => set({ adults: Math.max(0, Math.floor(Number(x) || 0)) })} />
      <Txt label="Crianças" type="number" min={0} max={20} value={String(v.children)} onChange={(x) => set({ children: Math.max(0, Math.floor(Number(x) || 0)) })} />
    </>
  );
  const range = (a: string, b: string, unit: "noite" | "dia") => (
    <DateRangeField className="sm:col-span-2" names={["startDate", "endDate"]} labels={[a, b]} values={[v.startDate, v.endDate]} onChange={([startDate, endDate]) => set({ startDate, endDate })} min={minDate} unit={unit} />
  );

  return (
    <form
      id={id}
      className="space-y-7"
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit();
      }}
    >
      {error && <Alert tone="danger">{error}</Alert>}

      {flight && flights && searching && (
        <div className="flex gap-1 rounded-[1.25rem] bg-surface p-1" role="group" aria-label="Como preencher o voo">
          {([["search", "Buscar", Search], ["paste", "Colar", ClipboardPaste], ["type", "Digitar", Pencil]] as const).map(([m, label, Icon]) => {
            const on = m === (typing ? "type" : pasting ? "paste" : "search");
            return (
              <button key={m} type="button" aria-pressed={on} onClick={() => (setTyping(m === "type"), setPasting(m === "paste"), setUnread(false))} className={cn("inline-flex flex-1 items-center justify-center gap-2 rounded-2xl px-3 py-2.5 text-[14px] font-semibold", on ? "bg-white text-ink shadow-sm" : "text-muted hover:text-ink")}>
                <Icon className="h-4 w-4" /> {label}
              </button>
            );
          })}
        </div>
      )}

      {flight && flights && !(searching && (typing || pasting)) && (
        searching ? (
          <FlightSearch
            api={flights}
            minDate={minDate}
            pax={{ adults: v.adults, children: v.children }}
            cabin={v.cabin}
            onCabin={(cabin) => set({ cabin })}
            defaults={{
              from: v.segments[0]?.from ?? "",
              to: v.segments[0]?.to ?? "",
              outbound: v.segments[0]?.date ?? "",
              inbound: v.segments.find((s) => s.leg === "VOLTA")?.date ?? "",
            }}
            onPick={(p) => {
              set({ segments: p.segments, baggage: p.baggage || v.baggage, price: { ...v.price, public: p.publicPrice } });
              setPicked({ from: "Google Flights", detail: `${p.seller} · R$ ${p.publicPrice}` });
              setSearching(false);
              setTyping(false);
            }}
          />
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-[1.5rem] bg-surface px-4 py-3 sm:px-5">
            <p className="min-w-0 text-[14px]">
              {picked ? (
                <>
                  <strong className="font-semibold">Preenchido pelo {picked.from}{picked.detail ? ":" : "."}</strong> {picked.detail && `${picked.detail}. `}Confira os trechos e informe quanto você paga.
                </>
              ) : (
                "Busque o voo no Google Flights para preencher horários e o preço da companhia."
              )}
            </p>
            <button type="button" onClick={() => (setSearching(true), setTyping(false), setPasting(false))} className={buttonClass("outline", "sm")}>
              {picked ? "Buscar outro" : "Buscar voo"}
            </button>
          </div>
        )
      )}

      {flight && !v.id && (pasting ? waiting : !flights) && (
        <PasteBox title="Cole o voo" hint="Do consolidador, do sistema de reservas ou do e-mail. Trechos, horários e conexões se preenchem sozinhos." label="Texto do voo" placeholder={"LA8180 Y 10MAR GRUMCO HK2 2215 0630+1"} onText={readFlight}>
          {unread && <p className="mt-3 text-[14px] font-medium text-amber-800">Não consegui ler um voo neste texto. Confira se ele tem os aeroportos (GRU, MCO) e a data, ou digite os trechos.</p>}
          {!flights && picked && !unread && <p className="mt-3 text-[14px] font-medium">Trechos preenchidos. Confira abaixo.</p>}
        </PasteBox>
      )}
      {!v.id && !flight && (reused ? (
        <p className="rounded-2xl bg-surface px-4 py-3 text-[14px] leading-relaxed">
          <strong className="font-semibold">Preenchido com o que você já usou.</strong> {reused.last ? `Da última vez custou ${reused.last}. ` : ""}Informe o custo de agora.
        </p>
      ) : (
        <SavedItems
          items={saved}
          query={v.title}
          near={v.location}
          onPick={(s) => {
            // datas e pessoas são desta viagem; o resto vem do que já foi digitado
            onChange({ ...s.form, location: s.form.location || v.location, startDate: v.startDate, endDate: v.endDate, adults: v.adults, children: v.children });
            setReused(s);
          }}
        />
      ))}

      {flight && !typing && picked && !searching && (
        <div className="space-y-2">
          {v.segments.map((s, n) => (
            <div key={n} className="flex items-center gap-3 rounded-[1.25rem] px-4 py-3 ring-1 ring-line">
              <AirlineLogos codes={airlineCodes(s.flight)} names={[s.airline]} size={28} />
              <p className="min-w-0 flex-1 text-[14px]">
                <strong className="font-semibold">
                  {legLabel(s.leg)}: {airportCode(s.from)} → {airportCode(s.to)}
                </strong>
                <span className="block text-muted">
                  {formatDateBr(s.date)} · {s.departs} às {s.arrives}{s.arrivalDate > s.date ? " do dia seguinte" : ""} · {s.stops || "Direto"}
                </span>
              </p>
            </div>
          ))}
          <button type="button" onClick={() => setTyping(true)} className={buttonClass("ghost", "sm")}>
            <Pencil className="h-4 w-4" /> Editar trechos, classe e bagagem
          </button>
        </div>
      )}

      {v.category === "FLIGHT" && typing && (
        <>
          <datalist id={`${id}-airports`}>
            {AIRPORTS.map((a) => (
              <option key={a} value={a} />
            ))}
          </datalist>
          <div className="space-y-3">
            {v.segments.map((s, n) => (
              <fieldset key={n} className="rounded-[1.5rem] bg-surface p-4 [&_.ui-input]:bg-white [&_button[aria-haspopup]]:bg-white sm:p-5">
                <legend className="sr-only">Trecho {n + 1}</legend>
                <div className="mb-4 flex items-center justify-between gap-3">
                  <div className="flex gap-1 rounded-full bg-white p-1" role="group" aria-label={`Tipo do trecho ${n + 1}`}>
                    {(["IDA", "VOLTA", "TRECHO"] as const).map((l) => (
                      <button key={l} type="button" aria-pressed={s.leg === l} onClick={() => setSeg(n, { leg: l })} className={cn("rounded-full px-3 py-1.5 text-[13px] font-semibold", s.leg === l ? "bg-ink text-white" : "text-muted hover:text-ink")}>
                        {l === "IDA" ? "Ida" : l === "VOLTA" ? "Volta" : "Outro"}
                      </button>
                    ))}
                  </div>
                  {v.segments.length > 1 && (
                    <button type="button" aria-label={`Remover trecho ${n + 1}`} onClick={() => set({ segments: v.segments.filter((_, i) => i !== n) })} className="grid h-9 w-9 place-items-center rounded-full text-muted hover:bg-white hover:text-red-700">
                      <Trash2 className="h-4 w-4" />
                    </button>
                  )}
                </div>
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  <Txt label="De" className="sm:col-span-2" list={`${id}-airports`} placeholder="São Paulo (GRU)" value={s.from} onChange={(from) => setSeg(n, { from })} />
                  <Txt label="Para" className="sm:col-span-2" list={`${id}-airports`} placeholder="Orlando (MCO)" value={s.to} onChange={(to) => setSeg(n, { to })} />
                  <DateField wrap="col-span-2" name={`date-${n}`} label="Partida" value={s.date} onChange={(date) => setSeg(n, { date })} min={minDate} />
                  <Txt label="Sai às" type="time" value={s.departs} onChange={(departs) => setSeg(n, { departs })} />
                  <Txt label="Chega às" type="time" value={s.arrives} onChange={(arrives) => setSeg(n, { arrives })} />
                  <DateField wrap="col-span-2" name={`arrival-${n}`} label="Chegada (se for outro dia)" value={s.arrivalDate} onChange={(arrivalDate) => setSeg(n, { arrivalDate })} min={s.date || minDate} placeholder={arrivesNextDay(s) ? "Dia seguinte" : "Mesmo dia"} />
                  <Txt label="Companhia" placeholder="LATAM" value={s.airline} onChange={(airline) => setSeg(n, { airline })} />
                  <Txt label="Nº do voo" placeholder="LA8180" value={s.flight} onChange={(flight) => setSeg(n, { flight })} />
                  <Txt label="Paradas" className="col-span-2 sm:col-span-4" placeholder="Direto, ou 1 parada em Miami (2h10)" value={s.stops} onChange={(stops) => setSeg(n, { stops })} />
                </div>
              </fieldset>
            ))}
            {v.segments.length < 8 && (
              <button type="button" onClick={() => set({ segments: [...v.segments, segment("TRECHO", v.segments.at(-1)?.date ?? v.startDate, v.segments.at(-1)?.to ?? "")] })} className={buttonClass("outline", "sm")}>
                <Plus className="h-4 w-4" /> Mais um trecho
              </button>
            )}
          </div>
          <Group title="Passagem">
            <label className="block">
              <span className={lab}>Classe</span>
              <Select value={v.cabin} onChange={(e) => set({ cabin: e.target.value })}>
                {CABINS.map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </Select>
            </label>
            <Txt label="Bagagem" placeholder="1 mala de 23 kg + mala de mão" value={v.baggage} onChange={(baggage) => set({ baggage })} />
            {people}
          </Group>
        </>
      )}

      {v.category === "LODGING" && (
        <Group title="Hotel">
          <Txt label="Nome do hotel" className="sm:col-span-2" value={v.title} onChange={(title) => set({ title })} />
          <Txt label="Bairro ou cidade" value={v.location} onChange={(location) => set({ location })} />
          <label className="block">
            <span className={lab}>Estrelas</span>
            <Select value={v.stars} onChange={(e) => set({ stars: Number(e.target.value) })}>
              <option value={0}>Não informar</option>
              {[1, 2, 3, 4, 5].map((n) => (
                <option key={n} value={n}>
                  {n} {n > 1 ? "estrelas" : "estrela"}
                </option>
              ))}
            </Select>
          </label>
          {range("Check-in", "Check-out", "noite")}
          <Txt label="Quarto" placeholder="Duplo com vista" value={v.room} onChange={(room) => set({ room })} />
          <Txt label="Refeições" placeholder="Café da manhã incluso" value={v.board} onChange={(board) => set({ board })} />
          {people}
        </Group>
      )}

      {v.category === "TICKETS" && (
        <Group title="Experiência">
          <Txt label="Nome" className="sm:col-span-2" placeholder="Ingresso, passeio, show, jantar…" value={v.title} onChange={(title) => set({ title })} />
          <Txt label="Cidade" value={v.location} onChange={(location) => set({ location })} />
          <DateField name="startDate" label="Data" value={v.startDate} onChange={(startDate) => set({ startDate })} min={minDate} />
          <Txt label="Horário (opcional)" type="time" value={v.startTime} onChange={(startTime) => set({ startTime })} />
          <span className="hidden sm:block" />
          {people}
        </Group>
      )}

      {v.category === "INSURANCE" && (
        <Group title="Seguro">
          <Txt label="Plano" className="sm:col-span-2" placeholder="Ex.: Internacional 60" value={v.title} onChange={(title) => set({ title })} />
          {range("Começa em", "Termina em", "dia")}
          <Txt label="Despesas médicas" placeholder="US$ 60.000" value={v.medical} onChange={(medical) => set({ medical })} />
          <Txt label="Bagagem" placeholder="US$ 1.200" value={v.luggage} onChange={(luggage) => set({ luggage })} />
          {people}
        </Group>
      )}

      {v.category === "CAR_RENTAL" && (
        <Group title="Carro">
          <Txt label="Categoria" placeholder="SUV médio automático" value={v.title} onChange={(title) => set({ title })} />
          <Txt label="Modelo (ou similar)" placeholder="Toyota RAV4 ou similar" value={v.carModel} onChange={(carModel) => set({ carModel })} />
          {range("Retirada", "Devolução", "dia")}
          <Txt label="Retira às" type="time" value={v.startTime} onChange={(startTime) => set({ startTime })} />
          <Txt label="Devolve às" type="time" value={v.endTime} onChange={(endTime) => set({ endTime })} />
          <Txt label="Onde retira" placeholder="Aeroporto de Orlando (MCO)" value={v.pickup} onChange={(pickup) => set({ pickup })} />
          <Txt label="Onde devolve" placeholder="Igual à retirada" value={v.dropoff} onChange={(dropoff) => set({ dropoff })} />
          <Txt label="Proteções inclusas" className="sm:col-span-2" placeholder="Seguro do carro, terceiros, km livre" value={v.coverage} onChange={(coverage) => set({ coverage })} />
        </Group>
      )}

      {flight && !waiting && (
        <Group
          title="Preço da companhia"
          hint={`O cliente paga o preço do site da companhia menos ${FLIGHT_DISCOUNT_TIERS.map((t) => `${pctLabel(t.pct)} ${t.upTo ? `até R$ ${t.upTo.toLocaleString("pt-BR")}` : "acima disso"}`).join(", ")}. Deixe vazio para usar a sua margem.`}
        >
          <Txt
            label="Preço no site da companhia (com taxas, todos os passageiros)"
            className="sm:col-span-2"
            inputMode="decimal"
            placeholder="0,00"
            value={v.price.public}
            onChange={(pub) => setPrice({ public: pub, ...(pub.trim() ? { currency: "BRL" as const } : {}) })}
          />
        </Group>
      )}

      {!waiting && <Group
        title={flight && v.price.public.trim() ? "Quanto você paga" : "Quanto custa"}
        hint={flight && v.price.public.trim() ? "O seu custo na consolidadora, em milhas ou onde for comprar. Ele volta no seu repasse; a sua comissão é o que sobra até o preço do cliente." : "Digite o que o fornecedor cobra. A loja soma as margens e mostra o preço de venda."}
      >
        <div className="flex gap-1 rounded-full bg-surface p-1 sm:col-span-2" role="group" aria-label="Forma do preço">
          {(["PERSON", "TOTAL"] as const).map((m) => (
            <button key={m} type="button" aria-pressed={v.price.mode === m} onClick={() => setPrice({ mode: m })} className={cn("flex-1 rounded-full px-4 py-2 text-[14px] font-semibold", v.price.mode === m ? "bg-ink text-white" : "text-muted hover:text-ink")}>
              {m === "PERSON" ? "Por pessoa" : "Valor total"}
            </button>
          ))}
        </div>
        <label className={cn("block", flight && v.price.public.trim() && "hidden")}>
          <span className={lab}>Moeda</span>
          <Select value={v.price.currency} onChange={(e) => setPrice({ currency: e.target.value as "BRL" | "USD" | "EUR" })}>
            <option value="BRL">Real (R$)</option>
            <option value="USD">Dólar (US$)</option>
            <option value="EUR">Euro (€)</option>
          </Select>
        </label>
        {v.price.mode === "TOTAL" ? (
          <Txt label="Custo total" inputMode="decimal" placeholder="0,00" value={v.price.total} onChange={(total) => setPrice({ total })} />
        ) : (
          <>
            {v.adults > 0 && <Txt label={`Custo por adulto (${v.adults})`} inputMode="decimal" placeholder="0,00" value={v.price.adult} onChange={(adult) => setPrice({ adult })} />}
            {v.children > 0 && <Txt label={`Custo por criança (${v.children})`} inputMode="decimal" placeholder="0,00" value={v.price.child} onChange={(child) => setPrice({ child })} />}
            <Txt label="Taxas, no total (opcional)" inputMode="decimal" placeholder="0,00" value={v.price.fees} onChange={(fees) => setPrice({ fees })} />
          </>
        )}
        <div aria-live="polite" className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1 rounded-2xl bg-ink px-5 py-4 text-white sm:col-span-2">
          <span className="text-[14px] text-white/65">Preço para o cliente</span>
          <span className="tabular">
            <strong className="text-[22px] font-semibold tracking-[-0.03em]">{sale ? brl(sale.pix) : "R$ 0,00"}</strong>
            <span className="ml-2 text-[13px] text-white/65">no Pix{sale ? `, ou ${brl(sale.installment)} em 10x` : ""}</span>
          </span>
          {sale?.rule && (
            <span className="w-full text-[13px] text-white/65">
              Companhia {brl(sale.rule.public)} − {pctLabel(sale.rule.pct)}
              {sale.limit === "LOW" ? "" : ` = ${brl(sale.rule.target)}`}
            </span>
          )}
          {sale?.needsCost && <span className="w-full text-[13px] text-white/65">Informe quanto você paga para ver a sua comissão.</span>}
          {sale?.commission && <span className="w-full text-[13px] text-white/65">Sua comissão: {brl(sale.commission)}</span>}
          {sale?.limit === "LOW" && (
            <span role="alert" className="w-full rounded-xl bg-amber-300/15 px-3 py-2 text-[13px] text-amber-100">
              Com esse custo não dá para cobrar {brl(sale.rule!.target)}: a sua comissão fica em zero e o cliente paga {brl(sale.pix)}.
            </span>
          )}
          {sale?.limit === "HIGH" && <span className="w-full text-[13px] text-white/65">A comissão chegou ao máximo da plataforma: o cliente paga menos que a regra.</span>}
        </div>
      </Group>}

      {!waiting && <details className="group rounded-[1.5rem] ring-1 ring-line" open={extras || undefined}>
        <summary className="flex cursor-pointer list-none items-center justify-between gap-4 px-5 py-4 [&::-webkit-details-marker]:hidden">
          <span>
            <span className="block text-[15px] font-semibold">Mais detalhes (opcional)</span>
            <span className="block text-[13px] text-muted">Prazo do preço, descrição, cancelamento, foto e anotação interna</span>
          </span>
          <ChevronDown className="h-5 w-5 shrink-0 text-muted transition group-open:rotate-180" />
        </summary>
        <div className="space-y-7 px-5 pb-6 pt-2">
      <Group title="Prazo do preço" hint="Tarifa aérea muda rápido. Passado o prazo, o cliente não consegue pagar e o item pede atualização.">
        <DateField name="priceUntilDate" label="Preço garantido até" value={v.priceUntilDate} onChange={(priceUntilDate) => set({ priceUntilDate })} placeholder="Sem prazo" />
        <Txt label="Horário (Brasília)" type="time" value={v.priceUntilTime} onChange={(priceUntilTime) => set({ priceUntilTime })} />
      </Group>

      <Group title="Detalhes">
        <label className="block sm:col-span-2">
          <span className={lab}>Descrição para o cliente (opcional)</span>
          <Textarea rows={3} maxLength={1500} value={v.description} onChange={(e) => set({ description: e.target.value })} />
        </label>
        <Txt label="Cancelamento e remarcação" className="sm:col-span-2" placeholder="Ex.: não reembolsável, remarcação com multa" value={v.cancellation} onChange={(cancellation) => set({ cancellation })} />
        <div className="flex flex-wrap items-center gap-3 sm:col-span-2">
          <PhotoButton upload={upload} onDone={(imageUrl) => set({ imageUrl })} label={v.imageUrl ? "Trocar foto" : "Enviar foto"} />
          {v.imageUrl && (
            <>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={v.imageUrl} alt="Foto do item" className="h-14 w-20 rounded-xl object-cover" />
              <button type="button" onClick={() => set({ imageUrl: "" })} className="text-[13px] font-semibold text-muted underline underline-offset-4 hover:text-ink">
                Tirar foto
              </button>
            </>
          )}
        </div>
        <label className="block sm:col-span-2">
          <span className={lab}>Anotação interna: onde achou o preço e como emitir (o cliente não vê)</span>
          <Textarea rows={2} maxLength={600} value={v.internalNote} onChange={(e) => set({ internalNote: e.target.value })} placeholder={`Ex.: ${QUOTE_CATEGORY_LABEL[v.category]} cotado na consolidadora X, tarifa Y`} />
        </label>
      </Group>
        </div>
      </details>}
    </form>
  );
}
