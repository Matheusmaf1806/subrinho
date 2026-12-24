import { expect, it } from "vitest";
import { landDots, landDotsAsync } from "@/lib/globe";

it("malha do globo em fatias é igual à feita de uma vez", async () => {
  const dots = await new Promise<Float32Array>((ok) => landDotsAsync(4, ok));
  expect(dots.length).toBeGreaterThan(100);
  expect([...dots]).toEqual([...landDots(4)]);
});
