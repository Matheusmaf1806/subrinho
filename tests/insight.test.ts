/** Quem vê a comissão na loja, e que o fornecedor nunca aparece nela (decidido no servidor). */
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const sess = vi.hoisted(() => ({ sub: null as unknown, viewer: null as unknown, panel: null as unknown }));
vi.mock("@/server/auth/session", () => ({
  currentSubrinhoUser: async () => sess.sub,
  storeViewer: async () => sess.viewer,
  currentAffiliateUser: async () => sess.panel,
}));

const jar = vi.hoisted(() => new Map<string, string>());
vi.mock("next/headers", () => ({ cookies: async () => ({ get: (k: string) => (jar.has(k) ? { value: jar.get(k)! } : undefined) }) }));

import { agencyView, storeInsight } from "@/app/loja/[slug]/_lib/insight";
import { quoteDisplayPrice, type PricingContext } from "@/server/pricing/cart-pricing";
import { MarginBook } from "@/server/pricing/margins";

const STORE = "11111111-1111-1111-1111-111111111111";
const OTHER = "22222222-2222-2222-2222-222222222222";

describe("storeInsight", () => {
  beforeEach(() => {
    sess.sub = null;
    sess.viewer = null;
    sess.panel = null;
    jar.clear();
  });

  it("visitante e cliente: nada", async () => {
    expect(await storeInsight(STORE)).toEqual({ commission: false });
    sess.viewer = { kind: "CUSTOMER", sessionId: "s", customer: {} };
    expect(await storeInsight(STORE)).toEqual({ commission: false });
  });

  it("fornecedor nunca aparece na loja, nem para o super admin da Subrinho", async () => {
    for (const role of ["OWNER", "ADMIN", "FINANCE", "SUPPORT"]) {
      sess.sub = { id: "u", role, active: true };
      expect(await storeInsight(STORE)).toEqual({ commission: false });
    }
    sess.viewer = { kind: "AFFILIATE", sessionId: "s", user: { role: "ADMIN" }, adminMode: true, canAdmin: true };
    expect(await storeInsight(STORE)).toEqual({ commission: true });
  });

  it("agência: comissão só para o ADMIN da própria loja", async () => {
    sess.viewer = { kind: "AFFILIATE", sessionId: "s", user: { role: "AGENT" }, adminMode: false, canAdmin: false };
    expect((await storeInsight(STORE)).commission).toBe(false);
    sess.viewer = { kind: "AFFILIATE", sessionId: "s", user: { role: "ADMIN" }, adminMode: false, canAdmin: true };
    expect(await storeInsight(STORE)).toEqual({ commission: true });
  });

  it("agência logada só no painel: comissão só na loja dela e se for ADMIN", async () => {
    sess.panel = { user: { role: "ADMIN" }, affiliate: { id: OTHER } };
    expect((await storeInsight(STORE)).commission).toBe(false);
    sess.panel = { user: { role: "AGENT" }, affiliate: { id: STORE } };
    expect((await storeInsight(STORE)).commission).toBe(false);
    sess.panel = { user: { role: "ADMIN" }, affiliate: { id: STORE } };
    expect((await storeInsight(STORE)).commission).toBe(true);
  });
});

describe("faixa da agência no topo", () => {
  beforeEach(() => {
    sess.viewer = null;
    sess.panel = null;
    jar.clear();
  });

  it("comissão nunca aparece sem a faixa que diz quem está logado", async () => {
    const people: [unknown, unknown][] = [
      [null, null],
      [{ kind: "CUSTOMER", customer: {} }, null],
      [{ kind: "AFFILIATE", user: { name: "Ana" }, canAdmin: true }, null],
      [{ kind: "AFFILIATE", user: { name: "Ana" }, canAdmin: false }, null],
      [null, { user: { role: "ADMIN", name: "Ana" }, affiliate: { id: STORE } }],
      [{ kind: "CUSTOMER", customer: {} }, { user: { role: "ADMIN", name: "Ana" }, affiliate: { id: STORE } }],
      [null, { user: { role: "ADMIN", name: "Ana" }, affiliate: { id: OTHER } }],
    ];
    for (const [viewer, panel] of people) {
      sess.viewer = viewer;
      sess.panel = panel;
      expect((await storeInsight(STORE)).commission).toBe(!!(await agencyView(STORE)));
    }
  });

  it("logado só no painel: a faixa aparece com o nome", async () => {
    sess.panel = { user: { role: "ADMIN", name: "Ana" }, affiliate: { id: STORE } };
    expect(await agencyView(STORE)).toEqual({ name: "Ana", via: "painel", asClient: false });
  });

  it("ver como cliente esconde a comissão e mantém a faixa para voltar", async () => {
    sess.viewer = { kind: "AFFILIATE", user: { name: "Ana" }, canAdmin: true };
    jar.set("sb_visao_cliente", "1");
    expect(await storeInsight(STORE)).toEqual({ commission: false });
    expect((await agencyView(STORE))?.asClient).toBe(true);
  });
});

describe("preço de vitrine", () => {
  const ctx: PricingContext = {
    affiliateId: "aff",
    margins: new MarginBook([], { subrinho: "4.5", affiliate: "3.7" }),
    fx: { USD: { rate: "5.00", source: "test", fetchedAt: "" } },
    installmentFeePct: "9.68",
    maxInstallments: 10,
  };
  const target = { category: "LODGING" as const, supplierCode: "HOTELBEDS", productId: "3424", optionId: "o" };
  const lines = [{ unitCost: "100.00", quantity: 1 }];

  it("comissão só entra quando pedida e é a margem da agência sobre o preço Pix", () => {
    const plain = quoteDisplayPrice(ctx, target, "USD", lines);
    expect("commission" in plain).toBe(false);
    const withC = quoteDisplayPrice(ctx, target, "USD", lines, null, { commission: true });
    // custo US$ 100 → R$ 500,00 → NET Subrinho 523,56 → PIX 543,68: comissão = 543,68 − 523,56
    expect(withC.pix.toFixed(2)).toBe("543.68");
    expect(withC.commission!.amount.toFixed(2)).toBe("20.12");
    expect(withC.commission!.pct.toString()).toBe("3.7");
  });
});
