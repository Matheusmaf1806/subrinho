import { runTick } from "@/server/whatsapp/scheduler";
import { cronAuthorized } from "../auth";

/**
 * Agendador do WhatsApp (automações em espera, disparos, adiamentos, fechamento automático).
 * No plano Hobby da Vercel, chame a cada minuto por um agendador externo:
 *   GET https://<app>/api/cron/whatsapp com Authorization: Bearer <CRON_SECRET>
 */
export const maxDuration = 60;

async function handle(req: Request) {
  if (!cronAuthorized(req)) return Response.json({ error: "unauthorized" }, { status: 401 });
  try {
    return Response.json(await runTick(50_000));
  } catch (e) {
    return Response.json({ error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}

export const GET = handle;
export const POST = handle;
