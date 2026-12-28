/**
 * Poolvo (Pix): configuração, valor em centavos, assinatura do webhook e criação do link (sem rede).
 */
import { createHmac } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createPoolvoPixLink, poolvoConfig, PoolvoApiError, toCents, verifyPoolvoSignature } from "@/server/payments/poolvo";

const env = (v: Record<string, string>) => v as unknown as NodeJS.ProcessEnv;
const sign = (body: string, secret: string, t: number) => `t=${t},v1=${createHmac("sha256", secret).update(`${t}.${body}`).digest("hex")}`;

describe("Poolvo: configuração", () => {
  it("liga com POOLVO_API_KEY; o ambiente vem da chave; o cliente paga a taxa por padrão", () => {
    expect(poolvoConfig(env({}))).toBeNull();
    expect(poolvoConfig(env({ POOLVO_API_KEY: "pgz_live_x" }))).toEqual({ apiKey: "pgz_live_x", baseUrl: "https://api.pgz.link", mode: "live", webhookSecret: null, feeHandling: "pass_through" });
    expect(poolvoConfig(env({ POOLVO_API_KEY: "pgz_test_x", POOLVO_WEBHOOK_SECRET: "s", POOLVO_FEE_HANDLING: "absorb", POOLVO_API_BASE: "http://localhost:4747/" }))).toEqual({
      apiKey: "pgz_test_x",
      baseUrl: "http://localhost:4747",
      mode: "test",
      webhookSecret: "s",
      feeHandling: "absorb",
    });
  });

  it("valor em reais vira centavos sem erro de arredondamento", () => {
    expect(toCents("2500.00")).toBe(250000);
    expect(toCents("1234.5")).toBe(123450);
    expect(toCents("0.07")).toBe(7);
    expect(toCents("296.33")).toBe(29633);
    expect(() => toCents("12,50")).toThrow();
  });
});

describe("Poolvo: assinatura do webhook (Pagooz-Signature)", () => {
  const body = JSON.stringify({ id: "evt_1", type: "payment.succeeded" });
  const now = 1_800_000_000;
  it("aceita a assinatura certa e recusa corpo alterado, segredo errado, cabeçalho ausente e entrega velha", () => {
    expect(verifyPoolvoSignature(body, sign(body, "seg", now), "seg", now)).toBe(true);
    expect(verifyPoolvoSignature(body + " ", sign(body, "seg", now), "seg", now)).toBe(false);
    expect(verifyPoolvoSignature(body, sign(body, "outro", now), "seg", now)).toBe(false);
    expect(verifyPoolvoSignature(body, null, "seg", now)).toBe(false);
    expect(verifyPoolvoSignature(body, sign(body, "seg", now - 301), "seg", now)).toBe(false);
    expect(verifyPoolvoSignature(body, sign(body, "seg", now + 299), "seg", now)).toBe(true);
  });
});

describe("Poolvo: link de pagamento", () => {
  afterEach(() => vi.unstubAllGlobals());
  const cfg = poolvoConfig(env({ POOLVO_API_KEY: "pgz_test_abc", POOLVO_API_BASE: "https://api.poolvo.test" }))!;

  it("só Pix, em centavos, com o pedido como referência, taxa do cliente e chave de idempotência fixa por pedido", async () => {
    const f = vi.fn(async () => new Response(JSON.stringify({ id: "pl_1", checkout_url: "https://pay.pgz.link/pay/pl_1", status: "active", amount: 29633, currency: "BRL", reference: "o1", expires_at: 1790000000 }), { status: 201 }));
    vi.stubGlobal("fetch", f);
    const link = await createPoolvoPixLink(cfg, { orderId: "o1", orderNumber: 8, amount: "296.33", expiresInMinutes: 30, description: "Pedido #000008" });
    expect(link.checkout_url).toBe("https://pay.pgz.link/pay/pl_1");
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://api.poolvo.test/v1/payment_links");
    const h = init.headers as Record<string, string>;
    expect(h.Authorization).toBe("Bearer pgz_test_abc");
    expect(h["Idempotency-Key"]).toBe("subrinho-pedido-o1");
    expect(JSON.parse(String(init.body))).toEqual({
      amount: 29633,
      currency: "BRL",
      reference: "o1",
      payment_methods: ["pix"],
      fee_handling: "pass_through",
      expires_in: 1800,
      description: "Pedido #000008",
      metadata: { order_number: "8" },
    });
  });

  it("erro da Poolvo vem com o código e o request_id", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ error: { code: "invalid_api_key", message: "chave inválida", param: null, request_id: "req_9" } }), { status: 401 })));
    const e = await createPoolvoPixLink(cfg, { orderId: "o1", orderNumber: 8, amount: "10.00", expiresInMinutes: 30, description: "x" }).catch((x) => x);
    expect(e).toBeInstanceOf(PoolvoApiError);
    expect(e.message).toBe("Poolvo: chave inválida (invalid_api_key) [HTTP 401] request_id req_9");
  });
});
