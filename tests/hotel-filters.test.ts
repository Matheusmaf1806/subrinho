/** Lista de hotéis: filtros, ordem, endereço, faixas de preço e distâncias. */
import { describe, expect, it } from "vitest";
import { activeCount, applyPatch, areasOf, filterHotels, filterParams, inBox, mainBox, NO_FILTERS, parseHotelFilters, patchFor, priceBands, sortHotels, type HotelVM } from "@/lib/hotel-filters";
import { HOTEL_PLACES, kmBetween, kmLabel, placeOf } from "@/lib/hotel-places";
import { POPULAR_DESTINATIONS } from "@/server/suppliers/hotels/popular";
import { geoOf } from "@/server/suppliers/hotels/common";

const h = (ref: string, night: number, x: Partial<HotelVM> = {}): HotelVM => ({ ref, href: "", title: ref, area: null, destination: "Orlando", image: null, stars: 3, rating: null, breakfast: false, refundable: false, total: night * 5, night, plan: { count: 10, value: night / 2 }, geo: null, ...x });
const near = { lat: 28.4177, lng: -81.5812 };
const list = [
  h("a", 300, { title: "Hotel Lago Azul", stars: 4, breakfast: true, area: "Kissimmee", geo: { lat: 28.42, lng: -81.58 } }),
  h("b", 100, { title: "Pousada São José", stars: 2.5, refundable: true, area: "Kissimmee", geo: { lat: 28.6, lng: -81.3 } }),
  h("c", 900, { title: "Grand Resort", stars: 5, breakfast: true, refundable: true, area: "Disney" }),
];
const refs = (l: HotelVM[]) => l.map((x) => x.ref).join("");

describe("filtros de hotel", () => {
  it("cada filtro e a combinação", () => {
    expect(refs(filterHotels(list, { ...NO_FILTERS, estrelas: [4, 5] }, null))).toBe("ac");
    expect(refs(filterHotels(list, { ...NO_FILTERS, estrelas: [2] }, null))).toBe("b");
    expect(refs(filterHotels(list, { ...NO_FILTERS, cafe: true, reembolsavel: true }, null))).toBe("c");
    expect(refs(filterHotels(list, { ...NO_FILTERS, min: 200, max: 500 }, null))).toBe("a");
    expect(refs(filterHotels(list, { ...NO_FILTERS, bairros: ["Kissimmee"] }, null))).toBe("ab");
    expect(refs(filterHotels(list, { ...NO_FILTERS, nome: "sao jose" }, null))).toBe("b");
    expect(refs(filterHotels(list, { ...NO_FILTERS, perto: "x", km: 5 }, near))).toBe("a");
  });
  it("a contagem de um grupo ignora o próprio grupo", () => {
    const f = { ...NO_FILTERS, estrelas: [5], cafe: true };
    expect(refs(filterHotels(list, f, null, "estrelas"))).toBe("ac");
  });
  it("ordena; sem posição vai para o fim no 'mais perto'", () => {
    expect(refs(sortHotels(list, "preco", null))).toBe("bac");
    expect(refs(sortHotels(list, "preco-desc", null))).toBe("cab");
    expect(refs(sortHotels(list, "estrelas", null))).toBe("cab");
    expect(refs(sortHotels(list, "perto", near))).toBe("abc");
  });
  it("recomendados: custo-benefício na frente; sem foto e menos de 3 estrelas atrás", () => {
    const img = { image: "/f.jpg" };
    const l = [h("barato", 60, { stars: 2, ...img }), h("bom", 140, { stars: 4, breakfast: true, ...img }), h("semfoto", 90, { stars: 4 }), h("caro", 1200, { stars: 4, ...img }), h("medio", 130, { stars: 3, ...img })];
    const order = sortHotels(l, "recomendados", null).map((x) => x.ref);
    expect(order[0]).toBe("bom");
    expect(order[1]).toBe("medio");
    expect(order.at(-1)).toBe("semfoto");
  });
  it("lista completa chega depois: troca preço, inclui e tira sem perder os outros", () => {
    const full = [{ ...list[0], total: 1400 }, list[2], h("d", 200)];
    const p = patchFor(list, full);
    expect(p.add.map((x) => x.ref)).toEqual(["a", "d"]);
    expect(p.drop).toEqual(["b"]);
    expect(applyPatch(list, p)).toEqual(full);
    expect(applyPatch(list, patchFor(list, list))).toBe(list);
  });
  it("vai e volta pelo endereço, sem aceitar lixo", () => {
    const f = { ...NO_FILTERS, vista: "mapa" as const, ordem: "perto" as const, nome: "lago", estrelas: [4, 5], cafe: true, min: 100, max: 800, bairros: ["Lake Buena Vista", "Disney"], perto: "epcot", km: 10 };
    expect(parseHotelFilters(filterParams(f))).toEqual(f);
    expect(filterParams(NO_FILTERS)).toEqual({});
    expect(parseHotelFilters({ vista: "x", ordem: "perto", estrelas: "9,abc", min: "-3", km: "5" })).toEqual(NO_FILTERS);
    expect(activeCount(f)).toBe(6);
  });
  it("faixas de preço somam todos os hotéis", () => {
    const many = Array.from({ length: 100 }, (_, i) => h(`h${i}`, 100 + i * 10));
    const b = priceBands([...many, h("caro", 20000)])!;
    expect(b.counts.reduce((a, x) => a + x, 0)).toBe(101);
    expect(b.high).toBeLessThan(2000);
    expect(priceBands(list)).toBeNull();
  });
  it("bairros por quantidade e enquadramento sem os muito afastados", () => {
    expect(areasOf(list)).toEqual([{ name: "Kissimmee", n: 2 }, { name: "Disney", n: 1 }]);
    const city = Array.from({ length: 50 }, (_, i) => h(`c${i}`, 100, { geo: { lat: 28 + i / 1000, lng: -81 + i / 1000 } }));
    const far = h("longe", 100, { geo: { lat: 40, lng: -60 } });
    expect(inBox(far.geo!, mainBox([...city, far])!)).toBe(false);
    expect(inBox(far.geo!, mainBox([...city, far], true)!)).toBe(true);
  });
});

