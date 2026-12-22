"use client";

/** Busca rápida do painel (⌘K / Ctrl+K): páginas, ações e pedidos por cliente, CPF ou número. */
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Receipt, Search } from "lucide-react";
import { cn } from "@/components/ui";
import type { NavItem } from "@/components/panel-shell";
import { quickSearchAction } from "./quick-search-action";

const OPEN = "painel:buscar";
const fold = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
type Row = { key: string; href: string; title: string; text?: string; icon: ReactNode };

export function QuickSearchButton({ compact }: { compact?: boolean }) {
  const open = () => window.dispatchEvent(new Event(OPEN));
  if (compact)
    return (
      <button type="button" onClick={open} aria-label="Buscar no painel" className="grid h-10 w-10 place-items-center rounded-full bg-surface text-ink">
        <Search className="h-[18px] w-[18px]" aria-hidden />
      </button>
    );
  return (
    <button type="button" onClick={open} className="flex h-10 w-full items-center gap-2.5 rounded-xl bg-surface px-3 text-[13px] text-muted transition hover:bg-surface-2 hover:text-ink">
      <Search className="h-4 w-4" aria-hidden /> Buscar
      <kbd className="ml-auto rounded-md bg-white px-1.5 py-0.5 font-sans text-[11px] font-medium text-ink/60 ring-1 ring-line">⌘K</kbd>
    </button>
  );
}

export function QuickSearch({ nav }: { nav: NavItem[] }) {
  const router = useRouter();
  const ref = useRef<HTMLDialogElement>(null);
  const [q, setQ] = useState("");
  const [found, setFound] = useState<{ q: string; rows: Row[] }>({ q: "", rows: [] });
  const [at, setAt] = useState(0);
  const text = q.trim();

  useEffect(() => {
    const open = () => {
      if (ref.current?.open) return;
      setQ("");
      setAt(0);
      ref.current?.showModal();
    };
    const key = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        if (ref.current?.open) ref.current.close();
        else open();
      }
    };
    window.addEventListener(OPEN, open);
    window.addEventListener("keydown", key);
    return () => {
      window.removeEventListener(OPEN, open);
      window.removeEventListener("keydown", key);
    };
  }, []);

  useEffect(() => {
    if (text.length < 2) return;
    let stale = false;
    const t = setTimeout(async () => {
      const rows = await quickSearchAction(text).catch(() => []);
      if (!stale) setFound({ q: text, rows: rows.map((r) => ({ key: r.id, href: `/afiliado/pedidos/${r.id}`, title: r.title, text: r.text, icon: <Receipt /> })) });
    }, 220);
    return () => {
      stale = true;
      clearTimeout(t);
    };
  }, [text]);

  const pages: Row[] = useMemo(() => nav.filter((i) => fold(`${i.label} ${i.group ?? ""}`).includes(fold(text))).map((i) => ({ key: i.href, href: i.href, title: i.label, text: i.group, icon: i.icon })), [nav, text]);
  const orders = text.length >= 2 ? found.rows : [];
  const rows = [...pages, ...orders];
  const loading = text.length >= 2 && found.q !== text;
  const on = Math.min(at, Math.max(0, rows.length - 1));

  const go = (r: Row | undefined) => {
    if (!r) return;
    ref.current?.close();
    if (r.href.startsWith("/")) router.push(r.href);
    else window.location.assign(r.href);
  };

  return (
    <dialog
      ref={ref}
      aria-label="Buscar no painel"
      onClick={(e) => e.target === e.currentTarget && ref.current?.close()}
      className="mx-auto mt-[12vh] w-[calc(100%-1.5rem)] max-w-xl overflow-hidden rounded-[28px] bg-white p-0 text-ink shadow-[0_40px_120px_-20px_rgba(0,0,0,0.55)]"
    >
      <div className="flex items-center gap-3 border-b border-line px-5">
        <Search className="h-5 w-5 shrink-0 text-muted" aria-hidden />
        <input
          autoFocus
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            setAt(0);
          }}
          onKeyDown={(e) => {
            const d = { ArrowDown: 1, ArrowUp: -1 }[e.key];
            if (d && rows.length) {
              e.preventDefault();
              setAt((on + d + rows.length) % rows.length);
            } else if (e.key === "Enter") {
              e.preventDefault();
              go(rows[on]);
            }
          }}
          role="combobox"
          aria-expanded
          aria-controls="busca-rapida"
          aria-activedescendant={rows[on] ? `busca-${on}` : undefined}
          aria-label="Buscar cliente, CPF, pedido ou página"
          placeholder="Cliente, CPF, pedido ou página"
          className="h-16 min-w-0 flex-1 bg-transparent text-[17px] outline-none placeholder:text-muted"
        />
        {loading && <span className="h-4 w-4 animate-spin rounded-full border-2 border-line border-t-ink" aria-hidden />}
      </div>
      <ul id="busca-rapida" role="listbox" aria-label="Resultados" className="max-h-[52vh] overflow-y-auto p-2">
        {rows.map((r, i) => (
          <li
            key={r.key}
            id={`busca-${i}`}
            role="option"
            aria-selected={i === on}
            onPointerMove={() => setAt(i)}
            onClick={() => go(r)}
            className={cn("flex cursor-pointer items-center gap-3 rounded-2xl px-3 py-2.5", i === on && "bg-surface")}
          >
            <span className={cn("grid h-9 w-9 shrink-0 place-items-center rounded-xl [&>svg]:h-[18px] [&>svg]:w-[18px]", i === on ? "bg-brand text-brand-fg" : "bg-surface text-ink/70")} aria-hidden>
              {r.icon}
            </span>
            <span className="min-w-0 flex-1 sm:flex sm:items-center sm:gap-3">
              <span className="block min-w-0 flex-1 truncate text-[15px] font-medium">{r.title}</span>
              {r.text && <span className="block truncate text-xs text-muted sm:shrink-0">{r.text}</span>}
            </span>
          </li>
        ))}
        {rows.length === 0 && <li className="px-4 py-10 text-center text-sm text-muted">{loading ? "Buscando…" : `Nada encontrado para "${text}"`}</li>}
      </ul>
    </dialog>
  );
}
