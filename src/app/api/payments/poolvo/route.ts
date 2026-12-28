/**
 * Webhook da Poolvo (Pix). Cadastre esta URL no cockpit da Poolvo (Configurações → Integrações):
 *   https://<domínio>/api/payments/poolvo
 * A assinatura Pagooz-Signature é conferida com POOLVO_WEBHOOK_SECRET e o pagamento é relido na API
 * da Poolvo antes de confirmar o pedido (handlePoolvoEvent). Resposta 2xx encerra as tentativas;
 * 5xx faz a Poolvo reenviar mais tarde.
 */
import { after } from "next/server";
import { getDb } from "@/server/db";
import { autoIssueOrder } from "@/server/bookings/service";
import { poolvoConfig, verifyPoolvoSignature } from "@/server/payments/poolvo";
import { handlePoolvoEvent, type PoolvoEvent } from "@/server/payments/poolvo-checkout";

export const maxDuration = 60;

export async function POST(request: Request) {
  const cfg = poolvoConfig();
  if (!cfg?.webhookSecret) return Response.json({ error: "Pix da Poolvo não configurado" }, { status: 501 });
  const raw = await request.text();
  if (!verifyPoolvoSignature(raw, request.headers.get("pagooz-signature"), cfg.webhookSecret)) {
    return Response.json({ error: "assinatura inválida" }, { status: 401 });
  }
  let event: PoolvoEvent;
  try {
    event = JSON.parse(raw);
  } catch {
    return Response.json({ error: "JSON inválido" }, { status: 400 });
  }
  try {
    const r = await handlePoolvoEvent(getDb(), event, cfg);
    if (r.note === "PAID" && r.orderId) {
      const orderId = r.orderId;
      after(() => autoIssueOrder(orderId));
    }
    return Response.json({ ok: true, handled: r.handled, note: r.note });
  } catch (e) {
    console.error("[poolvo] webhook:", event.type, e instanceof Error ? e.message : e);
    return Response.json({ error: "falha ao processar" }, { status: 500 });
  }
}
