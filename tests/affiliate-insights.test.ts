import { describe, expect, it } from "vitest";
import { buckets, deltaPct, fillDays, fortnightProgress, periodOf, totalsOf } from "@/server/afiliado/insights";
import { niceScale } from "@/components/charts/shared";

const p = (day: string, sales: number, orders = 1) => ({ day, sales, commission: sales / 10, orders });

describe("números do painel do afiliado", () => {
  it("preenche os dias sem venda, inclusive na virada do mês", () => {
    const s = fillDays([p("2026-12-01", 50)], "2026-11-29", 4);
    expect(s.map((x) => x.day)).toEqual(["2026-11-29", "2026-11-30", "2026-12-01", "2026-12-02"]);
    expect(s.map((x) => x.sales)).toEqual([0, 0, 50, 0]);
  });
  it("soma sem sobra de casas decimais", () => {
    expect(totalsOf([p("a", 0.1), p("b", 0.2)]).sales).toBe(0.3);
  });
  it("variação: sobe, desce e sem base de comparação", () => {
    expect(deltaPct(150, 100)).toBe(50);
    expect(deltaPct(0, 100)).toBe(-100);
    expect(deltaPct(100, 0)).toBeNull();
  });
  it("mini gráfico não perde valor ao agrupar", () => {
    const s = fillDays([p("2026-01-01", 10), p("2026-01-30", 5)], "2026-01-01", 30);
    const b = buckets(s, 10, (x) => x.sales);
    expect(b).toHaveLength(10);
    expect(b[0]).toBe(10);
    expect(b[9]).toBe(5);
    expect(buckets(s.slice(0, 7), 10, (x) => x.sales)).toHaveLength(7);
  });
  it("período desconhecido cai em 30 dias", () => {
    expect(periodOf("abc").days).toBe(30);
    expect(periodOf("365").days).toBe(365);
  });
  it("andamento da quinzena fica entre 0 e 1", () => {
    const f = { start: "2026-12-01", end: "2026-12-15" };
    expect(fortnightProgress(f, "2026-12-15")).toBe(1);
    expect(fortnightProgress(f, "2026-11-20")).toBe(0);
    expect(fortnightProgress(f, "2027-01-20")).toBe(1);
  });
  it("eixo do gráfico cobre o maior valor", () => {
    expect(niceScale(66850).top).toBe(80000);
    expect(niceScale(3, true).ticks).toEqual([0, 2, 4]);
    expect(niceScale(0).ticks).toEqual([0]);
  });
});
