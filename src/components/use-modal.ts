"use client";

import { useEffect, type RefObject } from "react";

let open = 0;
/** Tudo o que fica atrás de uma janela da loja. Janelas e calendário abrem fora dele, direto no <body>. */
const behind = () => document.querySelector<HTMLElement>(".store-root");
const FOCUSABLE = 'a[href],button:not([disabled]),input:not([disabled]):not([type="hidden"]),select:not([disabled]),textarea:not([disabled]),summary,[tabindex]:not([tabindex="-1"])';

/**
 * Janela de verdade para teclado e leitor de tela: a página atrás fica inerte e o Tab dá a volta dentro
 * da janela. Conta as janelas abertas (o "Adicionar" pode abrir por cima do carrinho).
 */
export function useModal(ref: RefObject<HTMLElement | null>, active = true) {
  useEffect(() => {
    if (!active) return;
    const box = ref.current;
    if (open++ === 0) behind()?.setAttribute("inert", "");
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Tab" || !box) return;
      const all = [...box.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((x) => x.getClientRects().length > 0);
      if (!all.length) return e.preventDefault();
      const [first, last] = [all[0], all[all.length - 1]];
      const now = document.activeElement;
      if (e.shiftKey && (now === first || now === box)) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && now === last) {
        e.preventDefault();
        first.focus();
      }
    };
    box?.addEventListener("keydown", onKey);
    return () => {
      box?.removeEventListener("keydown", onKey);
      if (--open === 0) behind()?.removeAttribute("inert");
    };
  }, [ref, active]);
}
