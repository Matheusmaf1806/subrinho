import { and, eq, sql } from "drizzle-orm";
import { db } from "@/server/db";
import { waUploadParts, waUploads } from "@/server/db/whatsapp-schema";
import { jsonError, waContext } from "@/server/whatsapp/access";
import { isWebm, oggDuration, webmToOgg } from "@/server/whatsapp/opus";
import { mediaKindFor } from "@/server/whatsapp/rules";
import { saveFile, WaError } from "@/server/whatsapp/store";

/**
 * Envio de arquivos em partes de até 4 MB (a Vercel limita cada requisição a ~4,5 MB):
 *   POST ?op=init     {filename, mime, size}        → {id, partSize, parts}
 *   POST ?op=part&id=…&idx=N   (corpo = bytes)       → {ok}
 *   POST ?op=complete&id=…[&voice=1]                → {fileId, mime, size, filename, kind}
 * Áudio gravado no Chrome (WebM) vira OGG/Opus para chegar como mensagem de voz.
 */
export const maxDuration = 60;
const PART = 4 * 1024 * 1024 - 64 * 1024;
const MAX = 100 * 1024 * 1024;

export async function POST(req: Request) {
  try {
    const ctx = await waContext();
    const url = new URL(req.url);
    const op = url.searchParams.get("op");

    if (op === "init") {
      const b = (await req.json()) as { filename?: string; mime?: string; size?: number };
      const size = Number(b.size);
      if (!Number.isFinite(size) || size <= 0) throw new WaError("Arquivo vazio");
      if (size > MAX) throw new WaError("Arquivo maior que 100 MB (limite do WhatsApp)");
      const filename = String(b.filename || "arquivo").replace(/[\\/\0]/g, "_").slice(0, 180);
      const mime = String(b.mime || "application/octet-stream").slice(0, 120);
      const parts = Math.ceil(size / PART);
      const [u] = await db.insert(waUploads).values({ affiliateId: ctx.affiliateId, userId: ctx.userId, filename, mimeType: mime, size, parts }).returning({ id: waUploads.id });
      return Response.json({ id: u.id, partSize: PART, parts });
    }

    const id = url.searchParams.get("id") ?? "";
    if (!/^[0-9a-f-]{36}$/i.test(id)) throw new WaError("Envio não encontrado");
    const [up] = await db.select().from(waUploads).where(and(eq(waUploads.id, id), eq(waUploads.affiliateId, ctx.affiliateId), eq(waUploads.userId, ctx.userId)));
    if (!up) throw new WaError("Envio não encontrado ou expirado");

    if (op === "part") {
      const idx = Number(url.searchParams.get("idx"));
      if (!Number.isInteger(idx) || idx < 0 || idx >= up.parts) throw new WaError("Parte inválida");
      const data = Buffer.from(await req.arrayBuffer());
      if (!data.length || data.length > PART) throw new WaError("Parte com tamanho inválido");
      await db.insert(waUploadParts).values({ uploadId: id, idx, data }).onConflictDoUpdate({ target: [waUploadParts.uploadId, waUploadParts.idx], set: { data } });
      return Response.json({ ok: true });
    }

    if (op === "complete") {
      const parts = await db.select().from(waUploadParts).where(eq(waUploadParts.uploadId, id)).orderBy(waUploadParts.idx);
      if (parts.length !== up.parts || parts.some((p, i) => p.idx !== i)) throw new WaError("O envio do arquivo ficou incompleto. Tente de novo.");
      let data: Buffer = Buffer.concat(parts.map((p) => p.data));
      if (data.length !== up.size) throw new WaError("O arquivo chegou com tamanho diferente. Tente de novo.");
      let mime = up.mimeType.split(";")[0].trim().toLowerCase();
      let filename = up.filename;
      const voice = url.searchParams.get("voice") === "1";
      let duration: number | null = null;
      if (voice && (mime === "audio/webm" || mime === "video/webm" || isWebm(data))) {
        data = webmToOgg(data);
        mime = "audio/ogg";
        filename = filename.replace(/\.(webm|weba)$/i, "") + ".ogg";
        duration = oggDuration(data);
      } else if (voice && mime === "audio/ogg") duration = oggDuration(data);
      if (mime === "audio/x-m4a" || mime === "audio/m4a") mime = "audio/mp4";
      // confere o tipo antes de guardar: um arquivo recusado não fica ocupando espaço
      const k = mediaKindFor(mime, data.length);
      if (k.error) {
        await db.delete(waUploads).where(eq(waUploads.id, id));
        throw new WaError(k.error);
      }
      const fileId = await db.transaction(async (tx) => {
        const fid = await saveFile(tx, ctx.affiliateId, { data, mime, filename, userId: ctx.userId });
        await tx.delete(waUploads).where(eq(waUploads.id, id));
        return fid;
      });
      return Response.json({ fileId, mime, size: data.length, filename, kind: voice && mime === "audio/ogg" ? "audio" : k.kind, duration });
    }
    throw new WaError("Operação inválida");
  } catch (e) {
    return jsonError(e);
  }
}

/** Limpeza de envios abandonados (também feita pelo agendador). */
export async function DELETE() {
  try {
    const ctx = await waContext();
    await db.execute(sql`delete from wa_uploads where user_id = ${ctx.userId} and created_at < now() - interval '1 hour'`);
    return Response.json({ ok: true });
  } catch (e) {
    return jsonError(e);
  }
}
