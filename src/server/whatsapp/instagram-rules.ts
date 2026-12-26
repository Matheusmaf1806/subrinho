/**
 * Direct do Instagram: leitura do aviso da Meta (objeto "instagram") e regras do canal. Puro (sem banco).
 *
 * O Instagram entra na caixa de entrada como mais uma "conta": phoneNumberId = "ig:<id do Instagram>" e o
 * contato com waId = "ig:<id do cliente>" (IGSID, o id que a página enxerga). Assim conversa, IA, horário
 * e boas-vindas reaproveitam o que já existe para o WhatsApp.
 */
import type { InboundMedia, InboundMessage, StatusUpdate } from "./parse";

export const IG_PREFIX = "ig:";
export const igKey = (id: string) => `${IG_PREFIX}${id}`;
export const isInstagramId = (waId: string | null | undefined) => !!waId && waId.startsWith(IG_PREFIX);
export const igRawId = (waId: string) => (isInstagramId(waId) ? waId.slice(IG_PREFIX.length) : waId);

/** A Meta recusa texto acima de 1.000 bytes no Direct. */
export const IG_TEXT_LIMIT = 1000;
export const igTextTooLong = (text: string) => Buffer.byteLength(text, "utf8") > IG_TEXT_LIMIT;

/** Tipos que dá para mandar pelo Direct (o resto é só do WhatsApp). */
export const IG_SENDABLE = ["text", "image", "video", "audio", "document"] as const;

/** Tamanho e formato aceitos pela Meta para anexos do Direct. */
export function igAttachmentProblem(type: string, mime: string, size: number): string | null {
  const m = mime.split(";")[0].toLowerCase();
  const mb = size / (1024 * 1024);
  if (type === "image") {
    if (!["image/png", "image/jpeg", "image/gif"].includes(m)) return "O Instagram só aceita fotos em PNG, JPG ou GIF";
    if (mb > 8) return "Foto grande demais para o Instagram (máximo de 8 MB)";
    return null;
  }
  if (type === "video") {
    if (!["video/mp4", "video/ogg", "video/avi", "video/x-msvideo", "video/quicktime", "video/webm"].includes(m)) return "O Instagram só aceita vídeos em MP4, MOV, AVI, OGG ou WEBM";
  } else if (type === "audio") {
    if (!["audio/aac", "audio/mp4", "audio/x-m4a", "audio/m4a", "audio/wav", "audio/x-wav", "audio/wave"].includes(m)) return "O Instagram só aceita áudio em AAC, M4A, WAV ou MP4";
  } else if (type === "document") {
    if (m !== "application/pdf") return "O Instagram só aceita documentos em PDF";
  } else return "O Instagram não aceita este tipo de anexo";
  if (mb > 25) return "Arquivo grande demais para o Instagram (máximo de 25 MB)";
  return null;
}

/** Tipo de anexo na API do Direct. */
export const igAttachmentType = (type: string) => (type === "document" ? "file" : type);

export type IgEvent = InboundMessage | StatusUpdate;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const SHARE_LABEL: Record<string, string> = {
  share: "Compartilhou uma publicação",
  ig_post: "Compartilhou uma publicação",
  reel: "Compartilhou um reel",
  ig_reel: "Compartilhou um reel",
  story_mention: "Mencionou você nos stories",
  ephemeral: "Mandou uma foto temporária (só abre no app do Instagram)",
};

function readAttachment(a: Any): { type: string; body: string | null; media: InboundMedia | null; payload: Record<string, unknown> | null } {
  const kind = String(a?.type ?? "");
  const url = typeof a?.payload?.url === "string" ? a.payload.url : null;
  if (kind === "image" || kind === "video" || kind === "audio" || kind === "file") {
    if (!url) return { type: "text", body: "Anexo que o Instagram não deixou baixar", media: null, payload: null };
    return { type: kind === "file" ? "document" : kind, body: null, media: { id: url, mime: null }, payload: null };
  }
  if (kind === "like_heart") return { type: "text", body: "❤️", media: null, payload: null };
  const label = SHARE_LABEL[kind] ?? "Mandou algo que só abre no app do Instagram";
  return { type: "text", body: url && kind !== "ephemeral" ? `${label}\n${url}` : label, media: null, payload: { igAttachment: kind, ...(url ? { url } : {}) } };
}

