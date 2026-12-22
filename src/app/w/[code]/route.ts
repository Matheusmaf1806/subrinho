import { openLink } from "@/server/whatsapp/entry-links";

/**
 * Link curto de captação (QR code, bio do Instagram, site, panfleto): conta o clique e abre o WhatsApp
 * da agência com a mensagem pronta. O código na mensagem marca de onde o lead veio.
 */
export async function GET(_req: Request, { params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  const url = await openLink(code).catch(() => null);
  if (!url)
    return new Response(
      `<!doctype html><html lang="pt-BR"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Link indisponível</title><body style="font-family:system-ui,sans-serif;display:grid;place-items:center;min-height:100vh;margin:0;background:#f5f5f4;color:#1c1917"><div style="text-align:center;padding:24px"><h1 style="font-size:20px;margin:0 0 8px">Este link não está mais ativo</h1><p style="margin:0;color:#57534e">Fale com a agência pelos outros canais de contato.</p></div></body></html>`,
      { status: 404, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" } },
    );
  return new Response(null, { status: 302, headers: { Location: url, "Cache-Control": "no-store" } });
}
