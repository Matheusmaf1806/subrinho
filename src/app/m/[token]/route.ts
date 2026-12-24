/**
 * Foto de fornecedor servida pelo domínio da loja (ver src/server/media.ts). Com ?w=<largura> (só as de
 * WIDTHS) ela sai reduzida em WebP: a foto original pesa de 300 a 500 KB e o cartão precisa de 30.
 */
import sharp from "sharp";
import { WIDTHS } from "@/lib/images";
import { mediaSource } from "@/server/media";

const MAX_BYTES = 12 * 1024 * 1024;
// a foto do fornecedor não muda para o mesmo endereço: cache longo no navegador e na CDN
const CACHE = { "Cache-Control": "public, max-age=604800, s-maxage=2592000, stale-while-revalidate=604800, immutable", "X-Content-Type-Options": "nosniff" };

export async function GET(req: Request, ctx: { params: Promise<{ token: string }> }) {
  const { token } = await ctx.params;
  const src = mediaSource(token);
  if (!src) return new Response(null, { status: 404 });
  const asked = Number(new URL(req.url).searchParams.get("w"));
  const width = WIDTHS.find((w) => w === asked);
  const get = (url: string) => fetch(url, { headers: { Accept: "image/*", "User-Agent": "Mozilla/5.0 (compatible; media)" }, signal: AbortSignal.timeout(15_000) });
  let res: Response;
  try {
    res = await get(src);
    // foto pedida num tamanho maior que não existe (ex.: …_z.jpg) → volta ao tamanho original (…_b.jpg)
    const original = src.replace(/_[yz]\.(jpe?g)$/i, "_b.$1");
    if (!res.ok && original !== src) res = await get(original);
  } catch {
    return new Response(null, { status: 504 });
  }
  const type = res.headers.get("content-type") ?? "";
  const size = Number(res.headers.get("content-length") ?? 0);
  if (!res.ok || !type.startsWith("image/") || size > MAX_BYTES) return new Response(null, { status: res.ok ? 415 : 404 });
  if (width && /jpe?g|png|webp|avif/i.test(type)) {
    let bytes: ArrayBuffer;
    try {
      bytes = await res.arrayBuffer();
    } catch {
      return new Response(null, { status: 504 });
    }
    if (bytes.byteLength > MAX_BYTES) return new Response(null, { status: 415 });
    try {
      const out = await sharp(Buffer.from(bytes)).rotate().resize({ width, withoutEnlargement: true }).webp({ quality: 74 }).toBuffer();
      return new Response(new Uint8Array(out), { headers: { ...CACHE, "Content-Type": "image/webp", "Content-Length": String(out.byteLength) } });
    } catch {
      // arquivo que o conversor não entende: segue o original
      return new Response(bytes, { headers: { ...CACHE, "Content-Type": type } });
    }
  }
  return new Response(res.body, { headers: { ...CACHE, "Content-Type": type, ...(size ? { "Content-Length": String(size) } : {}) } });
}
