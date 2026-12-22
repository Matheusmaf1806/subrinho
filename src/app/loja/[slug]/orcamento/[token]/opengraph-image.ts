/**
 * Prévia do link no WhatsApp: o destino visto da janela do avião. JPEG leve (o WhatsApp ignora imagem
 * grande). Qualquer problema com a foto: a janela sai com céu no lugar, nunca um link sem imagem.
 */
import { and, eq } from "drizzle-orm";
import { photo } from "@/lib/images";
import { windowPath, WINDOW } from "@/lib/plane-window";
import { db } from "@/server/db";
import { files } from "@/server/db/schema";
import { getQuote } from "@/server/quotes/service";
import { getStore } from "../../_lib/store";

export const size = { width: 1200, height: 630 };
export const contentType = "image/jpeg";
export const alt = "Sua viagem vista da janela do avião";

export default async function Image({ params }: { params: Promise<{ slug: string; token: string }> }) {
  const { slug, token } = await params;
  const store = await getStore(slug);
  const quote = await getQuote(db, store.id, { token });
  const visible = quote && quote.status !== "DRAFT" && quote.status !== "ARCHIVED";
  // sharp vem junto com o Next; se faltar no servidor, a prévia é a própria foto
  const sharp = await import("sharp").then((m) => m.default, () => null);
  if (!sharp) return Response.redirect(photo("planeWing", 1200));
  const sky = sharp({ create: { ...size, channels: 3, background: "#8ec5ef" } });
  const cover = (visible && (await load(quote.coverUrl))) || (await load(photo("planeWing", 1200)));
  const view = cover ? sharp(cover).resize(size.width, size.height, { fit: "cover" }) : sky;
  const over = [{ input: Buffer.from(wall()) }];
  const render = (v: typeof view) => v.composite(over).jpeg({ quality: 78, mozjpeg: true }).toBuffer();
  const jpg = await render(view).catch(() => render(sky)); // foto corrompida: céu
  return new Response(new Uint8Array(jpg), { headers: { "Content-Type": contentType, "Cache-Control": "public, max-age=3600" } });
}

/** Foto enviada pela agência (guardada aqui) ou do banco de fotos da casa; nenhum outro endereço é buscado. */
async function load(url: string | null): Promise<Buffer | null> {
  const own = url?.match(/^\/api\/public\/files\/([0-9a-f-]{36})$/i)?.[1];
  if (own) {
    const [f] = await db.select({ data: files.data }).from(files).where(and(eq(files.id, own), eq(files.isPublic, true)));
    return f ? Buffer.from(f.data) : null;
  }
  if (!url?.startsWith("https://images.unsplash.com/")) return null;
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(4000) });
    return r.ok ? Buffer.from(await r.arrayBuffer()) : null;
  } catch {
    return null;
  }
}

function wall(): string {
  const holes = [WINDOW.x, WINDOW.x - WINDOW.gap, WINDOW.x + WINDOW.gap];
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="245 208.7 1110 582.7" preserveAspectRatio="none">
<defs><linearGradient id="c" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f7f7f8"/><stop offset="1" stop-color="#dcdce1"/></linearGradient>
<linearGradient id="b" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#bdbdc4"/><stop offset=".35" stop-color="#e4e4e8"/><stop offset="1" stop-color="#fff"/></linearGradient></defs>
<path fill-rule="evenodd" fill="url(#c)" d="M0 0H1600V1000H0Z${holes.map((x) => windowPath(x)).join("")}"/>
${holes.map((x) => `<path d="${windowPath(x, 17)}" fill="none" stroke="url(#b)" stroke-width="32"/><path d="${windowPath(x, 2)}" fill="none" stroke="#a5a5ad" stroke-width="5"/>`).join("")}</svg>`;
}
