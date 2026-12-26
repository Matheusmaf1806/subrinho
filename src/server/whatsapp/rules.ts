/**
 * Regras puras do WhatsApp (sem banco nem Node, valem também no navegador): números, janela de 24 h, horário de
 * atendimento, palavras de descadastro e variáveis. Tudo aqui é testado em tests/whatsapp-rules.test.ts.
 */
import type { WaBusinessHours, WaCondition } from "@/server/db/whatsapp-schema";

// ───────────── Números ─────────────

/** Só dígitos, com DDI. Números brasileiros sem DDI ganham 55. Devolve null se não parecer telefone. */
export function normalizeWaId(input: string | null | undefined, defaultCountry = "55"): string | null {
  if (!input) return null;
  const trimmed = input.trim();
  let d = trimmed.replace(/\D/g, "");
  const intl = trimmed.startsWith("+") || d.startsWith("00");
  if (d.startsWith("00")) d = d.slice(2);
  if (!intl) {
    // número nacional: tira o 0 de longa distância ("(011) 98765-4321") e põe o DDI
    d = d.replace(/^0+/, "");
    if (defaultCountry === "55") {
      if (d.length === 10 || d.length === 11) d = "55" + d;
      // sem DDD ("98765-4321") não dá para saber a cidade: melhor recusar do que criar contato que nunca recebe
      else if (d.length < 12) return null;
    } else if (d.length === 10 || d.length === 11) d = defaultCountry + d;
  }
  if (d.length < 8 || d.length > 15) return null;
  return d;
}

/**
 * Variantes de um número brasileiro de celular com e sem o 9º dígito. A Meta às vezes informa o
 * wa_id sem o 9 (contas antigas): sem isso o mesmo cliente viraria dois contatos.
 */
export function brVariants(waId: string): string[] {
  const m = waId.match(/^55(\d{2})(\d{8,9})$/);
  if (!m) return [waId];
  const [, ddd, rest] = m;
  if (rest.length === 9 && rest.startsWith("9")) return [waId, `55${ddd}${rest.slice(1)}`];
  if (rest.length === 8 && /^[6-9]/.test(rest)) return [waId, `55${ddd}9${rest}`];
  return [waId];
}

/** +55 11 98765-4321 */
export function formatPhone(waId: string | null | undefined): string {
  if (!waId) return "";
  if (waId.startsWith("ig:")) return "Instagram";
  const m = waId.match(/^55(\d{2})(\d{4,5})(\d{4})$/);
  if (m) return `+55 ${m[1]} ${m[2]}-${m[3]}`;
  return `+${waId}`;
}

// ───────────── Janela de 24 h ─────────────

export const WINDOW_MS = 24 * 60 * 60 * 1000;

export function windowOpen(lastInboundAt: Date | string | null | undefined, now = new Date()): boolean {
  if (!lastInboundAt) return false;
  return now.getTime() - new Date(lastInboundAt).getTime() < WINDOW_MS;
}

/** Quanto falta para a janela fechar (ms), ou 0 se fechada. */
export function windowRemaining(lastInboundAt: Date | string | null | undefined, now = new Date()): number {
  if (!lastInboundAt) return 0;
  return Math.max(0, WINDOW_MS - (now.getTime() - new Date(lastInboundAt).getTime()));
}

// ───────────── Horário de atendimento ─────────────

function localParts(date: Date, tz: string) {
  const f = new Intl.DateTimeFormat("en-US", { timeZone: tz, hourCycle: "h23", weekday: "short", hour: "2-digit", minute: "2-digit", year: "numeric", month: "2-digit", day: "2-digit" });
  const p = Object.fromEntries(f.formatToParts(date).map((x) => [x.type, x.value]));
  const dow = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(p.weekday);
  return { dow, minutes: Number(p.hour) * 60 + Number(p.minute) };
}

export function isWithinHours(hours: WaBusinessHours | null | undefined, tz: string, now = new Date()): boolean {
  if (!hours) return true;
  const { dow, minutes } = localParts(now, tz);
  return (hours[String(dow)] ?? []).some((r) => minutes >= r.from && minutes < r.to);
}

