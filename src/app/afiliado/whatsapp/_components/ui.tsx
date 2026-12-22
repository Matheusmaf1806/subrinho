"use client";

import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { CheckCircle2, CircleAlert, Info, Loader2, Menu, Monitor, Moon, Sun, X } from "lucide-react";
import { cx, hueOf, iconBtn, initials, THEME_KEY, THEME_SCRIPT } from "./styles";

// ───────────── Avatar ─────────────

export function Avatar({ name, size = 40, online, className }: { name: string; size?: number; online?: boolean | null; className?: string }) {
  const h = hueOf(name || "?");
  return (
    <span className={cx("wa-avatar relative inline-grid shrink-0 place-items-center rounded-full font-semibold", className)} style={{ width: size, height: size, fontSize: Math.max(10, size * 0.36), ["--h" as string]: h }} aria-hidden>
      {initials(name)}
      {online != null && (
        <span className={cx("absolute -bottom-0.5 -right-0.5 rounded-full ring-2 ring-wa-panel", online ? "bg-wa-green" : "bg-wa-faint")} style={{ width: Math.max(8, size * 0.26), height: Math.max(8, size * 0.26) }} />
      )}
    </span>
  );
}

export function Spinner({ className }: { className?: string }) {
  return <Loader2 className={cx("animate-spin", className ?? "h-4 w-4")} aria-hidden />;
}

// ───────────── Popover (menu suspenso) ─────────────

export function Popover({
  open,
  onClose,
  anchor,
  children,
  align = "start",
  side = "bottom",
  className,
  width,
}: {
  open: boolean;
  onClose: () => void;
  anchor: React.RefObject<HTMLElement | null>;
  children: ReactNode;
  align?: "start" | "end";
  side?: "bottom" | "top";
  className?: string;
  width?: number;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ top: number; left: number; maxH: number } | null>(null);

  useLayoutEffect(() => {
    if (!open) return;
    const place = () => {
      const a = anchor.current?.getBoundingClientRect();
      const el = ref.current;
      if (!a || !el) return;
      const w = el.offsetWidth;
      const h = el.offsetHeight;
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      let left = align === "end" ? a.right - w : a.left;
      left = Math.max(8, Math.min(left, vw - w - 8));
      const below = vh - a.bottom - 12;
      const above = a.top - 12;
      const useTop = side === "top" ? above > Math.min(h, 240) || above > below : below < Math.min(h, 240) && above > below;
      const maxH = Math.max(160, useTop ? above : below);
      const top = useTop ? Math.max(8, a.top - Math.min(h, maxH) - 6) : a.bottom + 6;
      setPos({ top, left, maxH });
    };
    place();
    const ro = new ResizeObserver(place);
    if (ref.current) ro.observe(ref.current);
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    return () => {
      ro.disconnect();
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
    };
  }, [open, anchor, align, side]);

  useEffect(() => {
    if (!open) return;
    const down = (e: PointerEvent) => {
      const t = e.target as Node;
      if (ref.current?.contains(t) || anchor.current?.contains(t)) return;
      onClose();
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onClose();
        anchor.current?.focus();
      }
    };
    document.addEventListener("pointerdown", down, true);
    document.addEventListener("keydown", key, true);
    return () => {
      document.removeEventListener("pointerdown", down, true);
      document.removeEventListener("keydown", key, true);
    };
  }, [open, onClose, anchor]);

  if (!open || typeof document === "undefined") return null;
  const root = (anchor.current?.closest(".wa") as HTMLElement | null) ?? document.body;
  return createPortal(
    <div
      ref={ref}
      role="dialog"
      className={cx("wa-pop wa-shadow wa-scroll fixed z-[70] overflow-y-auto rounded-xl bg-wa-elev p-1 text-sm text-wa-text ring-1 ring-wa-line", className)}
      style={{ top: pos?.top ?? -9999, left: pos?.left ?? -9999, maxHeight: pos?.maxH, width, visibility: pos ? "visible" : "hidden" }}
    >
      {children}
    </div>,
    root,
  );
}

