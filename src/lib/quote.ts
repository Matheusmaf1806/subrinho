/**
 * Orçamentos: formato dos itens digitados pela agência, leitura de valores e o "dia a dia" da viagem.
 * Usado no navegador (editor) e no servidor (validação), sem acesso a banco.
 */
import { z } from "zod";
import type { Category, Currency, PaxConfig, PriceLine } from "@/server/db/schema";
import { addDays } from "@/lib/tz";
import { formatClock } from "@/lib/clock";

/** Categorias do módulo de orçamento, na ordem em que o cliente vê. */
export const QUOTE_CATEGORIES = ["FLIGHT", "LODGING", "TICKETS", "INSURANCE", "CAR_RENTAL"] as const;
export type QuoteCategory = (typeof QUOTE_CATEGORIES)[number];

const TRIP_ORDER: string[] = ["FLIGHT", "LODGING", "HOUSES", "TICKETS", "CAR_RENTAL", "INSURANCE"];
/** Voo, hospedagem, experiências, carro, seguro, o resto; dentro de cada um, por data. */
export const sortForTrip = <T extends { category: string; serviceDate: string | null }>(items: T[]): T[] => {
  const rank = (c: string) => (TRIP_ORDER.indexOf(c) + 1 || 99);
  return [...items].sort((a, b) => rank(a.category) - rank(b.category) || (a.serviceDate ?? "").localeCompare(b.serviceDate ?? ""));
};

export const QUOTE_CATEGORY_LABEL: Record<string, string> = {
  FLIGHT: "Voo",
  LODGING: "Hospedagem",
  HOUSES: "Hospedagem",
  TICKETS: "Experiências",
  INSURANCE: "Seguro viagem",
  CAR_RENTAL: "Aluguel de carro",
};

export type QuoteSelection = "INCLUDED" | "OPTIONAL" | "ALTERNATIVE";

/** Casas e hotéis disputam a mesma escolha ("onde ficar"). */
export const choiceGroup = (c: Category): string => (c === "HOUSES" ? "LODGING" : c);

// ───────── Valores ─────────

/** "1.234,56", "1234,5", "1234.56" e "1.500" → "1234.56"… null = não é um valor. */
export function parseMoney(raw: string | number | null | undefined): string | null {
  let s = String(raw ?? "").replace(/[R$€US\s]/gi, "");
  if (!s) return null;
  if (s.includes(",")) s = s.replace(/\./g, "").replace(",", ".");
  else if ((s.match(/\./g) ?? []).length > 1 || /\.\d{3}$/.test(s)) s = s.replace(/\./g, "");
  if (!/^\d{1,8}(\.\d{1,2})?$/.test(s)) return null;
  return Number(s).toFixed(2);
}

export type ManualPrice = { mode: "PERSON" | "TOTAL"; currency: Currency; adult: string; child: string; fees: string; total: string; public?: string };

/** Linhas de custo a partir do preço digitado (por pessoa + taxas, ou total). Lança mensagem pronta para a tela. */
export function manualLines(price: ManualPrice, pax: PaxConfig, category: Category): PriceLine[] {
  const money = (label: string, v: string, required: boolean) => {
    const n = parseMoney(v);
    if (n === null && (required || v.trim())) throw new Error(`${label}: informe um valor (ex.: 1.234,56)`);
    return n ?? "0.00";
  };
  const lines: PriceLine[] = [];
  if (price.mode === "TOTAL") {
    lines.push({ type: "UNIT", label: TOTAL_LABEL[category] ?? "Valor total", unitCost: money("Valor total", price.total, true), quantity: 1 });
  } else {
    if (pax.adults > 0) lines.push({ type: "ADULT", label: "Adulto", unitCost: money("Valor por adulto", price.adult, true), quantity: pax.adults });
    if (pax.children > 0) lines.push({ type: "CHILD", label: "Criança", unitCost: money("Valor por criança", price.child, true), quantity: pax.children });
    const fees = money("Taxas", price.fees, false);
    if (Number(fees) > 0) lines.push({ type: "UNIT", label: "Taxas", unitCost: fees, quantity: 1 });
  }
  if (lines.reduce((s, l) => s + Number(l.unitCost) * l.quantity, 0) <= 0) throw new Error("Informe o valor do item");
  return lines.filter((l) => Number(l.unitCost) > 0);
}

