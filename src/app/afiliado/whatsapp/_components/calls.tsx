"use client";

/**
 * Ligações pelo WhatsApp no navegador do atendente (WebRTC).
 * O servidor só faz a sinalização com a Meta; o áudio vai direto entre o navegador e o WhatsApp.
 * Fica no layout, então a ligação continua enquanto a pessoa navega pelas telas do WhatsApp.
 */
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import Link from "next/link";
import { Mic, MicOff, Phone, PhoneIncoming, PhoneOff } from "lucide-react";
import { subscribeFeed } from "./feed";
import { usePwa } from "./pwa";
import { cx } from "./styles";
import { Avatar, useToast } from "./ui";

type LiveCall = {
  id: string;
  direction: "IN" | "OUT";
  status: string;
  conversationId: string;
  contactName: string;
  phone: string;
  offerSdp: string | null;
  answerSdp: string | null;
  agentId: string | null;
  agentName: string | null;
  createdAt: string;
  answeredAt: string | null;
};

type Session = {
  callId: string | null;
  conversationId: string;
  name: string;
  dir: "IN" | "OUT";
  answeredAt: number | null;
  connected: boolean;
  testTone: boolean;
};

type Ctx = {
  start: (conversationId: string, name: string) => Promise<void>;
  askPermission: (conversationId: string) => Promise<boolean>;
  inCall: boolean;
};
const CallCtx = createContext<Ctx>({
  start: async () => {},
  askPermission: async () => false,
  inCall: false,
});
export const useCalls = () => useContext(CallCtx);

