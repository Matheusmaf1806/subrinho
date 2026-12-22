import { describe, expect, it } from "vitest";
import { isLand, landDots } from "@/lib/land";
import { placeOf } from "@/lib/places";
import { groupDestinations } from "@/server/afiliado/insights";

describe("destinos no globo", () => {
  it("reconhece a cidade pelo local, com ou sem acento", () => {
    expect(placeOf("Lake Buena Vista, Orlando")?.name).toBe("Orlando");
    expect(placeOf("Windsor Hills, Kissimmee")?.name).toBe("Orlando");
    expect(placeOf("Cidade do Vaticano")?.name).toBe("Roma");
    expect(placeOf("Midtown, Manhattan")?.name).toBe("Nova York");
    expect(placeOf("FLORENCA, Italia")?.name).toBe("Florença");
  });
  it("usa o título quando o local falta e só casa palavra inteira", () => {
    expect(placeOf(null, "Chip Estados Unidos 10 GB")?.name).toBe("Estados Unidos");
    expect(placeOf("Porto Seguro, Bahia")?.name).toBe("Porto Seguro");
    expect(placeOf("Romaria do Norte")).toBeNull();
    expect(placeOf(null, "Seguro viagem")).toBeNull();
  });
  it("soma por destino e ignora o que não reconhece", () => {
    const d = groupDestinations([
      { location: "Prati, Roma", title: "Hotel", sales: 100.1 },
      { location: "Orlando, Flórida", title: "Ingresso", sales: 50 },
      { location: "Centro Histórico, Roma", title: "Hotel", sales: 0.2 },
      { location: null, title: "Seguro", sales: 999 },
    ]);
    expect(d.map((x) => [x.name, x.sales, x.items])).toEqual([["Roma", 100.3, 2], ["Orlando", 50, 1]]);
  });
  it("mapa: terra e mar nos lugares certos", () => {
    for (const [lon, lat] of [[-47, -16], [-98, 39], [2, 47], [100, 60], [20, 5], [134, -25], [78, 22]]) expect(isLand(lon, lat)).toBe(true);
    for (const [lon, lat] of [[-30, 0], [-150, 20], [75, -20], [-40, 40], [18, 35]]) expect(isLand(lon, lat)).toBe(false);
    const share = landDots(6000).length / 3 / 6000;
    expect(share).toBeGreaterThan(0.24);
    expect(share).toBeLessThan(0.36);
  });
});
