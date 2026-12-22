/**
 * Lê o voo colado do consolidador, do sistema de reservas (Amadeus, Sabre, Galileo) ou de um e-mail e devolve
 * os trechos prontos: conexões viram "1 parada em…", a volta é reconhecida e o dia da chegada é conferido.
 */
import { AIRPORTS } from "./airports";
import { durationLabel } from "./flight-price";
import { airportCity, airportCode, type FlightSegment } from "./quote";
import { foldSame, nextDate } from "./trip-text";
import { addDays, daysBetween } from "./tz";

const AIRLINES: Record<string, string> = {
  LA: "LATAM", JJ: "LATAM", G3: "GOL", AD: "Azul", AA: "American Airlines", UA: "United", DL: "Delta", CM: "Copa Airlines", AV: "Avianca", TP: "TAP", IB: "Iberia", UX: "Air Europa", AF: "Air France", KL: "KLM", LH: "Lufthansa", LX: "Swiss",
  BA: "British Airways", AZ: "ITA Airways", EK: "Emirates", QR: "Qatar Airways", TK: "Turkish Airlines", ET: "Ethiopian", AR: "Aerolíneas Argentinas", H2: "Sky Airline", JA: "JetSMART", AC: "Air Canada", AM: "Aeroméxico", B6: "JetBlue", OS: "Austrian", SN: "Brussels Airlines", AT: "Royal Air Maroc", SA: "South African Airways", NK: "Spirit", F9: "Frontier", WN: "Southwest", AS: "Alaska", VS: "Virgin Atlantic", JL: "Japan Airlines", NH: "ANA", "2Z": "Voepass", FR: "Ryanair", VY: "Vueling", U2: "easyJet", DM: "Arajet",
};
const CODES = new Set(AIRPORTS.map((a) => a.slice(-4, -1)));
const MON: Record<string, number> = { jan: 1, fev: 2, feb: 2, mar: 3, abr: 4, apr: 4, mai: 5, may: 5, jun: 6, jul: 7, ago: 8, aug: 8, set: 9, sep: 9, out: 10, oct: 10, nov: 11, dez: 12, dec: 12 };
const MON_RE = Object.keys(MON).join("|");

type Day = { d: number; m: number; y?: number };
type Hop = { code: string; num: string; route: [string, string]; day: Day | null; arriveDay: Day | null; times: string[]; plus: number };

const clock = (h: string, m: string, ap?: string) => {
  let n = Number(h);
  if (ap) n = (n % 12) + (/p/i.test(ap) ? 12 : 0);
  return n < 24 && Number(m) < 60 ? `${String(n).padStart(2, "0")}:${m}` : null;
};

function daysOf(l: string): Day[] {
  const f = foldSame(l);
  const out: (Day & { at: number })[] = [];
  for (const m of f.matchAll(new RegExp(`(?<!\\d)(\\d{1,2})\\s*(?:de\\s+|/|-)?(${MON_RE})[a-z]*\\.?(?:\\s*(?:de\\s+|/|-)?(20\\d{2}))?(?!\\d{0,1}[a-z])`, "g"))) out.push({ at: m.index, d: Number(m[1]), m: MON[m[2]], ...(m[3] ? { y: Number(m[3]) } : {}) });
  for (const m of f.matchAll(/(?<![\d/])(\d{1,2})\/(\d{1,2})(?:\/(20\d{2}|\d{2}))?(?![\d/])/g)) out.push({ at: m.index, d: Number(m[1]), m: Number(m[2]), ...(m[3] ? { y: Number(m[3].length === 2 ? `20${m[3]}` : m[3]) } : {}) });
  return out.sort((a, b) => a.at - b.at).map(({ at: _at, ...d }) => d);
}

function routeOf(l: string): [string, string] | null {
  for (const m of l.matchAll(/(?<![A-Z])([A-Z]{3})\s*\)?\s*(?:-|–|—|→|➝|>|\/|x|para|a|\s)?>?\s*(?:[A-Za-zÀ-ÿ .]{0,28}\()?([A-Z]{3})(?![A-Z])/g)) if (m[1] !== m[2] && (CODES.has(m[1]) || CODES.has(m[2])) && !MON[m[1].toLowerCase()] && !MON[m[2].toLowerCase()]) return [m[1], m[2]];
  // cada aeroporto longe do outro: "GRU 22:15 - MCO 06:30"
  const known = [...l.matchAll(/(?<![A-Z])([A-Z]{3})(?![A-Z])/g)].map((m) => m[1]).filter((c) => CODES.has(c));
  return known.length >= 2 && known[0] !== known[1] ? [known[0], known[1]] : null;
}

