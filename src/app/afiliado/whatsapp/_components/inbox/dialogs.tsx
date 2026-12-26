"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Download, Loader2, X } from "lucide-react";
import type { Bootstrap, ConversationDetail } from "@/lib/whatsapp-types";
import type { ContactVars } from "@/server/whatsapp/rules";
import { btn, cx, input as inputCls, label as labelCls, select as selectCls, textarea as textareaCls } from "../styles";
import { emptyTemplateValue, templateProblem, TemplateForm, type TemplateValue } from "../template-form";
import { Dialog, MenuItem, MenuLabel, useToast } from "../ui";
import { api, convAction } from "./api";
import { accountName } from "./util";

// ───────────── Encerrar ─────────────

export function CloseDialog({ open, onClose, boot, onConfirm, title }: { open: boolean; onClose: () => void; boot: Bootstrap; onConfirm: (category: string | null, note: string | null) => Promise<void>; /** várias de uma vez: outro título e sem o resumo (que é de uma conversa só) */ title?: string }) {
  const [cat, setCat] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (open) {
      setCat(null);
      setNote("");
    }
  }, [open]);
  async function go() {
    if (busy) return;
    setBusy(true);
    await onConfirm(cat, note.trim() || null);
    setBusy(false);
  }
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={title ?? "Encerrar conversa"}
      size="sm"
      footer={
        <>
          <button type="button" className={btn("secondary", "sm")} onClick={onClose}>
            Cancelar
          </button>
          <button type="button" className={btn("primary", "sm")} onClick={go} disabled={busy}>
            {busy && <Loader2 className="h-4 w-4 animate-spin" />} Encerrar
          </button>
        </>
      }
    >
      <div
        className="space-y-3"
        onKeyDown={(e) => {
          if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) go();
        }}
      >
        <div>
          <p className={labelCls}>Como terminou? (opcional)</p>
          <div className="flex flex-wrap gap-1.5" role="radiogroup">
            {boot.closeCategories.map((c) => (
              <button
                key={c}
                type="button"
                role="radio"
                aria-checked={cat === c}
                onClick={() => setCat(cat === c ? null : c)}
                className={cx("rounded-full px-3 py-1.5 text-[13px] font-semibold ring-1 transition", cat === c ? "bg-wa-accent-soft text-wa-accent ring-wa-accent" : "text-wa-muted ring-wa-line hover:bg-wa-hover")}
              >
                {c}
              </button>
            ))}
          </div>
        </div>
        {!title && (
          <div>
            <label className={labelCls} htmlFor="close-note">
              Resumo (fica como nota)
            </label>
            <textarea id="close-note" rows={3} className={textareaCls} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Ex.: fechou pacote para Gramado em julho" />
          </div>
        )}
        <p className="text-xs text-wa-muted">{title ? "Se algum desses clientes escrever de novo, a conversa dele reabre sozinha." : "Se o cliente escrever de novo, a conversa reabre sozinha."}</p>
      </div>
    </Dialog>
  );
}

// ───────────── Adiar ─────────────

function at(days: number, hour: number) {
  const d = new Date();
  d.setDate(d.getDate() + days);
  d.setHours(hour, 0, 0, 0);
  return d;
}

export function snoozeOptions(): { label: string; hint: string; date: Date }[] {
  const now = new Date();
  const inH = (h: number) => new Date(now.getTime() + h * 3_600_000);
  const tomorrow9 = at(1, 9);
  const monday = at(((8 - now.getDay()) % 7 || 7), 9);
  const fmt = (d: Date) => d.toLocaleString("pt-BR", { weekday: "short", hour: "2-digit", minute: "2-digit" }).replace(".", "");
  return [
    { label: "1 hora", hint: fmt(inH(1)), date: inH(1) },
    { label: "3 horas", hint: fmt(inH(3)), date: inH(3) },
    { label: "Amanhã de manhã", hint: fmt(tomorrow9), date: tomorrow9 },
    { label: "Próxima segunda", hint: fmt(monday), date: monday },
    { label: "Em uma semana", hint: fmt(at(7, 9)), date: at(7, 9) },
  ];
}

export function SnoozeMenu({ onPick }: { onPick: (d: Date) => void }) {
  const [custom, setCustom] = useState("");
  const min = useMemo(() => {
    const d = new Date(Date.now() + 10 * 60_000);
    d.setSeconds(0, 0);
    return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
  }, []);
  return (
    <div>
      <MenuLabel>Adiar até</MenuLabel>
      {snoozeOptions().map((o) => (
        <MenuItem key={o.label} hint={o.hint} onClick={() => onPick(o.date)}>
          {o.label}
        </MenuItem>
      ))}
      <div className="flex gap-1.5 border-t border-wa-line p-2">
        <input type="datetime-local" className={cx(inputCls, "h-8 text-[13px]")} min={min} value={custom} onChange={(e) => setCustom(e.target.value)} aria-label="Data e hora" />
        <button type="button" className={btn("primary", "xs")} disabled={!custom} onClick={() => onPick(new Date(custom))}>
          OK
        </button>
      </div>
      <p className="px-2.5 pb-2 text-[11px] text-wa-faint">Volta para Abertas na hora marcada ou se o cliente responder.</p>
    </div>
  );
}

