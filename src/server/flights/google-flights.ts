/**
 * Voos do Google Flights (via SerpApi): horários, companhias, logos e o preço de quem vende, com taxas,
 * para o voo inteiro (todos os passageiros). Só consulta: a emissão continua com a agência.
 *
 * Fluxo do Google: ida (com o preço da viagem toda) → volta → opções de compra (companhia, agências).
 * Sem SERPAPI_API_KEY e com SUPPLIERS_MODE=mock, devolve voos de exemplo (desenvolvimento e testes).
 */
import { AIRPORTS } from "@/lib/airports";
import { airlineCodes } from "@/lib/flight-price";

export type FlightQuery = {
  from: string; // IATA
  to: string; // IATA
  outbound: string; // AAAA-MM-DD
  inbound: string | null;
  adults: number;
  children: number;
  cabin: string;
};

export type FlightStop = { code: string; place: string; minutes: number; overnight: boolean };
export type FlightLeg = {
  airlines: string[];
  codes: string[];
  flights: string[];
  from: string; // "São Paulo (GRU)"
  to: string;
  departs: string; // "AAAA-MM-DD HH:MM"
  arrives: string;
  minutes: number;
  stops: FlightStop[];
};
export type FlightOption = {
  leg: FlightLeg;
  /** Preço da viagem toda (ida e volta, todos os passageiros) a partir desta opção. */
  price: string | null;
  /** Próximo passo: escolher a volta (DEPARTURE) ou ver quem vende (BOOKING). */
  next: { kind: "DEPARTURE" | "BOOKING"; token: string };
};
export type BookingOffer = { seller: string; airline: boolean; price: string; title: string | null; baggage: string[]; notes: string[] };

export class FlightSearchError extends Error {}

const KEY = () => process.env.SERPAPI_API_KEY?.trim() || "";
export const flightSearchMode = (): "LIVE" | "MOCK" | null => (KEY() ? "LIVE" : process.env.SUPPLIERS_MODE === "mock" ? "MOCK" : null);

const CLASS: Record<string, string> = { Econômica: "1", "Premium Economy": "2", Executiva: "3", "Primeira classe": "4" };

/** "GRU" → "São Paulo (GRU)" quando o aeroporto está na lista da casa; senão, o nome do Google com a sigla. */
export function placeOf(code: string, name?: string | null): string {
  const hit = AIRPORTS.find((a) => a.endsWith(`(${code})`));
  if (hit) return hit;
  const n = String(name ?? "").replace(/\s*(International\s+)?Airport\s*$/i, "").replace(/^Aeroporto( Internacional)?( de)?\s+/i, "").trim();
  return n ? `${n} (${code})` : code;
}

// ───────── SerpApi ─────────

type SerpAirport = { name?: string; id: string; time: string };
type SerpFlight = { departure_airport: SerpAirport; arrival_airport: SerpAirport; airline?: string; flight_number?: string; travel_class?: string };
type SerpLayover = { duration?: number; name?: string; id: string; overnight?: boolean };
type SerpGroup = { flights: SerpFlight[]; layovers?: SerpLayover[]; total_duration?: number; price?: number; departure_token?: string; booking_token?: string };
type SerpSide = { book_with?: string; airline?: boolean; price?: number; option_title?: string; baggage_prices?: string[]; extensions?: string[] };
type SerpBooking = { together?: SerpSide; departing?: SerpSide; returning?: SerpSide };