export function MenuItem({ children, onClick, icon, danger, active, hint, disabled }: { children: ReactNode; onClick?: () => void; icon?: ReactNode; danger?: boolean; active?: boolean; hint?: ReactNode; disabled?: boolean }) {
  return (
    <button
      type="button"
      role="menuitem"
      disabled={disabled}
      onClick={onClick}
      className={cx(
        "flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-[13px] transition disabled:opacity-40 [&_svg]:h-4 [&_svg]:w-4 [&_svg]:shrink-0",
        danger ? "text-wa-danger hover:bg-[color-mix(in_oklab,var(--wa-danger)_10%,transparent)]" : "hover:bg-wa-hover",
        active && "bg-wa-accent-soft font-semibold text-wa-accent",
      )}
    >
      {icon}
      <span className="min-w-0 flex-1 truncate">{children}</span>
      {hint && <span className="shrink-0 text-[11px] text-wa-faint">{hint}</span>}
    </button>
  );
}

export function MenuLabel({ children }: { children: ReactNode }) {
  return <p className="px-2.5 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-wide text-wa-faint">{children}</p>;
}

// ───────────── Diálogo ─────────────

export function Dialog({ open, onClose, title, children, size = "md", footer, bare }: { open: boolean; onClose: () => void; title: ReactNode; children: ReactNode; size?: "sm" | "md" | "lg" | "xl"; footer?: ReactNode; /** sem a barra de título (a busca, que já tem o próprio campo e o Esc) */ bare?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  /** Só fecha pelo fundo se o clique começou no fundo (arrastar uma seleção de texto para fora não fecha). */
  const downOnBackdrop = useRef(false);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) {
      d.showModal();
      // showModal põe o foco no primeiro botão (o de fechar); leva para o primeiro campo do formulário
      requestAnimationFrame(() => d.querySelector<HTMLElement>("[data-autofocus], .wa-dialog-body input:not([type=hidden]):not([disabled]), .wa-dialog-body textarea, .wa-dialog-body select")?.focus());
    }
    if (!open && d.open) d.close();
  }, [open]);
  const w = { sm: "max-w-sm", md: "max-w-lg", lg: "max-w-2xl", xl: "max-w-4xl" }[size];
  return (
    <dialog
      ref={ref}
      onClose={onClose}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onPointerDown={(e) => {
        downOnBackdrop.current = e.target === ref.current;
      }}
      onClick={(e) => {
        if (e.target === ref.current && downOnBackdrop.current) onClose();
        downOnBackdrop.current = false;
      }}
      className={cx("wa-pop m-auto w-[calc(100%-1.5rem)] rounded-2xl bg-wa-elev p-0 text-wa-text ring-1 ring-wa-line backdrop:bg-black/45 backdrop:backdrop-blur-[2px]", w)}
    >
      {open && (
        <div className="flex max-h-[min(88dvh,860px)] flex-col">
          {bare ? (
            <h2 className="sr-only">{title}</h2>
          ) : (
            <div className="flex items-center justify-between gap-3 border-b border-wa-line px-5 py-3.5">
              <h2 className="text-base font-semibold tracking-tight">{title}</h2>
              <button type="button" onClick={onClose} className={iconBtn} aria-label="Fechar">
                <X className="h-4 w-4" />
              </button>
            </div>
          )}
          <div className="wa-dialog-body wa-scroll min-h-0 flex-1 overflow-y-auto px-5 py-4">{children}</div>
          {footer && <div className="flex flex-wrap items-center justify-end gap-2 border-t border-wa-line px-5 py-3">{footer}</div>}
        </div>
      )}
    </dialog>
  );
}

// ───────────── Avisos (toasts) ─────────────

type Toast = { id: number; tone: "ok" | "error" | "info"; text: string; action?: { label: string; run: () => void } };
const ToastCtx = createContext<(t: Omit<Toast, "id">) => void>(() => {});

