"use client";

import { memo, useEffect, useRef, useState, type ReactNode } from "react";
import { AlertCircle, Bot, Check, CheckCheck, ChevronDown, Clock3, Copy, Download, ExternalLink, FileText, Forward, ImageOff, Loader2, MapPin, Megaphone, Mic, Pause, Play, Reply, RotateCcw, SmilePlus, Sparkles, StickyNote, User } from "lucide-react";
import type { MessageRow } from "@/lib/whatsapp-types";
import { fileUrl } from "@/lib/whatsapp-types";
import { humanSize } from "@/server/whatsapp/rules";
import { cx } from "../styles";
import { MenuItem, Popover } from "../ui";
import { clock, fullDate, hhmm } from "./util";

export const QUICK_REACTIONS = ["👍", "❤️", "😂", "😮", "😢", "🙏"];

// ───────────── Formatação do WhatsApp (*negrito*, _itálico_, ~riscado~, ```mono```) e links ─────────────

const URL_RE = /\b(https?:\/\/[^\s<>"']+[^\s<>"'.,;:!?)\]}*_~])/gi;

function linkifyText(text: string, key: string): ReactNode[] {
  const out: ReactNode[] = [];
  let last = 0;
  let i = 0;
  for (const m of text.matchAll(URL_RE)) {
    const idx = m.index ?? 0;
    if (idx > last) out.push(text.slice(last, idx));
    out.push(
      <a key={`${key}-l${i++}`} href={m[0]} target="_blank" rel="noopener noreferrer nofollow" className="break-all text-wa-read underline decoration-1 underline-offset-2 hover:opacity-80">
        {m[0]}
      </a>,
    );
    last = idx + m[0].length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

export function RichText({ text, mentions, noLinks }: { text: string; mentions?: { names: string[] }; noLinks?: boolean }) {
  const nodes: ReactNode[] = [];
  const blocks = text.split(/(```[\s\S]*?```)/g);
  blocks.forEach((block, bi) => {
    if (block.startsWith("```") && block.endsWith("```") && block.length >= 6) {
      nodes.push(
        <code key={`c${bi}`} className="rounded bg-black/[0.06] px-1 font-mono text-[0.92em]">
          {block.slice(3, -3)}
        </code>,
      );
      return;
    }
    // links primeiro: _ * ~ @ dentro de um endereço (utm_source, /@perfil) não viram formatação
    let pos = 0;
    let li = 0;
    for (const m of noLinks ? [] : block.matchAll(URL_RE)) {
      const idx = m.index ?? 0;
      if (idx > pos) formatInto(nodes, block.slice(pos, idx), `${bi}-${li}`, mentions);
      nodes.push(...linkifyText(m[0], `u${bi}-${li++}`));
      pos = idx + m[0].length;
    }
    if (pos < block.length) formatInto(nodes, block.slice(pos), `${bi}-${li}`, mentions);
  });
  return <>{nodes}</>;
}

/** Aplica *negrito*, _itálico_, ~riscado~, `código` e @menções num trecho sem links. */
function formatInto(nodes: ReactNode[], b: string, bi: string, mentions?: { names: string[] }) {
  const re = /(\*[^*\n]+\*|_[^_\n]+_|~[^~\n]+~|`[^`\n]+`|@[\p{L}][\p{L}\p{N}._-]*(?: [\p{Lu}][\p{L}]+)?)/gu;
  let last = 0;
  let k = 0;
  for (const m of b.matchAll(re)) {
    const idx = m.index ?? 0;
    const tok = m[0];
    const before = idx === 0 ? " " : b[idx - 1];
    const after = b[idx + tok.length] ?? " ";
    const boundary = /[\s([{"'.,!?;:]/.test(before) || idx === 0;
    const endOk = /[\s)\]}"'.,!?;:]/.test(after) || idx + tok.length === b.length;
    if (idx > last) nodes.push(b.slice(last, idx));
    const key = `f${bi}-${k++}`;
    if (tok.startsWith("@")) {
      const isMention = mentions?.names.some((n) => tok.slice(1).toLowerCase().startsWith(n.toLowerCase().split(" ")[0]));
      nodes.push(
        isMention ? (
          <span key={key} className="rounded bg-wa-accent-soft px-0.5 font-semibold text-wa-accent">
            {tok}
          </span>
        ) : (
          tok
        ),
      );
    } else if (!boundary || !endOk) nodes.push(tok);
    else if (tok.startsWith("*")) nodes.push(<strong key={key}>{tok.slice(1, -1)}</strong>);
    else if (tok.startsWith("_")) nodes.push(<em key={key}>{tok.slice(1, -1)}</em>);
    else if (tok.startsWith("~")) nodes.push(<s key={key}>{tok.slice(1, -1)}</s>);
    else
      nodes.push(
        <code key={key} className="rounded bg-black/[0.06] px-1 font-mono text-[0.92em]">
          {tok.slice(1, -1)}
        </code>,
      );
    last = idx + tok.length;
  }
  if (last < b.length) nodes.push(b.slice(last));
}

// ───────────── Tique de situação ─────────────

export function StatusTick({ status, className }: { status: string; className?: string }) {
  const c = cx("h-[15px] w-[15px] shrink-0", className);
  switch (status) {
    case "PENDING":
      return <Clock3 className={cx(c, "h-3 w-3 opacity-70")} aria-label="Enviando" />;
    case "SENT":
      return <Check className={cx(c, "opacity-70")} aria-label="Enviada" />;
    case "DELIVERED":
      return <CheckCheck className={cx(c, "opacity-70")} aria-label="Entregue" />;
    case "READ":
      return <CheckCheck className={cx(c, "text-wa-read")} aria-label="Lida" />;
    case "FAILED":
      return <AlertCircle className={cx(c, "text-wa-danger")} aria-label="Não enviada" />;
    default:
      return null;
  }
}

// ───────────── Tocador de áudio ─────────────

export function AudioPlayer({ src, voice, out }: { src: string; voice?: boolean; out?: boolean }) {
  const ref = useRef<HTMLAudioElement>(null);
  const [playing, setPlaying] = useState(false);
  const [cur, setCur] = useState(0);
  const [dur, setDur] = useState(0);
  const [rate, setRate] = useState(1);
  const [err, setErr] = useState(false);

  useEffect(() => {
    const a = ref.current;
    if (!a) return;
    const onTime = () => setCur(a.currentTime);
    const onMeta = () => {
      if (Number.isFinite(a.duration)) setDur(a.duration);
      else {
        // WebM/OGG sem duração no cabeçalho: força o navegador a calcular
        a.currentTime = 1e6;
        a.addEventListener("timeupdate", function fix() {
          a.removeEventListener("timeupdate", fix);
          setDur(Number.isFinite(a.duration) ? a.duration : 0);
          a.currentTime = 0;
        });
      }
    };
    const onEnd = () => {
      setPlaying(false);
      setCur(0);
    };
    const onPause = () => setPlaying(false);
    const onPlay = () => {
      setPlaying(true);
      // só um áudio tocando por vez
      document.querySelectorAll("audio[data-wa]").forEach((x) => x !== a && (x as HTMLAudioElement).pause());
    };
    a.addEventListener("timeupdate", onTime);
    a.addEventListener("loadedmetadata", onMeta);
    a.addEventListener("ended", onEnd);
    a.addEventListener("pause", onPause);
    a.addEventListener("play", onPlay);
    a.addEventListener("error", () => setErr(true));
    return () => {
      a.removeEventListener("timeupdate", onTime);
      a.removeEventListener("loadedmetadata", onMeta);
      a.removeEventListener("ended", onEnd);
      a.removeEventListener("pause", onPause);
      a.removeEventListener("play", onPlay);
    };
  }, []);

  const pct = dur ? Math.min(100, (cur / dur) * 100) : 0;
  return (
    <div className="flex w-[min(280px,68vw)] items-center gap-2.5 py-1">
      <audio ref={ref} data-wa src={src} preload="metadata" />
      <button
        type="button"
        onClick={() => (playing ? ref.current?.pause() : ref.current?.play().catch(() => setErr(true)))}
        className={cx("grid h-10 w-10 shrink-0 place-items-center rounded-full transition", out ? "bg-black/10 hover:bg-black/15" : "bg-wa-sunken hover:bg-wa-hover")}
        aria-label={playing ? "Pausar áudio" : "Tocar áudio"}
      >
        {playing ? <Pause className="h-[18px] w-[18px]" fill="currentColor" /> : <Play className="ml-0.5 h-[18px] w-[18px]" fill="currentColor" />}
      </button>
      <div className="min-w-0 flex-1">
        <input
          type="range"
          min={0}
          max={dur || 1}
          step={0.05}
          value={cur}
          onChange={(e) => {
            if (ref.current) ref.current.currentTime = Number(e.target.value);
            setCur(Number(e.target.value));
          }}
          aria-label="Posição do áudio"
          className="h-1 w-full cursor-pointer appearance-none rounded-full accent-wa-green"
          style={{ background: `linear-gradient(to right, var(--wa-green) ${pct}%, color-mix(in oklab, currentColor 18%, transparent) ${pct}%)` }}
        />
        <div className="mt-1 flex items-center justify-between text-[11px] opacity-70">
          <span>{err ? "Não foi possível tocar" : clock(playing || cur ? cur : dur)}</span>
          <button
            type="button"
            className="rounded px-1 font-semibold hover:bg-black/10"
            onClick={() => {
              const n = rate === 1 ? 1.5 : rate === 1.5 ? 2 : 1;
              setRate(n);
              if (ref.current) ref.current.playbackRate = n;
            }}
            aria-label="Velocidade do áudio"
          >
            {rate}x
          </button>
        </div>
      </div>
      {voice && (
        <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full text-wa-green" title="Mensagem de voz">
          <Mic className="h-4 w-4" />
        </span>
      )}
    </div>
  );
}

// ───────────── Mídia ─────────────

function MediaState({ m }: { m: MessageRow }) {
  const st = m.media?.state;
  if (st === "FAILED")
    return (
      <div className="flex items-center gap-2 rounded-lg bg-black/5 px-3 py-2.5 text-[13px] opacity-80">
        <ImageOff className="h-4 w-4 shrink-0" /> Não foi possível baixar o arquivo da Meta.{m.media?.error ? ` ${m.media.error}` : ""}
      </div>
    );
  if (st === "TOO_LARGE")
    return (
      <div className="flex items-center gap-2 rounded-lg bg-black/5 px-3 py-2.5 text-[13px] opacity-80">
        <FileText className="h-4 w-4 shrink-0" /> Arquivo grande demais para guardar ({humanSize(m.media?.size)}). Veja no celular.
      </div>
    );
  return (
    <div className="flex items-center gap-2 rounded-lg bg-black/5 px-3 py-2.5 text-[13px] opacity-80">
      <Loader2 className="h-4 w-4 shrink-0 animate-spin" /> Baixando {m.type === "image" ? "foto" : m.type === "video" ? "vídeo" : m.type === "audio" ? "áudio" : "arquivo"}…
    </div>
  );
}

function DocCard({ m, out }: { m: MessageRow; out: boolean }) {
  const f = m.media!;
  const ext = (f.filename?.split(".").pop() || f.mime?.split("/").pop() || "arq").slice(0, 4).toUpperCase();
  return (
    <div className={cx("flex w-[min(300px,70vw)] items-center gap-3 rounded-lg p-2.5", out ? "bg-black/[0.06]" : "bg-wa-sunken")}>
      <span className="grid h-11 w-9 shrink-0 place-items-center rounded-md bg-wa-danger text-[10px] font-bold text-white">{ext}</span>
      <div className="min-w-0 flex-1">
        <p className="truncate text-[13px] font-semibold" title={f.filename ?? undefined}>
          {f.filename || "Documento"}
        </p>
        <p className="text-[11px] opacity-70">{humanSize(f.size)}</p>
      </div>
      <a href={fileUrl(f.fileId!, true)} className="grid h-9 w-9 shrink-0 place-items-center rounded-full hover:bg-black/10" aria-label={`Baixar ${f.filename ?? "documento"}`} title="Baixar">
        <Download className="h-[18px] w-[18px]" />
      </a>
      <a href={fileUrl(f.fileId!)} target="_blank" rel="noopener noreferrer" className="-ml-2 grid h-9 w-9 shrink-0 place-items-center rounded-full hover:bg-black/10" aria-label="Abrir em outra aba" title="Abrir">
        <ExternalLink className="h-4 w-4" />
      </a>
    </div>
  );
}

function Content({ m, out, onImage, onStartChat }: { m: MessageRow; out: boolean; onImage: (url: string, m: MessageRow) => void; onStartChat?: (phone: string, name: string) => void }) {
  const p = (m.payload ?? {}) as Record<string, unknown>;
  const ready = !!m.media?.fileId;
  const body = m.body?.trim() ? (
    <p className="whitespace-pre-wrap break-words text-[14.2px] leading-[1.42] [overflow-wrap:anywhere]">
      <RichText text={m.body} />
    </p>
  ) : null;

  switch (m.type) {
    case "interactive": {
      // enviada pela agência: mostra as opções da lista ou dos botões que o cliente vê
      const it = (p.interactive ?? null) as { type?: string; action?: { button?: string; buttons?: { reply: { title: string } }[]; sections?: { rows: { title: string; description?: string }[] }[] } } | null;
      const opts = it?.type === "list" ? (it.action?.sections ?? []).flatMap((x) => x.rows) : it?.type === "button" ? (it.action?.buttons ?? []).map((b) => ({ title: b.reply.title, description: undefined })) : it?.type === "call_permission_request" ? [{ title: "Permitir ligações", description: undefined }, { title: "Não permitir", description: undefined }] : [];
      return (
        <div>
          {body ?? <p className="italic opacity-70">Mensagem vazia</p>}
          {opts.length > 0 && (
            <ul className="mt-1.5 space-y-1 border-t border-black/10 pt-1.5 text-[13px]" aria-label="Opções enviadas">
              {opts.map((o, i) => (
                <li key={i} className="flex items-baseline gap-1.5 text-wa-accent">
                  <span>{o.title}</span>
                  {o.description && <span className="text-[12px] text-wa-muted">{o.description}</span>}
                </li>
              ))}
            </ul>
          )}
        </div>
      );
    }
    case "text":
    case "button":
      return body ?? <p className="italic opacity-70">Mensagem vazia</p>;
    case "image":
      return (
        <div className="space-y-1.5">
          {ready ? (
            <button type="button" onClick={() => onImage(fileUrl(m.media!.fileId!), m)} className="block overflow-hidden rounded-lg" aria-label="Ampliar foto">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={fileUrl(m.media!.fileId!)} alt={m.body || "Foto"} loading="lazy" className="max-h-[340px] w-auto min-w-[140px] max-w-[min(300px,70vw)] bg-black/5 object-cover" />
            </button>
          ) : (
            <MediaState m={m} />
          )}
          {body}
        </div>
      );
    case "sticker":
      return ready ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={fileUrl(m.media!.fileId!)} alt="Figurinha" loading="lazy" className="h-36 w-36 object-contain" />
      ) : (
        <MediaState m={m} />
      );
    case "video":
      return (
        <div className="space-y-1.5">
          {ready ? <video src={fileUrl(m.media!.fileId!)} controls preload="metadata" playsInline className="max-h-[340px] w-[min(300px,70vw)] rounded-lg bg-black" /> : <MediaState m={m} />}
          {body}
        </div>
      );
    case "audio":
      return ready ? <AudioPlayer src={fileUrl(m.media!.fileId!)} voice={!!m.media?.voice} out={out} /> : <MediaState m={m} />;
    case "document":
      return (
        <div className="space-y-1.5">
          {ready ? <DocCard m={m} out={out} /> : <MediaState m={m} />}
          {body}
        </div>
      );
    case "location": {
      const lat = Number(p.latitude);
      const lng = Number(p.longitude);
      const href = Number.isFinite(lat) && Number.isFinite(lng) ? `https://www.google.com/maps/search/?api=1&query=${lat},${lng}` : null;
      return (
        <div className={cx("flex w-[min(280px,70vw)] items-start gap-3 rounded-lg p-3", out ? "bg-black/[0.06]" : "bg-wa-sunken")}>
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-wa-danger text-white">
            <MapPin className="h-5 w-5" />
          </span>
          <div className="min-w-0 text-[13px]">
            <p className="font-semibold">{(p.name as string) || "Localização"}</p>
            {p.address ? <p className="opacity-75">{String(p.address)}</p> : null}
            {href && (
              <a href={href} target="_blank" rel="noopener noreferrer" className="mt-1 inline-flex items-center gap-1 font-semibold text-wa-read hover:underline">
                Abrir no mapa <ExternalLink className="h-3 w-3" />
              </a>
            )}
          </div>
        </div>
      );
    }
    case "contacts": {
      const list = (p.contacts as { name: string; phones?: { phone?: string | null; waId?: string | null }[]; emails?: string[]; org?: string | null }[]) ?? [];
      return (
        <div className="space-y-1.5">
          {list.map((c, i) => (
            <div key={i} className={cx("flex w-[min(280px,70vw)] items-center gap-3 rounded-lg p-2.5", out ? "bg-black/[0.06]" : "bg-wa-sunken")}>
              <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-wa-line-strong text-wa-text">
                <User className="h-4 w-4" />
              </span>
              <div className="min-w-0 flex-1 text-[13px]">
                <p className="truncate font-semibold">{c.name || "Contato"}</p>
                {c.phones?.map((ph, j) => (
                  <p key={j} className="opacity-75">
                    {ph.phone || (ph.waId ? `+${ph.waId}` : "")}
                  </p>
                ))}
                {c.org ? <p className="opacity-60">{c.org}</p> : null}
              </div>
              {onStartChat && contactPhone(c.phones) && (
                <button
                  type="button"
                  onClick={() => onStartChat(contactPhone(c.phones)!, c.name || "")}
                  className="shrink-0 self-center rounded-full px-2.5 py-1.5 text-[12.5px] font-semibold text-wa-accent ring-1 ring-wa-line hover:bg-black/5"
                  aria-label={`Conversar com ${c.name || "este contato"}`}
                >
                  Conversar
                </button>
              )}
            </div>
          ))}
        </div>
      );
    }
    case "template": {
      const header = p.header as string | null;
      const footer = p.footer as string | null;
      const buttons = (p.buttons as { type: string; text: string; url?: string }[]) ?? [];
      // o texto guardado traz *cabeçalho* e _rodapé_ (para a busca e a prévia da lista); aqui eles já aparecem à parte
      let text = m.body?.trim() ?? "";
      if (header && text.startsWith(`*${header}*`)) text = text.slice(header.length + 2).trimStart();
      if (footer && text.endsWith(`_${footer}_`)) text = text.slice(0, -(footer.length + 2)).trimEnd();
      return (
        <div className="space-y-1">
          {m.media?.fileId &&
            (m.media.mime?.startsWith("image/") ? (
              <button type="button" onClick={() => onImage(fileUrl(m.media!.fileId!), m)} className="block overflow-hidden rounded-lg">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={fileUrl(m.media.fileId)} alt="" className="max-h-56 w-[min(300px,70vw)] object-cover" />
              </button>
            ) : m.media.mime?.startsWith("video/") ? (
              <video src={fileUrl(m.media.fileId)} controls preload="metadata" className="max-h-56 w-[min(300px,70vw)] rounded-lg bg-black" />
            ) : (
              <DocCard m={m} out={out} />
            ))}
          {header && <p className="font-semibold">{header}</p>}
          {text && (
            <p className="whitespace-pre-wrap break-words text-[14.2px] leading-[1.42] [overflow-wrap:anywhere]">
              <RichText text={text} />
            </p>
          )}
          {footer && <p className="text-[12px] opacity-60">{footer}</p>}
          {buttons.length > 0 && (
            <div className="-mx-1 mt-1.5 flex flex-col gap-px overflow-hidden rounded-md border-t border-black/10 pt-1">
              {buttons.map((b, i) => (
                <span key={i} className="flex items-center justify-center gap-1.5 py-1.5 text-[13px] font-semibold text-wa-read">
                  {b.type === "URL" && <ExternalLink className="h-3.5 w-3.5" />}
                  {b.text}
                </span>
              ))}
            </div>
          )}
        </div>
      );
    }
    default: {
      return (
        <p className="text-[13px] italic opacity-75">
          {m.type === "order" ? "Pedido do catálogo (veja no celular)" : (UNSUPPORTED[String(p.unsupported ?? "")] ?? "O WhatsApp não entregou o conteúdo desta mensagem. Peça para o cliente enviar de outro jeito.")}
        </p>
      );
    }
  }
}

/** O que o cliente mandou, quando a Meta avisa mas não entrega o conteúdo. */
const UNSUPPORTED: Record<string, string> = {
  album: "O cliente enviou um álbum, mas as fotos e os vídeos não chegaram. Peça para enviar de novo.",
  edit: "O cliente editou uma mensagem. O WhatsApp não mostra aqui o texto novo.",
  pin: "O cliente fixou uma mensagem na conversa.",
  poll_creation: "O cliente enviou uma enquete, que o WhatsApp não mostra aqui.",
  poll_update: "O cliente votou em uma enquete, que o WhatsApp não mostra aqui.",
  group_invite: "O cliente enviou um convite de grupo, que o WhatsApp não mostra aqui.",
  gif: "O cliente enviou um GIF, que o WhatsApp não mostra aqui.",
};

// ───────────── Bolha ─────────────

export type BubbleProps = {
  m: MessageRow;
  contactName: string;
  meId: string;
  mentionNames: string[];
  grouped: boolean;
  highlight: boolean;
  onReply: (m: MessageRow) => void;
  onReact: (m: MessageRow, emoji: string) => void;
  onRetry: (m: MessageRow) => void;
  onJump: (id: string) => void;
  onImage: (url: string, m: MessageRow) => void;
  onStartChat?: (phone: string, name: string) => void;
  windowOpen: boolean;
};

function sourceLabel(m: MessageRow): { icon: ReactNode; text: string } | null {
  if (m.source === "AI") return { icon: <Sparkles className="h-3 w-3" />, text: `${m.authorName || "Assistente virtual"} · IA` };
  if (m.source === "AUTOMATION") return { icon: <Bot className="h-3 w-3" />, text: m.authorName || "Automação" };
  if (m.source === "BROADCAST") return { icon: <Megaphone className="h-3 w-3" />, text: m.authorName || "Disparo" };
  if (m.source === "SYSTEM") return { icon: <Bot className="h-3 w-3" />, text: m.authorName || "Sistema" };
  if (m.authorName) return { icon: null, text: m.authorName };
  return null;
}

export const MessageBubble = memo(function MessageBubble({ m, contactName, meId, mentionNames, grouped, highlight, onReply, onReact, onRetry, onJump, onImage, onStartChat, windowOpen }: BubbleProps) {
  const [menu, setMenu] = useState(false);
  const [react, setReact] = useState(false);
  const menuRef = useRef<HTMLButtonElement>(null);
  const reactRef = useRef<HTMLButtonElement>(null);
  // toque longo na bolha abre o menu (no celular não há passar o mouse)
  const press = useRef<{ t: ReturnType<typeof setTimeout>; x: number; y: number; fired: boolean } | null>(null);
  useEffect(() => () => clearTimeout(press.current?.t), []);

  if (m.direction === "EVENT")
    return (
      <div id={`m-${m.id}`} className="my-2 flex justify-center px-4">
        <span className="max-w-[90%] rounded-full bg-wa-panel/85 px-3 py-1 text-center text-[12px] text-wa-muted ring-1 ring-wa-line backdrop-blur" title={fullDate(m.at)}>
          {m.body} · {hhmm(m.at)}
        </span>
      </div>
    );

  const out = m.direction === "OUT";
  const note = m.direction === "NOTE";
  const sticker = m.type === "sticker" && !!m.media?.fileId;
  const src = out ? sourceLabel(m) : null;
  const canReply = !note && !!m.id && m.status !== "PENDING";
  const canReact = canReply && m.direction !== "NOTE" && windowOpen && m.status !== "FAILED";
  const copyText = m.body?.trim();
  const myReaction = m.reactions.find((r) => r.by === "agent");

  return (
    <div id={`m-${m.id}`} className={cx("group flex px-3 md:px-6", out || note ? "justify-end" : "justify-start", grouped ? "mt-0.5" : "mt-2.5")}>
      <div className={cx("relative flex max-w-[min(85%,640px)] flex-col", out || note ? "items-end" : "items-start")}>
        {note && !grouped && (
          <span className="mb-1 flex items-center gap-1 px-1 text-[11px] font-semibold text-wa-warn">
            <StickyNote className="h-3 w-3" /> Nota interna{m.authorName ? ` · ${m.authorName}` : ""}
          </span>
        )}
        {src && !grouped && (
          <span className="mb-1 flex items-center gap-1 px-1 text-[11px] font-semibold text-wa-muted">
            {src.icon}
            {src.text}
          </span>
        )}
        <div
          onPointerDown={(e) => {
            if (e.pointerType !== "touch" || !menuRef.current) return;
            if ((e.target as HTMLElement).closest("a,button,input,audio,video,img")) return;
            clearTimeout(press.current?.t);
            const p = { x: e.clientX, y: e.clientY, fired: false, t: setTimeout(() => {
              p.fired = true;
              navigator.vibrate?.(10);
              setMenu(true);
            }, 450) };
            press.current = p;
          }}
          onPointerMove={(e) => {
            const p = press.current;
            if (p && !p.fired && Math.hypot(e.clientX - p.x, e.clientY - p.y) > 8) clearTimeout(p.t);
          }}
          onPointerUp={() => clearTimeout(press.current?.t)}
          onPointerCancel={() => clearTimeout(press.current?.t)}
          onContextMenu={(e) => {
            if (press.current?.fired) e.preventDefault();
          }}
          className={cx(
            "relative min-w-[84px] max-w-full rounded-2xl px-2.5 pb-1.5 pt-1.5 shadow-[0_1px_0.5px_rgba(0,0,0,0.08)] transition",
            sticker ? "bg-transparent shadow-none" : note ? "bg-wa-note text-wa-text ring-1 ring-wa-note-line" : out ? "bg-wa-out text-wa-out-text" : "bg-wa-in text-wa-text",
            !grouped && !sticker && (out || note ? "rounded-tr-md" : "rounded-tl-md"),
            highlight && "ring-2 ring-wa-accent",
            m.status === "FAILED" && "opacity-90",
          )}
        >
          {m.replyTo && (
            <button
              type="button"
              onClick={() => m.replyTo?.id && onJump(m.replyTo.id)}
              className={cx("mb-1 block w-full overflow-hidden rounded-lg border-l-4 px-2 py-1 text-left text-[12.5px]", out ? "border-wa-green bg-black/[0.06]" : "border-wa-accent bg-wa-sunken")}
            >
              <span className={cx("block font-semibold", out ? "text-wa-green" : "text-wa-accent")}>{m.replyTo.direction === "IN" ? contactName : m.replyTo.authorName || "Você"}</span>
              <span className="line-clamp-2 opacity-80">{m.replyTo.body ? <RichText text={m.replyTo.body} noLinks /> : m.replyTo.id ? tipo(m.replyTo.type) : "Mensagem original não encontrada"}</span>
            </button>
          )}
          {Boolean((m.payload as { forwarded?: boolean } | null)?.forwarded) && (
            <span className="mb-0.5 flex items-center gap-1 text-[11px] italic opacity-60">
              <Forward className="h-3 w-3" /> Encaminhada
            </span>
          )}
          {note ? (
            <div className="space-y-1.5">
              {m.media?.fileId && (m.media.mime?.startsWith("image/") ? (
                <button type="button" onClick={() => onImage(fileUrl(m.media!.fileId!), m)} className="block overflow-hidden rounded-lg">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={fileUrl(m.media.fileId)} alt="" className="max-h-56 w-[min(260px,70vw)] object-cover" />
                </button>
              ) : (
                <DocCard m={m} out={false} />
              ))}
              {m.body && (
                <p className="whitespace-pre-wrap break-words text-[14px] leading-[1.42] [overflow-wrap:anywhere]">
                  <RichText text={m.body} mentions={{ names: mentionNames }} />
                </p>
              )}
            </div>
          ) : (
            <Content m={m} out={out} onImage={onImage} onStartChat={onStartChat} />
          )}
          <span className={cx("mt-0.5 flex items-center justify-end gap-1 pl-6 text-[11px] leading-none", sticker ? "rounded-full bg-black/40 px-1.5 py-1 text-white" : "opacity-65")} title={statusTitle(m)}>
            {hhmm(m.at)}
            {out && <StatusTick status={m.status} />}
          </span>

          {/* ações */}
          {(canReply || copyText || m.media?.fileId) && (
            <button
              ref={menuRef}
              type="button"
              onClick={() => setMenu((v) => !v)}
              aria-label="Ações da mensagem"
              aria-haspopup="menu"
              aria-expanded={menu}
              className={cx(
                "absolute right-1 top-1 grid h-6 w-6 place-items-center rounded-full bg-inherit opacity-0 transition focus:opacity-100 group-hover:opacity-100 [@media(hover:none)]:pointer-events-none [@media(hover:none)]:opacity-0",
                note ? "bg-wa-note" : out ? "bg-wa-out" : "bg-wa-in",
                menu && "opacity-100",
              )}
            >
              <ChevronDown className="h-4 w-4 opacity-70" />
            </button>
          )}
        </div>

        {canReact && (
          <button
            ref={reactRef}
            type="button"
            onClick={() => setReact((v) => !v)}
            aria-label="Reagir"
            className={cx("absolute top-1/2 grid h-7 w-7 -translate-y-1/2 place-items-center rounded-full bg-wa-panel text-wa-muted opacity-0 ring-1 ring-wa-line transition hover:text-wa-text focus:opacity-100 group-hover:opacity-100 [@media(hover:none)]:pointer-events-none", out ? "-left-9" : "-right-9", react && "opacity-100")}
          >
            <SmilePlus className="h-4 w-4" />
          </button>
        )}

        {m.reactions.length > 0 && (
          <div className={cx("-mt-1.5 flex gap-0.5", out || note ? "mr-2" : "ml-2")}>
            {groupReactions(m.reactions).map((r) => (
              <button
                key={r.emoji}
                type="button"
                disabled={!canReact}
                onClick={() => onReact(m, r.mine ? "" : r.emoji)}
                title={r.mine ? "Sua reação (clique para tirar)" : r.by === "contact" ? `Reação de ${contactName}` : "Reação"}
                className={cx("flex h-6 items-center gap-0.5 rounded-full bg-wa-panel px-1.5 text-[13px] shadow-sm ring-1 ring-wa-line", r.mine && "ring-wa-accent")}
              >
                {r.emoji}
                {r.count > 1 && <span className="text-[10px] text-wa-muted">{r.count}</span>}
              </button>
            ))}
          </div>
        )}

        {m.status !== "FAILED" && out && m.errorTitle?.startsWith("O anexo foi") && (
          <div className="mt-1 flex max-w-full items-center justify-end gap-1 text-[12px] text-wa-danger">
            <AlertCircle className="h-3.5 w-3.5 shrink-0" />
            <span>{m.errorTitle}</span>
          </div>
        )}

        {m.status === "FAILED" && out && (
          <div className="mt-1 flex max-w-full flex-wrap items-center justify-end gap-x-2 gap-y-1 text-[12px] text-wa-danger">
            <span className="flex items-center gap-1">
              <AlertCircle className="h-3.5 w-3.5 shrink-0" />
              <span>Não enviada{m.errorTitle ? `: ${m.errorTitle}` : ""}</span>
            </span>
            {m.errorCode !== "131026" && m.errorCode !== "131047" && (
              <button type="button" onClick={() => onRetry(m)} className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 font-semibold hover:bg-[color-mix(in_oklab,var(--wa-danger)_12%,transparent)]">
                <RotateCcw className="h-3.5 w-3.5" /> Tentar de novo
              </button>
            )}
          </div>
        )}
      </div>

      <Popover open={menu} onClose={() => setMenu(false)} anchor={menuRef} align={out || note ? "end" : "start"} width={210}>
        {canReply && (
          <MenuItem
            icon={<Reply />}
            onClick={() => {
              setMenu(false);
              onReply(m);
            }}
          >
            Responder
          </MenuItem>
        )}
        {canReact && (
          <MenuItem
            icon={<SmilePlus />}
            onClick={() => {
              setMenu(false);
              setReact(true);
            }}
          >
            Reagir
          </MenuItem>
        )}
        {copyText && (
          <MenuItem
            icon={<Copy />}
            onClick={() => {
              setMenu(false);
              navigator.clipboard?.writeText(copyText).catch(() => null);
            }}
          >
            Copiar texto
          </MenuItem>
        )}
        {m.media?.fileId && (
          <a href={fileUrl(m.media.fileId, true)} onClick={() => setMenu(false)} className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-[13px] hover:bg-wa-hover [&_svg]:h-4 [&_svg]:w-4">
            <Download /> Baixar arquivo
          </a>
        )}
        <p className="border-t border-wa-line px-2.5 pb-1 pt-2 text-[11px] leading-4 text-wa-faint">{statusTitle(m)}</p>
      </Popover>

      <Popover open={react} onClose={() => setReact(false)} anchor={reactRef} align={out ? "end" : "start"} side="top">
        <div className="flex gap-0.5 p-0.5" role="group" aria-label="Escolha uma reação">
          {QUICK_REACTIONS.map((e) => (
            <button
              key={e}
              type="button"
              onClick={() => {
                setReact(false);
                onReact(m, myReaction?.emoji === e ? "" : e);
              }}
              className={cx("grid h-9 w-9 place-items-center rounded-full text-[20px] transition hover:scale-110 hover:bg-wa-hover", myReaction?.emoji === e && "bg-wa-accent-soft")}
              aria-label={`Reagir com ${e}`}
            >
              {e}
            </button>
          ))}
        </div>
      </Popover>
    </div>
  );
});

/** Número do cartão de contato para abrir conversa: o wa_id (só dígitos, com DDI) ou o telefone escrito. */
function contactPhone(phones?: { phone?: string | null; waId?: string | null }[]): string | null {
  for (const p of phones ?? []) {
    if (p.waId) return `+${p.waId.replace(/\D/g, "")}`;
    if (p.phone && p.phone.replace(/\D/g, "").length >= 10) return p.phone;
  }
  return null;
}

function tipo(t: string) {
  return { image: "📷 Foto", video: "🎥 Vídeo", audio: "🎤 Áudio", document: "📄 Documento", sticker: "Figurinha", location: "📍 Localização", template: "Modelo" }[t] ?? "Mensagem";
}

function groupReactions(list: MessageRow["reactions"]) {
  const map = new Map<string, { emoji: string; count: number; mine: boolean; by: string }>();
  for (const r of list) {
    const cur = map.get(r.emoji) ?? { emoji: r.emoji, count: 0, mine: false, by: r.by };
    cur.count++;
    if (r.by === "agent") cur.mine = true;
    map.set(r.emoji, cur);
  }
  return [...map.values()];
}

function statusTitle(m: MessageRow): string {
  const parts = [`${m.direction === "IN" ? "Enviada pelo cliente" : "Criada"} ${fullDate(m.at)}`];
  if (m.direction === "OUT") {
    if (m.sentAt) parts.push(`enviada ${hhmm(m.sentAt)}`);
    if (m.deliveredAt) parts.push(`entregue ${hhmm(m.deliveredAt)}`);
    if (m.readAt) parts.push(`lida ${hhmm(m.readAt)}`);
    if (m.failedAt) parts.push(`falhou ${hhmm(m.failedAt)}`);
  }
  return parts.join(" · ");
}
