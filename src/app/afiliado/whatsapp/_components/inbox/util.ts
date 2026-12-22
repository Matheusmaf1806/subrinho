/** Formatação da caixa de entrada (datas relativas, nomes, janela de 24 h). */
import type { Bootstrap, ConversationRow, MessageRow } from "@/lib/whatsapp-types";

const TZ = undefined; // usa o fuso do navegador do atendente

function sameDay(a: Date, b: Date) {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}

export function hhmm(iso: string | null | undefined): string {
  if (!iso) return "";
  return new Date(iso).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit", timeZone: TZ });
}

/** Lista de conversas: 14:05 · Ontem · seg. · 12/03/25 */
export function listTime(iso: string | null | undefined, now = new Date()): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (sameDay(d, now)) return hhmm(iso);
  const y = new Date(now);
  y.setDate(now.getDate() - 1);
  if (sameDay(d, y)) return "Ontem";
  if (now.getTime() - d.getTime() < 6 * 86_400_000) return d.toLocaleDateString("pt-BR", { weekday: "short" }).replace(".", "");
  return d.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", year: "2-digit" });
}

/** Momento futuro em uma frase: "hoje às 23:18", "amanhã às 09:00", "segunda às 09:00", "28/12 às 09:00". */
export function untilLabel(iso: string | Date, now = new Date()): string {
  const d = new Date(iso);
  const t = hhmm(d.toISOString());
  if (sameDay(d, now)) return `hoje às ${t}`;
  const tm = new Date(now);
  tm.setDate(now.getDate() + 1);
  if (sameDay(d, tm)) return `amanhã às ${t}`;
  if (d.getTime() - now.getTime() < 6 * 86_400_000) return `${d.toLocaleDateString("pt-BR", { weekday: "long" }).replace("-feira", "")} às ${t}`;
  return `${d.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" })} às ${t}`;
}

/** Versão curta para a lista: "até 23:18", "amanhã, 09:00", "segunda, 09:00". */
export function untilShort(iso: string, now = new Date()): string {
  const l = untilLabel(iso, now);
  return l.startsWith("hoje às ") ? `até ${l.slice(8)}` : l.replace(" às ", ", ");
}

export function dayLabel(iso: string, now = new Date()): string {
  const d = new Date(iso);
  if (sameDay(d, now)) return "Hoje";
  const y = new Date(now);
  y.setDate(now.getDate() - 1);
  if (sameDay(d, y)) return "Ontem";
  const opts: Intl.DateTimeFormatOptions = { weekday: "long", day: "numeric", month: "long" };
  if (d.getFullYear() !== now.getFullYear()) opts.year = "numeric";
  const s = d.toLocaleDateString("pt-BR", opts);
  return s.charAt(0).toUpperCase() + s.slice(1);
}

export function fullDate(iso: string | null | undefined): string {
  if (!iso) return "";
  return new Date(iso).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
}

/** "há 5 min", "há 3 h", "há 2 dias" */
export function ago(iso: string | null | undefined, now = Date.now()): string {
  if (!iso) return "";
  const m = Math.max(0, Math.round((now - new Date(iso).getTime()) / 60_000));
  if (m < 1) return "agora";
  if (m < 60) return `há ${m} min`;
  const h = Math.floor(m / 60);
  if (h < 24) return `há ${h} h`;
  const d = Math.floor(h / 24);
  return `há ${d} ${d === 1 ? "dia" : "dias"}`;
}

export function duration(ms: number): string {
  const m = Math.round(ms / 60_000);
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  const r = m % 60;
  return r ? `${h} h ${r} min` : `${h} h`;
}

export function clock(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) sec = 0;
  const s = Math.floor(sec);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

export function displayName(c: { name?: string | null; profileName?: string | null; phone?: string; waId?: string }): string {
  return c.name || c.profileName || c.phone || (c.waId ? `+${c.waId}` : "Sem nome");
}

export function accountName(b: Bootstrap, id: string | null | undefined): string {
  const a = b.accounts.find((x) => x.id === id);
  if (!a) return "Número";
  return a.label || a.verifiedName || a.displayPhone || "Número";
}

export function userName(b: Bootstrap, id: string | null | undefined): string | null {
  if (!id) return null;
  return b.users.find((u) => u.id === id)?.name ?? "Atendente";
}

/** Tira os marcadores de formatação do WhatsApp (*negrito*, _itálico_, ~riscado~, `código`) para prévias de uma linha. */
export function plainText(t: string): string {
  return t
    .replace(/```([\s\S]*?)```/g, "$1")
    .replace(/(^|[\s([{"'.,!?;:])([*_~`])([^*_~`\n]+?)\2(?=$|[\s)\]}"'.,!?;:])/g, "$1$3");
}

/** Prévia do rodapé da lista, com prefixo de quem mandou. */
export function rowPreview(r: ConversationRow): string {
  const p = plainText(r.lastMessagePreview ?? "");
  if (r.lastMessageDirection === "NOTE") return `Nota: ${p}`;
  return p || "Nova conversa";
}

export function isWindowOpen(lastInboundAt: string | null | undefined, now = Date.now()): boolean {
  return !!lastInboundAt && now - new Date(lastInboundAt).getTime() < 86_400_000;
}

export function windowLeftMs(lastInboundAt: string | null | undefined, now = Date.now()): number {
  if (!lastInboundAt) return 0;
  return Math.max(0, 86_400_000 - (now - new Date(lastInboundAt).getTime()));
}

export function sortMessages(list: MessageRow[]): MessageRow[] {
  return [...list].sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
}

export function isTyping(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (!el) return false;
  const tag = el.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || el.isContentEditable;
}

export function vibrateOk() {
  try {
    navigator.vibrate?.(8);
  } catch {
    // sem vibração
  }
}

/** Som curto de mensagem nova (gerado, sem arquivo). */
let audioCtx: AudioContext | null = null;
export function ding() {
  try {
    audioCtx ??= new AudioContext();
    const ctx = audioCtx;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = "sine";
    o.frequency.setValueAtTime(880, ctx.currentTime);
    o.frequency.exponentialRampToValueAtTime(1320, ctx.currentTime + 0.09);
    g.gain.setValueAtTime(0.0001, ctx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.08, ctx.currentTime + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.28);
    o.connect(g).connect(ctx.destination);
    o.start();
    o.stop(ctx.currentTime + 0.3);
  } catch {
    // navegador sem áudio
  }
}
