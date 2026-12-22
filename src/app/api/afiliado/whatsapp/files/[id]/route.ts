import { jsonError, waContext } from "@/server/whatsapp/access";
import { fileOf, WaError } from "@/server/whatsapp/store";

/**
 * Arquivos do WhatsApp da agência (mídia recebida e enviada). Aceita Range: o Safari exige para
 * tocar áudio e vídeo e para pular para o meio.
 */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const ctx = await waContext();
    const f = await fileOf(ctx.affiliateId, id);
    if (!f) throw new WaError("Arquivo não encontrado", "NOT_FOUND");
    const data = new Uint8Array(f.data);
    const download = new URL(req.url).searchParams.get("download") === "1";
    const safeName = f.filename.replace(/[^\x20-\x7e]/g, "_").replace(/"/g, "");
    const headers: Record<string, string> = {
      "Content-Type": f.mimeType,
      "Accept-Ranges": "bytes",
      "Content-Disposition": `${download ? "attachment" : "inline"}; filename="${safeName}"; filename*=UTF-8''${encodeURIComponent(f.filename)}`,
      "Cache-Control": "private, max-age=86400",
      "X-Content-Type-Options": "nosniff",
      // arquivos de clientes nunca rodam como página
      "Content-Security-Policy": "default-src 'none'; img-src 'self'; media-src 'self'; style-src 'unsafe-inline'; sandbox",
    };
    const range = req.headers.get("range")?.match(/^bytes=(\d*)-(\d*)$/);
    if (range && (range[1] || range[2])) {
      let start = range[1] ? Number(range[1]) : data.length - Number(range[2]);
      let end = range[1] && range[2] ? Number(range[2]) : data.length - 1;
      start = Math.max(0, start);
      end = Math.min(end, data.length - 1);
      if (start > end || start >= data.length) return new Response(null, { status: 416, headers: { "Content-Range": `bytes */${data.length}` } });
      return new Response(data.subarray(start, end + 1), { status: 206, headers: { ...headers, "Content-Range": `bytes ${start}-${end}/${data.length}`, "Content-Length": String(end - start + 1) } });
    }
    return new Response(data, { headers: { ...headers, "Content-Length": String(data.length) } });
  } catch (e) {
    return jsonError(e);
  }
}
