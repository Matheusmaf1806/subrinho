/**
 * Direct do Instagram: leitura do aviso da Meta (objeto "instagram") e regras do canal. Puro (sem banco).
 *
 * O Instagram entra na caixa de entrada como mais uma "conta": phoneNumberId = "ig:<id do Instagram>" e o
 * contato com waId = "ig:<id do cliente>" (IGSID, o id que a página enxerga). Assim conversa, IA, horário
 * e boas-vindas reaproveitam o que já existe para o WhatsApp.
 */
import type { InboundMedia, InboundMessage, StatusUpdate } from "./parse";
import { keywordTrigger } from "./rules";
import type { WaCommentTrigger } from "@/server/db/whatsapp-schema";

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

// ───────────── Comentários (automação "comentou → Direct") ─────────────

export type IgComment = {
  /** Conta do Instagram que recebeu o comentário (como no phoneNumberId: "ig:<id>"). */
  phoneNumberId: string;
  commentId: string;
  mediaId: string | null;
  /** REELS, FEED, STORY, AD... (como a Meta manda) */
  mediaType: string | null;
  fromId: string | null;
  username: string | null;
  text: string;
  /** Resposta a outro comentário. */
  parentId: string | null;
  at: Date;
};

/** Comentários do aviso do Instagram (entry[].changes com field "comments"). Ignora os da própria conta. */
export function parseInstagramComments(body: unknown): IgComment[] {
  const b = body as Any;
  if (!b || b.object !== "instagram" || !Array.isArray(b.entry)) return [];
  const out: IgComment[] = [];
  for (const entry of b.entry) {
    const igId = entry?.id != null ? String(entry.id) : "";
    if (!igId || !Array.isArray(entry.changes)) continue;
    for (const ch of entry.changes) {
      if (ch?.field !== "comments") continue;
      const v = ch.value ?? {};
      const commentId = v.id != null ? String(v.id) : "";
      const fromId = v.from?.id != null ? String(v.from.id) : null;
      if (!commentId || fromId === igId) continue; // a resposta pública da própria conta também gera aviso
      out.push({
        phoneNumberId: igKey(igId),
        commentId,
        mediaId: v.media?.id != null ? String(v.media.id) : null,
        mediaType: typeof v.media?.media_product_type === "string" ? v.media.media_product_type : null,
        fromId,
        username: typeof v.from?.username === "string" ? v.from.username : null,
        text: typeof v.text === "string" ? v.text : "",
        parentId: v.parent_id != null ? String(v.parent_id) : null,
        at: entry.time ? new Date(Number(entry.time) * (Number(entry.time) > 1e12 ? 1 : 1000)) : new Date(),
      });
    }
  }
  return out;
}

/** O comentário vale para a automação? (post escolhido e palavra-chave) */
export function commentMatches(t: { mediaIds?: string[]; match?: "any" | "contains" | "exact"; keywords?: string[] }, c: { mediaId: string | null; text: string }): boolean {
  const media = (t.mediaIds ?? []).filter(Boolean);
  if (media.length && (!c.mediaId || !media.includes(c.mediaId))) return false;
  if (!t.match || t.match === "any") return true;
  return keywordTrigger(c.text, t.keywords ?? [], t.match);
}

/** Uma das respostas públicas, sorteada (a Meta trata respostas sempre iguais como spam). */
export function pickReply(list: string[], rand: () => number = Math.random): string | null {
  const ok = list.map((x) => x.trim()).filter(Boolean);
  return ok.length ? ok[Math.min(ok.length - 1, Math.floor(rand() * ok.length))] : null;
}

/** Uma resposta privada por comentário, até 7 dias depois dele (regra da Meta). */
export const IG_PRIVATE_REPLY_DAYS = 7;

const httpsUrl = (u: unknown) => (typeof u === "string" && /^https:\/\/\S+$/.test(u) && u.length <= 2000 ? u : null);

/** Confere e limpa o gatilho "Comentou no Instagram" vindo da tela. Devolve o erro em português, se houver. */
export function normalizeCommentTrigger(t: Partial<WaCommentTrigger>): { trigger: WaCommentTrigger } | { error: string } {
  const match = t.match === "contains" || t.match === "exact" ? t.match : "any";
  const keywords = (Array.isArray(t.keywords) ? t.keywords : []).map((k) => String(k).trim().slice(0, 60)).filter(Boolean).slice(0, 20);
  if (match !== "any" && !keywords.length) return { error: "Informe a palavra do comentário (ou escolha Qualquer comentário)" };
  const dm = typeof t.dm === "string" ? t.dm.trim() : "";
  if (!dm) return { error: "Escreva a mensagem que vai no Direct" };
  if (igTextTooLong(dm)) return { error: "A mensagem do Direct passa de 1.000 caracteres, o limite do Instagram" };
  const mediaIds = [...new Set((Array.isArray(t.mediaIds) ? t.mediaIds : []).map((m) => String(m).trim()).filter((m) => /^[\w-]{1,40}$/.test(m)))].slice(0, 30);
  const media = (Array.isArray(t.media) ? t.media : [])
    .filter((m) => m && mediaIds.includes(String(m.id)))
    .map((m) => ({ id: String(m.id), caption: typeof m.caption === "string" ? m.caption.slice(0, 300) : null, thumb: httpsUrl(m.thumb), permalink: httpsUrl(m.permalink) }));
  const publicReplies = (Array.isArray(t.publicReplies) ? t.publicReplies : []).map((r) => String(r).trim().slice(0, 300)).filter(Boolean).slice(0, 5);
  return { trigger: { type: "IG_COMMENT", mediaIds, media, match, keywords: match === "any" ? [] : keywords, dm, publicReplies } };
}

/** Etapas que mandam mensagem não servem depois da resposta privada: a pessoa precisa responder antes. */
export const IG_COMMENT_SEND_STEPS = ["SEND_TEXT", "SEND_TEMPLATE", "SEND_MEDIA"];
