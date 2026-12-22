/** Contas da página que o cliente recebe: régua da viagem, dias livres, diferença entre opções e agenda. Sem banco. */
import type { Category } from "@/server/db/schema";
import { airportCity, airportCode, buildItinerary, choiceGroup, type QuoteItemDetails, type QuoteSelection, type TripDay } from "@/lib/quote";
import { airportPoint } from "@/lib/airports";
import { distanceKm, type Geo } from "@/lib/globe";
import { addDays, daysBetween } from "@/lib/tz";

/** Capítulos da viagem, na ordem em que o cliente vê. `id` é a âncora na página. */
export const CHAPTERS = [
  { key: "FLIGHT", id: "voo", label: "Voo" },
  { key: "LODGING", id: "hospedagem", label: "Onde ficar" },
  { key: "TICKETS", id: "experiencias", label: "Experiências" },
  { key: "CAR_RENTAL", id: "carro", label: "Carro" },
  { key: "INSURANCE", id: "seguro", label: "Seguro" },
  { key: "CHIP", id: "internet", label: "Internet" },
] as const;

export type ViewItem = {
  id: string;
  category: Category;
  title: string;
  subtitle: string | null;
  serviceDate: string | null;
  serviceEndDate: string | null;
  details: QuoteItemDetails;
  selection: QuoteSelection;
};

export const nightsOf = (i: Pick<ViewItem, "serviceDate" | "serviceEndDate">) => (i.serviceDate && i.serviceEndDate ? Math.max(0, daysBetween(i.serviceDate, i.serviceEndDate)) : 0);
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** Uma linha por capítulo: "GRU → MCO", "4 noites", "2 opções para escolher". */
export function chapterLine(key: string, items: ViewItem[]): string {
  const options = items.filter((i) => i.selection === "ALTERNATIVE").length;
  if (options > 1) return `${options} opções para escolher`;
  if (items.length && items.every((i) => i.selection === "OPTIONAL")) return items.length > 1 ? `${items.length} opcionais` : "Opcional";
  const first = items[0];
  if (!first) return "";
  if (key === "FLIGHT") {
    const s = first.details.segments ?? [];
    if (!s.length) return first.title;
    const last = [...s].reverse().find((x) => x.leg === "IDA") ?? s[0];
    return `${airportCode(s[0].from)} → ${airportCode(last.to)}`;
  }
  if (key === "LODGING") {
    const nights = items.filter((i) => i.selection === "INCLUDED").reduce((n, i) => n + nightsOf(i), 0);
    return nights ? plural(nights, "noite", "noites") : first.title;
  }
  return items.length > 1 ? (key === "TICKETS" ? `${items.length} passeios` : `${items.length} itens`) : first.title;
}

// ───────── Rota no globo ─────────

export type RouteStop = Geo & { code: string; city: string };
export type TripRoute = { stops: RouteStop[]; km: number; date: string | null; departs: string | null; arrives: string | null; arrivesNextDay: boolean };

/**
 * Caminho da ida para desenhar no globo. Sem voo no orçamento, só o destino (uma parada).
 * Algum aeroporto fora do mapa: também só o destino, para nunca desenhar rota errada.
 */
export function tripRoute(items: ViewItem[], destination: string | null): TripRoute | null {
  const stop = (place: string): RouteStop | null => {
    const p = airportPoint(place);
    return p && { ...p, code: airportCode(place), city: airportCity(place) };
  };
  const flight = items.find((i) => i.category === "FLIGHT" && i.details.segments?.length);
  const all = flight?.details.segments ?? [];
  const out = all.filter((s) => s.leg === "IDA");
  const legs = out.length ? out : all.slice(0, 1);
  const stops = legs.length ? [legs[0].from, ...legs.map((s) => s.to)].map(stop) : [];
  if (stops.length > 1 && stops.every((s) => s !== null)) {
    const path = stops as RouteStop[];
    const last = legs.at(-1)!;
    const km = path.slice(1).reduce((n, s, i) => n + distanceKm(path[i], s), 0);
    if (km > 50) return { stops: path, km: Math.round(km), date: legs[0].date, departs: legs[0].departs || null, arrives: last.arrives || null, arrivesNextDay: !!last.arrivalDate && last.arrivalDate > legs[0].date };
  }
  const only = stop(legs.at(-1)?.to ?? destination ?? "") ?? stop(destination ?? "");
  return only && { stops: [only], km: 0, date: null, departs: null, arrives: null, arrivesNextDay: false };
}

// ───────── Régua ─────────

