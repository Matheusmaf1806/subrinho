"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState, useTransition, type ReactNode } from "react";
import { subscribeFeed } from "./feed";
import { api } from "./inbox/api";
import { btn, cx } from "./styles";
import { Dialog, MobileMenuButton, Spinner, useToast } from "./ui";

/** Cabeçalho das telas de gestão (com o botão de menu no celular). */
export function PageHeader({ title, description, actions, children }: { title: ReactNode; description?: ReactNode; actions?: ReactNode; children?: ReactNode }) {
  return (
    <header className="shrink-0 border-b border-wa-line bg-wa-panel">
      <div className="mx-auto flex w-full max-w-6xl flex-wrap items-center gap-3 px-4 py-3 sm:px-6 sm:py-4">
        <MobileMenuButton className="-ml-1" />
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-lg font-bold tracking-tight sm:text-xl">{title}</h1>
          {description && <p className="mt-0.5 hidden text-[13px] text-wa-muted sm:block">{description}</p>}
        </div>
        {actions && <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>}
      </div>
      {children && <div className="mx-auto w-full max-w-6xl px-4 sm:px-6">{children}</div>}
    </header>
  );
}

/** Corpo rolável das telas de gestão. */
export function PageBody({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div className="wa-scroll min-h-0 flex-1 overflow-y-auto">
      <div className={cx("mx-auto w-full max-w-6xl px-4 py-5 pb-24 sm:px-6 sm:py-6", className)}>{children}</div>
    </div>
  );
}

export function Section({ title, description, actions, children, className }: { title: ReactNode; description?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={cx("rounded-2xl bg-wa-panel ring-1 ring-wa-line", className)}>
      <div className="flex flex-wrap items-start gap-3 border-b border-wa-line px-4 py-3.5 sm:px-5">
        {/* no celular, com pouco espaço, os botões descem para a linha de baixo em vez de espremer o título */}
        <div className="min-w-0 flex-1 basis-[220px]">
          <h2 className="text-[15px] font-semibold">{title}</h2>
          {description && <p className="mt-0.5 text-[13px] text-wa-muted">{description}</p>}
        </div>
        {actions}
      </div>
      <div className="px-4 py-4 sm:px-5">{children}</div>
    </section>
  );
}

/** Abas simples (role=tablist) que rolam de lado no celular. */
export function Tabs<T extends string>({ tabs, value, onChange }: { tabs: { id: T; label: ReactNode; count?: number }[]; value: T; onChange: (v: T) => void }) {
  return (
    <div role="tablist" className="wa-scroll -mb-px flex gap-1 overflow-x-auto">
      {tabs.map((t) => (
        <button
          key={t.id}
          type="button"
          role="tab"
          aria-selected={value === t.id}
          onClick={() => onChange(t.id)}
          className={cx(
            "shrink-0 border-b-2 px-3 py-2.5 text-[13px] font-semibold whitespace-nowrap transition-colors",
            value === t.id ? "border-wa-accent text-wa-text" : "border-transparent text-wa-muted hover:text-wa-text",
          )}
        >
          {t.label}
          {t.count != null && <span className="ml-1.5 rounded-full bg-wa-sunken px-1.5 text-[11px] text-wa-muted">{t.count}</span>}
        </button>
      ))}
    </div>
  );
}

/**
 * Chama a rota de gestão, mostra o aviso e atualiza os dados da página.
 * Devolve [executar, ocupado].
 */
export function useAdmin() {
  const router = useRouter();
  const toast = useToast();
  const [busy, setBusy] = useState<string | null>(null);
  const [, start] = useTransition();
  const run = useCallback(
    async <T = { ok: boolean },>(op: string, body: Record<string, unknown> = {}, opts: { ok?: string; refresh?: boolean; key?: string } = {}): Promise<T | null> => {
      setBusy(opts.key ?? op);
      try {
        const r = await api<T>("/api/afiliado/whatsapp/admin", { method: "POST", json: { op, ...body } });
        if (opts.ok) toast({ tone: "ok", text: opts.ok });
        if (opts.refresh !== false) start(() => router.refresh());
        return r;
      } catch (e) {
        toast({ tone: "error", text: e instanceof Error ? e.message : "Não foi possível concluir" });
        return null;
      } finally {
        setBusy(null);
      }
    },
    [router, toast],
  );
  return [run, busy] as const;
}

