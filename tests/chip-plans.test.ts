/** Página do chip: escolha do plano e lugar do destino (funções puras). */
import { describe, expect, it } from "vitest";
import { bestDays, bestPlan, dayOptions, gb, usage } from "@/app/loja/[slug]/chip/_lib/plans";
import { placeFor } from "@/app/loja/[slug]/chip/_lib/places";
import { splitFact } from "@/app/loja/[slug]/_components/product-facts";

const plan = (days: number, gbs: number, daily = false) => ({ days, dataMb: gbs * 1024, daily });
const list = [plan(30, 20), plan(7, 1), plan(7, 5), plan(15, 3), plan(15, 10), plan(15, 20)];

describe("plano ideal", () => {
  it("validade: a menor que cobre a viagem; se nenhuma cobre, a maior", () => {
    expect(dayOptions(list)).toEqual([7, 15, 30]);
    expect(bestDays(list, 8)).toBe(15);
    expect(bestDays(list, 7)).toBe(7);
    expect(bestDays(list, 60)).toBe(30);
    expect(bestDays(list, 0)).toBe(15);
    expect(bestDays([], 5)).toBe(0);
  });

  it("franquia: a menor que dá cerca de 0,7 GB por dia de viagem", () => {
    // 10 dias de viagem no plano de 15: 7 GB bastam
    expect(bestPlan(list, 15, 10)).toMatchObject({ dataMb: 10 * 1024 });
    // sem viagem: usa os 15 dias do plano (10,5 GB)
    expect(bestPlan(list, 15)).toMatchObject({ dataMb: 20 * 1024 });
    expect(bestPlan(list, 7, 7)).toMatchObject({ dataMb: 5 * 1024 });
    expect(bestPlan(list, 99)).toBeNull();
    // diário: a franquia já é por dia
    expect(bestPlan([plan(7, 0.5, true), plan(7, 1, true), plan(7, 2, true)], 7)).toMatchObject({ dataMb: 1024 });
  });

  it("textos", () => {
    expect(gb(512)).toBe("512 MB");
    expect(gb(1536)).toBe("1,5 GB");
    expect(usage(100)).not.toBe(usage(3000));
  });
});

describe("lugar do destino", () => {
  it("acha por país ou cidade, sem acento", () => {
    expect(placeFor("italia")?.city).toBe("Roma");
    expect(placeFor("Tóquio, Japão")?.name).toBe("Japão");
    expect(placeFor("Croácia", "Croácia")).toBeNull();
    expect(placeFor("")).toBeNull();
  });
});

describe("faixa de informações", () => {
  it("separa o destaque do complemento", () => {
    expect(splitFact("Cancelamento grátis até 21/01/2027; depois, com multa")).toEqual(["Cancelamento grátis até 21/01/2027", "Depois, com multa"]);
    expect(splitFact("3 h")).toEqual(["3 h", null]);
  });
});
