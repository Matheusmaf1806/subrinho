/**
 * Poolvo (API pública em api.pgz.link): Pix por link de pagamento.
 *
 * O pedido cria um link (POST /v1/payment_links, só Pix) e o cliente paga na página da Poolvo
 * (checkout_url). A Poolvo avisa no webhook (payment.succeeded) assinado com Pagooz-Signature; o
 * pagamento é sempre relido na API com a nossa chave antes de confirmar o pedido.
 *
 * Variáveis: POOLVO_API_KEY (pgz_live_… produção, pgz_test_… testes) e POOLVO_WEBHOOK_SECRET
 * (mostrado uma vez no cockpit, ao cadastrar a URL do webhook). Opcionais: POOLVO_FEE_HANDLING
 * (pass_through = o cliente paga a taxa, padrão; absorb = a loja absorve) e POOLVO_API_BASE.
 */
import { createHmac, timingSafeEqual } from "node:crypto";

export type PoolvoConfig = {
  apiKey: string;
  baseUrl: string;
  mode: "live" | "test";
  webhookSecret: string | null;
  feeHandling: "pass_through" | "absorb";
};

export function poolvoConfig(env: NodeJS.ProcessEnv = process.env): PoolvoConfig | null {
  const apiKey = env.POOLVO_API_KEY?.trim();
  if (!apiKey) return null;
  const fee = env.POOLVO_FEE_HANDLING?.trim().toLowerCase();
  return {
    apiKey,
    baseUrl: (env.POOLVO_API_BASE?.trim() || "https://api.pgz.link").replace(/\/+$/, ""),
    mode: /^pgz_test_/.test(apiKey) ? "test" : "live",
    webhookSecret: env.POOLVO_WEBHOOK_SECRET?.trim() || null,
    feeHandling: fee === "absorb" ? "absorb" : "pass_through",
  };
}

export class PoolvoApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string | null,
    readonly requestId: string | null,
    message: string,
  ) {
    super(`Poolvo: ${message}${code ? ` (${code})` : ""} [HTTP ${status}]${requestId ? ` request_id ${requestId}` : ""}`);
  }
}

export type PoolvoPaymentLink = { id: string; checkout_url: string; status: string; amount: number; currency: string; reference: string | null; expires_at: number | null };
export type PoolvoPayment = {
  id: string;
  link_id: string | null;
  status: string;
  reference: string | null;
  payment_method: string | null;
  gross_amount?: number;
  gross_currency?: string;
  fee_amount?: number | null;
  fee_currency?: string | null;
  net_amount?: number | null;
  net_currency?: string | null;
  fee_handling?: string | null;
};

async function call<T>(cfg: PoolvoConfig, method: "GET" | "POST", path: string, body?: unknown, idempotencyKey?: string): Promise<T> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 20_000);
  try {
    const res = await fetch(`${cfg.baseUrl}${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${cfg.apiKey}`,
        Accept: "application/json",
        ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
        ...(idempotencyKey ? { "Idempotency-Key": idempotencyKey } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: ctrl.signal,
      cache: "no-store",
    });
    const text = await res.text();
    let json: unknown = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      /* corpo que não é JSON: cai no erro abaixo */
    }
    if (!res.ok) {
      const err = (json as { error?: { code?: string; message?: string; request_id?: string } } | null)?.error;
      throw new PoolvoApiError(res.status, err?.code ?? null, err?.request_id ?? res.headers.get("x-request-id"), err?.message ?? `falha em ${method} ${path}`);
    }
    if (!json || typeof json !== "object") throw new PoolvoApiError(res.status, null, res.headers.get("x-request-id"), `resposta inválida em ${method} ${path}`);
    return json as T;
  } finally {
    clearTimeout(timer);
  }
}

/** Valor em reais (string decimal, ex.: "1234.56") → centavos. */
export function toCents(amount: string): number {
  const m = /^(\d+)(?:\.(\d{1,2}))?$/.exec(amount.trim());
  if (!m) throw new Error(`Valor inválido para a Poolvo: ${amount}`);
  return Number(m[1]) * 100 + Number((m[2] ?? "").padEnd(2, "0"));
}

/** Cria o link de pagamento Pix do pedido. Mesmo pedido = mesma Idempotency-Key (não duplica a cobrança). */
export function createPoolvoPixLink(
  cfg: PoolvoConfig,
  o: { orderId: string; orderNumber: number; amount: string; expiresInMinutes: number; description: string },
): Promise<PoolvoPaymentLink> {
  return call<PoolvoPaymentLink>(
    cfg,
    "POST",
    "/v1/payment_links",
    {
      amount: toCents(o.amount),
      currency: "BRL",
      reference: o.orderId,
      payment_methods: ["pix"],
      fee_handling: cfg.feeHandling,
      expires_in: Math.max(60, Math.round(o.expiresInMinutes * 60)),
      description: o.description.slice(0, 500),
      metadata: { order_number: String(o.orderNumber) },
    },
    `subrinho-pedido-${o.orderId}`,
  );
}

export const getPoolvoPayment = (cfg: PoolvoConfig, id: string) => call<PoolvoPayment>(cfg, "GET", `/v1/payments/${encodeURIComponent(id)}`);

/** Status de pagamento confirmado (o webhook público chama de payment.succeeded; o interno de captured). */
export const POOLVO_PAID_STATUSES = new Set(["succeeded", "captured", "settled"]);

/**
 * Confere o cabeçalho Pagooz-Signature: "t=<unix>,v1=<hex>", com v1 = HMAC-SHA256 de "{t}.{corpo}"
 * usando o segredo do webhook. Recusa entregas com mais de 5 minutos de diferença.
 */
export function verifyPoolvoSignature(rawBody: string, header: string | null, secret: string, nowSeconds = Date.now() / 1000): boolean {
  if (!header) return false;
  const parts = Object.fromEntries(
    header.split(",").map((kv) => {
      const i = kv.indexOf("=");
      return [kv.slice(0, i).trim(), kv.slice(i + 1).trim()];
    }),
  );
  const t = Number(parts.t);
  if (!t || Math.abs(nowSeconds - t) > 300) return false;
  const expected = createHmac("sha256", secret).update(`${parts.t}.${rawBody}`).digest("hex");
  const a = Buffer.from(expected);
  const b = Buffer.from(parts.v1 ?? "");
  return a.length === b.length && timingSafeEqual(a, b);
}
