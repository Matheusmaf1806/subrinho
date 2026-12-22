/** Página do cliente no orçamento: régua da viagem, dias livres, resumo das categorias e agenda. */
import { describe, expect, it } from "vitest";
import { AIRPORTS, airportPoint } from "@/lib/airports";
import { chapterLine, daySky, storyDays, tripCalendar, tripRibbon, tripRoute, type ViewItem } from "@/lib/quote-view";

const item = (o: Partial<ViewItem> & Pick<ViewItem, "id" | "category">): ViewItem => ({ title: o.id, subtitle: null, serviceDate: null, serviceEndDate: null, details: {}, selection: "INCLUDED", ...o });
const seg = { airline: "LATAM", flight: "LA1", stops: "", arrives: "05:40" };
const flight = item({
  id: "voo",
  category: "FLIGHT",
  title: "São Paulo → Orlando",
  serviceDate: "2027-02-26",
  serviceEndDate: "2027-03-05",
  details: {
    segments: [
      { ...seg, leg: "IDA", from: "São Paulo (GRU)", to: "Miami (MIA)", date: "2027-02-26", departs: "22:10", arrivalDate: "2027-02-27" },
      { ...seg, leg: "IDA", from: "Miami (MIA)", to: "Orlando (MCO)", date: "2027-02-27", departs: "09:00", arrivalDate: "" },
      { ...seg, leg: "VOLTA", from: "Orlando (MCO)", to: "São Paulo (GRU)", date: "2027-03-05", departs: "09:00", arrivalDate: "" },
    ],
  },
});
const hotel = (id: string, a: string, b: string, selection: ViewItem["selection"] = "INCLUDED") => item({ id, category: "LODGING", serviceDate: a, serviceEndDate: b, selection });

describe("orçamento: página do cliente", () => {
  it("régua cobre a viagem, vira o mês e encosta hotéis em sequência sem sobrepor", () => {
    const r = tripRibbon([flight, hotel("a", "2027-02-27", "2027-03-02"), hotel("b", "2027-03-02", "2027-03-05")])!;
    expect([r.days.length, r.days[0], r.days.at(-1)]).toEqual([8, "2027-02-26", "2027-03-05"]);
    expect(r.lanes.map((l) => l.id)).toEqual(["voo", "hospedagem"]);
    const [a, b] = r.lanes[1].bars;
    expect(a.left + a.width).toBeCloseTo(b.left, 1);
    for (const bar of r.lanes.flatMap((l) => l.bars)) expect(bar.left >= 0 && bar.left + bar.width <= 100.01).toBe(true);
    expect(r.lanes[0].bars.map((x) => x.title)).toEqual(["GRU → MIA", "MIA → MCO", "MCO → GRU"]);
  });
  it("sem régua quando não há datas, é um dia só ou a viagem é longa demais", () => {
    expect(tripRibbon([])).toBeNull();
    expect(tripRibbon([item({ id: "x", category: "TICKETS", serviceDate: "2027-03-01" })])).toBeNull();
    expect(tripRibbon([hotel("h", "2027-01-01", "2027-06-01")])).toBeNull();
  });
  it("numera os dias e junta os que estão livres", () => {
    const days = storyDays([hotel("h", "2027-02-27", "2027-03-05"), item({ id: "p", category: "TICKETS", serviceDate: "2027-03-01" })]);
    expect(days.map((d) => (d.kind === "free" ? `livre ${d.from}..${d.to} (${d.count})` : `dia ${d.n}`))).toEqual(["dia 1", "livre 2027-02-28..2027-02-28 (1)", "dia 3", "livre 2027-03-02..2027-03-04 (3)", "dia 7"]);
    expect(storyDays([])).toEqual([]);
  });
  it("resume cada categoria em uma linha", () => {
    expect(chapterLine("FLIGHT", [flight])).toBe("GRU → MCO");
    expect(chapterLine("LODGING", [hotel("a", "2027-02-27", "2027-03-02"), hotel("b", "2027-03-02", "2027-03-05")])).toBe("6 noites");
    expect(chapterLine("LODGING", [hotel("a", "2027-02-27", "2027-03-02", "ALTERNATIVE"), hotel("b", "2027-02-27", "2027-03-02", "ALTERNATIVE")])).toBe("2 opções para escolher");
    expect(chapterLine("INSURANCE", [item({ id: "s", category: "INSURANCE", selection: "OPTIONAL" })])).toBe("Opcional");
  });
  it("agenda com horário local do destino e texto escapado", () => {
    const ics = tripCalendar("Orlando, 2027", [flight, item({ id: "p", category: "TICKETS", title: "Parque; dia 1", serviceDate: "2027-03-01" })], "abc");
    expect(ics).toContain("DTSTART:20270226T221000\r\n");
    expect(ics).toContain("DTSTART;VALUE=DATE:20270301");
    expect(ics).toContain("SUMMARY:Parque\\; dia 1");
    expect(ics).toContain("X-WR-CALNAME:Orlando\\, 2027");
    expect(ics.match(/BEGIN:VEVENT/g)).toHaveLength(4);
  });
});

describe("rota no globo", () => {
  const seg = (leg: string, from: string, to: string, extra = {}) => ({ leg, from, to, date: "2027-02-20", departs: "22:10", arrives: "05:40", ...extra });
  const flight = (segments: unknown[]) => ({ id: "v", category: "FLIGHT", title: "Voo", subtitle: null, serviceDate: "2027-02-20", serviceEndDate: null, selection: "INCLUDED", details: { segments } }) as unknown as ViewItem;

  it("usa só a ida, com distância e chegada no dia seguinte", () => {
    const r = tripRoute([flight([seg("IDA", "São Paulo (GRU)", "Orlando (MCO)", { arrivalDate: "2027-02-21" }), seg("VOLTA", "Orlando (MCO)", "São Paulo (GRU)")])], "Orlando")!;
    expect(r.stops.map((s) => s.code)).toEqual(["GRU", "MCO"]);
    expect(r.km).toBeGreaterThan(6700);
    expect(r.km).toBeLessThan(7000);
    expect(r.arrivesNextDay).toBe(true);
  });
  it("conexão vira parada e soma as pernas", () => {
    const r = tripRoute([flight([seg("IDA", "São Paulo (GRU)", "Cidade do Panamá (PTY)"), seg("IDA", "Cidade do Panamá (PTY)", "Orlando (MCO)")])], null)!;
    expect(r.stops.map((s) => s.code)).toEqual(["GRU", "PTY", "MCO"]);
  });
  it("aeroporto fora do mapa: mostra só o destino; destino desconhecido: nada", () => {
    expect(tripRoute([flight([seg("IDA", "Xique (XQX)", "Orlando (MCO)")])], null)!.stops.map((s) => s.code)).toEqual(["MCO"]);
    expect(tripRoute([], "Orlando")!.km).toBe(0);
    expect(tripRoute([], "Lugar Nenhum")).toBeNull();
    expect(tripRoute([], null)).toBeNull();
  });
  it("todo aeroporto da lista tem ponto no mapa", () => {
    expect(AIRPORTS.filter((a) => !airportPoint(a))).toEqual([]);
  });
  it("céu do dia segue o horário", () => {
    expect(["06:00", "09:00", "14:00", "17:30", "22:10", undefined].map(daySky)).toEqual(["dawn", "dawn", "noon", "dusk", "night", "noon"]);
  });
});
