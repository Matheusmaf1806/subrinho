/**
 * Provedor de pagamento.
 * - "paypal": cartão/conta PayPal no checkout do PayPal (botões na página do pedido; captura e
 *   conferência em src/server/payments/paypal-checkout.ts). Liga sozinho quando PAYPAL_CLIENT_ID e
 *   PAYPAL_CLIENT_SECRET existem (PAYMENT_PROVIDER=mock força o simulado).
 * - "mock": simula Pix e cartão para desenvolvimento/homologação — todo pagamento fica marcado como
 *   simulado (não emite reserva real nem gera repasse).
 * Pix: com POOLVO_API_KEY, a Poolvo cobra (link de pagamento) e confirma sozinha pelo webhook
 * (src/server/payments/poolvo.ts). Sem ela, QR Code da chave PIX_KEY e confirmação no Painel Subrinho.
 * Sem nenhuma das duas, o Pix não é oferecido.
 */
import { buildPixBrCode } from "./pix";
import { paypalConfig } from "./paypal";
import { createPoolvoPixLink, poolvoConfig } from "./poolvo";
import { randomToken } from "@/lib/random";

/** Pix do pedido: QR Code próprio (brCode) ou link de pagamento da Poolvo (checkoutUrl). */
export type PixCharge = { txid: string; brCode?: string; expiresAt: string; gateway?: "poolvo"; checkoutUrl?: string; linkId?: string; feeHandling?: "pass_through" | "absorb"; paymentId?: string };
export type PixInput = { orderId: string; orderNumber: number; amount: string; expiresInMinutes: number; description: string };
export type CardInput = { holder: string; number: string; expiry: string; cvv: string; installments: number };
export type CardResult = { approved: boolean; ref: string; message: string; last4: string; brand: string };

export interface PaymentProvider {
  name: "mock" | "paypal";
  /** "inline": cartão digitado na loja; "paypal": o cliente paga nos botões do PayPal na página do pedido. */
  cardCheckout: "inline" | "paypal";
  /** Pix oferecido no checkout? */
  pixAvailable: boolean;
  /** Pix confirmado automaticamente pelo gateway? (senão, pela equipe no painel) */
  pixAutoConfirm: boolean;
  createPix(o: PixInput): Promise<PixCharge>;
  chargeCard?(o: { orderNumber: number; amount: string; card: CardInput }): Promise<CardResult>;
}

function brandOf(n: string) {
  if (/^4/.test(n)) return "Visa";
  if (/^(5[1-5]|2[2-7])/.test(n)) return "Mastercard";
  if (/^3[47]/.test(n)) return "Amex";
  if (/^(4011|4312|4389|4514|4576|5041|5066|5067|509|6277|6362|6363|650|6516|6550)/.test(n)) return "Elo";
  return "Cartão";
}

function staticPix(o: PixInput): PixCharge {
  const txid = `SUB${o.orderNumber}${randomToken(6).replace(/[^A-Za-z0-9]/g, "")}`.slice(0, 25);
  return {
    txid,
    brCode: buildPixBrCode({
      key: process.env.PIX_KEY?.trim() ?? "financeiro@subrinho.com.br",
      amount: o.amount,
      merchantName: process.env.PIX_MERCHANT_NAME ?? "SUBRINHO",
      merchantCity: process.env.PIX_MERCHANT_CITY ?? "SAO PAULO",
      txid,
    }),
    expiresAt: new Date(Date.now() + o.expiresInMinutes * 60000).toISOString(),
  };
}

export const mockProvider: PaymentProvider = {
  name: "mock",
  cardCheckout: "inline",
  pixAvailable: true,
  pixAutoConfirm: false,
  async createPix(o) {
    return staticPix(o);
  },
  async chargeCard(o) {
    const digits = o.card.number.replace(/\D/g, "");
    const last4 = digits.slice(-4);
    // Cartão de teste: final 0002 = recusado; qualquer outro = aprovado.
    const approved = digits.length >= 13 && !digits.endsWith("0002");
    return {
      approved,
      ref: `MOCK-${randomToken(8)}`,
      message: approved ? "Pagamento aprovado" : "Pagamento recusado pela operadora",
      last4,
      brand: brandOf(digits),
    };
  },
};

async function poolvoPix(o: PixInput): Promise<PixCharge> {
  const cfg = poolvoConfig();
  if (!cfg) throw new Error("Pix da Poolvo não configurado");
  const link = await createPoolvoPixLink(cfg, o);
  return {
    txid: link.id,
    gateway: "poolvo",
    linkId: link.id,
    checkoutUrl: link.checkout_url,
    feeHandling: cfg.feeHandling,
    expiresAt: link.expires_at ? new Date(link.expires_at * 1000).toISOString() : new Date(Date.now() + o.expiresInMinutes * 60000).toISOString(),
  };
}

export const paypalProvider: PaymentProvider = {
  name: "paypal",
  cardCheckout: "paypal",
  get pixAvailable() {
    return !!poolvoConfig() || !!process.env.PIX_KEY?.trim();
  },
  get pixAutoConfirm() {
    return !!poolvoConfig();
  },
  async createPix(o) {
    if (poolvoConfig()) return poolvoPix(o);
    if (!process.env.PIX_KEY?.trim()) throw new Error("Pix indisponível: PIX_KEY não configurada");
    return staticPix(o);
  },
};

/** "paypal" quando há credenciais do PayPal (ou PAYMENT_PROVIDER=paypal); "mock" caso contrário. */
export function paymentProviderName(env: NodeJS.ProcessEnv = process.env): "mock" | "paypal" {
  const forced = env.PAYMENT_PROVIDER?.trim().toLowerCase();
  if (forced === "mock") return "mock";
  return paypalConfig(env) ? "paypal" : "mock";
}

export function paymentProvider(): PaymentProvider {
  return paymentProviderName() === "paypal" ? paypalProvider : mockProvider;
}

export const isMockPayments = () => paymentProviderName() === "mock";