async function api(body: Record<string, unknown>) {
  const r = await fetch("/api/afiliado/whatsapp/calls", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const j = (await r.json().catch(() => ({}))) as {
    error?: string;
    callId?: string;
  };
  if (!r.ok) throw new Error(j.error ?? "Não foi possível completar a ligação");
  return j;
}

/** Sem trickle ICE: a Meta quer a SDP completa, então espera juntar os candidatos. */
function gathered(pc: RTCPeerConnection) {
  return new Promise<void>((resolve) => {
    if (pc.iceGatheringState === "complete") return resolve();
    const t = setTimeout(resolve, 3000);
    pc.addEventListener("icegatheringstatechange", () => {
      if (pc.iceGatheringState === "complete") {
        clearTimeout(t);
        resolve();
      }
    });
  });
}

function mmss(ms: number) {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/** Cartões de ligação tocando ao mesmo tempo; o resto vira um contador, para não cobrir a conversa. */
const MAX_RINGING_CARDS = 2;

export function CallProvider({
  userId,
  children,
}: {
  userId: string;
  children: ReactNode;
}) {
  const toast = useToast();
  const [calls, setCalls] = useState<LiveCall[]>([]);
  const [session, setSession] = useState<Session | null>(null);
  const [muted, setMuted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [, tick] = useState(0);
  const pc = useRef<RTCPeerConnection | null>(null);
  const local = useRef<MediaStream | null>(null);
  const toneCtx = useRef<AudioContext | null>(null);
  const audio = useRef<HTMLAudioElement | null>(null);
  const seen = useRef(false);
  /** Ligação de saída sendo montada (antes de existir pc/sessão): trava o clique duplo. */
  const starting = useRef(false);
  /** Muda a cada desligar: uma ligação que ainda estava sendo montada percebe e desiste. */
  const attempt = useRef(0);
  const { push } = usePwa();

  const load = useCallback(async () => {
    try {
      const r = await fetch("/api/afiliado/whatsapp/calls", {
        cache: "no-store",
      });
      if (!r.ok) return;
      const j = (await r.json()) as { calls: LiveCall[] };
      setCalls(j.calls);
    } catch {
      // sem rede: tenta de novo no próximo aviso
    }
  }, []);

  // avisos em tempo real; e uma conferida de tempos em tempos (mais frequente durante a ligação)
  useEffect(() => {
    void load();
    // mesma conexão de tempo real da caixa de entrada (uma por aba)
    return subscribeFeed((items) => {
      if (items.some((i) => i.k === "call")) void load();
    });
  }, [load]);
  useEffect(() => {
    const t = setInterval(load, session ? 2500 : 15000);
    return () => clearInterval(t);
  }, [load, session]);
  useEffect(() => {
    if (!session?.answeredAt) return;
    const t = setInterval(() => tick((n) => n + 1), 1000);
    return () => clearInterval(t);
  }, [session?.answeredAt]);

  const cleanup = useCallback(() => {
    pc.current?.getSenders().forEach((s) => s.track?.stop());
    pc.current?.close();
    pc.current = null;
    local.current?.getTracks().forEach((t) => t.stop());
    local.current = null;
    void toneCtx.current?.close();
    toneCtx.current = null;
    seen.current = false;
    setSession(null);
    setMuted(false);
  }, []);
  useEffect(() => cleanup, [cleanup]);

  /** Microfone; sem microfone (ou sem permissão), um tom baixo para testar a ligação. */
  async function media(): Promise<{ stream: MediaStream; tone: boolean }> {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true },
      });
      return { stream, tone: false };
    } catch {
      const ctx = new AudioContext();
      const osc = ctx.createOscillator();
      osc.frequency.value = 523;
      const gain = ctx.createGain();
      gain.gain.value = 0.03;
      const dest = ctx.createMediaStreamDestination();
      osc.connect(gain).connect(dest);
      osc.start();
      toneCtx.current = ctx;
      return { stream: dest.stream, tone: true };
    }
  }

  async function peer() {
    const { stream, tone } = await media();
    local.current = stream;
    const p = new RTCPeerConnection({ bundlePolicy: "max-bundle" });
    stream.getAudioTracks().forEach((t) => p.addTrack(t, stream));
    p.ontrack = (e) => {
      if (audio.current) {
        audio.current.srcObject = e.streams[0] ?? new MediaStream([e.track]);
        void audio.current.play().catch(() => null);
      }
    };
    p.onconnectionstatechange = () => {
      setSession((s) =>
        s ? { ...s, connected: p.connectionState === "connected" } : s,
      );
      if (p.connectionState === "failed")
        toast({
          tone: "error",
          text: "O áudio da ligação não conectou. Confira a internet e tente de novo.",
        });
    };
    pc.current = p;
    return { p, tone };
  }

  async function answer(c: LiveCall) {
    if (session || busy || !c.offerSdp) return;
    setBusy(true);
    try {
      const { p, tone } = await peer();
      setSession({
        callId: c.id,
        conversationId: c.conversationId,
        name: c.contactName,
        dir: "IN",
        answeredAt: null,
        connected: false,
        testTone: tone,
      });
      await p.setRemoteDescription({ type: "offer", sdp: c.offerSdp });
      await p.setLocalDescription(await p.createAnswer());
      await gathered(p);
      await api({
        action: "answer",
        callId: c.id,
        sdp: p.localDescription?.sdp,
      });
      setSession((s) => (s ? { ...s, answeredAt: Date.now() } : s));
      if (tone)
        toast({
          tone: "info",
          text: "Sem acesso ao microfone: o cliente ouve um tom de teste. Libere o microfone no navegador.",
        });
      void load();
    } catch (e) {
      cleanup();
      toast({
        tone: "error",
        text: e instanceof Error ? e.message : "Não foi possível atender",
      });
    } finally {
      setBusy(false);
    }
  }

  async function reject(c: LiveCall) {
    setCalls((l) => l.filter((x) => x.id !== c.id));
    try {
      await api({ action: "reject", callId: c.id });
    } catch (e) {
      toast({
        tone: "error",
        text: e instanceof Error ? e.message : "Não foi possível recusar",
      });
    }
  }

  async function hangup() {
    const id = session?.callId;
    attempt.current++;
    cleanup();
    if (id) await api({ action: "end", callId: id }).catch(() => null);
    void load();
  }

  const start = useCallback(
    async (conversationId: string, name: string) => {
      if (pc.current || starting.current) {
        toast({
          tone: "info",
          text: "Termine a ligação atual antes de começar outra.",
        });
        return;
      }
      starting.current = true;
      const my = ++attempt.current;
      try {
        const { p, tone } = await peer();
        setSession({
          callId: null,
          conversationId,
          name,
          dir: "OUT",
          answeredAt: null,
          connected: false,
          testTone: tone,
        });
        await p.setLocalDescription(await p.createOffer());
        await gathered(p);
        if (my !== attempt.current) return;
        const r = await api({
          action: "start",
          conversationId,
          sdp: p.localDescription?.sdp,
        });
        if (my !== attempt.current) {
          // desligou enquanto a Meta iniciava a chamada: encerra para o telefone do cliente não ficar tocando
          if (r.callId) await api({ action: "end", callId: r.callId }).catch(() => null);
          void load();
          return;
        }
        setSession((s) => (s ? { ...s, callId: r.callId ?? null } : s));
        void load();
      } catch (e) {
        if (my !== attempt.current) return; // já desligada: o erro é da conexão fechada
        cleanup();
        toast({
          tone: "error",
          text: e instanceof Error ? e.message : "Não foi possível ligar",
        });
      } finally {
        starting.current = false;
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [cleanup, load, toast],
  );

  const askPermission = useCallback(
    async (conversationId: string) => {
      try {
        await api({ action: "permission", conversationId });
        toast({
          tone: "ok",
          text: "Pedido enviado. Quando o cliente permitir, o botão de ligar aparece aqui.",
        });
        return true;
      } catch (e) {
        toast({
          tone: "error",
          text:
            e instanceof Error
              ? e.message
              : "Não foi possível pedir a permissão",
        });
        return false;
      }
    },
    [toast],
  );

  // acompanha a ligação em andamento
  const mine = session?.callId
    ? calls.find((c) => c.id === session.callId)
    : undefined;
  useEffect(() => {
    if (!session?.callId) return;
    if (mine) {
      seen.current = true;
      if (
        session.dir === "OUT" &&
        mine.answerSdp &&
        pc.current &&
        !pc.current.remoteDescription
      ) {
        void pc.current
          .setRemoteDescription({ type: "answer", sdp: mine.answerSdp })
          .then(() =>
            setSession((s) => (s ? { ...s, answeredAt: Date.now() } : s)),
          );
      }
      return;
    }
    // sumiu da lista: terminou do outro lado
    if (seen.current) {
      const answered = !!session.answeredAt;
      cleanup();
      toast({
        tone: "info",
        text: answered
          ? "Ligação encerrada"
          : session.dir === "OUT"
            ? "O cliente não atendeu"
            : "A ligação caiu",
      });
    }
  }, [mine, session, cleanup, toast]);

  const ringing = calls.filter(
    (c) =>
      c.direction === "IN" &&
      c.status === "RINGING" &&
      c.id !== session?.callId,
  );

  // toque das ligações recebidas (gerado, sem arquivo) e aviso do sistema com a aba em segundo plano
  const ringKey = session ? "" : ringing.map((c) => c.id).join(",");
  useEffect(() => {
    if (!ringKey) return;
    let ctx: AudioContext | null = null;
    try {
      ctx = new AudioContext();
      void ctx.resume().catch(() => null);
    } catch {
      ctx = null;
    }
    const ring = () => {
      if (!ctx || ctx.state !== "running") return; // sem interação na página o navegador bloqueia o som
      for (const [at, f] of [[0, 660], [0.18, 880], [0.6, 660], [0.78, 880]] as const) {
        const o = ctx.createOscillator();
        const g = ctx.createGain();
        o.frequency.value = f;
        g.gain.setValueAtTime(0.0001, ctx.currentTime + at);
        g.gain.exponentialRampToValueAtTime(0.09, ctx.currentTime + at + 0.02);
        g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + at + 0.16);
        o.connect(g).connect(ctx.destination);
        o.start(ctx.currentTime + at);
        o.stop(ctx.currentTime + at + 0.18);
      }
    };
    ring();
    const t = setInterval(ring, 2500);
    // com push ligado o service worker já avisa (e toca) a ligação
    let n: Notification | null = null;
    if (document.hidden && push !== "on" && "Notification" in window && Notification.permission === "granted") {
      try {
        n = new Notification("Ligação pelo WhatsApp", { body: ringing[0]?.contactName ?? "", tag: "wa-call", requireInteraction: true });
        n.onclick = () => {
          window.focus();
          n?.close();
        };
      } catch {
        // alguns navegadores só notificam por service worker
      }
    }
    return () => {
      clearInterval(t);
      n?.close();
      void ctx?.close().catch(() => null);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ringKey, push]);

  return (
    <CallCtx.Provider value={{ start, askPermission, inCall: !!session }}>
      {children}
      {/* eslint-disable-next-line jsx-a11y/media-has-caption */}
      <audio ref={audio} autoPlay className="hidden" />
      {(ringing.length > 0 || session) && (
        <div
          className="pointer-events-none fixed inset-x-0 top-2 z-[85] flex flex-col items-center gap-2 px-2 md:top-3"
          role="region"
          aria-label="Ligações do WhatsApp"
        >
          {session && (
            <div className="wa-pop wa-shadow pointer-events-auto flex w-full max-w-md items-center gap-3 rounded-2xl bg-wa-elev px-3 py-2.5 ring-1 ring-wa-line">
              <Avatar name={session.name} size={38} />
              <div className="min-w-0 flex-1">
                <Link
                  href={`/afiliado/whatsapp?c=${session.conversationId}`}
                  className="block truncate text-sm font-semibold hover:underline"
                >
                  {session.name}
                </Link>
                <p
                  className="truncate text-xs text-wa-muted"
                  aria-live="polite"
                >
                  {session.answeredAt
                    ? `${mmss(Date.now() - session.answeredAt)}${session.connected ? "" : " · conectando o áudio…"}${session.testTone ? " · tom de teste" : ""}`
                    : session.dir === "OUT"
                      ? "Chamando pelo WhatsApp…"
                      : "Atendendo…"}
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  const next = !muted;
                  local.current
                    ?.getAudioTracks()
                    .forEach((t) => (t.enabled = !next));
                  setMuted(next);
                }}
                className={cx(
                  "grid h-10 w-10 place-items-center rounded-full ring-1 ring-wa-line transition hover:bg-wa-hover",
                  muted && "bg-wa-sunken text-wa-danger",
                )}
                aria-pressed={muted}
                aria-label={
                  muted ? "Ligar o microfone" : "Silenciar o microfone"
                }
                title={muted ? "Ligar o microfone" : "Silenciar"}
              >
                {muted ? (
                  <MicOff className="h-[18px] w-[18px]" />
                ) : (
                  <Mic className="h-[18px] w-[18px]" />
                )}
              </button>
              <button
                type="button"
                onClick={hangup}
                className="grid h-10 w-10 place-items-center rounded-full bg-wa-danger text-white transition hover:opacity-90"
                aria-label="Desligar"
                title="Desligar"
              >
                <PhoneOff className="h-[18px] w-[18px]" />
              </button>
            </div>
          )}
          {ringing.slice(0, MAX_RINGING_CARDS).map((c) => (
            <div
              key={c.id}
              className="wa-pop wa-shadow pointer-events-auto flex w-full max-w-md items-center gap-3 rounded-2xl bg-wa-elev px-3 py-2.5 ring-1 ring-wa-line"
              role="alert"
            >
              <span className="relative">
                <Avatar name={c.contactName} size={38} />
                <PhoneIncoming
                  className="absolute -bottom-1 -right-1 h-4 w-4 animate-pulse rounded-full bg-wa-ok p-0.5 text-white"
                  aria-hidden
                />
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold">
                  {c.contactName}
                </p>
                <p className="truncate text-xs text-wa-muted">
                  Ligando pelo WhatsApp
                  {c.agentId && c.agentId !== userId
                    ? ` · ${c.agentName} está atendendo`
                    : ""}
                </p>
              </div>
              <button
                type="button"
                onClick={() => reject(c)}
                className="grid h-10 w-10 place-items-center rounded-full bg-wa-danger text-white transition hover:opacity-90"
                aria-label={`Recusar a ligação de ${c.contactName}`}
                title="Recusar"
              >
                <PhoneOff className="h-[18px] w-[18px]" />
              </button>
              <button
                type="button"
                onClick={() => answer(c)}
                disabled={busy || !!session}
                className="grid h-10 w-10 place-items-center rounded-full bg-wa-ok text-white transition hover:opacity-90 disabled:opacity-50"
                aria-label={`Atender a ligação de ${c.contactName}`}
                title={
                  session ? "Termine a ligação atual para atender" : "Atender"
                }
              >
                <Phone className="h-[18px] w-[18px]" />
              </button>
            </div>
          ))}
          {ringing.length > MAX_RINGING_CARDS && (
            <p
              className="wa-shadow pointer-events-auto rounded-full bg-wa-elev px-3 py-1 text-xs font-medium ring-1 ring-wa-line"
              role="status"
            >
              Mais {ringing.length - MAX_RINGING_CARDS}{" "}
              {ringing.length - MAX_RINGING_CARDS === 1
                ? "ligação tocando"
                : "ligações tocando"}
            </p>
          )}
        </div>
      )}
    </CallCtx.Provider>
  );
}
