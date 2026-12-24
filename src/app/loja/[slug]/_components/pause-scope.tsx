"use client";

import { Pause, Play } from "lucide-react";
import { useState, type ComponentProps } from "react";

/** Bloco com movimento automático: o botão no canto para e retoma (quem se distrai com movimento precisa disso). */
export function PauseScope({ children, label, ...rest }: ComponentProps<"section"> & { label: string }) {
  const [paused, setPaused] = useState(false);
  const Icon = paused ? Play : Pause;
  return (
    <section
      {...rest}
      data-paused={paused ? "" : undefined}
      // foco do teclado no nome do lugar: a cena para, para o link não sumir debaixo da pessoa
      onFocusCapture={(e) => (e.target as HTMLElement).matches(".scene:focus-visible") && setPaused(true)}
    >
      {children}
      <button
        type="button"
        onClick={() => setPaused((p) => !p)}
        aria-label={`${paused ? "Retomar" : "Pausar"} ${label}`}
        className="absolute right-4 top-[calc(var(--store-top,var(--top0))+12px)] grid h-11 w-11 place-items-center rounded-full bg-black/25 text-white backdrop-blur-md transition hover:bg-black/50 motion-reduce:hidden sm:right-8"
      >
        <Icon className="h-4 w-4 fill-current" aria-hidden />
      </button>
    </section>
  );
}