const TOTAL_LABEL: Partial<Record<Category, string>> = {
  FLIGHT: "Passagens",
  LODGING: "Estadia completa",
  TICKETS: "Experiência",
  INSURANCE: "Seguro para o grupo",
  CAR_RENTAL: "Locação completa",
};

// ───────── Item digitado ─────────

const text = (max: number) => z.string().trim().max(max, `Texto muito longo (até ${max} caracteres)`).default("");
const day = z.union([z.literal(""), z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Data inválida")]).default("");
const time = z.union([z.literal(""), z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Horário inválido")]).default("");

export const flightSegmentSchema = z.object({
  leg: z.enum(["IDA", "VOLTA", "TRECHO"]).default("IDA"),
  airline: text(60),
  flight: text(40),
  from: text(60),
  to: text(60),
  date: day,
  departs: time,
  arrivalDate: day,
  arrives: time,
  stops: text(80),
});
export type FlightSegment = z.infer<typeof flightSegmentSchema>;

export const manualItemSchema = z.object({
  id: z.uuid().nullish(),
  category: z.enum(QUOTE_CATEGORIES),
  title: text(140),
  location: text(120),
  imageUrl: text(400),
  description: text(1500),
  startDate: day,
  endDate: day,
  startTime: time,
  endTime: time,
  adults: z.coerce.number().int().min(0).max(30),
  children: z.coerce.number().int().min(0).max(20),
  segments: z.array(flightSegmentSchema).max(8).default([]),
  cabin: text(40),
  baggage: text(160),
  room: text(120),
  board: text(80),
  stars: z.coerce.number().int().min(0).max(5).default(0),
  medical: text(80),
  luggage: text(80),
  carModel: text(120),
  pickup: text(160),
  dropoff: text(160),
  coverage: text(300),
  cancellation: text(240),
  internalNote: text(600),
  /** Até quando o preço vale (tarifa aérea): data + hora, no horário de Brasília. */
  priceUntilDate: day,
  priceUntilTime: time,
  price: z.object({
    mode: z.enum(["PERSON", "TOTAL"]),
    currency: z.enum(["BRL", "USD", "EUR"]),
    adult: text(20),
    child: text(20),
    fees: text(20),
    total: text(20),
    /** Voo: preço no site da companhia, com taxas, para todos os passageiros. Vazio = preço pela margem. */
    public: text(20),
  }),
});
export type ManualItemInput = z.infer<typeof manualItemSchema>;

/** Dados do item que o cliente pode ver (gravados em `details`). */
export type QuoteItemDetails = {
  manual?: boolean;
  description?: string;
  segments?: FlightSegment[];
  cabin?: string;
  baggage?: string;
  hotelName?: string;
  room?: string;
  rooms?: string[];
  board?: string;
  stars?: number;
  startTime?: string;
  endTime?: string;
  checkinTime?: string;
  checkoutTime?: string;
  medical?: string;
  luggage?: string;
  carModel?: string;
  pickup?: string;
  dropoff?: string;
  coverage?: string;
  cancellation?: string;
  priceInput?: ManualPrice;
  /** Voo cotado pelo preço da companhia: preço do site, desconto da faixa e preço alvo no Pix. */
  priceRule?: { public: string; pct: number; target: string };
  internalNote?: string;
};

export type ManualItemDraft = {
  title: string;
  subtitle: string | null;
  location: string | null;
  imageUrl: string | null;
  serviceDate: string;
  serviceEndDate: string | null;
  pax: PaxConfig;
  lines: PriceLine[];
  costCurrency: Currency;
  details: QuoteItemDetails;
  internalNote: string | null;
};

const LEG_LABEL = { IDA: "Ida", VOLTA: "Volta", TRECHO: "Trecho" } as const;
export const legLabel = (l: FlightSegment["leg"]) => LEG_LABEL[l];

/** "São Paulo (GRU)" → "GRU"; "gru" → "GRU"; sem sigla → o próprio texto. */
export function airportCode(v: string): string {
  const m = v.match(/\(([A-Za-z]{3})\)/) ?? v.trim().match(/^([A-Za-z]{3})$/);
  return m ? m[1].toUpperCase() : v.trim();
}
/** Cidade sem a sigla ("São Paulo (GRU)" → "São Paulo"); vazio quando só veio a sigla. */
export function airportCity(v: string): string {
  const t = v.replace(/\s*\([A-Za-z]{3}\)\s*/g, " ").trim();
  return /^[A-Za-z]{3}$/.test(t) ? "" : t;
}

/** Monta e confere o item digitado. Lança Error com a mensagem para a agência. */
/** Chega num horário menor que o da saída e ninguém informou o dia: é voo noturno, chega no dia seguinte. */
export const arrivesNextDay = (s: Pick<FlightSegment, "date" | "departs" | "arrives" | "arrivalDate">) => !!s.date && !s.arrivalDate && !!s.departs && !!s.arrives && s.arrives < s.departs;

export function buildManualItem(i: ManualItemInput, today: string, childrenAges: number[] = []): ManualItemDraft {
  const need = (ok: unknown, msg: string) => {
    if (!ok) throw new Error(msg);
  };
  need(i.adults + i.children > 0, "Informe quantas pessoas");
  const pax: PaxConfig = { adults: i.adults, children: i.children };
  if (i.children) pax.childrenAges = childrenAges.slice(0, i.children);
  const details: QuoteItemDetails = { manual: true, priceInput: i.price };
  const put = <K extends keyof QuoteItemDetails>(k: K, v: QuoteItemDetails[K]) => {
    if (v !== "" && v !== undefined && v !== 0) details[k] = v;
  };
  put("description", i.description);
  put("cancellation", i.cancellation);
  let title = i.title;
  let subtitle: string | null = null;
  let start = i.startDate;
  let end: string | null = i.endDate || null;
  let location = i.location || null;

  switch (i.category) {
    case "FLIGHT": {
      need(i.segments.length, "Inclua pelo menos um trecho do voo");
      i.segments.forEach((s, n) => {
        const w = `Trecho ${n + 1}`;
        need(s.from && s.to, `${w}: informe origem e destino`);
        need(s.date, `${w}: informe a data`);
        need(!s.arrivalDate || s.arrivalDate >= s.date, `${w}: a chegada está antes da partida`);
        need(n === 0 || s.date >= i.segments[n - 1].date, `${w}: a data está antes do trecho anterior`);
      });
      const first = i.segments[0];
      const out = i.segments.filter((s) => s.leg === "IDA");
      const dest = (out.length ? out : i.segments).at(-1)!.to;
      const back = i.segments.some((s) => s.leg === "VOLTA");
      start = first.date;
      const last = i.segments.at(-1)!.date;
      end = last > start ? last : null;
      title ||= `${airportCity(first.from) || airportCode(first.from)} → ${airportCity(dest) || airportCode(dest)}`;
      subtitle = [[...new Set(i.segments.map((s) => s.airline).filter(Boolean))].join(" + "), back ? "ida e volta" : i.segments.length > 1 ? `${i.segments.length} trechos` : "somente ida", i.cabin].filter(Boolean).join(" · ");
      location ||= airportCity(dest) || airportCode(dest);
      details.segments = i.segments.map((s) => (arrivesNextDay(s) ? { ...s, arrivalDate: addDays(s.date, 1) } : s));
      put("cabin", i.cabin);
      put("baggage", i.baggage);
      break;
    }
    case "LODGING":
      need(title, "Informe o nome do hotel");
      need(start && end, "Informe o check-in e o check-out");
      need(end! > start, "O check-out precisa ser depois do check-in");
      subtitle = [i.room, i.board].filter(Boolean).join(" · ") || null;
      put("hotelName", title);
      put("room", i.room);
      if (i.room) details.rooms = [i.room];
      put("board", i.board);
      put("stars", i.stars);
      put("checkinTime", i.startTime);
      put("checkoutTime", i.endTime);
      break;
    case "TICKETS":
      need(title, "Informe o nome da experiência");
      need(start, "Informe a data da experiência");
      need(!end || end >= start, "A data final está antes da inicial");
      put("startTime", i.startTime);
      subtitle = i.startTime ? `Às ${formatClock(i.startTime)}` : null;
      break;
    case "INSURANCE":
      need(title, "Informe o nome do plano");
      need(start && end, "Informe o início e o fim da cobertura");
      need(end! >= start, "O fim da cobertura está antes do início");
      put("medical", i.medical);
      put("luggage", i.luggage);
      put("coverage", i.coverage);
      subtitle = [i.medical && `Despesas médicas ${i.medical}`, i.luggage && `Bagagem ${i.luggage}`].filter(Boolean).join(" · ") || null;
      break;
    case "CAR_RENTAL":
      need(title || i.carModel, "Informe o carro ou a categoria");
      need(i.pickup, "Informe onde retira o carro");
      need(start && end, "Informe a retirada e a devolução");
      need(end! >= start, "A devolução está antes da retirada");
      title ||= i.carModel;
      put("carModel", i.carModel);
      put("pickup", i.pickup);
      put("dropoff", i.dropoff || i.pickup);
      put("coverage", i.coverage);
      put("startTime", i.startTime);
      put("endTime", i.endTime);
      subtitle = i.carModel && i.carModel !== title ? i.carModel : null;
      location ||= i.pickup;
      break;
  }
  need(start > today, "A data precisa ser a partir de amanhã");
  return {
    title,
    subtitle: subtitle || null,
    location,
    imageUrl: i.imageUrl || null,
    serviceDate: start,
    serviceEndDate: end,
    pax,
    lines: manualLines(i.price, pax, i.category),
    costCurrency: i.price.currency,
    details,
    internalNote: i.internalNote || null,
  };
}

// ───────── Escolhas do cliente ─────────

type Choosable = { id: string; category: Category; selection: QuoteSelection };

/** Alternativa sozinha na categoria não é escolha: vale como incluída. */
export function effectiveSelection<T extends Choosable>(items: T[], it: T): QuoteSelection {
  if (it.selection !== "ALTERNATIVE") return it.selection;
  return items.filter((x) => x.selection === "ALTERNATIVE" && choiceGroup(x.category) === choiceGroup(it.category)).length > 1 ? "ALTERNATIVE" : "INCLUDED";
}

/** Itens que entram na compra: incluídos + opcionais marcados + exatamente 1 de cada grupo de alternativas. */
export function resolveSelection<T extends Choosable>(items: T[], chosen: Iterable<string>): T[] {
  const picked = new Set(chosen);
  const done = new Set<string>();
  const winner = new Map<string, string>();
  for (const it of items) {
    if (effectiveSelection(items, it) !== "ALTERNATIVE") continue;
    const g = choiceGroup(it.category);
    if (!winner.has(g)) winner.set(g, it.id);
    if (picked.has(it.id) && !done.has(g)) {
      winner.set(g, it.id);
      done.add(g);
    }
  }
  return items.filter((it) => {
    const s = effectiveSelection(items, it);
    return s === "INCLUDED" || (s === "OPTIONAL" ? picked.has(it.id) : winner.get(choiceGroup(it.category)) === it.id);
  });
}

/**
 * Dois hotéis nas mesmas noites (ou dois voos no mesmo dia) marcados como "Incluído" somam no total. Quase sempre
 * eram opções para o cliente escolher: devolve os grupos para a tela perguntar.
 */
export function doubledChoices<T extends Choosable & { serviceDate: string | null; serviceEndDate: string | null }>(items: T[]): { group: string; items: T[] }[] {
  return ["FLIGHT", "LODGING"].flatMap((group) => {
    const inc = items.filter((i) => choiceGroup(i.category) === group && i.selection === "INCLUDED" && i.serviceDate);
    const clash = (a: T, b: T) => (group === "FLIGHT" ? a.serviceDate === b.serviceDate : a.serviceDate! < (b.serviceEndDate ?? b.serviceDate!) && b.serviceDate! < (a.serviceEndDate ?? a.serviceDate!));
    const hit = inc.filter((a) => inc.some((b) => b !== a && clash(a, b)));
    return hit.length ? [{ group, items: hit }] : [];
  });
}

/** Como chamar o cliente: "Maria Lima" → "Maria"; "Família Souza" e "Dr. Paulo Reis" ficam com as duas palavras. */
export function callName(name: string): string {
  const [first = "", second] = name.trim().split(/\s+/);
  return second && /^(fam[ií]lia|casal|grupo|sra?|dra?|dona|seu)\.?$/i.test(first) ? `${first} ${second}` : first;
}

/** Recado de abertura pronto, com os dados da viagem. A agência muda o que quiser. */
export function suggestMessage(q: { clientName: string; destination: string; startDate: string; endDate: string; people: number }): string {
  const month = (v: string) => new Date(`${v}T12:00:00Z`).toLocaleDateString("pt-BR", { month: "long", timeZone: "UTC" });
  const d = (v: string) => Number(v.slice(8, 10));
  const when = !q.startDate || !q.endDate ? "" : q.startDate.slice(0, 7) === q.endDate.slice(0, 7) ? `, de ${d(q.startDate)} a ${d(q.endDate)} de ${month(q.endDate)}` : `, de ${d(q.startDate)} de ${month(q.startDate)} a ${d(q.endDate)} de ${month(q.endDate)}`;
  return `${callName(q.clientName)}, montei esta viagem${q.destination ? ` para ${q.destination}` : ""}${when}, pensando em ${q.people > 1 ? "vocês" : "você"}. Veja cada parte com calma. Se quiser trocar algo, é só me chamar no WhatsApp.`;
}

/** Hospedagem que começa antes de o voo chegar (voo noturno): devolve o dia da chegada, para avisar a agência. */
export function landsAfterCheckin(stay: { category: Category; serviceDate: string | null }, segments: FlightSegment[]): string | null {
  const checkin = stay.serviceDate;
  if (choiceGroup(stay.category) !== "LODGING" || !checkin) return null;
  return segments.find((s) => s.leg === "IDA" && s.date <= checkin && !!s.arrivalDate && s.arrivalDate > checkin)?.arrivalDate ?? null;
}

// ───────── Dia a dia ─────────

export type DayEvent = { itemId: string; category: Category; time: string | null; title: string; detail: string | null };
export type TripDay = { date: string; events: DayEvent[] };

type ItineraryItem = { id: string; category: Category; title: string; subtitle: string | null; serviceDate: string | null; serviceEndDate: string | null; details: QuoteItemDetails };

/** Linha do tempo da viagem, montada sozinha a partir das datas e horários dos itens. */
export function buildItinerary(items: ItineraryItem[]): TripDay[] {
  const days = new Map<string, DayEvent[]>();
  const push = (date: string | null | undefined, e: DayEvent) => {
    if (date) days.set(date, [...(days.get(date) ?? []), e]);
  };
  for (const i of items) {
    const base = { itemId: i.id, category: i.category };
    const d = i.details;
    switch (i.category) {
      case "FLIGHT":
        for (const s of d.segments ?? [])
          push(s.date, {
            ...base,
            time: s.departs || null,
            title: `Voo ${airportCode(s.from)} → ${airportCode(s.to)}`,
            detail:
              [
                [s.airline, s.flight].filter(Boolean).join(" "),
                s.arrives && `chega às ${formatClock(s.arrives)}${s.arrivalDate && s.arrivalDate > s.date ? ` de ${s.arrivalDate.slice(8, 10)}/${s.arrivalDate.slice(5, 7)}` : ""}`,
              ]
                .filter(Boolean)
                .join(" · ") || null,
          });
        break;
      case "LODGING":
      case "HOUSES":
        push(i.serviceDate, { ...base, time: clockOf(d.checkinTime), title: `Check-in: ${i.title}`, detail: i.subtitle });
        push(i.serviceEndDate, { ...base, time: clockOf(d.checkoutTime), title: `Check-out: ${i.title}`, detail: null });
        break;
      case "CAR_RENTAL":
        push(i.serviceDate, { ...base, time: d.startTime || null, title: "Retirada do carro", detail: [i.title, d.pickup].filter(Boolean).join(" · ") });
        push(i.serviceEndDate, { ...base, time: d.endTime || null, title: "Devolução do carro", detail: d.dropoff ?? null });
        break;
      case "INSURANCE":
        push(i.serviceDate, { ...base, time: null, title: "Seguro viagem começa a valer", detail: i.title });
        break;
      default:
        push(i.serviceDate, { ...base, time: d.startTime || null, title: i.title, detail: d.startTime ? null : i.subtitle });
    }
  }
  // sem horário informado: seguro abre o dia, check-out sai antes do voo do dia, check-in fica para a tarde
  const rank = (e: DayEvent, firstFlight: string | null) => {
    if (e.time) return e.time;
    if (e.category === "INSURANCE") return "00:00";
    if (e.title.startsWith("Check-in")) return "15:00";
    if (e.title.startsWith("Check-out")) return firstFlight && firstFlight < "11:00" ? "00:01" : "11:00";
    return "12:00";
  };
  return [...days.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, events]) => {
      const firstFlight = events.filter((e) => e.category === "FLIGHT" && e.time).map((e) => e.time!).sort()[0] ?? null;
      return { date, events: events.sort((a, b) => rank(a, firstFlight).localeCompare(rank(b, firstFlight))) };
    });
}

/** Horário no formato HH:MM (fornecedores mandam "16:00:00" ou texto livre, que é ignorado). */
function clockOf(v: string | null | undefined): string | null {
  const m = String(v ?? "").match(/^([01]\d|2[0-3]):([0-5]\d)/);
  return m ? `${m[1]}:${m[2]}` : null;
}
