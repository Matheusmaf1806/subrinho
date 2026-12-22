/** Chamadas da caixa de entrada ao servidor (navegador). */

export class ApiError extends Error {
  constructor(
    message: string,
    public status: number,
    public code?: string,
  ) {
    super(message);
  }
}

export async function api<T = unknown>(url: string, init?: RequestInit & { json?: unknown }): Promise<T> {
  const { json, ...rest } = init ?? {};
  let res: Response;
  try {
    res = await fetch(url, {
      ...rest,
      headers: { ...(json !== undefined ? { "Content-Type": "application/json" } : {}), ...(rest.headers ?? {}) },
      body: json !== undefined ? JSON.stringify(json) : rest.body,
      cache: "no-store",
    });
  } catch {
    throw new ApiError("Sem conexão com o servidor. Confira a internet e tente de novo.", 0);
  }
  const text = await res.text();
  let data: unknown = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = null;
  }
  if (res.status === 401) {
    window.location.href = "/afiliado/login";
    throw new ApiError("Sessão expirada", 401, "AUTH");
  }
  if (!res.ok) {
    const d = data as { error?: string; code?: string } | null;
    throw new ApiError(d?.error || `Erro ${res.status}`, res.status, d?.code);
  }
  return data as T;
}

export const convUrl = (id: string) => `/api/afiliado/whatsapp/conversations/${id}`;

export function convAction<T = { ok: boolean; error?: string | null }>(id: string, body: Record<string, unknown>) {
  return api<T>(convUrl(id), { method: "POST", json: body });
}

export function contactAction(id: string, body: Record<string, unknown>) {
  return api<{ ok: boolean }>(`/api/afiliado/whatsapp/contacts/${id}`, { method: "POST", json: body });
}

// ───────────── Envio de arquivos em partes ─────────────

export type Uploaded = { fileId: string; mime: string; size: number; filename: string; kind: "image" | "video" | "audio" | "document" | "sticker"; duration?: number | null };

export async function uploadFile(file: Blob, filename: string, opts: { voice?: boolean; onProgress?: (p: number) => void; signal?: AbortSignal } = {}): Promise<Uploaded> {
  const mime = file.type || guessMime(filename);
  const init = await api<{ id: string; partSize: number; parts: number }>("/api/afiliado/whatsapp/upload?op=init", { method: "POST", json: { filename, mime, size: file.size }, signal: opts.signal });
  try {
    for (let i = 0; i < init.parts; i++) {
      const chunk = file.slice(i * init.partSize, Math.min(file.size, (i + 1) * init.partSize));
      let tries = 0;
      for (;;) {
        try {
          await api(`/api/afiliado/whatsapp/upload?op=part&id=${init.id}&idx=${i}`, { method: "POST", body: chunk, headers: { "Content-Type": "application/octet-stream" }, signal: opts.signal });
          break;
        } catch (e) {
          if (opts.signal?.aborted || ++tries >= 3 || (e instanceof ApiError && e.status >= 400 && e.status < 500)) throw e;
          await new Promise((r) => setTimeout(r, 600 * tries));
        }
      }
      opts.onProgress?.((i + 1) / (init.parts + 0.3));
    }
    const done = await api<Uploaded>(`/api/afiliado/whatsapp/upload?op=complete&id=${init.id}${opts.voice ? "&voice=1" : ""}`, { method: "POST", signal: opts.signal });
    opts.onProgress?.(1);
    return done;
  } catch (e) {
    fetch(`/api/afiliado/whatsapp/upload?id=${init.id}`, { method: "DELETE" }).catch(() => null);
    throw e;
  }
}

function guessMime(name: string): string {
  const ext = name.split(".").pop()?.toLowerCase() ?? "";
  const map: Record<string, string> = {
    jpg: "image/jpeg",
    jpeg: "image/jpeg",
    png: "image/png",
    webp: "image/webp",
    gif: "image/gif",
    heic: "image/heic",
    mp4: "video/mp4",
    mov: "video/quicktime",
    "3gp": "video/3gpp",
    mp3: "audio/mpeg",
    m4a: "audio/mp4",
    ogg: "audio/ogg",
    opus: "audio/ogg",
    aac: "audio/aac",
    pdf: "application/pdf",
    doc: "application/msword",
    docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    xls: "application/vnd.ms-excel",
    xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    ppt: "application/vnd.ms-powerpoint",
    pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    txt: "text/plain",
    csv: "text/csv",
    zip: "application/zip",
  };
  return map[ext] ?? "application/octet-stream";
}

/**
 * A Cloud API só aceita foto JPEG/PNG até 5 MB. Converte WebP/GIF/AVIF/BMP e reduz fotos grandes
 * (lado maior até 3000 px) para JPEG no próprio navegador. HEIC (iPhone) vai como documento se o
 * navegador não souber abrir.
 */
export async function prepareImage(file: File): Promise<{ blob: Blob; name: string; converted: boolean }> {
  const t = file.type.toLowerCase();
  const isImg = t.startsWith("image/") && t !== "image/svg+xml";
  if (!isImg) return { blob: file, name: file.name, converted: false };
  const ok = (t === "image/jpeg" || t === "image/png") && file.size <= 5 * 1024 * 1024;
  if (ok) return { blob: file, name: file.name, converted: false };
  try {
    const bmp = await createImageBitmap(file);
    const scale = Math.min(1, 3000 / Math.max(bmp.width, bmp.height));
    const w = Math.max(1, Math.round(bmp.width * scale));
    const h = Math.max(1, Math.round(bmp.height * scale));
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const g = canvas.getContext("2d")!;
    g.fillStyle = "#fff";
    g.fillRect(0, 0, w, h);
    g.drawImage(bmp, 0, 0, w, h);
    bmp.close?.();
    let q = 0.88;
    let blob: Blob | null = null;
    for (let i = 0; i < 4; i++) {
      blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, "image/jpeg", q));
      if (blob && blob.size <= 5 * 1024 * 1024) break;
      q -= 0.14;
    }
    if (!blob) return { blob: file, name: file.name, converted: false };
    return { blob, name: file.name.replace(/\.[^.]+$/, "") + ".jpg", converted: true };
  } catch {
    return { blob: file, name: file.name, converted: false };
  }
}

// ───────────── Gravação de áudio ─────────────

/** Melhor formato que o navegador grava e que vira mensagem de voz no WhatsApp. */
export function recorderMime(): string | null {
  if (typeof MediaRecorder === "undefined") return null;
  for (const m of ["audio/ogg;codecs=opus", "audio/webm;codecs=opus", "audio/webm", "audio/mp4;codecs=mp4a.40.2", "audio/mp4"]) if (MediaRecorder.isTypeSupported(m)) return m;
  return "";
}

export function audioExt(mime: string) {
  if (mime.includes("ogg")) return "ogg";
  if (mime.includes("webm")) return "webm";
  if (mime.includes("mp4")) return "m4a";
  return "audio";
}
