"use client";

import { forwardRef, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from "react";
import { AtSign, FileText, Image as ImageIcon, LayoutTemplate, Loader2, MapPin, Mic, Paperclip, Send, Smile, StickyNote, Trash2, User, X, Zap } from "lucide-react";
import type { Bootstrap, ConversationDetail, MessageRow } from "@/lib/whatsapp-types";
import { fileUrl } from "@/lib/whatsapp-types";
import { humanSize, mediaKindFor, renderVars, type ContactVars } from "@/server/whatsapp/rules";
import { btn, cx, iconBtn, input as inputCls, label as labelCls } from "../styles";
import { Dialog, Kbd, MenuItem, Popover, useToast } from "../ui";
import { ApiError, audioExt, convAction, prepareImage, recorderMime, uploadFile, type Uploaded } from "./api";
import { clock, displayName, plainText, vibrateOk } from "./util";

export type ComposerHandle = {
  focus: (mode?: "reply" | "note") => void;
  addFiles: (files: File[]) => void;
  insert: (text: string) => void;
};

type Attachment = {
  key: string;
  name: string;
  size: number;
  mime: string;
  preview: string | null;
  blob: Blob | null;
  uploaded: Uploaded | null;
  progress: number;
  error: string | null;
};

type Picker = { kind: "snippet" | "mention"; query: string; start: number; index: number } | null;

const EMOJIS = "😀 😃 😄 😁 😆 😅 😂 🤣 😊 😇 🙂 😉 😍 🥰 😘 😋 😎 🤩 🥳 🤗 🤔 🤭 😐 🙄 😴 😢 😭 😤 😱 🙏 👍 👎 👏 🙌 👋 🤝 💪 ✌️ 👌 ❤️ 🧡 💛 💚 💙 💜 🖤 💔 ✨ 🔥 ⭐ 🎉 🎁 ✅ ❌ ⚠️ ❓ ❗ 💬 📞 📍 📅 ⏰ 💰 💳 🧾 ✈️ 🛫 🛬 🏖️ 🏝️ 🌴 🏨 🛏️ 🧳 🚗 🚢 🗺️ 🌎 🎢 🏰 🍽️ 🍹 ☀️ 🌙 🌊 📸".split(" ");

function ctxVars(d: ConversationDetail, b: Bootstrap): ContactVars {
  return { name: d.contact.name, profileName: d.contact.profileName, waId: d.contact.waId, email: d.contact.email, custom: d.contact.custom, agentName: b.me.name, agencyName: b.agency.name };
}

function kindLabel(mime: string) {
  if (mime.startsWith("image/")) return "Foto";
  if (mime.startsWith("video/")) return "Vídeo";
  if (mime.startsWith("audio/")) return "Áudio";
  return "Documento";
}

export const Composer = forwardRef<
  ComposerHandle,
  {
    boot: Bootstrap;
    detail: ConversationDetail;
    windowOpen: boolean;
    replyTo: MessageRow | null;
    onCancelReply: () => void;
    onSent: () => void;
    onTemplate: () => void;
    disabledReason: string | null;
  }
>(function Composer({ boot, detail, windowOpen, replyTo, onCancelReply, onSent, onTemplate, disabledReason }, ref) {
  const convId = detail.conversation.id;
  const toast = useToast();
  const [mode, setMode] = useState<"reply" | "note">("reply");
  const [text, setText] = useState("");
  const [files, setFiles] = useState<Attachment[]>([]);
  const [sending, setSending] = useState(false);
  /** Trava síncrona contra envio duplo (o estado só atualiza no próximo render). */
  const sendingRef = useRef(false);
  const [picker, setPicker] = useState<Picker>(null);
  const [mentioned, setMentioned] = useState<{ id: string; name: string }[]>([]);
  const [emoji, setEmoji] = useState(false);
  const [attach, setAttach] = useState(false);
  const [loc, setLoc] = useState(false);
  const [card, setCard] = useState(false);
  const taRef = useRef<HTMLTextAreaElement>(null);
  const emojiRef = useRef<HTMLButtonElement>(null);
  const attachRef = useRef<HTMLButtonElement>(null);
  const mediaInput = useRef<HTMLInputElement>(null);
  const docInput = useRef<HTMLInputElement>(null);
  const [coarse, setCoarse] = useState(false);

  // gravação
  const [rec, setRec] = useState<{ start: number; level: number } | null>(null);
  const [recTime, setRecTime] = useState(0);
  const mrRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const streamRef = useRef<MediaStream | null>(null);
  const sendOnStop = useRef(false);
  const rafRef = useRef<number>(0);
  const recStartRef = useRef<number | null>(null);
  /** Muda quando a conversa troca ou o compositor sai da tela: gravação pedida antes disso é descartada. */
  const aliveRef = useRef(0);

  const replyBlocked = mode === "reply" && (!windowOpen || !!disabledReason);
  /** Direct do Instagram: sem modelos, localização, cartão de contato nem áudio gravado aqui. */
  const ig = boot.accounts.find((a) => a.id === detail.conversation.accountId)?.channel === "INSTAGRAM";

  useEffect(() => setCoarse(matchMedia("(pointer: coarse)").matches), []);

  // rascunho por conversa
  useEffect(() => {
    const saved = localStorage.getItem(`wa-draft:${convId}`) ?? "";
    setText(saved);
    setFiles([]);
    setMentioned([]);
    setPicker(null);
    setMode((m) => (m === "note" ? "note" : "reply"));
    requestAnimationFrame(() => autosize());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [convId]);
  useEffect(() => {
    const t = setTimeout(() => {
      if (text.trim()) localStorage.setItem(`wa-draft:${convId}`, text);
      else localStorage.removeItem(`wa-draft:${convId}`);
    }, 300);
    return () => clearTimeout(t);
  }, [text, convId]);
  // ao trocar de conversa ou sair da tela, grava o rascunho na hora (o atraso acima perderia as últimas letras)
  const textRef = useRef(text);
  textRef.current = text;
  useEffect(
    () => () => {
      const t = textRef.current;
      if (t.trim()) localStorage.setItem(`wa-draft:${convId}`, t);
      else localStorage.removeItem(`wa-draft:${convId}`);
    },
    [convId],
  );

  function autosize() {
    const ta = taRef.current;
    if (!ta) return;
    ta.style.height = "auto";
    ta.style.height = Math.min(ta.scrollHeight, 220) + "px";
  }

  const addFiles = useCallback(
    async (list: File[]) => {
      if (!list.length) return;
      const items: Attachment[] = [];
      for (const f of list.slice(0, 10)) {
        const prep = await prepareImage(f);
        const mime = prep.blob.type || f.type || "application/octet-stream";
        if (prep.blob.size > 100 * 1024 * 1024) {
          toast({ tone: "error", text: `${f.name} passa de 100 MB (limite do WhatsApp)` });
          continue;
        }
        items.push({
          key: `${Date.now()}-${Math.random()}`,
          name: prep.name,
          size: prep.blob.size,
          mime,
          preview: mime.startsWith("image/") || mime.startsWith("video/") ? URL.createObjectURL(prep.blob) : null,
          blob: prep.blob,
          uploaded: null,
          progress: 0,
          error: null,
        });
      }
      setFiles((cur) => [...cur, ...items].slice(0, 10));
      taRef.current?.focus();
    },
    [toast],
  );

  useImperativeHandle(ref, () => ({
    focus: (m) => {
      if (m) setMode(m);
      requestAnimationFrame(() => taRef.current?.focus());
    },
    addFiles: (fs) => void addFiles(fs),
    insert: (t) => {
      setText((cur) => (cur ? cur + (cur.endsWith(" ") || cur.endsWith("\n") ? "" : " ") + t : t));
      requestAnimationFrame(() => {
        autosize();
        taRef.current?.focus();
      });
    },
  }));

  const filesRef = useRef(files);
  filesRef.current = files;
  useEffect(() => () => filesRef.current.forEach((f) => f.preview?.startsWith("blob:") && URL.revokeObjectURL(f.preview)), []);

  // ───── atalhos "/" e "@" ─────

  function detectPicker(value: string, caret: number) {
    const before = value.slice(0, caret);
    const m = before.match(/(^|\s)([/@])([\p{L}\p{N}_-]{0,30})$/u);
    if (!m) return setPicker(null);
    const kind = m[2] === "/" ? "snippet" : "mention";
    if (kind === "mention" && mode !== "note") return setPicker(null);
    setPicker({ kind, query: m[3].toLowerCase(), start: caret - m[3].length - 1, index: 0 });
  }

  const snippetResults = useMemo(() => {
    if (picker?.kind !== "snippet") return [];
    const q = picker.query;
    return boot.snippets.filter((s) => !q || s.shortcut.includes(q) || s.title.toLowerCase().includes(q)).slice(0, 8);
  }, [picker, boot.snippets]);

  const mentionResults = useMemo(() => {
    if (picker?.kind !== "mention") return [];
    const q = picker.query;
    return boot.users.filter((u) => u.id !== boot.me.id && (!q || u.name.toLowerCase().includes(q))).slice(0, 8);
  }, [picker, boot.users, boot.me.id]);

  const results = picker?.kind === "snippet" ? snippetResults : mentionResults;

  function choose(i: number) {
    if (!picker) return;
    const ta = taRef.current;
    const caret = ta?.selectionStart ?? text.length;
    let insert = "";
    if (picker.kind === "snippet") {
      const s = snippetResults[i];
      if (!s) return;
      insert = renderVars(s.body, ctxVars(detail, boot));
      if (s.fileId) void attachStored(s.fileId, s.title);
    } else {
      const u = mentionResults[i];
      if (!u) return;
      insert = `@${u.name} `;
      setMentioned((cur) => (cur.some((x) => x.id === u.id) ? cur : [...cur, { id: u.id, name: u.name }]));
    }
    const next = text.slice(0, picker.start) + insert + text.slice(caret);
    setText(next);
    setPicker(null);
    requestAnimationFrame(() => {
      const pos = picker.start + insert.length;
      ta?.focus();
      ta?.setSelectionRange(pos, pos);
      autosize();
    });
  }

  /** Anexo já guardado (arquivo da resposta rápida): descobre o tipo pelo cabeçalho. */
  async function attachStored(fileId: string, title: string) {
    const r = await fetch(fileUrl(fileId), { method: "HEAD" }).catch(() => null);
    const mime = r?.headers.get("content-type")?.split(";")[0] ?? "application/octet-stream";
    const size = Number(r?.headers.get("content-length") ?? 0);
    const name = decodeURIComponent(r?.headers.get("content-disposition")?.match(/filename\*=UTF-8''([^;]+)/)?.[1] ?? title);
    const kind = mediaKindFor(mime, size).kind;
    setFiles((cur) => [
      ...cur,
      { key: `stored-${fileId}-${Date.now()}`, name, size, mime, preview: mime.startsWith("image/") ? fileUrl(fileId) : null, blob: null, uploaded: { fileId, mime, size, filename: name, kind }, progress: 1, error: null },
    ]);
  }

  // ───── envio ─────

  async function uploadAll(list: Attachment[]): Promise<Attachment[]> {
    const out: Attachment[] = [];
    for (const a of list) {
      if (a.uploaded) {
        out.push(a);
        continue;
      }
      try {
        const up = await uploadFile(a.blob!, a.name, {
          onProgress: (p) => setFiles((cur) => cur.map((x) => (x.key === a.key ? { ...x, progress: p } : x))),
        });
        const done = { ...a, uploaded: up, progress: 1, error: null };
        setFiles((cur) => cur.map((x) => (x.key === a.key ? done : x)));
        out.push(done);
      } catch (e) {
        const msg = e instanceof Error ? e.message : "Falha ao enviar o arquivo";
        setFiles((cur) => cur.map((x) => (x.key === a.key ? { ...x, error: msg } : x)));
        throw new Error(`${a.name}: ${msg}`);
      }
    }
    return out;
  }

  async function send() {
    if (sendingRef.current) return;
    const body = text.trim();
    if (!body && !files.length) return;
    if (mode === "reply" && replyBlocked) return;
    if (body.length > 4096) {
      toast({ tone: "error", text: `Texto muito longo: ${body.length} de 4096 caracteres` });
      return;
    }
    sendingRef.current = true;
    setSending(true);
    try {
      const ready = files.length ? await uploadAll(files) : [];
      /** Falha que não chegou a virar mensagem no servidor (sem rede, erro antes de gravar): o conteúdo fica no compositor. */
      let keepText = false;
      const keepFiles = new Set<string>();
      if (mode === "note") {
        const ids = mentioned.filter((m) => body.includes(`@${m.name}`)).map((m) => m.id);
        if (ready.length) {
          for (let i = 0; i < ready.length; i++) await convAction(convId, { action: "note", text: i === 0 ? body : "", mentions: i === 0 ? ids : [], fileId: ready[i].uploaded!.fileId });
        } else await convAction(convId, { action: "note", text: body, mentions: ids });
      } else {
        /** null = enviada; senão o erro e se a mensagem ficou gravada (com "Tentar de novo" na conversa). */
        const trySend = async (content: Record<string, unknown>) => {
          try {
            const r = await convAction<{ ok: boolean; error?: string | null }>(convId, { action: "send", content, replyTo: replyTo?.id ?? null });
            return r.ok ? null : { text: r.error || "A mensagem não foi enviada", saved: true };
          } catch (e) {
            // 502 = a Meta recusou, mas a mensagem ficou gravada como "Não enviada"
            return { text: e instanceof Error ? e.message : "A mensagem não foi enviada", saved: e instanceof ApiError && e.status === 502 };
          }
        };
        // fotos, vídeos e documentos levam a legenda; se houver vários, a legenda vai no primeiro
        let captionUsed = false;
        for (const a of ready) {
          const up = a.uploaded!;
          const kind = up.kind;
          const caption = !captionUsed && kind !== "audio" && kind !== "sticker" && body ? body : null;
          if (caption) captionUsed = true;
          const err = await trySend({ type: kind, fileId: up.fileId, caption, filename: kind === "document" ? up.filename : null });
          if (err) {
            toast({ tone: "error", text: err.text });
            if (!err.saved) {
              keepFiles.add(a.key);
              if (caption) keepText = true;
            }
          }
        }
        if (body && !captionUsed) {
          const err = await trySend({ type: "text", body });
          if (err) {
            toast({ tone: "error", text: err.text });
            if (!err.saved) keepText = true;
          }
        }
      }
      const kept = ready.filter((a) => keepFiles.has(a.key));
      if (!keepText) {
        setText("");
        localStorage.removeItem(`wa-draft:${convId}`);
      }
      files.forEach((f) => !keepFiles.has(f.key) && f.preview?.startsWith("blob:") && URL.revokeObjectURL(f.preview));
      setFiles(kept.map((a) => ({ ...a, error: "Não enviado" })));
      if (!keepText && !kept.length) {
        setMentioned([]);
        onCancelReply();
        vibrateOk();
      }
      onSent();
      requestAnimationFrame(() => {
        autosize();
        taRef.current?.focus();
      });
    } catch (e) {
      toast({ tone: "error", text: e instanceof Error ? e.message : "Não foi possível enviar" });
    } finally {
      sendingRef.current = false;
      setSending(false);
    }
  }

  // ───── áudio ─────

  async function startRec() {
    const mime = recorderMime();
    if (mime === null || !navigator.mediaDevices?.getUserMedia) {
      toast({ tone: "error", text: "Este navegador não grava áudio. Use o Chrome, Edge, Firefox ou Safari atualizado." });
      return;
    }
    const gen = aliveRef.current;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, channelCount: 1 } });
      if (gen !== aliveRef.current) {
        // trocou de conversa enquanto o navegador pedia permissão: desliga o microfone
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      streamRef.current = stream;
      const mr = mime ? new MediaRecorder(stream, { mimeType: mime, audioBitsPerSecond: 32_000 }) : new MediaRecorder(stream);
      chunksRef.current = [];
      mr.ondataavailable = (e) => e.data.size && chunksRef.current.push(e.data);
      mr.onstop = async () => {
        cancelAnimationFrame(rafRef.current);
        stream.getTracks().forEach((t) => t.stop());
        const type = mr.mimeType || mime || "audio/webm";
        const blob = new Blob(chunksRef.current, { type });
        const elapsed = Date.now() - (recStartRef.current ?? Date.now());
        setRec(null);
        if (!sendOnStop.current) return;
        if (elapsed < 700 || blob.size < 1200) {
          toast({ tone: "info", text: "Áudio muito curto. Segure um pouco mais." });
          return;
        }
        await sendVoice(blob, type);
      };
      mr.start(250);
      mrRef.current = mr;
      recStartRef.current = Date.now();
      setRec({ start: Date.now(), level: 0 });
      // medidor de volume
      try {
        const ac = new AudioContext();
        const src = ac.createMediaStreamSource(stream);
        const an = ac.createAnalyser();
        an.fftSize = 256;
        src.connect(an);
        const buf = new Uint8Array(an.frequencyBinCount);
        const loop = () => {
          an.getByteTimeDomainData(buf);
          let peak = 0;
          for (const v of buf) peak = Math.max(peak, Math.abs(v - 128));
          setRec((r) => (r ? { ...r, level: peak / 128 } : r));
          rafRef.current = requestAnimationFrame(loop);
        };
        loop();
        mr.addEventListener("stop", () => ac.close().catch(() => null));
      } catch {
        // sem medidor
      }
    } catch (e) {
      const name = (e as { name?: string })?.name;
      toast({ tone: "error", text: name === "NotAllowedError" ? "Permita o uso do microfone no navegador para gravar áudio." : "Não foi possível acessar o microfone." });
    }
  }
  function stopRec(sendIt: boolean) {
    sendOnStop.current = sendIt;
    if (mrRef.current && mrRef.current.state !== "inactive") mrRef.current.stop();
    else setRec(null);
  }

  useEffect(() => {
    if (!rec) return;
    const t = setInterval(() => {
      const s = (Date.now() - rec.start) / 1000;
      setRecTime(s);
      if (s >= 15 * 60) stopRec(true); // limite de segurança: 15 min
    }, 200);
    return () => clearInterval(t);
  }, [rec]);

  useEffect(
    () => () => {
      aliveRef.current++;
      sendOnStop.current = false;
      if (mrRef.current && mrRef.current.state !== "inactive") mrRef.current.stop();
      streamRef.current?.getTracks().forEach((t) => t.stop());
    },
    [convId],
  );

  async function sendVoice(blob: Blob, type: string) {
    setSending(true);
    try {
      const up = await uploadFile(blob, `audio-${Date.now()}.${audioExt(type)}`, { voice: true });
      const r = await convAction<{ ok: boolean; error?: string | null }>(convId, { action: "send", content: { type: "audio", fileId: up.fileId, voice: up.mime === "audio/ogg" }, replyTo: replyTo?.id ?? null }).catch((e) => ({
        ok: false,
        error: e instanceof Error ? e.message : "Falha",
      }));
      if (!r.ok) toast({ tone: "error", text: r.error || "O áudio não foi enviado" });
      onCancelReply();
      vibrateOk();
      onSent();
    } catch (e) {
      toast({ tone: "error", text: e instanceof Error ? e.message : "O áudio não foi enviado" });
    } finally {
      setSending(false);
    }
  }

  // ───── localização e contato ─────

  async function sendRaw(content: Record<string, unknown>) {
    const r = await convAction<{ ok: boolean; error?: string | null }>(convId, { action: "send", content }).catch((e) => ({ ok: false, error: e instanceof Error ? e.message : "Falha" }));
    if (!r.ok) toast({ tone: "error", text: r.error || "Não foi possível enviar" });
    else onSent();
    return r.ok;
  }

  // ───── render ─────

  const canSend = (text.trim().length > 0 || files.length > 0) && !sending && !(mode === "reply" && replyBlocked);
  const showMic = mode === "reply" && !text.trim() && !files.length && !replyBlocked && !ig;
  const placeholder =
    mode === "note" ? "Nota interna (só a equipe vê). Use @ para chamar alguém" : coarse ? "Mensagem" : "Escreva uma mensagem. / para respostas rápidas";

  return (
    <div className={cx("relative shrink-0 border-t border-wa-line px-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] pt-1.5 md:px-4", mode === "note" ? "bg-wa-note/60" : "bg-wa-panel")}>
      {/* modo */}
      <div className="mb-1.5 flex items-center gap-1" role="tablist" aria-label="Tipo de mensagem">
        {(
          [
            ["reply", "Responder", <Send key="i" className="h-3.5 w-3.5" />],
            ["note", "Nota interna", <StickyNote key="i" className="h-3.5 w-3.5" />],
          ] as const
        ).map(([v, l, icon]) => (
          <button
            key={v}
            type="button"
            role="tab"
            aria-selected={mode === v}
            onClick={() => {
              setMode(v);
              setPicker(null);
              taRef.current?.focus();
            }}
            className={cx(
              "flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-semibold transition",
              mode === v ? (v === "note" ? "bg-wa-note text-wa-warn ring-1 ring-wa-note-line" : "bg-wa-accent-soft text-wa-accent") : "text-wa-muted hover:bg-wa-hover",
            )}
          >
            {icon}
            {l}
          </button>
        ))}
        <span className="ml-auto hidden items-center gap-1 text-[11px] text-wa-faint wa-lg:flex">
          <Kbd>Enter</Kbd> envia · <Kbd>Shift</Kbd>+<Kbd>Enter</Kbd> nova linha
        </span>
      </div>

      {replyTo && (
        <div className="mb-1.5 flex items-start gap-2 rounded-lg border-l-4 border-wa-accent bg-wa-sunken px-3 py-1.5">
          <div className="min-w-0 flex-1 text-[12.5px]">
            <p className="font-semibold text-wa-accent">Respondendo a {replyTo.direction === "IN" ? displayName({ name: detail.contact.name, profileName: detail.contact.profileName, phone: detail.contact.phone }) : replyTo.authorName || "você"}</p>
            <p className="truncate text-wa-muted">{replyTo.body ? plainText(replyTo.body) : "Mídia"}</p>
          </div>
          <button type="button" onClick={onCancelReply} className="grid h-7 w-7 place-items-center rounded-md text-wa-muted hover:bg-wa-hover" aria-label="Cancelar resposta">
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {files.length > 0 && (
        <div className="wa-scroll mb-1.5 flex gap-2 overflow-x-auto pb-1">
          {files.map((f) => (
            <div key={f.key} className="relative flex w-40 shrink-0 items-center gap-2 rounded-lg bg-wa-sunken p-1.5 ring-1 ring-wa-line">
              {f.preview && f.mime.startsWith("image/") ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={f.preview} alt="" className="h-11 w-11 shrink-0 rounded-md object-cover" />
              ) : f.preview && f.mime.startsWith("video/") ? (
                <video src={f.preview} className="h-11 w-11 shrink-0 rounded-md object-cover" muted />
              ) : f.uploaded?.fileId && !f.blob ? (
                <span className="grid h-11 w-11 shrink-0 place-items-center rounded-md bg-wa-panel text-wa-muted">
                  <Zap className="h-5 w-5" />
                </span>
              ) : (
                <span className="grid h-11 w-11 shrink-0 place-items-center rounded-md bg-wa-panel text-wa-muted">
                  <FileText className="h-5 w-5" />
                </span>
              )}
              <div className="min-w-0 flex-1">
                <p className="truncate text-[12px] font-semibold" title={f.name}>
                  {f.name}
                </p>
                <p className={cx("truncate text-[11px]", f.error ? "text-wa-danger" : "text-wa-muted")}>{f.error ? "Falhou" : f.size ? `${kindLabel(f.mime)} · ${humanSize(f.size)}` : "Anexo da resposta"}</p>
                {f.progress > 0 && f.progress < 1 && (
                  <div className="mt-1 h-1 overflow-hidden rounded-full bg-wa-line">
                    <div className="h-full bg-wa-green transition-[width]" style={{ width: `${Math.round(f.progress * 100)}%` }} />
                  </div>
                )}
              </div>
              {!sending && (
                <button
                  type="button"
                  onClick={() => {
                    if (f.preview?.startsWith("blob:")) URL.revokeObjectURL(f.preview);
                    setFiles((cur) => cur.filter((x) => x.key !== f.key));
                  }}
                  className="absolute -right-1.5 -top-1.5 grid h-5 w-5 place-items-center rounded-full bg-wa-text text-wa-panel [@media(pointer:coarse)]:h-7 [@media(pointer:coarse)]:w-7"
                  aria-label={`Remover ${f.name}`}
                >
                  <X className="h-3 w-3" />
                </button>
              )}
            </div>
          ))}
        </div>
      )}

      {replyBlocked && mode === "reply" ? (
        <div className="flex flex-col gap-2 rounded-xl bg-wa-sunken p-3 text-[13px] sm:flex-row sm:items-center">
          <p className="min-w-0 flex-1 text-wa-muted">
            {disabledReason ?? (
              ig ? (
                <>
                  <strong className="text-wa-text">A janela de 24 h está fechada.</strong> Pela regra do Instagram, só dá para responder quando o cliente mandar uma nova mensagem.
                </>
              ) : (
                <>
                  <strong className="text-wa-text">A janela de 24 h está fechada.</strong> Pela regra do WhatsApp, a conversa só pode ser retomada com um modelo aprovado.
                </>
              )
            )}
          </p>
          <div className="flex shrink-0 gap-2">
            {!disabledReason && !ig && (
              <button type="button" onClick={onTemplate} className={btn("primary", "sm")}>
                <LayoutTemplate className="h-4 w-4" /> Enviar modelo
              </button>
            )}
            <button type="button" onClick={() => setMode("note")} className={btn("secondary", "sm")}>
              <StickyNote className="h-4 w-4" /> Nota
            </button>
          </div>
        </div>
      ) : rec ? (
        <div className="flex items-center gap-2 py-1">
          <button type="button" onClick={() => stopRec(false)} className={cx(iconBtn, "text-wa-danger")} aria-label="Descartar áudio">
            <Trash2 className="h-5 w-5" />
          </button>
          <div className="flex min-w-0 flex-1 items-center gap-3 rounded-full bg-wa-sunken px-4 py-2.5">
            <span className="wa-rec h-2.5 w-2.5 shrink-0 rounded-full bg-wa-danger" />
            <span className="w-12 shrink-0 font-mono text-sm tabular-nums">{clock(recTime)}</span>
            <div className="flex h-6 flex-1 items-center gap-[3px] overflow-hidden" aria-hidden>
              {Array.from({ length: 28 }).map((_, i) => (
                <span key={i} className="w-[3px] rounded-full bg-wa-green/80 transition-[height]" style={{ height: `${Math.max(12, Math.min(100, rec.level * 260 * (0.5 + Math.abs(Math.sin(i * 1.7 + recTime * 3)))))}%` }} />
              ))}
            </div>
            <span className="hidden text-xs text-wa-muted sm:inline">Gravando</span>
          </div>
          <button type="button" onClick={() => stopRec(true)} className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-wa-green text-white shadow" aria-label="Enviar áudio">
            <Send className="h-5 w-5" />
          </button>
        </div>
      ) : (
        <div className="flex items-end gap-1">
          <button ref={emojiRef} type="button" onClick={() => setEmoji((v) => !v)} className={cx(iconBtn, "hidden sm:inline-grid")} aria-label="Emojis" aria-expanded={emoji}>
            <Smile className="h-5 w-5" />
          </button>
          <button ref={attachRef} type="button" onClick={() => setAttach((v) => !v)} className={iconBtn} aria-label="Anexar" aria-expanded={attach} disabled={sending}>
            <Paperclip className="h-5 w-5" />
          </button>
          <div className="relative min-w-0 flex-1">
            <textarea
              ref={taRef}
              value={text}
              rows={1}
              readOnly={sending}
              onChange={(e) => {
                setText(e.target.value);
                autosize();
                detectPicker(e.target.value, e.target.selectionStart ?? e.target.value.length);
              }}
              onClick={(e) => detectPicker(text, (e.target as HTMLTextAreaElement).selectionStart ?? text.length)}
              onPaste={(e) => {
                const fs = Array.from(e.clipboardData.files ?? []);
                if (fs.length) {
                  e.preventDefault();
                  void addFiles(fs);
                }
              }}
              onKeyDown={(e) => {
                if (picker && results.length) {
                  if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                    e.preventDefault();
                    setPicker({ ...picker, index: (picker.index + (e.key === "ArrowDown" ? 1 : -1) + results.length) % results.length });
                    return;
                  }
                  if (e.key === "Enter" || e.key === "Tab") {
                    e.preventDefault();
                    choose(picker.index);
                    return;
                  }
                }
                if (e.key === "Escape") {
                  if (picker) {
                    e.stopPropagation();
                    setPicker(null);
                  } else if (replyTo) {
                    e.stopPropagation();
                    onCancelReply();
                  } else (e.target as HTMLTextAreaElement).blur();
                  return;
                }
                if (e.key === "Enter" && !e.nativeEvent.isComposing && e.keyCode !== 229) {
                  if (e.metaKey || e.ctrlKey || (!e.shiftKey && !coarse)) {
                    e.preventDefault();
                    void send();
                  }
                }
              }}
              placeholder={placeholder}
              aria-label={mode === "note" ? "Nota interna" : "Mensagem"}
              className={cx(
                "wa-scroll block max-h-[220px] min-h-[44px] w-full resize-none rounded-2xl px-4 py-[11px] text-[14.5px] leading-[1.45] outline-none ring-1 transition placeholder:text-wa-faint focus:ring-2",
                mode === "note" ? "bg-wa-note text-wa-text ring-wa-note-line focus:ring-wa-warn" : "bg-wa-sunken text-wa-text ring-transparent focus:ring-wa-accent",
              )}
            />
            {picker && results.length > 0 && (
              <div className="wa-pop wa-shadow absolute bottom-[calc(100%+8px)] left-0 z-40 w-full max-w-md overflow-hidden rounded-xl bg-wa-elev p-1 ring-1 ring-wa-line" role="listbox">
                <p className="flex items-center gap-1.5 px-2.5 pb-1 pt-1.5 text-[11px] font-semibold uppercase tracking-wide text-wa-faint">
                  {picker.kind === "snippet" ? (
                    <>
                      <Zap className="h-3 w-3" /> Respostas rápidas
                    </>
                  ) : (
                    <>
                      <AtSign className="h-3 w-3" /> Chamar na nota
                    </>
                  )}
                </p>
                {picker.kind === "snippet"
                  ? snippetResults.map((s, i) => (
                      <button
                        key={s.id}
                        type="button"
                        role="option"
                        aria-selected={i === picker.index}
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => choose(i)}
                        onMouseEnter={() => setPicker({ ...picker, index: i })}
                        className={cx("block w-full rounded-lg px-2.5 py-2 text-left", i === picker.index ? "bg-wa-accent-soft" : "hover:bg-wa-hover")}
                      >
                        <span className="flex items-center gap-2 text-[13px] font-semibold">
                          <span className="font-mono text-wa-accent">/{s.shortcut}</span> {s.title}
                          {s.fileId && <Paperclip className="h-3 w-3 text-wa-muted" />}
                        </span>
                        <span className="line-clamp-1 text-[12px] text-wa-muted">{s.body}</span>
                      </button>
                    ))
                  : mentionResults.map((u, i) => (
                      <button
                        key={u.id}
                        type="button"
                        role="option"
                        aria-selected={i === picker.index}
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => choose(i)}
                        onMouseEnter={() => setPicker({ ...picker, index: i })}
                        className={cx("flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-[13px]", i === picker.index ? "bg-wa-accent-soft" : "hover:bg-wa-hover")}
                      >
                        <User className="h-4 w-4 text-wa-muted" /> {u.name}
                        {u.online && <span className="ml-auto h-2 w-2 rounded-full bg-wa-green" title="Online" />}
                      </button>
                    ))}
              </div>
            )}
          </div>
          {showMic ? (
            <button type="button" onClick={startRec} disabled={sending} className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-wa-green text-white shadow transition hover:brightness-110 disabled:opacity-50" aria-label="Gravar áudio">
              {sending ? <Loader2 className="h-5 w-5 animate-spin" /> : <Mic className="h-5 w-5" />}
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void send()}
              disabled={!canSend}
              className={cx("grid h-11 w-11 shrink-0 place-items-center rounded-full text-white shadow transition hover:brightness-110 disabled:opacity-40", mode === "note" ? "bg-wa-warn" : "bg-wa-green")}
              aria-label={mode === "note" ? "Salvar nota" : "Enviar"}
            >
              {sending ? <Loader2 className="h-5 w-5 animate-spin" /> : <Send className="h-5 w-5" />}
            </button>
          )}
        </div>
      )}

      <input
        ref={mediaInput}
        type="file"
        accept="image/*,video/*"
        multiple
        hidden
        onChange={(e) => {
          void addFiles(Array.from(e.target.files ?? []));
          e.target.value = "";
        }}
      />
      <input
        ref={docInput}
        type="file"
        accept={ig ? "application/pdf" : undefined}
        multiple
        hidden
        onChange={(e) => {
          void addFiles(Array.from(e.target.files ?? []));
          e.target.value = "";
        }}
      />

      <Popover open={emoji} onClose={() => setEmoji(false)} anchor={emojiRef} side="top" width={300}>
        <div className="grid grid-cols-8 gap-0.5 p-1">
          {EMOJIS.map((e) => (
            <button
              key={e}
              type="button"
              className="grid h-8 w-8 place-items-center rounded-md text-[19px] hover:bg-wa-hover"
              onClick={() => {
                const ta = taRef.current;
                const s = ta?.selectionStart ?? text.length;
                const en = ta?.selectionEnd ?? text.length;
                const next = text.slice(0, s) + e + text.slice(en);
                setText(next);
                requestAnimationFrame(() => {
                  ta?.focus();
                  ta?.setSelectionRange(s + e.length, s + e.length);
                });
              }}
              aria-label={e}
            >
              {e}
            </button>
          ))}
        </div>
      </Popover>

      <Popover open={attach} onClose={() => setAttach(false)} anchor={attachRef} side="top" width={230}>
        <MenuItem
          icon={<ImageIcon className="text-[#7c5cff]" />}
          onClick={() => {
            setAttach(false);
            mediaInput.current?.click();
          }}
        >
          Fotos e vídeos
        </MenuItem>
        <MenuItem
          icon={<FileText className="text-[#2f7cf6]" />}
          onClick={() => {
            setAttach(false);
            docInput.current?.click();
          }}
        >
          Documento
        </MenuItem>
        {mode === "reply" && !ig && (
          <>
            <MenuItem
              icon={<MapPin className="text-[#16a34a]" />}
              disabled={replyBlocked}
              onClick={() => {
                setAttach(false);
                setLoc(true);
              }}
            >
              Localização
            </MenuItem>
            <MenuItem
              icon={<User className="text-[#0891b2]" />}
              disabled={replyBlocked}
              onClick={() => {
                setAttach(false);
                setCard(true);
              }}
            >
              Contato
            </MenuItem>
            <MenuItem
              icon={<LayoutTemplate className="text-[#e11d48]" />}
              onClick={() => {
                setAttach(false);
                onTemplate();
              }}
            >
              Modelo aprovado
            </MenuItem>
          </>
        )}
      </Popover>

      <LocationDialog open={loc} onClose={() => setLoc(false)} onSend={(c) => sendRaw({ type: "location", ...c })} />
      <ContactCardDialog open={card} onClose={() => setCard(false)} onSend={(c) => sendRaw({ type: "contacts", contacts: [c] })} />
    </div>
  );
});

