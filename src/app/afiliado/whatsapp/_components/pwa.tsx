"use client";

/**
 * App instalável (PWA): registra o service worker, guarda o convite de instalação do navegador
 * e liga ou desliga as notificações push deste aparelho.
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
import { BellOff, BellRing, Download, Share, Smartphone } from "lucide-react";
import { useRouter } from "next/navigation";
import { cx } from "./styles";
import { MenuLabel, Switch, useToast } from "./ui";

type InstallEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
};
export type PushState =
  "loading" | "unsupported" | "unconfigured" | "denied" | "off" | "on";

type Ctx = {
  installed: boolean;
  canInstall: boolean;
  ios: boolean;
  install: () => Promise<void>;
  push: PushState;
  setPush: (on: boolean) => Promise<void>;
};
const PwaCtx = createContext<Ctx>({
  installed: false,
  canInstall: false,
  ios: false,
  install: async () => {},
  push: "loading",
  setPush: async () => {},
});
export const usePwa = () => useContext(PwaCtx);

function keyBytes(b64: string): Uint8Array<ArrayBuffer> {
  const s = atob(
    (b64 + "=".repeat((4 - (b64.length % 4)) % 4))
      .replace(/-/g, "+")
      .replace(/_/g, "/"),
  );
  const out = new Uint8Array(new ArrayBuffer(s.length));
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

export function PwaProvider({ children }: { children: ReactNode }) {
  const toast = useToast();
  const router = useRouter();
  const [installed, setInstalled] = useState(false);
  const [ios, setIos] = useState(false);
  const [push, setPushState] = useState<PushState>("loading");
  const prompt = useRef<InstallEvent | null>(null);
  const [canInstall, setCanInstall] = useState(false);
  const reg = useRef<ServiceWorkerRegistration | null>(null);
  const publicKey = useRef<string | null>(null);

  useEffect(() => {
    const standalone =
      matchMedia("(display-mode: standalone)").matches ||
      (navigator as Navigator & { standalone?: boolean }).standalone === true;
    setInstalled(standalone);
    setIos(
      /iphone|ipad|ipod/i.test(navigator.userAgent) &&
        !/crios|fxios/i.test(navigator.userAgent),
    );
    const onPrompt = (e: Event) => {
      e.preventDefault();
      prompt.current = e as InstallEvent;
      setCanInstall(true);
    };
    const onInstalled = () => {
      setInstalled(true);
      setCanInstall(false);
      prompt.current = null;
    };
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);

    let alive = true;
    (async () => {
      if (!("serviceWorker" in navigator)) {
        setPushState("unsupported");
        return;
      }
      try {
        reg.current = await navigator.serviceWorker.register(
          "/afiliado/whatsapp/sw.js",
          { scope: "/afiliado/whatsapp", updateViaCache: "none" },
        );
      } catch {
        if (alive) setPushState("unsupported");
        return;
      }
      if (!("PushManager" in window) || !("Notification" in window)) {
        if (alive) setPushState("unsupported");
        return;
      }
      const r = await fetch("/api/afiliado/whatsapp/push", {
        cache: "no-store",
      }).catch(() => null);
      const j = r?.ok
        ? ((await r.json()) as { publicKey: string | null })
        : { publicKey: null };
      publicKey.current = j.publicKey;
      if (!alive) return;
      if (!j.publicKey) return setPushState("unconfigured");
      if (Notification.permission === "denied") return setPushState("denied");
      const sub = await reg.current.pushManager
        .getSubscription()
        .catch(() => null);
      setPushState(sub ? "on" : "off");
    })();
    return () => {
      alive = false;
      window.removeEventListener("beforeinstallprompt", onPrompt);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  // clique numa notificação com a tela aberta: o service worker avisa aqui em vez de recarregar a página
  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    const sw = navigator.serviceWorker;
    const onMsg = (e: MessageEvent) => {
      const d = e.data as { type?: string; url?: string } | null;
      if (d?.type !== "wa-open" || !d.url) return;
      const u = new URL(d.url, location.origin);
      const conv = u.searchParams.get("c");
      if (location.pathname === "/afiliado/whatsapp" && conv) window.dispatchEvent(new CustomEvent("wa:open", { detail: conv }));
      else router.push(u.pathname + u.search);
    };
    sw.addEventListener("message", onMsg);
    sw.startMessages?.();
    return () => sw.removeEventListener("message", onMsg);
  }, [router]);

  const install = useCallback(async () => {
    const p = prompt.current;
    if (!p) return;
    await p.prompt();
    const { outcome } = await p.userChoice;
    prompt.current = null;
    setCanInstall(false);
    if (outcome === "accepted")
      toast({
        tone: "ok",
        text: "App instalado. Abra pelo ícone na tela inicial.",
      });
  }, [toast]);

  const setPush = useCallback(
    async (on: boolean) => {
      const r = reg.current;
      if (!r || !publicKey.current) return;
      try {
        if (on) {
          const perm = await Notification.requestPermission();
          if (perm !== "granted") {
            setPushState(perm === "denied" ? "denied" : "off");
            if (perm === "denied")
              toast({
                tone: "error",
                text: "O navegador bloqueou as notificações. Libere nas configurações do site.",
              });
            return;
          }
          const sub =
            (await r.pushManager.getSubscription()) ??
            (await r.pushManager.subscribe({
              userVisibleOnly: true,
              applicationServerKey: keyBytes(publicKey.current),
            }));
          const res = await fetch("/api/afiliado/whatsapp/push", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ subscription: sub.toJSON() }),
          });
          if (!res.ok)
            throw new Error(
              ((await res.json().catch(() => ({}))) as { error?: string })
                .error ?? "Não deu para ligar as notificações",
            );
          setPushState("on");
          toast({ tone: "ok", text: "Notificações ligadas neste aparelho" });
        } else {
          const sub = await r.pushManager.getSubscription();
          if (sub) {
            await fetch("/api/afiliado/whatsapp/push", {
              method: "DELETE",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ endpoint: sub.endpoint }),
            }).catch(() => null);
            await sub.unsubscribe().catch(() => null);
          }
          setPushState("off");
          toast({ tone: "ok", text: "Notificações desligadas neste aparelho" });
        }
      } catch (e) {
        toast({
          tone: "error",
          text:
            e instanceof Error
              ? e.message
              : "Não deu para mudar as notificações",
        });
      }
    },
    [toast],
  );

  return (
    <PwaCtx.Provider
      value={{ installed, canInstall, ios, install, push, setPush }}
    >
      {children}
    </PwaCtx.Provider>
  );
}

/** Bloco do menu da conta: instalar o app e notificações deste aparelho. */
export function AppMenuSection() {
  const { installed, canInstall, ios, install, push, setPush } = usePwa();
  // celular/tablet Android: não há barra de endereço com ícone de instalar, só o menu
  const [touch, setTouch] = useState(false);
  useEffect(() => setTouch(window.matchMedia("(pointer: coarse)").matches), []);
  const hint =
    push === "unsupported"
      ? ios && !installed
        ? "No iPhone, instale o app primeiro para receber notificações."
        : "Este navegador não recebe notificações."
      : push === "unconfigured"
        ? "Falta configurar as chaves de notificação no servidor."
        : push === "denied"
          ? "Bloqueadas no navegador. Libere nas configurações do site."
          : push === "on"
            ? "Mensagens novas, ligações e menções."
            : "Avisa mesmo com a tela fechada.";
  return (
    <div>
      <MenuLabel>App</MenuLabel>
      {installed ? (
        <p className="flex items-center gap-2.5 px-2.5 py-2 text-[13px] text-wa-muted [&_svg]:h-4 [&_svg]:w-4">
          <Smartphone /> Você está usando o app instalado
        </p>
      ) : canInstall ? (
        <button
          type="button"
          onClick={install}
          className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-[13px] hover:bg-wa-hover [&_svg]:h-4 [&_svg]:w-4"
        >
          <Download /> Instalar o app neste aparelho
        </button>
      ) : ios ? (
        <p className="flex items-start gap-2.5 px-2.5 py-2 text-[13px] text-wa-muted [&_svg]:mt-0.5 [&_svg]:h-4 [&_svg]:w-4 [&_svg]:shrink-0">
          <Share /> Para instalar: toque em Compartilhar e depois em Adicionar à
          Tela de Início.
        </p>
      ) : (
        <p className="flex items-start gap-2.5 px-2.5 py-2 text-[13px] text-wa-muted [&_svg]:mt-0.5 [&_svg]:h-4 [&_svg]:w-4 [&_svg]:shrink-0">
          <Download />
          {touch
            ? "Para instalar: abra o menu do navegador (⋮) e toque em Instalar app ou Adicionar à tela inicial."
            : "Para instalar, use o ícone de instalar na barra de endereço do navegador."}
        </p>
      )}
      <label
        className={cx(
          "flex items-center justify-between gap-3 rounded-lg px-2.5 py-2",
          push === "on" || push === "off"
            ? "cursor-pointer hover:bg-wa-hover"
            : "",
        )}
      >
        <span className="flex min-w-0 items-start gap-2.5 text-[13px] [&_svg]:mt-0.5 [&_svg]:h-4 [&_svg]:w-4 [&_svg]:shrink-0">
          {push === "on" ? (
            <BellRing className="text-wa-ok" />
          ) : (
            <BellOff className="text-wa-muted" />
          )}
          <span className="min-w-0">
            <span className="block font-semibold">Notificações</span>
            <span className="block text-xs text-wa-muted">{hint}</span>
          </span>
        </span>
        <Switch
          checked={push === "on"}
          disabled={push !== "on" && push !== "off"}
          onChange={(v) => void setPush(v)}
          label="Notificações neste aparelho"
        />
      </label>
    </div>
  );
}
