/** Busca em duas etapas: a página abre com os primeiros resultados e recebe a lista completa depois. */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { Decimal } from "decimal.js";
import type { Tx } from "@/server/db";
import type { PricingContext } from "@/server/pricing/cart-pricing";
import type { ProductSummary, SearchParams } from "@/server/suppliers/types";

type Fake = { code: string; category: "LODGING"; search: (p: SearchParams) => Promise<ProductSummary[]>; quickSearch?: (p: SearchParams) => Promise<ProductSummary[]> };
const state: { adapters: Fake[] } = { adapters: [] };
vi.mock("@/server/suppliers/registry", () => ({ adaptersFor: () => state.adapters, getAdapter: () => state.adapters[0] }));
vi.mock("@/server/pricing/cart-pricing", () => ({ quoteDisplayPrice: (_c: unknown, _p: unknown, _cur: string, lines: { unitCost: string }[]) => ({ pix: new Decimal(lines[0].unitCost), installment: new Decimal(lines[0].unitCost), plan: { count: 1, installment: new Decimal(1) } }) }));
vi.mock("@/server/monitoring", () => ({ recordSupplierFailure: async () => {} }));

const { searchCatalogLive } = await import("@/server/catalog");
const tx = { select: () => ({ from: () => ({ where: async () => state.adapters.map((a) => ({ code: a.code })) }) }) } as unknown as Tx;
const hotel = (code: string, id: string, cost: number, x: Partial<ProductSummary> = {}) => ({ supplierCode: code, productId: id, category: "LODGING", title: id, currency: "USD", lines: [{ type: "STAY", label: "", unitCost: String(cost), quantity: 1 }], ...x }) as unknown as ProductSummary;
const later = <T,>(ms: number, v: T) => new Promise<T>((r) => setTimeout(() => r(v), ms));
const run = () => searchCatalogLive(tx, {} as PricingContext, "LODGING", {});
const ids = (l: { productId: string }[]) => l.map((x) => x.productId).join("");

describe("searchCatalogLive", () => {
  beforeEach(() => {
    state.adapters = [];
  });
  it("busca rápida: uma etapa só", async () => {
    state.adapters = [{ code: "A", category: "LODGING", search: async () => [hotel("A", "b", 20), hotel("A", "a", 10)] }];
    const r = await run();
    expect(ids(r.first)).toBe("ab");
    expect(r.rest).toBeNull();
  });
  it("lenta: abre com os primeiros e troca pela completa", async () => {
    state.adapters = [{ code: "A", category: "LODGING", quickSearch: async () => [hotel("A", "a", 10)], search: () => later(1100, [hotel("A", "a", 12), hotel("A", "b", 5)]) }];
    const r = await run();
    expect(ids(r.first)).toBe("a");
    expect(ids((await r.rest)!)).toBe("ba");
  });
  it("completa falhou: fica com os primeiros e avisa", async () => {
    state.adapters = [{ code: "A", category: "LODGING", quickSearch: async () => [hotel("A", "a", 10)], search: () => later(900, null).then(() => Promise.reject(new Error("fora"))) }];
    const seen: string[] = [];
    const r = await searchCatalogLive(tx, {} as PricingContext, "LODGING", {}, { onError: (c) => seen.push(c) });
    expect(ids(r.first)).toBe("a");
    expect(ids((await r.rest)!)).toBe("a");
    expect(seen).toEqual(["A"]);
  });
  it("sem resultado em lugar nenhum: espera a completa", async () => {
    state.adapters = [{ code: "A", category: "LODGING", quickSearch: async () => [], search: () => later(50, []) }];
    expect(await run()).toEqual({ first: [], rest: null });
  });
  it("mesmo hotel em dois fornecedores: menor preço, com a foto de quem tem", async () => {
    state.adapters = [
      { code: "A", category: "LODGING", search: async () => [hotel("A", "a", 10, { groupKey: "g" })] },
      { code: "B", category: "LODGING", search: async () => [hotel("B", "x", 30, { groupKey: "g", imageUrl: "https://i.travelapi.com/f.jpg" })] },
    ];
    const { first } = await run();
    expect(first.length).toBe(1);
    expect(first[0]).toMatchObject({ productId: "a", offers: 2 });
    expect(first[0].imageUrl).toBeTruthy();
  });
});
