/** Classes compartilhadas da área do WhatsApp (servidor e navegador). Cores via tokens wa-* (claro/escuro). */

export function cx(...c: (string | false | null | undefined)[]) {
  return c.filter(Boolean).join(" ");
}

export type BtnVariant = "primary" | "secondary" | "ghost" | "danger" | "soft";
export type BtnSize = "xs" | "sm" | "md";

export function btn(variant: BtnVariant = "secondary", size: BtnSize = "md", extra?: string) {
  const base =
    "inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-lg font-semibold transition disabled:pointer-events-none disabled:opacity-50 select-none";
  const sizes: Record<BtnSize, string> = {
    xs: "h-7 px-2 text-xs",
    sm: "h-8 px-3 text-[13px]",
    md: "h-10 px-4 text-sm",
  };
  const variants: Record<BtnVariant, string> = {
    primary: "bg-brand text-brand-fg hover:brightness-110 active:brightness-95 shadow-[0_6px_16px_-10px_var(--color-brand)]",
    secondary: "bg-wa-panel text-wa-text ring-1 ring-wa-line hover:bg-wa-hover",
    ghost: "text-wa-muted hover:bg-wa-hover hover:text-wa-text",
    danger: "bg-wa-danger text-white hover:brightness-110",
    soft: "bg-wa-accent-soft text-wa-accent hover:brightness-[1.03]",
  };
  return cx(base, sizes[size], variants[variant], extra);
}

export const iconBtn =
  "inline-grid h-9 w-9 shrink-0 place-items-center rounded-lg text-wa-muted transition hover:bg-wa-hover hover:text-wa-text disabled:pointer-events-none disabled:opacity-40";

export const input =
  "h-10 w-full rounded-lg bg-wa-panel px-3 text-sm text-wa-text ring-1 ring-wa-line placeholder:text-wa-faint outline-none transition focus:ring-2 focus:ring-wa-accent/55 disabled:opacity-60";

export const textarea =
  "w-full rounded-lg bg-wa-panel px-3 py-2 text-sm text-wa-text ring-1 ring-wa-line placeholder:text-wa-faint outline-none transition focus:ring-2 focus:ring-wa-accent/55";

export const select =
  "wa-select h-10 w-full appearance-none rounded-lg bg-wa-panel pl-3 pr-9 text-sm text-wa-text ring-1 ring-wa-line outline-none transition focus:ring-2 focus:ring-wa-accent/55 disabled:opacity-60";

export const label = "mb-1.5 block text-[13px] font-semibold text-wa-text";
export const hint = "mt-1 text-xs text-wa-muted";
export const card = "rounded-2xl bg-wa-panel ring-1 ring-wa-line";

export type Tone = "neutral" | "ok" | "warn" | "danger" | "info" | "accent";

export function badge(tone: Tone = "neutral", extra?: string) {
  const tones: Record<Tone, string> = {
    neutral: "bg-wa-sunken text-wa-muted",
    ok: "bg-[color-mix(in_oklab,var(--wa-ok)_14%,transparent)] text-wa-ok",
    warn: "bg-[color-mix(in_oklab,var(--wa-warn)_16%,transparent)] text-wa-warn",
    danger: "bg-[color-mix(in_oklab,var(--wa-danger)_14%,transparent)] text-wa-danger",
    info: "bg-[color-mix(in_oklab,var(--wa-read)_14%,transparent)] text-wa-read",
    accent: "bg-wa-accent-soft text-wa-accent",
  };
  return cx("inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold leading-4", tones[tone], extra);
}

/** Cor estável por texto (avatar sem foto). */
export function hueOf(s: string): number {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) % 360;
  return h;
}

export function initials(name: string): string {
  const parts = name.replace(/[^\p{L}\p{N}\s]/gu, " ").trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return "?";
  if (/^\d/.test(parts[0])) return parts[0].slice(-2);
  return ((parts[0][0] ?? "") + (parts.length > 1 ? parts[parts.length - 1][0] : "")).toUpperCase();
}

export const THEME_KEY = "wa-theme";

/** Script que roda antes da pintura: aplica o tema salvo (padrão: claro). */
export const THEME_SCRIPT = `(function(){try{var p=localStorage.getItem("${THEME_KEY}")||"light";var d=p==="dark"||(p==="system"&&matchMedia("(prefers-color-scheme: dark)").matches);var r=document.getElementById("wa-root");if(r){r.classList.toggle("wa-dark",d);r.dataset.theme=p;}}catch(e){}})();`;

