"use client";

import { useEffect, useRef, type RefObject } from "react";

/**
 * Cena presa na tela enquanto a página rola: chama `draw` com o avanço (0 a 1) da seção. Só trabalha com a
 * seção por perto e no máximo uma vez por quadro. Com "menos movimento", a cena fica parada (sem chamadas).
 */
export function useStageProgress(ref: RefObject<HTMLElement | null>, draw: (p: number, el: HTMLElement) => void) {
  const latest = useRef(draw);
  useEffect(() => {
    latest.current = draw;
  });
  useEffect(() => {
    const el = ref.current;
    if (!el || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let frame = 0;
    const paint = () => {
      frame = 0;
      const b = el.getBoundingClientRect();
      const stage = (el.firstElementChild as HTMLElement).offsetHeight;
      const top = Number.parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--store-top")) || 72;
      latest.current(Math.min(1, Math.max(0, (top - b.top) / Math.max(1, b.height - stage))), el);
    };
    const ask = () => {
      frame ||= requestAnimationFrame(paint);
    };
    const io = new IntersectionObserver(
      ([e]) => {
        window.removeEventListener("scroll", ask);
        if (e.isIntersecting) window.addEventListener("scroll", ask, { passive: true });
        ask();
      },
      { rootMargin: "20% 0px" },
    );
    io.observe(el);
    window.addEventListener("resize", ask);
    return () => {
      io.disconnect();
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", ask);
      window.removeEventListener("resize", ask);
    };
  }, [ref]);
}
