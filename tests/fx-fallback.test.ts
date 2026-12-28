import { afterEach, describe, expect, it, vi } from "vitest";
import { awesomeApiProvider } from "@/server/fx";

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

describe("câmbio automático (AwesomeAPI com reserva)", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it("usa a AwesomeAPI e manda a chave no x-api-key quando existe", async () => {
    vi.stubEnv("AWESOMEAPI_KEY", "chave-de-teste");
    const f = vi.fn(async () => json(200, { USDBRL: { ask: "5.6766" }, EURBRL: { ask: "6.0577" } }));
    vi.stubGlobal("fetch", f);
    const q = await awesomeApiProvider.fetch();
    expect(q).toEqual([
      { currency: "USD", rate: "5.6766" },
      { currency: "EUR", rate: "6.0577" },
    ]);
    const [, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect((init.headers as Record<string, string>)["x-api-key"]).toBe("chave-de-teste");
  });

  it("com 429 da AwesomeAPI, usa a reserva do Banco Central Europeu (Frankfurter)", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => (String(url).includes("awesomeapi") ? json(429, { status: 429 }) : json(200, { base: "USD", rates: { BRL: 5.6492, EUR: 0.93502 } }))),
    );
    const q = await awesomeApiProvider.fetch();
    expect(q).toEqual([
      { currency: "USD", rate: "5.649200", source: "frankfurter" },
      { currency: "EUR", rate: (5.6492 / 0.93502).toFixed(6), source: "frankfurter" },
    ]);
  });

  it("se as duas falham, avisa as duas causas (e a cotação gravada continua valendo)", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => json(503, {})));
    await expect(awesomeApiProvider.fetch()).rejects.toThrow(/AwesomeAPI respondeu 503; reserva: Frankfurter respondeu 503/);
  });
});