/** Anúncio de clique para o Direct: no formato que a origem do contato já entende. */
function readReferral(r: Any): Record<string, unknown> | null {
  if (!r || typeof r !== "object") return null;
  const id = r.ad_id ?? r.ads_context_data?.ad_id ?? null;
  if (!id) return null;
  return { source_type: "ad", source_id: String(id), headline: r.ads_context_data?.ad_title ?? null, ref: r.ref ?? null, source: r.source ?? null };
}

/** Transforma o JSON do aviso em eventos simples. Ignora o que não é do Instagram. */
export function parseInstagram(body: unknown): IgEvent[] {
  const b = body as Any;
  if (!b || b.object !== "instagram" || !Array.isArray(b.entry)) return [];
  const out: IgEvent[] = [];
  for (const entry of b.entry) {
    const igId = entry?.id != null ? String(entry.id) : "";
    if (!igId || !Array.isArray(entry.messaging)) continue;
    for (const ev of entry.messaging) {
      const sender = ev?.sender?.id != null ? String(ev.sender.id) : "";
      // o que a própria conta mandou (pelo app ou por aqui) volta como eco: não entra de novo
      if (!sender || sender === igId) continue;
      const at = new Date(Number(ev.timestamp) || Date.now());
      const base = { kind: "message" as const, phoneNumberId: igKey(igId), from: igKey(sender), profileName: null, timestamp: at, forwarded: false, replyToWaId: null, referral: null, reaction: null };

      if (ev.read?.mid) {
        out.push({ kind: "status", phoneNumberId: igKey(igId), waMessageId: String(ev.read.mid), status: "read", timestamp: at, recipient: igKey(sender), error: null, pricing: null });
        continue;
      }
      if (ev.reaction?.mid) {
        const r = ev.reaction;
        const emoji = r.action === "unreact" ? "" : String(r.emoji ?? (r.reaction === "love" ? "❤️" : "👍"));
        out.push({ ...base, waMessageId: `igr:${r.mid}:${sender}:${at.getTime()}`, type: "reaction", body: emoji || null, media: null, payload: null, reaction: { messageId: String(r.mid), emoji } });
        continue;
      }
      if (ev.postback?.mid || ev.postback?.title) {
        const p = ev.postback;
        out.push({ ...base, waMessageId: String(p.mid ?? `igp:${sender}:${at.getTime()}`), type: "button", body: p.title ?? null, media: null, payload: p.payload ? { button: p.payload } : null });
        continue;
      }
      const m = ev.message;
      if (!m?.mid || m.is_echo || m.is_deleted) continue;
      const mid = String(m.mid);
      const referral = readReferral(m.referral ?? ev.referral);
      const replyTo = m.reply_to?.mid ? String(m.reply_to.mid) : null;
      const story = m.reply_to?.story;
      const extra: Record<string, unknown> = {};
      if (story) extra.story = { id: story.id ?? null, url: story.url ?? null };
      if (m.quick_reply?.payload) extra.button = m.quick_reply.payload;
      const prefix = story ? "Respondeu ao seu story" : null;

      if (m.is_unsupported) {
        out.push({ ...base, waMessageId: mid, type: "text", body: "Mensagem que o Instagram só mostra no app", media: null, payload: Object.keys(extra).length ? extra : null, referral, replyToWaId: replyTo });
        continue;
      }
      const atts: Any[] = Array.isArray(m.attachments) ? m.attachments : [];
      const text = typeof m.text === "string" ? m.text : null;
      if (text != null || !atts.length) {
        const bodyText = [prefix, text].filter(Boolean).join(": ") || "Mensagem";
        out.push({ ...base, waMessageId: mid, type: "text", body: bodyText, media: null, payload: Object.keys(extra).length ? extra : null, referral, replyToWaId: replyTo });
      }
      atts.forEach((a, i) => {
        const r = readAttachment(a);
        // mais de um anexo na mesma mensagem: um balão por anexo (o primeiro fica com o id original)
        const id = text == null && i === 0 ? mid : `${mid}:${i + 1}`;
        const payload = { ...extra, ...(r.payload ?? {}) };
        out.push({ ...base, waMessageId: id, type: r.type, body: text == null && i === 0 && prefix ? [prefix, r.body].filter(Boolean).join(": ") : r.body, media: r.media, payload: Object.keys(payload).length ? payload : null, referral: i === 0 ? referral : null, replyToWaId: replyTo });
      });
    }
  }
  return out;
}

/** Como o contato do Instagram aparece onde o WhatsApp mostraria o telefone. */
export function igHandle(username: string | null | undefined): string {
  return username ? `@${username.replace(/^@/, "")}` : "Instagram";
}