/** Próximo instante em que o atendimento abre (ou `now` se já está aberto). null se nunca abre. */
export function nextOpening(hours: WaBusinessHours | null | undefined, tz: string, now = new Date()): Date | null {
  if (!hours || isWithinHours(hours, tz, now)) return now;
  if (!Object.values(hours).some((r) => r?.length)) return null;
  // anda de minuto em minuto seria caro; anda de 5 em 5 por até 8 dias e refina
  const step = 5 * 60_000;
  let t = new Date(Math.ceil(now.getTime() / step) * step);
  for (let i = 0; i < (8 * 24 * 60) / 5; i++) {
    if (isWithinHours(hours, tz, t)) return t;
    t = new Date(t.getTime() + step);
  }
  return null;
}

export const WEEKDAYS = ["Domingo", "Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado"];

export function minutesToHHMM(m: number): string {
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
}

export function hhmmToMinutes(s: string): number | null {
  const m = s.trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return null;
  const v = Number(m[1]) * 60 + Number(m[2]);
  return Number(m[1]) <= 24 && Number(m[2]) < 60 && v <= 1440 ? v : null;
}

// ───────────── Descadastro ─────────────

export function keywordList(csv: string | null | undefined): string[] {
  return (csv ?? "")
    .split(/[,;\n]/)
    .map((s) => normalizeText(s))
    .filter(Boolean);
}

/** Minúsculas, sem acento e sem pontuação nas pontas. */
export function normalizeText(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/^[\s\p{P}\p{S}]+|[\s\p{P}\p{S}]+$/gu, "")
    .replace(/\s+/g, " ");
}

/** A mensagem inteira é uma das palavras (evita descadastrar quem escreveu "não quero sair do hotel"). */
export function matchesKeyword(text: string | null | undefined, csv: string | null | undefined): boolean {
  if (!text) return false;
  const t = normalizeText(text);
  return !!t && keywordList(csv).includes(t);
}

export function keywordTrigger(text: string | null | undefined, keywords: string[], match: "exact" | "contains"): boolean {
  if (!text) return false;
  const t = normalizeText(text);
  const ks = keywords.map(normalizeText).filter(Boolean);
  return match === "exact" ? ks.includes(t) : ks.some((k) => t.includes(k));
}

/** Alguma das palavras ou frases aparece inteira no texto (sem pegar "pessoa" dentro de "pessoas"). */
export function mentionsKeyword(text: string | null | undefined, csv: string | null | undefined): boolean {
  if (!text) return false;
  const t = ` ${normalizeText(text).replace(/[^a-z0-9]+/g, " ")} `;
  return keywordList(csv).some((k) => {
    const n = normalizeText(k).replace(/[^a-z0-9]+/g, " ").trim();
    return !!n && t.includes(` ${n} `);
  });
}

// ───────────── Variáveis ─────────────

export type ContactVars = { name?: string | null; profileName?: string | null; waId?: string | null; email?: string | null; custom?: Record<string, string> | null; agentName?: string | null; agencyName?: string | null };

export function firstName(s: string | null | undefined): string {
  return (s ?? "").trim().split(/\s+/)[0] ?? "";
}

/** Valor de um campo do contato: name, first_name, phone, email, agent, agency, custom:<chave>. */
export function contactField(field: string, c: ContactVars): string {
  const name = c.name || c.profileName || "";
  switch (field) {
    case "name":
      return name;
    case "first_name":
      return firstName(name);
    case "phone":
      return formatPhone(c.waId);
    case "email":
      return c.email ?? "";
    case "agent":
      return c.agentName ?? "";
    case "agency":
      return c.agencyName ?? "";
    default:
      if (field.startsWith("custom:")) return c.custom?.[field.slice(7)] ?? "";
      return "";
  }
}

/** Nomes em português aceitos nas variáveis. */
const VAR_ALIASES: Record<string, string> = { primeiro_nome: "first_name", nome: "name", telefone: "phone", agencia: "agency", atendente: "agent" };
const KNOWN_VARS = new Set(["first_name", "name", "phone", "email", "agent", "agency"]);

/**
 * Troca {{primeiro_nome}}, {{nome}}, {{custom.chave}} ou só {{chave}} (campo do contato) no texto
 * das respostas rápidas e automações. Também aceita os nomes em inglês ({{first_name}}…).
 */
