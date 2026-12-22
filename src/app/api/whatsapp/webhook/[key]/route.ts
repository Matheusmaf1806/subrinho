import { after } from "next/server";
import { receiveWebhook, runEffects, verifyWebhook } from "@/server/whatsapp/accounts";
import { runTick, tickThrottled } from "@/server/whatsapp/scheduler";

/**
 * Webhook da Cloud API da Meta (um endereço por número conectado, com chave aleatória).
 * GET: verificação (hub.challenge). POST: mensagens e status, com X-Hub-Signature-256 conferida.
 * Grava tudo antes de responder 200 (se falhar, a Meta reenvia) e deixa o resto para depois da resposta.
 */
export const maxDuration = 60;

export async function GET(req: Request, { params }: { params: Promise<{ key: string }> }) {
  const { key } = await params;
  const r = await verifyWebhook(key, new URL(req.url).searchParams);
  return new Response(r.body, { status: r.status, headers: { "Content-Type": "text/plain; charset=utf-8" } });
}

export async function POST(req: Request, { params }: { params: Promise<{ key: string }> }) {
  const { key } = await params;
  const raw = await req.text();
  if (raw.length > 3_000_000) return new Response("Grande demais", { status: 413 });
  try {
    const r = await receiveWebhook(key, raw, req.headers.get("x-hub-signature-256"));
    if (r.status === 200) {
      after(async () => {
        await runEffects(r.effects);
        if (!tickThrottled(20_000)) await runTick(25_000).catch((e) => console.error("[whatsapp] agendador:", e));
      });
    }
    return new Response(r.body, { status: r.status });
  } catch (e) {
    console.error("[whatsapp] webhook:", e);
    return new Response("Erro", { status: 500 });
  }
}