export function Stat({ label, value, hint, tone }: { label: ReactNode; value: ReactNode; hint?: ReactNode; tone?: "ok" | "warn" | "danger" }) {
  return (
    <div className="rounded-2xl bg-wa-panel px-4 py-3.5 ring-1 ring-wa-line">
      <p className="text-[12px] font-medium text-wa-muted">{label}</p>
      <p className={cx("mt-1 text-2xl font-bold tracking-tight tabular-nums", tone === "ok" && "text-wa-ok", tone === "warn" && "text-wa-warn", tone === "danger" && "text-wa-danger")}>{value}</p>
      {hint && <p className="mt-0.5 text-[12px] text-wa-faint">{hint}</p>}
    </div>
  );
}

export function Field({ label: l, hint: h, children, className }: { label: ReactNode; hint?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <label className={cx("block", className)}>
      <span className="mb-1.5 block text-[13px] font-semibold text-wa-text">{l}</span>
      {children}
      {h && <span className="mt-1 block text-xs text-wa-muted">{h}</span>}
    </label>
  );
}

/** Paleta das etiquetas e etapas (boa leitura no claro e no escuro). */
export const SWATCHES = ["#64748b", "#ef4444", "#f97316", "#eab308", "#22c55e", "#14b8a6", "#0ea5e9", "#6366f1", "#a855f7", "#ec4899"];

export function ColorPicker({ value, onChange }: { value: string; onChange: (c: string) => void }) {
  return (
    <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Cor">
      {SWATCHES.map((c) => (
        <button
          key={c}
          type="button"
          role="radio"
          aria-checked={value === c}
          aria-label={`Cor ${c}`}
          onClick={() => onChange(c)}
          className={cx("h-7 w-7 rounded-full ring-offset-2 ring-offset-wa-panel transition", value === c ? "ring-2 ring-wa-text" : "hover:scale-110")}
          style={{ background: c }}
        />
      ))}
    </div>
  );
}

export function CopyField({ label: l, value, secret }: { label: string; value: string; secret?: boolean }) {
  const toast = useToast();
  const [show, setShow] = useState(!secret);
  return (
    <div>
      <span className="mb-1 block text-[12px] font-semibold text-wa-muted">{l}</span>
      <div className="flex items-center gap-1.5 rounded-xl bg-wa-sunken px-3 py-2 ring-1 ring-wa-line">
        <code className="min-w-0 flex-1 truncate font-mono text-[12.5px]">{show ? value : "•".repeat(Math.min(24, value.length))}</code>
        {secret && (
          <button type="button" className="shrink-0 text-[12px] font-semibold text-wa-accent" onClick={() => setShow((v) => !v)}>
            {show ? "Ocultar" : "Mostrar"}
          </button>
        )}
        <button
          type="button"
          className="shrink-0 text-[12px] font-semibold text-wa-accent"
          onClick={() => navigator.clipboard.writeText(value).then(() => toast({ tone: "ok", text: `${l} copiado` }), () => toast({ tone: "error", text: "Não foi possível copiar" }))}
        >
          Copiar
        </button>
      </div>
    </div>
  );
}

/** Confirmação para ações que não têm volta. */
export function Confirm({
  open,
  onClose,
  title,
  children,
  confirmLabel = "Confirmar",
  danger = true,
  busy,
  onConfirm,
}: {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  children: ReactNode;
  confirmLabel?: string;
  danger?: boolean;
  busy?: boolean;
  onConfirm: () => void;
}) {
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={title}
      size="sm"
      footer={
        <>
          <button type="button" className={btn("ghost")} onClick={onClose}>
            Cancelar
          </button>
          <button type="button" className={btn(danger ? "danger" : "primary")} disabled={busy} onClick={onConfirm}>
            {busy && <Spinner className="h-4 w-4" />}
            {confirmLabel}
          </button>
        </>
      }
    >
      <div className="text-[14px] leading-relaxed text-wa-muted">{children}</div>
    </Dialog>
  );
}

/**
 * Mantém a tela de gestão atualizada: quando o servidor avisa uma mudança dos tipos pedidos
 * (ex.: "account" para modelos e números, "broadcast" para disparos), recarrega os dados.
 * Sem "since", o servidor começa do ponto atual.
 */
export function useLiveRefresh(kinds: string[], minGapMs = 1500) {
  const router = useRouter();
  const key = kinds.join(",");
  const last = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => {
    const want = new Set(key.split(","));
    const refresh = () => {
      clearTimeout(timer.current);
      const wait = Math.max(0, last.current + minGapMs - Date.now());
      timer.current = setTimeout(() => {
        last.current = Date.now();
        router.refresh();
      }, wait);
    };
    const off = subscribeFeed((items) => {
      if (items.some((i) => want.has(i.k))) refresh();
    });
    const vis = () => !document.hidden && refresh();
    document.addEventListener("visibilitychange", vis);
    return () => {
      off();
      clearTimeout(timer.current);
      document.removeEventListener("visibilitychange", vis);
    };
  }, [key, minGapMs, router]);
}
