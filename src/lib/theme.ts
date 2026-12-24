/**
 * Tema white-label: cada afiliado define cor principal, cor escura, fonte e logo.
 * O tema vira variáveis CSS (--theme-*) aplicadas na Loja e no Painel do Afiliado;
 * os tokens do Tailwind (brand, accent, ink, font-sans) leem essas variáveis.
 */
import type { CSSProperties } from "react";
import { contrast, HEX_RE, mix, NEAR_BLACK, readableOn, textSafe, WHITE } from "./color";

/** `display`: letra dos títulos da loja (sem ela, a mesma do texto). `paper`: fundo da loja. */
export const FONT_OPTIONS: readonly { id: string; label: string; sample: string; family: string; tracking: string; display?: string; paper?: string }[] = [
  { id: "inter-tight", label: "Moderna", sample: "Inter Tight", family: '"Inter Tight Variable", "Inter Tight Reserva"', tracking: "-0.045em" },
  { id: "manrope", label: "Geométrica", sample: "Manrope", family: '"Manrope Variable", "Manrope Reserva"', tracking: "-0.04em" },
  { id: "nunito", label: "Arredondada", sample: "Nunito", family: '"Nunito Variable", "Nunito Reserva"', tracking: "-0.035em" },
  { id: "fraunces", label: "Elegante", sample: "Fraunces", family: '"Fraunces Variable", "Fraunces Reserva"', tracking: "-0.03em" },
  { id: "instrument-serif", label: "Editorial", sample: "Instrument Serif", family: '"Inter Tight Variable", "Inter Tight Reserva"', tracking: "-0.025em", display: '"Loja Serif", "Loja Serif Reserva"', paper: "#FBF1E4" },
];

export const DEFAULT_THEME = { brandColor: "#E4113F", darkColor: "#0A0A0B", fontFamily: "inter-tight" };

/** A cor escura é usada em blocos, botões e TEXTO: precisa ter contraste alto com branco. */
export const MIN_DARK_CONTRAST = 7;

export type ThemeInput = { brandColor?: string | null; darkColor?: string | null; fontFamily?: string | null };

export function fontOf(id?: string | null) {
  return FONT_OPTIONS.find((f) => f.id === id) ?? FONT_OPTIONS[0];
}

export function resolveTheme(t: ThemeInput) {
  const brand = t.brandColor && HEX_RE.test(t.brandColor) ? t.brandColor.toUpperCase() : DEFAULT_THEME.brandColor;
  let ink = t.darkColor && HEX_RE.test(t.darkColor) ? t.darkColor.toUpperCase() : DEFAULT_THEME.darkColor;
  if (contrast(ink, WHITE) < MIN_DARK_CONTRAST) ink = NEAR_BLACK;
  const font = fontOf(t.fontFamily);
  const paper = font.paper ?? WHITE;
  return {
    brand,
    brandFg: readableOn(brand), // texto sobre a cor principal
    brandInk: textSafe(brand, mix(paper, brand, 0.08), 4.6), // cor principal como texto: legível no fundo da loja e no fundo claro da marca (brand-50)
    paper,
    ink,
    ink2: mix(ink, WHITE, 0.12),
    font,
  };
}

export type ResolvedTheme = ReturnType<typeof resolveTheme>;

/** Variáveis CSS do tema (aplique no elemento raiz da loja/painel, com a classe `font-sans`). */
export function themeStyle(t: ThemeInput): CSSProperties {
  const r = resolveTheme(t);
  return {
    ["--theme-brand" as string]: r.brand,
    ["--theme-brand-fg" as string]: r.brandFg,
    ["--theme-brand-ink" as string]: r.brandInk,
    ["--theme-ink" as string]: r.ink,
    ["--theme-ink-2" as string]: r.ink2,
    ["--theme-font" as string]: r.font.family,
    ["--theme-display-tracking" as string]: r.font.tracking,
    ["--theme-display" as string]: r.font.display ?? r.font.family,
    ["--theme-paper" as string]: r.paper,
  };
}

/** O mesmo tema como regra CSS do documento inteiro (ver components/theme-root.tsx). */
export function themeCss(t: ThemeInput): string {
  return `:root{${Object.entries(themeStyle(t))
    .map(([k, v]) => `${k}:${v}`)
    .join(";")}}`;
}

const STOP = new Set(["da", "de", "do", "das", "dos", "e", "&", "a", "o"]);

/** Iniciais para o monograma (ex.: "Viagens da Ana" → "VA"). */
export function monogram(name: string): string {
  const words = name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .split(/\s+/)
    .filter((w) => w && !STOP.has(w.toLowerCase()) && /[a-z0-9]/i.test(w));
  if (!words.length) return "?";
  const letters = words.length === 1 ? words[0].slice(0, 2) : words[0][0] + words[words.length - 1][0];
  return letters.toUpperCase();
}

export const DEFAULT_HERO_TITLE = "Viaje mais.\nPague em 10x.";
export const DEFAULT_TAGLINE = "Sua próxima viagem começa aqui.";