async function serp(params: Record<string, string>): Promise<Record<string, unknown>> {
  const qs = new URLSearchParams({ engine: "google_flights", hl: "pt-br", gl: "br", currency: "BRL", deep_search: "true", ...params, api_key: KEY() });
  let res: Response;
  try {
    res = await fetch(`https://serpapi.com/search.json?${qs}`, { cache: "no-store", signal: AbortSignal.timeout(45_000) });
  } catch {
    throw new FlightSearchError("O Google Flights demorou para responder. Tente de novo.");
  }
  const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  const err = typeof body.error === "string" ? body.error : null;
  if (err && /hasn't returned any results|no results/i.test(err)) return {};
  if (!res.ok || err) {
    console.error("[voos] SerpApi:", res.status, err ?? "");
    throw new FlightSearchError(res.status === 401 ? "Chave da busca de voos inválida (SERPAPI_API_KEY)" : res.status === 429 ? "Acabaram as buscas de voo do mês no plano da SerpApi" : "Não conseguimos buscar no Google Flights agora. Tente de novo.");
  }
  return body;
}

const baseParams = (q: FlightQuery) => ({
  departure_id: q.from,
  arrival_id: q.to,
  outbound_date: q.outbound,
  ...(q.inbound ? { return_date: q.inbound, type: "1" } : { type: "2" }),
  adults: String(q.adults),
  ...(q.children ? { children: String(q.children) } : {}),
  travel_class: CLASS[q.cabin] ?? "1",
});

function legOf(g: SerpGroup): FlightLeg {
  const f = g.flights;
  const flights = f.map((x) => String(x.flight_number ?? "").trim()).filter(Boolean);
  return {
    airlines: [...new Set(f.map((x) => String(x.airline ?? "").trim()).filter(Boolean))],
    codes: airlineCodes(flights.join(" · ")),
    flights,
    from: placeOf(f[0].departure_airport.id, f[0].departure_airport.name),
    to: placeOf(f.at(-1)!.arrival_airport.id, f.at(-1)!.arrival_airport.name),
    departs: f[0].departure_airport.time,
    arrives: f.at(-1)!.arrival_airport.time,
    minutes: g.total_duration ?? 0,
    stops: (g.layovers ?? []).map((l) => ({ code: l.id, place: placeOf(l.id, l.name), minutes: l.duration ?? 0, overnight: !!l.overnight })),
  };
}

function optionsOf(body: Record<string, unknown>, kind: FlightOption["next"]["kind"]): FlightOption[] {
  const groups = [...((body.best_flights as SerpGroup[]) ?? []), ...((body.other_flights as SerpGroup[]) ?? [])];
  const key = kind === "DEPARTURE" ? "departure_token" : "booking_token";
  return groups
    .filter((g) => g.flights?.length && g[key])
    .slice(0, 30)
    .map((g) => ({ leg: legOf(g), price: typeof g.price === "number" ? g.price.toFixed(2) : null, next: { kind, token: g[key]! } }));
}

function offersOf(body: Record<string, unknown>): BookingOffer[] {
  const side = (s: SerpSide | undefined) => s && typeof s.price === "number" ? s : null;
  const out: BookingOffer[] = [];
  for (const b of (body.booking_options as SerpBooking[]) ?? []) {
    const t = side(b.together);
    if (t) out.push({ seller: t.book_with ?? "Google Flights", airline: !!t.airline, price: t.price!.toFixed(2), title: t.option_title ?? null, baggage: t.baggage_prices ?? [], notes: t.extensions ?? [] });
    const [dep, ret] = [side(b.departing), side(b.returning)];
    if (!t && dep && ret)
      out.push({
        seller: [dep.book_with, ret.book_with].filter(Boolean).join(" + ") || "Bilhetes separados",
        airline: !!dep.airline && !!ret.airline,
        price: (dep.price! + ret.price!).toFixed(2),
        title: "Ida e volta em bilhetes separados",
        baggage: dep.baggage_prices ?? [],
        notes: [...(dep.extensions ?? [])],
      });
  }
  // a companhia primeiro, depois do mais barato ao mais caro
  return out.sort((a, b) => Number(b.airline) - Number(a.airline) || Number(a.price) - Number(b.price));
}

// ───────── Consultas ─────────

/** Opções de ida (com o preço da viagem toda). Sem volta, já levam às opções de compra. */
export async function searchOutbound(q: FlightQuery): Promise<FlightOption[]> {
  if (flightSearchMode() === "MOCK") return mock.outbound(q);
  return optionsOf(await serp(baseParams(q)), q.inbound ? "DEPARTURE" : "BOOKING");
}

/** Opções de volta para a ida escolhida. */
export async function searchReturn(q: FlightQuery, departureToken: string): Promise<FlightOption[]> {
  if (flightSearchMode() === "MOCK") return mock.inbound(q, departureToken);
  return optionsOf(await serp({ ...baseParams(q), departure_token: departureToken }), "BOOKING");
}

/** Quem vende a viagem escolhida e por quanto (a companhia primeiro). */
export async function bookingOffers(q: FlightQuery, bookingToken: string): Promise<BookingOffer[]> {
  if (flightSearchMode() === "MOCK") return mock.offers(q, bookingToken);
  return offersOf(await serp({ ...baseParams(q), booking_token: bookingToken }));
}

// ───────── Exemplo (sem chave) ─────────

const mock = (() => {
  const CARRIERS = [
    { name: "LATAM", code: "LA", hub: null as string | null },
    { name: "Azul", code: "AD", hub: "VCP" },
    { name: "GOL", code: "G3", hub: "BSB" },
    { name: "American", code: "AA", hub: "MIA" },
  ];
  const hash = (s: string) => [...s].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7);
  const at = (date: string, mins: number) => {
    const t = new Date(`${date}T00:00:00Z`).getTime() + mins * 60_000;
    return new Date(t).toISOString().slice(0, 16).replace("T", " ");
  };
  const leg = (from: string, to: string, date: string, i: number, back: boolean): FlightLeg => {
    const c = CARRIERS[i];
    const dep = (back ? 9 * 60 : 21 * 60 + 40) + i * 35;
    const minutes = 520 + i * 95 + (c.hub ? 130 : 0);
    const n = 8000 + (hash(from + to + i) % 900) + (back ? 1 : 0);
    const flights = c.hub ? [`${c.code} ${n}`, `${c.code} ${n + 100}`] : [`${c.code} ${n}`];
    return {
      airlines: [c.name],
      codes: [c.code],
      flights,
      from: placeOf(from),
      to: placeOf(to),
      departs: at(date, dep),
      arrives: at(date, dep + minutes),
      minutes,
      stops: c.hub ? [{ code: c.hub, place: placeOf(c.hub), minutes: 130, overnight: false }] : [],
    };
  };
  const price = (q: FlightQuery, i: number) => {
    const per = 2600 + (hash(q.from + q.to) % 1800) + i * 210 + (q.inbound ? 1900 : 0);
    return (per * q.adults + per * 0.8 * q.children).toFixed(2);
  };
  return {
    outbound: (q: FlightQuery): FlightOption[] =>
      CARRIERS.map((_, i) => ({ leg: leg(q.from, q.to, q.outbound, i, false), price: price(q, i), next: { kind: q.inbound ? "DEPARTURE" : "BOOKING", token: `mock-${i}` } })),
    inbound: (q: FlightQuery, token: string): FlightOption[] => {
      const i = Number(token.split("-")[1]) || 0;
      return [{ leg: leg(q.to, q.from, q.inbound!, i, true), price: price(q, i), next: { kind: "BOOKING", token: `mock-${i}-back` } }];
    },
    offers: (q: FlightQuery, token: string): BookingOffer[] => {
      const i = Number(token.split("-")[1]) || 0;
      const p = Number(price(q, i));
      return [
        { seller: CARRIERS[i].name, airline: true, price: p.toFixed(2), title: "Light", baggage: ["1 bagagem de mão grátis", "1ª bagagem despachada: R$ 280"], notes: [] },
        { seller: "Agência de exemplo", airline: false, price: (p * 0.97).toFixed(2), title: null, baggage: [], notes: [] },
      ];
    },
  };
})();

/** Conferências para o formulário antes de gastar uma busca. */
export function checkQuery(q: FlightQuery, today: string): string | null {
  if (!/^[A-Z]{3}$/.test(q.from) || !/^[A-Z]{3}$/.test(q.to)) return "Escolha os aeroportos da lista (ex.: São Paulo (GRU))";
  if (q.from === q.to) return "Origem e destino iguais";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(q.outbound) || q.outbound <= today) return "Informe a data da ida, a partir de amanhã";
  if (q.inbound && q.inbound < q.outbound) return "A volta está antes da ida";
  if (q.adults < 1) return "Informe pelo menos 1 adulto";
  if (q.adults + q.children > 9) return "O Google Flights busca até 9 passageiros";
  return null;
}