export function renderVars(text: string, c: ContactVars): string {
  return text.replace(/\{\{\s*([a-z_][a-z0-9_]*(?:[.:][a-z0-9_]+)?)\s*\}\}/gi, (m, key: string) => {
    let k = key.toLowerCase().replace(/^custom\./, "custom:");
    k = VAR_ALIASES[k] ?? k;
    if (!KNOWN_VARS.has(k) && !k.startsWith("custom:")) {
      // campo personalizado pelo nome da chave; variável desconhecida fica como está
      if (c.custom && k in c.custom) k = `custom:${k}`;
      else return k === "abre" ? m : "";
    }
    return contactField(k, c);
  });
}

export const VARIABLES: { key: string; label: string }[] = [
  { key: "first_name", label: "Primeiro nome" },
  { key: "name", label: "Nome completo" },
  { key: "phone", label: "Telefone" },
  { key: "email", label: "E-mail" },
  { key: "agent", label: "Nome do atendente" },
  { key: "agency", label: "Nome da agência" },
];

// ───────────── Condições das automações ─────────────

export type ConditionContext = {
  tagIds: string[];
  stageId: string | null;
  repliedSinceStart: boolean;
  windowOpen: boolean;
  withinHours: boolean;
  assigned: boolean;
  custom: Record<string, string>;
};

export function evalCondition(c: WaCondition, ctx: ConditionContext): boolean {
  switch (c.field) {
    case "tag":
      return c.op === "has" ? ctx.tagIds.includes(c.tagId) : !ctx.tagIds.includes(c.tagId);
    case "stage":
      return c.op === "is" ? ctx.stageId === c.stageId : ctx.stageId !== c.stageId;
    case "replied":
      return c.op === "yes" ? ctx.repliedSinceStart : !ctx.repliedSinceStart;
    case "window":
      return c.op === "open" ? ctx.windowOpen : !ctx.windowOpen;
    case "hours":
      return c.op === "open" ? ctx.withinHours : !ctx.withinHours;
    case "assigned":
      return c.op === "yes" ? ctx.assigned : !ctx.assigned;
    case "custom": {
      const v = (ctx.custom[c.key] ?? "").trim();
      const want = (c.value ?? "").trim();
      if (c.op === "empty") return !v;
      if (c.op === "not_empty") return !!v;
      if (c.op === "equals") return normalizeText(v) === normalizeText(want);
      if (c.op === "not_equals") return normalizeText(v) !== normalizeText(want);
      return normalizeText(v).includes(normalizeText(want));
    }
  }
}

// ───────────── Limites da Meta ─────────────

/** Contatos únicos por 24 h em conversas iniciadas pela empresa, por faixa. */
export function tierLimit(tier: string | null | undefined): number {
  const map: Record<string, number> = { TIER_50: 50, TIER_250: 250, TIER_1K: 1000, TIER_2K: 2000, TIER_10K: 10_000, TIER_100K: 100_000, TIER_UNLIMITED: Number.POSITIVE_INFINITY };
  return map[tier ?? ""] ?? 250;
}

export function tierLabel(tier: string | null | undefined): string {
  const n = tierLimit(tier);
  return Number.isFinite(n) ? `${n.toLocaleString("pt-BR")} contatos/24 h` : "Ilimitado";
}

export const QUALITY_LABEL: Record<string, { label: string; tone: "success" | "warning" | "danger" | "neutral" }> = {
  GREEN: { label: "Alta", tone: "success" },
  HIGH: { label: "Alta", tone: "success" },
  YELLOW: { label: "Média", tone: "warning" },
  MEDIUM: { label: "Média", tone: "warning" },
  RED: { label: "Baixa", tone: "danger" },
  LOW: { label: "Baixa", tone: "danger" },
  UNKNOWN: { label: "Sem nota", tone: "neutral" },
};

// ───────────── Mídia ─────────────

/** Tipos e tamanhos aceitos pela Cloud API para envio. */
export const MEDIA_LIMITS = {
  image: { max: 5 * 1024 * 1024, mimes: ["image/jpeg", "image/png"] },
  video: { max: 16 * 1024 * 1024, mimes: ["video/mp4", "video/3gpp"] },
  audio: { max: 16 * 1024 * 1024, mimes: ["audio/aac", "audio/amr", "audio/mpeg", "audio/mp4", "audio/ogg"] },
  sticker: { max: 500 * 1024, mimes: ["image/webp"] },
  document: { max: 100 * 1024 * 1024, mimes: [] as string[] },
} as const;