export type RibbonBar = { id: string; title: string; left: number; width: number };
export type Ribbon = { days: string[]; lanes: { key: string; id: string; label: string; bars: RibbonBar[] }[] };

/** A viagem inteira numa régua: cada categoria é uma faixa, cada item ocupa os seus dias (posições em %). */
export function tripRibbon(items: ViewItem[]): Ribbon | null {
  const spans = items.flatMap((i) => {
    const at = (from: string | null | undefined, to: string | null | undefined, title = i.title) => (from ? [{ item: i, from, to: to && to > from ? to : from, title }] : []);
    if (i.category === "FLIGHT" && i.details.segments?.length) return i.details.segments.flatMap((s) => at(s.date, s.arrivalDate, `${airportCode(s.from)} → ${airportCode(s.to)}`));
    return at(i.serviceDate, i.serviceEndDate);
  });
  if (!spans.length) return null;
  const start = spans.map((s) => s.from).sort()[0];
  const end = spans.map((s) => s.to).sort().at(-1)!;
  const n = daysBetween(start, end) + 1;
  if (n < 2 || n > 45) return null;
  const pct = (d: number) => Math.round((d / n) * 10_000) / 100;
  const lanes = CHAPTERS.flatMap((c) => {
    const bars = spans
      .filter((s) => choiceGroup(s.item.category) === c.key)
      .map((s) => {
        // hospedagem entra e sai no meio do dia: hotéis em sequência se encostam sem sobrepor
        const half = c.key === "LODGING" && s.to > s.from ? 0.5 : 0;
        const a = daysBetween(start, s.from) + half;
        const b = daysBetween(start, s.to) + (half || 1);
        return { id: s.item.id, title: s.title, left: pct(a), width: pct(b - a) };
      });
    return bars.length ? [{ key: c.key, id: c.id, label: c.label, bars }] : [];
  });
  return { days: Array.from({ length: n }, (_, i) => addDays(start, i)), lanes };
}

// ───────── Dia a dia ─────────

export type StoryDay = ({ kind: "day"; n: number } & TripDay) | { kind: "free"; from: string; to: string; n: number; count: number };

/** Dia a dia numerado; intervalos sem nada marcado viram "dias livres". */
export function storyDays(items: ViewItem[]): StoryDay[] {
  const days = buildItinerary(items);
  if (!days.length) return [];
  const first = days[0].date;
  return days.flatMap((d, i) => {
    const prev = days[i - 1];
    const gap = prev ? daysBetween(prev.date, d.date) - 1 : 0;
    const out: StoryDay[] = [];
    if (gap > 0) out.push({ kind: "free", from: addDays(prev.date, 1), to: addDays(d.date, -1), n: daysBetween(first, prev.date) + 2, count: gap });
    out.push({ kind: "day", n: daysBetween(first, d.date) + 1, ...d });
    return out;
  });
}

/** Céu do dia sem foto, pela hora do primeiro compromisso (um voo às 22h10 sai de noite). */
export function daySky(time: string | null | undefined): "dawn" | "noon" | "dusk" | "night" {
  const h = time ? Number(time.slice(0, 2)) : 12;
  return h < 5 || h >= 19 ? "night" : h < 10 ? "dawn" : h < 16 ? "noon" : "dusk";
}

// ───────── Agenda ─────────

const icsText = (t: string) => t.replace(/\\/g, "\\\\").replace(/([,;])/g, "\\$1").replace(/\r?\n/g, "\\n");

/** Arquivo .ics com o roteiro. Horários "flutuantes": valem no fuso de onde a pessoa estiver, como no bilhete. */
export function tripCalendar(title: string, items: ViewItem[], uid: string): string {
  const compact = (d: string) => d.replace(/-/g, "");
  const stamp = new Date().toISOString().replace(/[-:]|\.\d+/g, "");
  const events = buildItinerary(items).flatMap((d) =>
    d.events.map((e, i) =>
      [
        "BEGIN:VEVENT",
        `UID:${uid}-${compact(d.date)}-${i}`,
        `DTSTAMP:${stamp}`,
        e.time ? `DTSTART:${compact(d.date)}T${e.time.slice(0, 5).replace(":", "")}00` : `DTSTART;VALUE=DATE:${compact(d.date)}`,
        `SUMMARY:${icsText(e.title)}`,
        ...(e.detail ? [`DESCRIPTION:${icsText(e.detail)}`] : []),
        "END:VEVENT",
      ].join("\r\n"),
    ),
  );
  return ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Orcamento de viagem//PT", `X-WR-CALNAME:${icsText(title)}`, ...events, "END:VCALENDAR", ""].join("\r\n");
}
