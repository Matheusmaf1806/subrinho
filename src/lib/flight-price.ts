/**
 * Voo cotado pelo preço da companhia: o cliente paga o preço do site da companhia (com taxas) menos um
 * desconto que diminui conforme o valor do voo inteiro (todos os passageiros, ida e volta).
 * Usado no navegador (formulário) e no servidor (gravação), sem acesso a banco.
 */
import { parseMoney } from "./quote";

/** Até R$ 5.000: 3%. Até R$ 10.000: 2,5%. Acima de R$ 10.000: 2,2%. */
export const FLIGHT_DISCOUNT_TIERS: readonly { upTo: number | null; pct: number }[] = [
  { upTo: 5000, pct: 3 },
  { upTo: 10000, pct: 2.5 },
  { upTo: null, pct: 2.2 },
];

export const flightDiscountPct = (total: number): number => FLIGHT_DISCOUNT_TIERS.find((t) => t.upTo === null || total <= t.upTo)!.pct;

export type FlightPriceRule = { public: string; pct: number; target: string };

/** Preço da companhia digitado ("10.000,00") → desconto da faixa e preço para o cliente no Pix. null = vazio ou inválido. */
export function flightPriceRule(rawPublic: string | null | undefined): FlightPriceRule | null {
  const pub = parseMoney(rawPublic);
  if (pub === null || Number(pub) <= 0) return null;
  const cents = Math.round(Number(pub) * 100);
  const pct = flightDiscountPct(cents / 100);
  // centavos inteiros: nunca acima do prometido (arredonda para baixo)
  const target = Math.floor((cents * (100 - pct)) / 100) / 100;
  return { public: pub, pct, target: target.toFixed(2) };
}

/** "3", "2,5", "2,2": como a porcentagem aparece na tela. */
export const pctLabel = (pct: number) => `${String(pct).replace(".", ",")}%`;

/** Códigos IATA das companhias a partir do nº do voo ("LA 8180 · LA 2345" → ["LA"]). */
export function airlineCodes(flight: string | null | undefined): string[] {
  const codes = [...String(flight ?? "").toUpperCase().matchAll(/(?:^|[^A-Z0-9])([A-Z0-9]{2})\s?\d{1,4}\b/g)].map((m) => m[1]).filter((c) => /[A-Z]/.test(c));
  return [...new Set(codes)];
}

/** Logo da companhia (o mesmo que o Google Flights mostra), pelo código IATA. */
export const airlineLogoUrl = (code: string) => `https://www.gstatic.com/flights/airline_logos/70px/${encodeURIComponent(code.toUpperCase())}.png`;

/** Trecho do Google Flights como o formulário guarda (um cartão por sentido, com as conexões em "Paradas"). */
export type LegLike = { airlines: string[]; flights: string[]; from: string; to: string; departs: string; arrives: string; stops: { place: string; minutes: number }[] };
export const durationLabel = (min: number) => (min >= 60 ? `${Math.floor(min / 60)}h${String(min % 60).padStart(2, "0")}` : `${min} min`);

export function segmentFromLeg(l: LegLike, leg: "IDA" | "VOLTA") {
  const date = l.departs.slice(0, 10);
  const arrival = l.arrives.slice(0, 10);
  const city = (p: string) => p.replace(/\s*\([A-Z]{3}\)\s*$/, "");
  const stops = l.stops.length
    ? `${l.stops.length} ${l.stops.length > 1 ? "paradas" : "parada"} em ${l.stops.map((s) => `${city(s.place)} (${durationLabel(s.minutes)})`).join(", ")}`
    : "";
  return {
    leg,
    airline: l.airlines.join(" + ").slice(0, 60),
    flight: l.flights.join(" · ").slice(0, 40),
    from: l.from.slice(0, 60),
    to: l.to.slice(0, 60),
    date,
    departs: l.departs.slice(11, 16),
    arrivalDate: arrival > date ? arrival : "",
    arrives: l.arrives.slice(11, 16),
    stops: stops.slice(0, 80),
  };
}