export function ToastProvider({ children }: { children: ReactNode }) {
  const [list, setList] = useState<Toast[]>([]);
  const push = useCallback((t: Omit<Toast, "id">) => {
    const id = Date.now() + Math.random();
    setList((l) => [...l.slice(-3), { ...t, id }]);
    setTimeout(() => setList((l) => l.filter((x) => x.id !== id)), t.tone === "error" ? 7000 : 3500);
  }, []);
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div aria-live="polite" className="pointer-events-none fixed inset-x-0 bottom-4 z-[90] flex flex-col items-center gap-2 px-3 md:bottom-6">
        {list.map((t) => (
          <div key={t.id} role={t.tone === "error" ? "alert" : "status"} className="wa-pop wa-shadow pointer-events-auto flex max-w-md items-start gap-2.5 rounded-xl bg-wa-elev px-3.5 py-2.5 text-sm text-wa-text ring-1 ring-wa-line">
            {t.tone === "ok" ? <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-wa-ok" /> : t.tone === "error" ? <CircleAlert className="mt-0.5 h-4 w-4 shrink-0 text-wa-danger" /> : <Info className="mt-0.5 h-4 w-4 shrink-0 text-wa-read" />}
            <span className="min-w-0 flex-1">{t.text}</span>
            {t.action && (
              <button type="button" className="shrink-0 font-semibold text-wa-accent hover:underline" onClick={t.action.run}>
                {t.action.label}
              </button>
            )}
          </div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
}

export function useToast() {
  return useContext(ToastCtx);
}

// ───────────── Interruptor ─────────────

export function Switch({ checked, onChange, label, disabled, name, inline }: { checked: boolean; onChange?: (v: boolean) => void; label?: string; disabled?: boolean; name?: string; inline?: boolean }) {
  const control = (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange?.(!checked)}
      className={cx("relative inline-flex h-6 w-10 shrink-0 items-center rounded-full transition disabled:opacity-50", checked ? "bg-wa-green" : "bg-wa-line-strong")}
    >
      {name && <input type="hidden" name={name} value={checked ? "1" : "0"} />}
      <span className={cx("inline-block h-5 w-5 rounded-full bg-white shadow transition", checked ? "translate-x-[18px]" : "translate-x-0.5")} />
    </button>
  );
  if (!inline || !label) return control;
  // texto ao lado, clicável também
  return (
    <span className="inline-flex items-center gap-2.5">
      {control}
      <span className={cx("cursor-pointer text-[14px] select-none", disabled && "opacity-50")} onClick={() => !disabled && onChange?.(!checked)} aria-hidden>
        {label}
      </span>
    </span>
  );
}

// ───────────── Tema claro/escuro ─────────────

export type ThemePref = "light" | "dark" | "system";

/**
 * Aplica o tema salvo antes da primeira pintura (sem piscar o claro). Só existe no HTML vindo do servidor:
 * numa navegação interna o React não roda scripts (e avisa), e quem aplica o tema é o Rail ao montar.
 */
export function ThemeScript() {
  const fromServer = useSyncExternalStore(noSubscribe, () => false, () => true);
  return fromServer ? <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} /> : null;
}

export function applyTheme(p: ThemePref) {
  const r = document.getElementById("wa-root");
  if (!r) return;
  const dark = p === "dark" || (p === "system" && matchMedia("(prefers-color-scheme: dark)").matches);
  r.classList.toggle("wa-dark", dark);
  r.dataset.theme = p;
}

export function useTheme(): [ThemePref, (p: ThemePref) => void] {
  const [pref, setPref] = useState<ThemePref>("light");
  useEffect(() => {
    const p = (localStorage.getItem(THEME_KEY) as ThemePref) || "light";
    setPref(p);
    const mq = matchMedia("(prefers-color-scheme: dark)");
    const on = () => {
      if ((localStorage.getItem(THEME_KEY) || "light") === "system") applyTheme("system");
    };
    mq.addEventListener("change", on);
    const sync = () => setPref((localStorage.getItem(THEME_KEY) as ThemePref) || "light");
    window.addEventListener("wa:theme", sync);
    return () => {
      mq.removeEventListener("change", on);
      window.removeEventListener("wa:theme", sync);
    };
  }, []);
  const set = useCallback((p: ThemePref) => {
    localStorage.setItem(THEME_KEY, p);
    applyTheme(p);
    setPref(p);
    window.dispatchEvent(new Event("wa:theme"));
  }, []);
  return [pref, set];
}

/** Aplica o tema salvo. O script do layout só roda na primeira carga; vindo do painel por navegação interna, quem aplica é isto. */
export function applySavedTheme() {
  try {
    applyTheme((localStorage.getItem(THEME_KEY) as ThemePref) || "light");
  } catch {
    // sem localStorage
  }
}

export function cycleTheme() {
  const cur = (localStorage.getItem(THEME_KEY) as ThemePref) || "light";
  const root = document.getElementById("wa-root");
  const isDark = root?.classList.contains("wa-dark");
  const next: ThemePref = cur === "system" ? (isDark ? "light" : "dark") : cur === "dark" ? "light" : "dark";
  localStorage.setItem(THEME_KEY, next);
  applyTheme(next);
  window.dispatchEvent(new Event("wa:theme"));
}

export function ThemeSwitcher({ compact }: { compact?: boolean }) {
  const [pref, set] = useTheme();
  const opts: { v: ThemePref; label: string; icon: ReactNode }[] = [
    { v: "light", label: "Claro", icon: <Sun /> },
    { v: "dark", label: "Escuro", icon: <Moon /> },
    { v: "system", label: "Automático", icon: <Monitor /> },
  ];
  return (
    <div role="radiogroup" aria-label="Tema" className="flex rounded-lg bg-wa-sunken p-0.5">
      {opts.map((o) => (
        <button
          key={o.v}
          type="button"
          role="radio"
          aria-checked={pref === o.v}
          title={o.label}
          onClick={() => set(o.v)}
          className={cx(
            "flex flex-1 items-center justify-center gap-1.5 rounded-md px-2 py-1.5 text-xs font-semibold transition [&_svg]:h-3.5 [&_svg]:w-3.5",
            pref === o.v ? "bg-wa-panel text-wa-text shadow-sm ring-1 ring-wa-line" : "text-wa-muted hover:text-wa-text",
          )}
        >
          {o.icon}
          {!compact && o.label}
        </button>
      ))}
    </div>
  );
}

// ───────────── Menu no celular ─────────────

export function MobileMenuButton({ className }: { className?: string }) {
  return (
    <button type="button" className={cx(iconBtn, "md:hidden", className)} aria-label="Abrir menu" onClick={() => window.dispatchEvent(new Event("wa:menu"))}>
      <Menu className="h-5 w-5" />
    </button>
  );
}

export function Empty({ icon, title, children, className }: { icon?: ReactNode; title: ReactNode; children?: ReactNode; className?: string }) {
  return (
    <div className={cx("flex flex-col items-center justify-center px-6 py-12 text-center", className)}>
      {icon && <div className="mb-3 grid h-12 w-12 place-items-center rounded-2xl bg-wa-sunken text-wa-faint [&_svg]:h-6 [&_svg]:w-6">{icon}</div>}
      <p className="text-sm font-semibold text-wa-text">{title}</p>
      {children && <div className="mt-1 max-w-sm text-[13px] text-wa-muted">{children}</div>}
    </div>
  );
}

/** Tecla de atalho desenhada. */
export function Kbd({ children }: { children: ReactNode }) {
  return <kbd className="inline-flex h-5 min-w-5 items-center justify-center rounded border border-wa-line-strong bg-wa-sunken px-1 font-sans text-[11px] font-semibold text-wa-muted">{children}</kbd>;
}

export function isMac() {
  return typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
}

const noSubscribe = () => () => {};
/** Rótulo do atalho de busca: "⌘K" no Mac, "Ctrl+K" no resto (sem erro de hidratação). */
export function useSearchShortcut(): string {
  return useSyncExternalStore(
    noSubscribe,
    () => (isMac() ? "⌘K" : "Ctrl+K"),
    () => "Ctrl+K",
  );
}
