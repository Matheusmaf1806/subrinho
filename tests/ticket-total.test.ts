import { describe, expect, it } from "vitest";
import { priceCart, quoteDisplayPrice, type PricingContext } from "@/server/pricing/cart-pricing";
import { MarginBook } from "@/server/pricing/margins";

// O total da página do ingresso (por combinação de adultos e crianças) tem que ser o que o carrinho cobra.
const ctx: PricingContext = {
  affiliateId: "aff",
  margins: new MarginBook([], { subrinho: "4.5", affiliate: "3.7" }),
  fx: { EUR: { rate: "6.0457", source: "test", fetchedAt: "" } },
  installmentFeePct: "9.68",
  maxInstallments: 10,
};
const target = { category: "TICKETS" as const, supplierCode: "TU_EXPERIENZA", productId: "p1", optionId: "o1" };
const scale = (lines: { unitCost: string; quantity: number }[], q: number) => lines.map((l) => ({ ...l, quantity: l.quantity * q })).filter((l) => l.quantity > 0);

describe("total do ingresso na página = total do carrinho", () => {
  it("bate centavo por centavo, mesmo quando somar os preços unitários não bate", () => {
    let naiveMismatches = 0;
    for (let cents = 2000; cents < 2100; cents++) {
      const adult = [{ unitCost: (cents / 100).toFixed(2), quantity: 1 }];
      const child = [{ unitCost: ((cents * 0.6) / 100).toFixed(2), quantity: 1 }];
      const unitA = quoteDisplayPrice(ctx, target, "EUR", adult);
      const unitC = quoteDisplayPrice(ctx, target, "EUR", child);
      for (const [a, c] of [[2, 0], [3, 1], [1, 2], [5, 3]]) {
        const lines = [...scale(adult, a), ...scale(child, c)];
        const page = quoteDisplayPrice(ctx, target, "EUR", lines);
        const cart = priceCart(ctx, [{ id: "i", ...target, costCurrency: "EUR", lines }]).items[0].final;
        expect(page.pix.toFixed(2)).toBe(cart.netAffiliate.toFixed(2));
        expect(page.installment.toFixed(2)).toBe(cart.installmentPrice.toFixed(2));
        if (!unitA.pix.times(a).plus(unitC.pix.times(c)).eq(page.pix)) naiveMismatches++;
      }
    }
    // a soma dos preços unitários arredondados (o cálculo antigo da página) erra em vários casos
    expect(naiveMismatches).toBeGreaterThan(0);
  });
});
