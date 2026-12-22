/** Voo pelo preço da companhia: faixas de desconto, logos, trechos do Google Flights e a busca de exemplo. */
import { describe, expect, it } from "vitest";
import { airlineCodes, flightDiscountPct, flightPriceRule, segmentFromLeg } from "@/lib/flight-price";
import { checkQuery, placeOf, searchOutbound, searchReturn, bookingOffers } from "@/server/flights/google-flights";

describe("voo pelo preço da companhia", () => {
  it("faixas: até R$ 5.000 3%, até R$ 10.000 2,5%, acima 2,2% (voo inteiro)", () => {
    expect([4000, 5000, 5000.01, 7500, 10000, 10000.01, 25000].map(flightDiscountPct)).toEqual([3, 3, 2.5, 2.5, 2.5, 2.2, 2.2]);
    expect(flightPriceRule("5.000,00")).toEqual({ public: "5000.00", pct: 3, target: "4850.00" });
    expect(flightPriceRule("10000")).toEqual({ public: "10000.00", pct: 2.5, target: "9750.00" });
    expect(flightPriceRule("12.000")).toEqual({ public: "12000.00", pct: 2.2, target: "11736.00" });
  });
  it("arredonda o preço do cliente para baixo, nunca acima do prometido", () => {
    expect(flightPriceRule("3.333,33")?.target).toBe("3233.33"); // 3233,3301
    expect(flightPriceRule("1.234,57")?.target).toBe("1197.53"); // 1197,5329
    expect([flightPriceRule(""), flightPriceRule("0"), flightPriceRule("abc")]).toEqual([null, null, null]);
  });
  it("companhias pelo número do voo (para o logo)", () => {
    expect(airlineCodes("LA 8180 · LA 2345")).toEqual(["LA"]);
    expect(airlineCodes("AD4500 · G3 7700")).toEqual(["AD", "G3"]);
    expect([airlineCodes(""), airlineCodes("1234"), airlineCodes(null)]).toEqual([[], [], []]);
  });
  it("trecho do Google vira um cartão por sentido, com conexão e chegada no dia seguinte", () => {
    const s = segmentFromLeg(
      { airlines: ["Azul"], flights: ["AD 8700", "AD 8800"], from: "São Paulo (GRU)", to: "Orlando (MCO)", departs: "2027-03-10 21:40", arrives: "2027-03-11 09:15", stops: [{ place: "Campinas (VCP)", minutes: 130 }] },
      "IDA",
    );
    expect(s).toEqual({ leg: "IDA", airline: "Azul", flight: "AD 8700 · AD 8800", from: "São Paulo (GRU)", to: "Orlando (MCO)", date: "2027-03-10", departs: "21:40", arrivalDate: "2027-03-11", arrives: "09:15", stops: "1 parada em Campinas (2h10)" });
  });
  it("aeroporto conhecido usa o nome da casa; o resto, o do Google", () => {
    expect([placeOf("GRU"), placeOf("ATH", "Athens International Airport"), placeOf("XYZ")]).toEqual(["São Paulo (GRU)", "Athens (ATH)", "XYZ"]);
  });
  it("confere a busca antes de gastar uma consulta", () => {
    const q = { from: "GRU", to: "MCO", outbound: "2027-03-10", inbound: "2027-03-18", adults: 2, children: 1, cabin: "Econômica" };
    expect(checkQuery(q, "2026-12-21")).toBeNull();
    expect(checkQuery({ ...q, to: "Orlando" }, "2026-12-21")).toContain("aeroportos da lista");
    expect(checkQuery({ ...q, inbound: "2027-03-01" }, "2026-12-21")).toContain("volta está antes");
    expect(checkQuery({ ...q, adults: 8, children: 2 }, "2026-12-21")).toContain("até 9");
  });
  it("sem chave, em modo simulado: ida → volta → quem vende, com a companhia primeiro", async () => {
    const prev = [process.env.SERPAPI_API_KEY, process.env.SUPPLIERS_MODE];
    delete process.env.SERPAPI_API_KEY;
    process.env.SUPPLIERS_MODE = "mock";
    try {
      const q = { from: "GRU", to: "MCO", outbound: "2027-03-10", inbound: "2027-03-18", adults: 2, children: 0, cabin: "Econômica" };
      const out = await searchOutbound(q);
      expect(out.length).toBeGreaterThan(1);
      expect(out[0].next.kind).toBe("DEPARTURE");
      const back = await searchReturn(q, out[1].next.token);
      expect(back[0].leg.from).toBe("Orlando (MCO)");
      const offers = await bookingOffers(q, back[0].next.token);
      expect(offers[0]).toMatchObject({ airline: true, price: out[1].price });
      expect((await searchOutbound({ ...q, inbound: null }))[0].next.kind).toBe("BOOKING");
    } finally {
      if (prev[0] === undefined) delete process.env.SERPAPI_API_KEY;
      else process.env.SERPAPI_API_KEY = prev[0];
      if (prev[1] === undefined) delete process.env.SUPPLIERS_MODE;
      else process.env.SUPPLIERS_MODE = prev[1];
    }
  });
});
