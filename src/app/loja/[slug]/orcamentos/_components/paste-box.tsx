"use client";

/** Caixa de colar texto: um toque lê a área de transferência; sem permissão, dá para colar com o teclado. */
import { ClipboardPaste } from "lucide-react";
import { useRef, useState, type ReactNode } from "react";
import { buttonClass } from "@/components/ui";

export function PasteBox({ title, hint, placeholder, label, onText, children }: { title: string; hint: string; placeholder: string; label: string; onText: (text: string) => void; children?: ReactNode }) {
  const area = useRef<HTMLTextAreaElement>(null);
  const [text, setText] = useState("");
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const change = (v: string, now = false) => {
    setText(v);
    clearTimeout(timer.current);
    if (now) onText(v);
    else timer.current = setTimeout(() => onText(v), 500);
  };
  const paste = async () => {
    try {
      const v = await navigator.clipboard.readText();
      if (v.trim()) return change(v, true);
    } catch {
      // sem permissão: cola com o teclado
    }
    area.current?.focus();
  };
  return (
    <section aria-label={title} className="rounded-[1.5rem] bg-surface p-4 sm:p-5">
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <h2 className="text-[17px] font-semibold tracking-[-0.02em] text-ink">{title}</h2>
          <p className="mt-0.5 text-[14px] leading-relaxed text-muted">{hint}</p>
        </div>
        <button type="button" onClick={() => void paste()} className={buttonClass("primary", "md", "shrink-0")}>
          <ClipboardPaste className="h-4 w-4" /> Colar
        </button>
      </div>
      <textarea
        ref={area}
        aria-label={label}
        value={text}
        rows={text ? 4 : 2}
        maxLength={20_000}
        placeholder={placeholder}
        onChange={(e) => change(e.target.value, (e.nativeEvent as InputEvent).inputType === "insertFromPaste")}
        className="ui-input mt-4 w-full resize-y rounded-2xl bg-white px-4 py-3 text-[15px] leading-relaxed text-ink outline-none placeholder:text-muted/70"
      />
      <div aria-live="polite">{children}</div>
    </section>
  );
}
