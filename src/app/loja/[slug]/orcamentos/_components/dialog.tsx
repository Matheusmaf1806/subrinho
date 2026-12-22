"use client";

/**
 * Janela do orçamento: portal no body (o <dialog> nativo esconderia o calendário, que também abre no
 * body), rolagem travada, foco devolvido e Esc que respeita calendário e hóspedes abertos.
 */
import { X } from "lucide-react";
import { useEffect, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { cn } from "@/components/ui";

export function Dialog({ title, eyebrow, onClose, children, footer, wide }: { title: string; eyebrow?: string; onClose: () => void; children: ReactNode; footer?: ReactNode; wide?: boolean }) {
  const box = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const back = document.activeElement as HTMLElement | null;
    const prev = document.documentElement.style.overflow;
    document.documentElement.style.overflow = "hidden";
    box.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || document.querySelector('[data-date-popover],[data-guests-panel],[aria-label^="Fotos de"]')) return;
      close.current();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      document.documentElement.style.overflow = prev;
      window.removeEventListener("keydown", onKey);
      back?.focus?.();
    };
  }, []);
  return createPortal(
    <div className="fixed inset-0 z-[90] flex items-end justify-center bg-black/45 sm:items-center sm:p-6" role="presentation">
      <div ref={box} tabIndex={-1} role="dialog" aria-modal="true" aria-label={title} className={cn("flex max-h-[94dvh] w-full flex-col overflow-hidden rounded-t-[1.75rem] bg-white text-ink shadow-2xl outline-none sm:rounded-[1.75rem]", wide ? "sm:max-w-4xl" : "sm:max-w-2xl")}>
        <div className="flex shrink-0 items-start justify-between gap-4 px-5 pb-3 pt-5 sm:px-7 sm:pt-6">
          <div className="min-w-0">
            {eyebrow && <p className="text-[12px] font-semibold uppercase tracking-[0.14em] text-accent-ink">{eyebrow}</p>}
            <h2 className="mt-1 text-[22px] font-semibold leading-tight tracking-[-0.03em]">{title}</h2>
          </div>
          <button type="button" onClick={onClose} aria-label="Fechar" className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-surface hover:bg-surface-2">
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pb-6 pt-1 sm:px-7">{children}</div>
        {footer && <div className="shrink-0 border-t border-line bg-white px-5 py-4 sm:px-7">{footer}</div>}
      </div>
    </div>,
    document.body,
  );
}