describe("destinos com mapa", () => {
  it("todo destino existe na busca de hotéis", () => {
    const ids = new Set(POPULAR_DESTINATIONS.map((p) => p.id));
    for (const p of HOTEL_PLACES) expect(ids.has(p.id), p.id).toBe(true);
  });
  it("pontos de referência ficam perto do destino e não repetem", () => {
    for (const p of HOTEL_PLACES) {
      expect(new Set(p.landmarks.map((l) => l.id)).size).toBe(p.landmarks.length);
      for (const l of p.landmarks) expect(kmBetween(p, l), `${p.id}/${l.id}`).toBeLessThan(60);
    }
  });
  it("acha pela chave ou pelo texto", () => {
    expect(placeOf("p:orlando", "")?.name).toBe("Orlando");
    expect(placeOf("", "Florença, Itália")?.id).toBe("florenca");
    expect(placeOf("d:XYZ", "Bonito")).toBeNull();
    expect(placeOf("", "")).toBeNull();
  });
  it("distância conhecida e texto", () => {
    expect(kmBetween({ lat: 48.8584, lng: 2.2945 }, { lat: 48.8606, lng: 2.3376 })).toBeCloseTo(3.16, 1);
    expect(kmLabel(0.42)).toBe("400 m");
    expect(kmLabel(3.24)).toBe("3,2 km");
    expect(kmLabel(27.6)).toBe("28 km");
  });
  it("posição inválida do fornecedor é descartada", () => {
    expect(geoOf("28.4", "-81.5")).toEqual({ lat: 28.4, lng: -81.5 });
    for (const [a, b] of [[0, 0], ["", ""], [null, 3], ["x", "1"], [95, 10]] as const) expect(geoOf(a, b)).toBeNull();
  });
});
