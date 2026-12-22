import { jsonError, waContext } from "@/server/whatsapp/access";
import { WaError } from "@/server/whatsapp/store";
import { removeSubscription, saveSubscription, vapidKeys } from "@/server/whatsapp/webpush";

/** Chave pública para o navegador se inscrever (null: push desligado no servidor). */
export async function GET() {
  try {
    await waContext();
    return Response.json({ publicKey: vapidKeys()?.publicKey ?? null }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    return jsonError(e);
  }
}

/** Guarda a inscrição deste aparelho. */
export async function POST(req: Request) {
  try {
    const ctx = await waContext();
    if (!vapidKeys()) throw new WaError("As notificações push não estão configuradas no servidor");
    const b = (await req.json()) as { subscription?: { endpoint?: string; keys?: { p256dh?: string; auth?: string } } };
    try {
      await saveSubscription(ctx.affiliateId, ctx.userId, b.subscription ?? {}, req.headers.get("user-agent"));
    } catch (e) {
      throw new WaError(e instanceof Error ? e.message : "Inscrição inválida");
    }
    return Response.json({ ok: true });
  } catch (e) {
    return jsonError(e);
  }
}

/** Para de mandar para este aparelho. */
export async function DELETE(req: Request) {
  try {
    const ctx = await waContext();
    const b = (await req.json().catch(() => ({}))) as { endpoint?: string };
    if (b.endpoint) await removeSubscription(ctx.userId, String(b.endpoint));
    return Response.json({ ok: true });
  } catch (e) {
    return jsonError(e);
  }
}
