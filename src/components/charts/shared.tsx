"use client";

import { useEffect, useRef, useState } from "react";

/** Largura real do quadro do gráfico (o texto do SVG não estica nem encolhe). */
export function useWidth(initial = 720) {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(initial);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setWidth(Math.max(240, Math.round(e.contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return { ref, width };
}

/** Teto "redondo" do eixo e as marcas (0, metade, teto). */
export function niceScale(max: number, integer = false): { top: number; ticks: number[] } {
  if (max <= 0) return { top: integer ? 2 : 100, ticks: [0] };
  const pow = 10 ** Math.floor(Math.log10(max));
  let top = [1, 2, 4, 5, 6, 8, 10].map((k) => k * pow).find((v) => v >= max) ?? max;
  if (integer) top = Math.max(2, Math.ceil(top / 2) * 2);
  return { top, ticks: [0, top / 2, top] };
}

export const compact = (v: number) => (v >= 1000 ? new Intl.NumberFormat("pt-BR", { notation: "compact", maximumFractionDigits: 1 }).format(v) : new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 0 }).format(v));
const brlFmt = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
export const money = (v: number) => brlFmt.format(v);

/** "2026-12-21" → "21 dez" */
export function dayLabel(iso: string) {
  const [y, m, d] = iso.split("-").map(Number);
  const mon = new Date(Date.UTC(y, m - 1, d, 12)).toLocaleDateString("pt-BR", { month: "short", timeZone: "UTC" }).replace(".", "");
  return `${d} ${mon}`;
}
