import { after } from "next/server";
import { runEffects } from "@/server/whatsapp/accounts";
import { processComment } from "@/server/whatsapp/instagram-comments";
import { processLead, receiveLeadWebhook, verifyLeadWebhook } from "@/server/whatsapp/leads";
import { runTick, tickThrottled } from "@/server/whatsapp/scheduler";

/**
 * Aviso de lead dos formulários da Meta (campo "leadgen" da página), mensagens e comentários do Instagram
 * (objeto "instagram" do mesmo app, no mesmo endereço).
 * GET: verificação (hub.challenge). POST: grava o id do lead antes de responder 200 (se falhar, a Meta
 * reenvia) e busca as respostas logo depois.
 */
export const maxDuration = 60;

export async function GET(req: Request, { params }: { params: Promise<{ key: string }> }) {
  const { key } = await params;
  const r = await verifyLeadWebhook(key, new URL(req.url).searchParams);
  return new Response(r.body, { status: r.status, headers: { "Content-Type": "text/plain; charset=utf-8" } });
}

export async function POST(req: Request, { params }: { params: Promise<{ key: string }> }) {
  const { key } = await params;
  const raw = await req.text();
  if (raw.length > 3_000_000) return new Response("Grande demais", { status: 413 });
  try {
    const r = await receiveLeadWebhook(key, raw, req.headers.get("x-hub-signature-256"));
    if (r.status === 200)
      after(async () => {
        // nome do perfil de quem escreveu pela primeira vez, antes das automações (que podem usar o nome)
        for (const f of r.followUps ?? []) await f().catch((e) => console.error("[whatsapp] perfil:", e instanceof Error ? e.message : e));
        await runEffects(r.effects);
        for (const id of r.comments ?? []) await processComment(id).catch((e) => console.error("[whatsapp] comentário:", e instanceof Error ? e.message : e));
        for (const id of r.ids) await processLead(id).catch((e) => console.error("[whatsapp] lead:", e instanceof Error ? e.message : e));
        if (!tickThrottled(20_000)) await runTick(25_000).catch((e) => console.error("[whatsapp] agendador:", e));
      });
    return new Response(r.body, { status: r.status });
  } catch (e) {
    console.error("[whatsapp] webhook de leads:", e);
    return new Response("Erro", { status: 500 });
  }
}