function LocationDialog({ open, onClose, onSend }: { open: boolean; onClose: () => void; onSend: (c: { latitude: number; longitude: number; name: string | null; address: string | null }) => Promise<boolean> }) {
  const [lat, setLat] = useState("");
  const [lng, setLng] = useState("");
  const [name, setName] = useState("");
  const [addr, setAddr] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  function fromPaste(v: string) {
    // aceita "-23.56, -46.65" ou um link do Google Maps com @lat,lng
    const m = v.match(/(-?\d{1,2}\.\d+)\s*,\s*(-?\d{1,3}\.\d+)/);
    if (m) {
      setLat(m[1]);
      setLng(m[2]);
      return true;
    }
    return false;
  }
  const la = Number(lat.replace(",", "."));
  const lo = Number(lng.replace(",", "."));
  const valid = lat !== "" && lng !== "" && Math.abs(la) <= 90 && Math.abs(lo) <= 180;
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Enviar localização"
      size="sm"
      footer={
        <>
          <button type="button" className={btn("secondary", "sm")} onClick={onClose}>
            Cancelar
          </button>
          <button
            type="button"
            className={btn("primary", "sm")}
            disabled={!valid || busy}
            onClick={async () => {
              setBusy(true);
              setErr(null);
              const ok = await onSend({ latitude: la, longitude: lo, name: name.trim() || null, address: addr.trim() || null });
              setBusy(false);
              if (ok) {
                onClose();
                setLat("");
                setLng("");
                setName("");
                setAddr("");
              } else setErr("Não foi possível enviar.");
            }}
          >
            {busy && <Loader2 className="h-4 w-4 animate-spin" />} Enviar
          </button>
        </>
      }
    >
      <div className="space-y-3">
        <p className="text-[13px] text-wa-muted">Cole as coordenadas ou um link do Google Maps (ex.: -23.5614, -46.6559).</p>
        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className={labelCls} htmlFor="loc-lat">
              Latitude
            </label>
            <input id="loc-lat" className={inputCls} value={lat} inputMode="decimal" onChange={(e) => (fromPaste(e.target.value) ? null : setLat(e.target.value))} />
          </div>
          <div>
            <label className={labelCls} htmlFor="loc-lng">
              Longitude
            </label>
            <input id="loc-lng" className={inputCls} value={lng} inputMode="decimal" onChange={(e) => setLng(e.target.value)} />
          </div>
        </div>
        <div>
          <label className={labelCls} htmlFor="loc-name">
            Nome do lugar (opcional)
          </label>
          <input id="loc-name" className={inputCls} value={name} onChange={(e) => setName(e.target.value)} placeholder="Hotel, aeroporto, agência…" />
        </div>
        <div>
          <label className={labelCls} htmlFor="loc-addr">
            Endereço (opcional)
          </label>
          <input id="loc-addr" className={inputCls} value={addr} onChange={(e) => setAddr(e.target.value)} />
        </div>
        {err && <p className="text-[13px] text-wa-danger">{err}</p>}
      </div>
    </Dialog>
  );
}