// ───────────── Enviar modelo ─────────────

export function TemplateSendDialog({ open, onClose, boot, detail, onSent }: { open: boolean; onClose: () => void; boot: Bootstrap; detail: ConversationDetail; onSent: () => void }) {
  const [v, setV] = useState<TemplateValue>(emptyTemplateValue());
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const toast = useToast();
  const templates = boot.templates.filter((t) => t.accountId === detail.conversation.accountId);
  const contact: ContactVars = { name: detail.contact.name, profileName: detail.contact.profileName, waId: detail.contact.waId, email: detail.contact.email, custom: detail.contact.custom, agentName: boot.me.name, agencyName: boot.agency.name };
  const tpl = templates.find((t) => t.id === v.templateId);
  useEffect(() => {
    if (open) {
      setV(emptyTemplateValue());
      setErr(null);
    }
  }, [open, detail.conversation.id]);
  const problem = templateProblem(tpl, v, contact);
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Enviar modelo aprovado"
      size="xl"
      footer={
        <>
          {err && <p className="mr-auto text-[13px] text-wa-danger">{err}</p>}
          {!err && problem && v.templateId && <p className="mr-auto text-[13px] text-wa-muted">{problem}</p>}
          <button type="button" className={btn("secondary", "sm")} onClick={onClose}>
            Cancelar
          </button>
          <button
            type="button"
            className={btn("primary", "sm")}
            disabled={!!problem || busy}
            onClick={async () => {
              setBusy(true);
              setErr(null);
              try {
                const r = await convAction<{ ok: boolean; error?: string | null }>(detail.conversation.id, { action: "send", content: { type: "template", templateId: v.templateId, params: v.params, headerFileId: v.headerFileId } });
                if (!r.ok) setErr(r.error || "A Meta recusou o envio");
                else {
                  toast({ tone: "ok", text: "Modelo enviado" });
                  onClose();
                }
                onSent();
              } catch (e) {
                setErr(e instanceof Error ? e.message : "Não foi possível enviar");
              } finally {
                setBusy(false);
              }
            }}
          >
            {busy && <Loader2 className="h-4 w-4 animate-spin" />} Enviar modelo
          </button>
        </>
      }
    >
      <TemplateForm templates={templates} fields={boot.fields} contact={contact} value={v} onChange={setV} />
    </Dialog>
  );
}

// ───────────── Nova conversa ─────────────