const flightOf = (l: string): { code: string; num: string } | null => {
  for (const m of l.matchAll(/(?<![A-Z0-9])([A-Z][A-Z0-9]|[0-9][A-Z])\s?-?\s?(\d{2,4})(?=[A-Z]?(?![A-Z0-9:h]))/g)) if (AIRLINES[m[1]]) return { code: m[1], num: m[2] };
  return null;
};

/** Horários na ordem em que aparecem; "0630+1" e "06:30 (+1)" contam o dia seguinte. */
function timesOf(l: string, gds: boolean): { times: string[]; plus: number } {
  const times: string[] = [];
  let plus = 0;
  const re = gds ? /(?<![\dA-Z])(\d{1,2})(\d{2})\s?([APN])?M?(?:\s?[+#](\d))?(?![\dA-Z:/])|(?<!\d)(\d{1,2}):(\d{2})(?:\s?\(?\+\s?(\d))?/g : /(?<![\d:])(\d{1,2})\s?[:hH]\s?(\d{2})(?!\d)(?:\s?([APap])[Mm])?(?:\s?\(?\+\s?(\d))?/g;
  for (const m of l.matchAll(re)) {
    const c = gds && m[5] ? clock(m[5], m[6]) : clock(m[1], m[2], m[3]);
    if (!c) continue;
    times.push(c);
    plus = Number(m[4] ?? m[7] ?? 0) || plus;
  }
  if (!plus && /\+\s?1\b|dia seguinte/i.test(l)) plus = 1;
  return { times, plus };
}

function hopsOf(text: string): Hop[] {
  const hops: Hop[] = [];
  type Cur = { f: ReturnType<typeof flightOf>; route: [string, string] | null; days: Day[]; times: string[]; plus: number; lone: string[] };
  const blank = (): Cur => ({ f: null, route: null, days: [], times: [], plus: 0, lone: [] });
  let cur = blank();
  let lastDay: Day | null = null;
  const flush = () => {
    if (cur.route) {
      const day = cur.days[0] ?? lastDay;
      hops.push({ code: cur.f?.code ?? "", num: cur.f?.num ?? "", route: cur.route, day, arriveDay: cur.days[1] ?? null, times: cur.times.slice(0, 2), plus: cur.plus });
      lastDay = day;
    } else if (cur.days.length) lastDay = cur.days[0]; // "Ida - 10/03" num título acima do voo
    cur = blank();
  };
  for (const line of text.split(/\n/)) {
    // linha do sistema de reservas: LA8180 Y 10MAR 2 GRUMCO HK2 2215 0630+1
    const g = line.match(new RegExp(`(?<![A-Z0-9])([A-Z][A-Z0-9]|[0-9][A-Z])\\s*(\\d{1,4})\\s*[A-Z]?\\s+(\\d{1,2}(?:${MON_RE})(?:\\d{2})?)\\s+(?:[A-Z0-9]{1,2}\\s+)?\\*?([A-Z]{3})\\s?([A-Z]{3})\\*?(.*)$`, "i"));
    if (g && g[4] === g[4].toUpperCase()) {
      flush();
      const rest = g[6].replace(/\b[A-Z]{2}\d{1,2}\b/g, " ");
      const { times, plus } = timesOf(rest.replace(new RegExp(`\\d{1,2}(?:${MON_RE})\\w*`, "gi"), " "), true);
      const arrive = daysOf(rest)[0];
      cur = { f: { code: g[1].toUpperCase(), num: g[2] }, route: [g[4], g[5].toUpperCase()], days: [daysOf(g[3].slice(0, g[3].search(/[a-z]/i) + 3))[0], ...(arrive ? [arrive] : [])], times, plus, lone: [] };
      flush();
      continue;
    }
    const f = flightOf(line);
    const route = routeOf(line);
    const days = daysOf(line);
    const { times, plus } = timesOf(line, false);
    if ((f && cur.f) || (route && cur.route) || (days.length && cur.route && cur.times.length >= 2)) flush();
    if (f) cur.f = f;
    if (route) cur.route = route;
    else if (!cur.route) {
      // página da companhia: cada aeroporto numa linha
      cur.lone.push(...[...line.matchAll(/(?<![A-Z])([A-Z]{3})(?![A-Z])/g)].map((m) => m[1]).filter((c) => CODES.has(c)));
      if (cur.lone.length > 1 && cur.lone[0] !== cur.lone[1]) cur.route = [cur.lone[0], cur.lone[1]];
    }
    cur.days.push(...days);
    cur.times.push(...times);
    cur.plus ||= plus;
  }
  flush();
  return hops;
}

const place = (code: string) => AIRPORTS.find((a) => a.endsWith(`(${code})`)) ?? code;
const cityKey = (code: string) => airportCity(place(code)) || code;
const minutes = (a: string, at: string, b: string, bt: string) => daysBetween(a, b) * 1440 + (Number(bt.slice(0, 2)) * 60 + Number(bt.slice(3))) - (Number(at.slice(0, 2)) * 60 + Number(at.slice(3)));

type Leg = Omit<FlightSegment, "leg"> & { stopsAt: { code: string; wait: number }[]; codes: string[] };

/** Trechos prontos para o formulário; vazio = o texto não tem um voo legível. */
export function parseFlightText(input: string, today: string): FlightSegment[] {
  const legs: Leg[] = [];
  let after = today;
  for (const h of hopsOf(input.slice(0, 20_000))) {
    if (!h.day) continue;
    const resolve = (d: Day, from: string) => (d.y ? nextDate(d.d, d.m, `${d.y - 1}-12-31`) : nextDate(d.d, d.m, addDays(from, -1)));
    const date = resolve(h.day, after === today ? addDays(today, 1) : after);
    if (!date || date <= today) continue;
    const [departs = "", arrives = ""] = h.times;
    const given = h.arriveDay && resolve(h.arriveDay, date);
    const next = given && given > date && daysBetween(date, given) <= 3 ? given : h.plus ? addDays(date, h.plus) : departs && arrives && arrives < departs ? addDays(date, 1) : "";
    after = next || date;
    const [from, to] = h.route;
    const prev = legs.at(-1);
    const landed = prev && (prev.arrivalDate || prev.date);
    const wait = prev?.arrives && departs ? minutes(landed!, prev.arrives, date, departs) : null;
    // conexão: sai de onde chegou, em menos de 24 horas, sem voltar para a origem
    if (prev && airportCode(prev.to) === from && wait !== null && wait > 0 && wait < 1440 && cityKey(airportCode(prev.from)) !== cityKey(to)) {
      prev.stopsAt.push({ code: from, wait });
      prev.to = place(to);
      prev.arrives = arrives;
      prev.arrivalDate = (next || date) > prev.date ? next || date : "";
      if (h.num) prev.flight = `${prev.flight} · ${h.code} ${h.num}`.slice(0, 40);
      if (h.code && !prev.codes.includes(h.code)) prev.codes.push(h.code);
      continue;
    }
    legs.push({ airline: "", flight: h.num ? `${h.code} ${h.num}` : "", from: place(from), to: place(to), date, departs, arrivalDate: next, arrives, stops: "", stopsAt: [], codes: h.code ? [h.code] : [] });
  }
  const home = legs[0] && cityKey(airportCode(legs[0].from));
  return legs.slice(0, 8).map(({ stopsAt, codes, ...l }, n) => ({
    ...l,
    leg: n === 0 ? "IDA" : n === legs.length - 1 && cityKey(airportCode(l.to)) === home ? "VOLTA" : "TRECHO",
    airline: [...new Set(codes.map((c) => AIRLINES[c] ?? c))].join(" + ").slice(0, 60),
    stops: stopsAt.length ? `${stopsAt.length} ${stopsAt.length > 1 ? "paradas" : "parada"} em ${stopsAt.map((s) => `${cityKey(s.code)} (${durationLabel(s.wait)})`).join(", ")}`.slice(0, 80) : "",
  }));
}
