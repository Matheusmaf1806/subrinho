import { jsonError, touchPresence, waContext } from "@/server/whatsapp/access";
import { runTick, tickThrottled } from "@/server/whatsapp/scheduler";
import { feedHead, feedSince } from "@/server/whatsapp/store";

/**
 * Tempo real da caixa de entrada (Server-Sent Events). A cada ~1,5 s procura mudanças no wa_feed e
 * avisa o navegador; fecha sozinho perto do limite da função e o EventSource reconecta (Last-Event-ID).
 * Com ?poll=1 responde uma vez em JSON (plano B quando SSE não passa por proxy).
 * Enquanto alguém está com a caixa aberta, também dá corda no agendador (plano Hobby sem cron por minuto).
 */
export const maxDuration = 60;

export async function GET(req: Request) {
  let ctx;
  try {
    ctx = await waContext();
  } catch (e) {
    return jsonError(e);
  }
  const url = new URL(req.url);
  const start = Number(req.headers.get("last-event-id") || url.searchParams.get("since") || 0) || (await feedHead(ctx.affiliateId));

  if (url.searchParams.get("poll") === "1") {
    const items = await feedSince(ctx.affiliateId, start);
    return Response.json({ head: items.at(-1)?.seq ?? start, items: items.map((i) => ({ c: i.conversationId, k: i.kind })) }, { headers: { "Cache-Control": "no-store" } });
  }

  const enc = new TextEncoder();
  const affiliateId = ctx.affiliateId;
  const c = ctx;
  const stream = new ReadableStream({
    async start(controller) {
      let seq = start;
      let closed = false;
      const send = (s: string) => {
        if (!closed) controller.enqueue(enc.encode(s));
      };
      req.signal.addEventListener("abort", () => {
        closed = true;
      });
      send(`retry: 1500\nevent: ready\ndata: {"head":${seq}}\n\n`);
      const started = Date.now();
      let lastBeat = Date.now();
      let lastTick = 0;
      while (!closed && Date.now() - started < 52_000) {
        try {
          const items = await feedSince(affiliateId, seq);
          if (items.length) {
            seq = items[items.length - 1].seq;
            send(`id: ${seq}\nevent: change\ndata: ${JSON.stringify(items.map((i) => ({ c: i.conversationId, k: i.kind })))}\n\n`);
            lastBeat = Date.now();
          } else if (Date.now() - lastBeat > 15_000) {
            send(`: ping\n\n`);
            lastBeat = Date.now();
          }
          if (Date.now() - lastTick > 30_000) {
            lastTick = Date.now();
            await touchPresence(c).catch(() => null);
            if (!tickThrottled(25_000)) runTick(8_000).catch((e) => console.error("[whatsapp] agendador:", e));
          }
        } catch (e) {
          // "fail", não "error": um evento "error" dispara o onerror do EventSource e o navegador desistiria do tempo real
          send(`event: fail\ndata: ${JSON.stringify({ error: e instanceof Error ? e.message : "erro" })}\n\n`);
        }
        await new Promise((r) => setTimeout(r, 1500));
      }
      closed = true;
      try {
        controller.close();
      } catch {
        // já fechado pelo navegador
      }
    },
  });
  return new Response(stream, {
    headers: { "Content-Type": "text/event-stream; charset=utf-8", "Cache-Control": "no-cache, no-transform", Connection: "keep-alive", "X-Accel-Buffering": "no" },
  });
}