export function NewConversationDialog({
  open,
  onClose,
  boot,
  onCreated,
  initial,
}: {
  open: boolean;
  onClose: () => void;
  boot: Bootstrap;
  onCreated: (id: string) => void;
  /** Já preenchido (ex.: cartão de contato recebido numa conversa). */
  initial?: { phone: string; name: string; accountId?: string } | null;
}) {
  // no Instagram a conversa só começa quando o cliente escreve
  const usable = boot.accounts.filter((a) => a.status !== "DISABLED" && a.channel !== "INSTAGRAM");
  const [accountId, setAccountId] = useState(usable[0]?.id ?? "");
  const [phone, setPhone] = useState("");
  const [name, setName] = useState("");
  const [withTpl, setWithTpl] = useState(true);
  const [v, setV] = useState<TemplateValue>(emptyTemplateValue());
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const toast = useToast();
  useEffect(() => {
    if (open) {
      setPhone(initial?.phone ?? "");
      setName(initial?.name ?? "");
      setErr(null);
      setV(emptyTemplateValue());
      const pre = initial?.accountId && usable.some((a) => a.id === initial.accountId) ? initial.accountId : null;
      setAccountId((cur) => pre || cur || usable[0]?.id || "");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
  const templates = boot.templates.filter((t) => t.accountId === accountId);
  const contact: ContactVars = { name: name || null, waId: phone.replace(/\D/g, ""), agentName: boot.me.name, agencyName: boot.agency.name };
  const tpl = templates.find((t) => t.id === v.templateId);
  const digits = phone.replace(/\D/g, "");
  const problem = !accountId ? "Escolha o número" : digits.length < 10 ? "Digite o telefone com DDD" : withTpl ? templateProblem(tpl, v, contact) : null;

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Nova conversa"
      size={withTpl ? "xl" : "sm"}
      footer={
        <>
          {err && <p className="mr-auto text-[13px] text-wa-danger">{err}</p>}
          <button type="button" className={btn("secondary", "sm")} onClick={onClose}>
            Cancelar
          </button>
          <button
            type="button"
            className={btn("primary", "sm")}
            disabled={!!problem || busy}
            title={problem ?? undefined}
            onClick={async () => {
              setBusy(true);
              setErr(null);
              try {
                const r = await api<{ conversationId: string; sent: { ok: boolean; error?: string } | null }>("/api/afiliado/whatsapp/conversations", {
                  method: "POST",
                  json: { accountId, phone, name: name.trim() || undefined, ...(withTpl ? { templateId: v.templateId, params: { ...v.params, ...(v.headerFileId ? { headerMedia: { fileId: v.headerFileId } } : {}) } } : {}) },
                });
                if (r.sent && !r.sent.ok) toast({ tone: "error", text: r.sent.error || "O modelo não foi enviado" });
                else toast({ tone: "ok", text: withTpl ? "Conversa iniciada" : "Contato pronto" });
                onCreated(r.conversationId);
                onClose();
              } catch (e) {
                setErr(e instanceof Error ? e.message : "Não foi possível iniciar");
              } finally {
                setBusy(false);
              }
            }}
          >
            {busy && <Loader2 className="h-4 w-4 animate-spin" />}
            {withTpl ? "Enviar e abrir" : "Abrir conversa"}
          </button>
        </>
      }
    >
      {usable.length === 0 ? (
        <p className="text-[13px] text-wa-muted">Conecte um número do WhatsApp em Configurações para começar.</p>
      ) : (
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-3">
            {usable.length > 1 && (
              <div>
                <label className={labelCls} htmlFor="nc-acc">
                  Enviar pelo número
                </label>
                <select id="nc-acc" className={selectCls} value={accountId} onChange={(e) => (setAccountId(e.target.value), setV(emptyTemplateValue()))}>
                  {usable.map((a) => (
                    <option key={a.id} value={a.id}>
                      {accountName(boot, a.id)}
                    </option>
                  ))}
                </select>
              </div>
            )}
            <div>
              <label className={labelCls} htmlFor="nc-phone">
                Telefone com DDD
              </label>
              <input id="nc-phone" autoFocus className={inputCls} inputMode="tel" placeholder="(11) 98765-4321 ou +351…" value={phone} onChange={(e) => setPhone(e.target.value)} autoComplete="off" />
            </div>
            <div>
              <label className={labelCls} htmlFor="nc-name">
                Nome (opcional)
              </label>
              <input id="nc-name" className={inputCls} value={name} onChange={(e) => setName(e.target.value)} autoComplete="off" />
            </div>
          </div>
          <label className="flex cursor-pointer items-start gap-2.5 rounded-lg bg-wa-sunken p-3 text-[13px]">
            <input type="checkbox" className="mt-0.5 h-4 w-4 accent-[var(--wa-accent)]" checked={withTpl} onChange={(e) => setWithTpl(e.target.checked)} />
            <span>
              <span className="block font-semibold">Mandar um modelo aprovado agora</span>
              <span className="block text-wa-muted">O WhatsApp só deixa a empresa puxar conversa com modelo aprovado. Sem modelo, a conversa fica pronta para quando o cliente escrever.</span>
            </span>
          </label>
          {withTpl && <TemplateForm templates={templates} fields={boot.fields} contact={contact} value={v} onChange={setV} />}
        </div>
      )}
    </Dialog>
  );
}

// ───────────── Foto ampliada ─────────────

export function Lightbox({ src, caption, onClose }: { src: string; caption?: string | null; onClose: () => void }) {
  const boxRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    closeRef.current?.focus();
    return () => before?.focus?.();
  }, []);
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onClose();
      } else if (e.key === "Tab") {
        // mantém o foco dentro da foto ampliada
        const items = Array.from(boxRef.current?.querySelectorAll<HTMLElement>("a[href], button") ?? []);
        if (!items.length) return;
        const i = items.indexOf(document.activeElement as HTMLElement);
        e.preventDefault();
        items[(i + (e.shiftKey ? -1 : 1) + items.length) % items.length].focus();
      }
    };
    window.addEventListener("keydown", k, true);
    return () => window.removeEventListener("keydown", k, true);
  }, [onClose]);
  return (
    <div ref={boxRef} data-wa-modal className="fixed inset-0 z-[80] flex flex-col bg-black/90" role="dialog" aria-modal="true" aria-label="Foto ampliada" onClick={onClose}>
      <div className="flex shrink-0 justify-end gap-1 p-3" onClick={(e) => e.stopPropagation()}>
        <a href={`${src}?download=1`} className="grid h-10 w-10 place-items-center rounded-full text-white/85 hover:bg-white/10" aria-label="Baixar foto">
          <Download className="h-5 w-5" />
        </a>
        <button ref={closeRef} type="button" onClick={onClose} className="grid h-10 w-10 place-items-center rounded-full text-white/85 hover:bg-white/10" aria-label="Fechar">
          <X className="h-5 w-5" />
        </button>
      </div>
      <div className="flex min-h-0 flex-1 items-center justify-center p-4 pt-0">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={src} alt={caption || "Foto"} className="max-h-full max-w-full rounded-lg object-contain" onClick={(e) => e.stopPropagation()} />
      </div>
      {caption && <p className="shrink-0 px-6 pb-6 text-center text-sm text-white/85">{caption}</p>}
    </div>
  );
}