export type MediaKind = keyof typeof MEDIA_LIMITS;

/** Decide como mandar um arquivo: foto/vídeo/áudio/figurinha quando a Meta aceita o formato, senão documento. */
export function mediaKindFor(mime: string, size: number): { kind: MediaKind; error?: string } {
  const base = mime.split(";")[0].trim().toLowerCase();
  for (const k of ["image", "video", "audio", "sticker"] as const) {
    const lim = MEDIA_LIMITS[k];
    if ((lim.mimes as readonly string[]).includes(base)) {
      if (size <= lim.max) return { kind: k };
      if (k === "image" || k === "video") break; // grande demais: vai como documento
    }
  }
  if (size > MEDIA_LIMITS.document.max) return { kind: "document", error: "Arquivo maior que 100 MB (limite do WhatsApp)" };
  return { kind: "document" };
}

export function humanSize(bytes: number | null | undefined): string {
  if (!bytes) return "";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1).replace(".", ",")} MB`;
}

/** Texto sem a marcação do WhatsApp (*negrito*, _itálico_, ~riscado~, ```mono```). */
export function stripWaFormatting(t: string): string {
  return t.replace(/```([\s\S]*?)```/g, "$1").replace(/(^|[\s([{"'.,!?;:])([*_~`])([^*_~`\n]+?)\2(?=$|[\s)\]}"'.,!?;:])/g, "$1$3");
}

/** Prévia para notificações: como a da lista, sem asteriscos. */
export function plainPreview(type: string, body: string | null | undefined): string {
  return stripWaFormatting(previewOf(type, body)).slice(0, 180);
}

// ───────────── Álbum (fotos e vídeos mandados juntos) ─────────────
// A Meta manda antes um aviso "unsupported" do tipo album, sem conteúdo, e depois cada mídia como mensagem
// normal. O aviso só interessa se as mídias não chegarem.

export const ALBUM_PREVIEW = "📷 Álbum";
export const ALBUM_WINDOW_MS = 2 * 60_000;
const ALBUM_WAIT_MS = 60_000;

export const isAlbumMedia = (type: string) => type === "image" || type === "video";

export function isAlbumMarker(type: string, payload: unknown): boolean {
  return type === "unsupported" && (payload as { unsupported?: unknown } | null)?.unsupported === "album";
}

/** Avisos gravados antes de guardarmos o tipo: só o código 131051, que também vale para outros casos. */
function maybeAlbumMarker(type: string, payload: unknown): boolean {
  const p = payload as { unsupported?: unknown; error?: { code?: unknown } | null } | null;
  return type === "unsupported" && !!p && !("unsupported" in p) && Number(p.error?.code) === 131051;
}

/** Tira da conversa os avisos de álbum cujas mídias chegaram (ou ainda podem estar chegando). */
export function withoutAlbumMarkers<T extends { direction: string; type: string; payload: unknown; at: Date | string }>(rows: T[], now = Date.now()): T[] {
  const time = (r: T) => new Date(r.at).getTime();
  return rows.filter((m) => {
    if (m.direction !== "IN") return true;
    const album = isAlbumMarker(m.type, m.payload);
    if (!album && !maybeAlbumMarker(m.type, m.payload)) return true;
    if ((m.payload as { albumArrived?: boolean }).albumArrived) return false;
    if (album && now - time(m) < ALBUM_WAIT_MS) return false;
    return !rows.some((x) => x.direction === "IN" && isAlbumMedia(x.type) && Math.abs(time(x) - time(m)) <= ALBUM_WINDOW_MS);
  });
}

/** Prévia curta para a lista de conversas. */
export function previewOf(type: string, body: string | null | undefined, extra?: { filename?: string | null; emoji?: string | null }): string {
  const t = (body ?? "").replace(/\s+/g, " ").trim();
  switch (type) {
    case "text":
    case "note":
    case "button":
    case "interactive":
    case "template":
      return t || "Mensagem";
    case "image":
      return t ? `📷 ${t}` : "📷 Foto";
    case "video":
      return t ? `🎥 ${t}` : "🎥 Vídeo";
    case "audio":
      return "🎤 Áudio";
    case "document":
      return `📄 ${extra?.filename || t || "Documento"}`;
    case "sticker":
      return "Figurinha";
    case "location":
      return `📍 ${t || "Localização"}`;
    case "contacts":
      return `👤 ${t || "Contato"}`;
    case "reaction":
      return `Reagiu ${extra?.emoji ?? ""}`.trim();
    default:
      return t || "Mensagem não suportada";
  }
}

// ───────────── Pesquisa de satisfação (CSAT) ─────────────

export const CSAT_OPTIONS: { score: number; title: string; label: string }[] = [
  { score: 5, title: "⭐⭐⭐⭐⭐", label: "Excelente" },
  { score: 4, title: "⭐⭐⭐⭐", label: "Bom" },
  { score: 3, title: "⭐⭐⭐", label: "Regular" },
  { score: 2, title: "⭐⭐", label: "Ruim" },
  { score: 1, title: "⭐", label: "Péssimo" },
];

/** Lista interativa da pesquisa (até 10 linhas, título até 24 caracteres). */
export function csatInteractive(question: string): Record<string, unknown> {
  return {
    type: "list",
    body: { text: question.slice(0, 1024) },
    footer: { text: "Toque em Avaliar e escolha uma nota" },
    action: { button: "Avaliar", sections: [{ title: "Sua nota", rows: CSAT_OPTIONS.map((o) => ({ id: `csat_${o.score}`, title: o.title, description: o.label })) }] },
  };
}

/**
 * Lê a resposta do cliente à pesquisa: o item da lista, um número de 1 a 5 ou estrelas.
 * Na etapa de comentário, qualquer texto vira o comentário. Devolve null quando não é resposta.
 */
export function readCsatReply(stage: string | null | undefined, msg: { type: string; body: string | null; payload: Record<string, unknown> | null }): { score?: number; comment?: string } | null {
  if (stage === "ASKED") {
    const id = typeof msg.payload?.id === "string" ? msg.payload.id : "";
    const m = /^csat_([1-5])$/.exec(id);
    if (m) return { score: Number(m[1]) };
    if (msg.type !== "text" && msg.type !== "button") return null;
    const t = (msg.body ?? "").trim();
    if (/^[1-5]$/.test(t)) return { score: Number(t) };
    const stars = [...t].filter((c) => c === "⭐" || c === "★").length;
    if (stars >= 1 && stars <= 5 && t.replace(/[⭐★\s\uFE0F]/g, "") === "") return { score: stars };
    return null;
  }
  if (stage === "COMMENT") {
    if (msg.type !== "text") return null;
    const t = (msg.body ?? "").trim();
    // cara de pedido novo (pergunta, saudação, "quero cotar..."): não é comentário, a conversa reabre
    if (/\?/.test(t) || /^(oi|ol[áa]|bom dia|boa tarde|boa noite|e a[íi])\b/i.test(t) || /\b(quero|queria|preciso|gostaria|or[çc]amento|cota[çcr]|reserv|pacote|passage)/i.test(t)) return null;
    return t.length >= 2 ? { comment: t.slice(0, 2000) } : null;
  }
  return null;
}

// ───────────── Agente de IA ─────────────

export type AiMode = "ALWAYS" | "OUT_OF_HOURS" | "UNASSIGNED";

/** O modo escolhido deixa a IA atender agora? */
export function aiModeAllows(mode: string, ctx: { withinHours: boolean; assigneeId: string | null }): boolean {
  if (mode === "OUT_OF_HOURS") return !ctx.withinHours;
  if (mode === "UNASSIGNED") return !ctx.assigneeId;
  return true;
}

/** Como uma mensagem aparece no histórico que a IA lê (sem mídia: só a indicação e a legenda). */
export function aiTranscriptLine(type: string, body: string | null | undefined, filename?: string | null): string {
  const b = (body ?? "").trim();
  const tag: Record<string, string> = {
    image: "[foto]",
    video: "[vídeo]",
    audio: "[áudio de voz, sem transcrição]",
    document: `[documento${filename ? ` ${filename}` : ""}]`,
    sticker: "[figurinha]",
    location: "[localização]",
    contacts: "[contato]",
    template: "",
    interactive: "",
    button: "",
    order: "[pedido pelo catálogo]",
    unsupported: "[mensagem que o WhatsApp não mostra]",
  };
  const t = tag[type];
  if (t === undefined || !t) return b;
  return b ? `${t} ${b}` : t;
}