function ContactCardDialog({ open, onClose, onSend }: { open: boolean; onClose: () => void; onSend: (c: { name: string; phone: string }) => Promise<boolean> }) {
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [busy, setBusy] = useState(false);
  const digits = phone.replace(/\D/g, "");
  const valid = name.trim().length > 0 && digits.length >= 10;
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Enviar contato"
      size="sm"
      footer={
        <>
          <button type="button" className={btn("secondary", "sm")} onClick={onClose}>
            Cancelar
          </button>
          <button
            type="button"
            className={btn("primary", "sm")}
            disabled={!valid || busy}
            onClick={async () => {
              setBusy(true);
              const ok = await onSend({ name: name.trim(), phone: digits.length <= 11 ? `+55${digits}` : `+${digits}` });
              setBusy(false);
              if (ok) {
                onClose();
                setName("");
                setPhone("");
              }
            }}
          >
            {busy && <Loader2 className="h-4 w-4 animate-spin" />} Enviar
          </button>
        </>
      }
    >
      <div className="space-y-3">
        <div>
          <label className={labelCls} htmlFor="card-name">
            Nome
          </label>
          <input id="card-name" className={inputCls} value={name} onChange={(e) => setName(e.target.value)} autoComplete="off" />
        </div>
        <div>
          <label className={labelCls} htmlFor="card-phone">
            Telefone com DDD
          </label>
          <input id="card-phone" className={inputCls} value={phone} onChange={(e) => setPhone(e.target.value)} inputMode="tel" placeholder="(11) 98765-4321" autoComplete="off" />
        </div>
      </div>
    </Dialog>
  );
}

