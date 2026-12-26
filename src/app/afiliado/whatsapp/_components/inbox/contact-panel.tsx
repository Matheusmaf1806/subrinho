"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Ban, Bot, Check, Copy, ExternalLink, Mail, Pencil, Phone, Play, Plus, Receipt, ShieldOff, Tag, Trash2, X } from "lucide-react";
import type { Bootstrap, ConversationDetail } from "@/lib/whatsapp-types";
import { brl, ORDER_STATUS_LABEL } from "@/lib/format";
import { badge, cx, iconBtn, input as inputCls, select as selectCls } from "../styles";
import { Avatar, Dialog, Popover, Switch, useToast } from "../ui";
import { contactAction, convAction } from "./api";
import { accountName, displayName, fullDate, listTime } from "./util";


const RUN_STATUS: Record<string, string> = { RUNNING: "Rodando", WAITING: "Esperando" };

export function ContactPanel({ boot, detail, onChanged, onClose, onOpenConversation }: { boot: Bootstrap; detail: ConversationDetail; onChanged: () => void; onClose?: () => void; onOpenConversation: (id: string) => void }) {
  const c = detail.contact;
  const conv = detail.conversation;
  const toast = useToast();
  const [tagOpen, setTagOpen] = useState(false);
  const [tagQ, setTagQ] = useState("");
  const tagRef = useRef<HTMLButtonElement>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [runPick, setRunPick] = useState("");

  async function act(p: Promise<unknown>, ok?: string) {
    try {
      await p;
      if (ok) toast({ tone: "ok", text: ok });
      onChanged();
    } catch (e) {
      toast({ tone: "error", text: e instanceof Error ? e.message : "Não foi possível salvar" });
      onChanged();
    }
  }

  const name = displayName({ name: c.name, profileName: c.profileName, phone: c.phone });
  const stage = boot.stages.find((s) => s.id === c.stageId);
  const tags = c.tagIds.map((id) => boot.tags.find((t) => t.id === id)).filter(Boolean) as Bootstrap["tags"];
  const freeTags = boot.tags.filter((t) => !c.tagIds.includes(t.id) && t.name.toLowerCase().includes(tagQ.toLowerCase()));
  const tagName = tagQ.trim();
  const canCreateTag = boot.me.isAdmin && tagName.length > 0 && !boot.tags.some((t) => t.name.toLowerCase() === tagName.toLowerCase());
  const pickTag = (tagId: string) => {
    setTagOpen(false);
    setTagQ("");
    act(contactAction(c.id, { action: "tag_add", tagId }));
  };
  const createTag = () => {
    setTagOpen(false);
    setTagQ("");
    act(contactAction(c.id, { action: "tag_new", name: tagName }));
  };

  return (
    <div className="flex h-full min-h-0 flex-col bg-wa-panel">
      <div className="flex h-[60px] shrink-0 items-center justify-between gap-2 border-b border-wa-line px-4">
        <p className="text-sm font-semibold">Contato</p>
        {onClose && (
          <button type="button" onClick={onClose} className={iconBtn} aria-label="Fechar painel do contato">
            <X className="h-4 w-4" />
          </button>
        )}
      </div>
      <div className="wa-scroll min-h-0 flex-1 space-y-5 overflow-y-auto px-4 py-4">
        {/* Identidade */}
        <div className="flex flex-col items-center text-center">
          <Avatar name={name} size={64} />
          <InlineText
            value={c.name ?? c.profileName ?? ""}
            placeholder="Nome do contato"
            className="mt-2 text-base font-semibold"
            label="Nome do contato"
            onSave={(v) => (v === (c.name ?? c.profileName ?? "") ? undefined : act(contactAction(c.id, { action: "update", name: v || null })))}
          />
          {c.profileName && c.name && c.name !== c.profileName && <p className="text-xs text-wa-muted">No WhatsApp: {c.profileName}</p>}
          <div className="mt-1 flex flex-wrap justify-center gap-1">
            {c.optedOut && <span className={badge("warn")}>Descadastrado</span>}
            {c.blocked && <span className={badge("danger")}>Bloqueado</span>}
          </div>
        </div>

        <div className="space-y-1.5 text-[13px]">
          <Row icon={<Phone />}>
            <span className="min-w-0 flex-1 truncate">{c.phone}</span>
            <button
              type="button"
              className="grid h-7 w-7 place-items-center rounded-md text-wa-muted hover:bg-wa-hover"
              aria-label="Copiar telefone"
              onClick={() => {
                navigator.clipboard?.writeText(c.phone);
                toast({ tone: "ok", text: "Telefone copiado" });
              }}
            >
              <Copy className="h-3.5 w-3.5" />
            </button>
          </Row>
          <Row icon={<Mail />}>
            <InlineText value={c.email ?? ""} placeholder="Adicionar e-mail" type="email" label="E-mail" className="min-w-0 flex-1 text-left" onSave={(v) => act(contactAction(c.id, { action: "update", email: v || null }))} />
          </Row>
          <p className="pl-7 text-[11px] text-wa-faint">
            Contato desde {new Date(c.createdAt).toLocaleDateString("pt-BR")}
            {c.origin && (
              <>
                {" · "}
                <span className="text-wa-muted" title={c.origin.kind === "AD" ? "Anúncio de clique para WhatsApp" : c.origin.kind === "LINK" ? "Link ou QR code de captação" : c.origin.kind === "FORM" ? "Formulário da Meta (Instagram ou Facebook)" : c.origin.kind === "COMMENT" ? "Comentou num post do Instagram" : undefined}>
                  {c.origin.kind === "AD" ? "veio do anúncio " : c.origin.kind === "LINK" ? "veio pelo link " : c.origin.kind === "FORM" ? "veio do formulário " : c.origin.kind === "COMMENT" ? "comentou no post " : ""}
                  <b className="font-semibold">{c.origin.name}</b>
                </span>
              </>
            )}
          </p>
        </div>

        {/* Conversa */}
        <Section title="Conversa">
          <Field label="Atendente">
            <select className={selectCls} value={conv.assigneeId ?? ""} onChange={(e) => act(convAction(conv.id, { action: "assign", userId: e.target.value || null }))} aria-label="Atendente">
              <option value="">Sem dono</option>
              {boot.users.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.name}
                  {u.id === boot.me.id ? " (você)" : u.online ? " · online" : ""}
                </option>
              ))}
            </select>
          </Field>
          {boot.teams.length > 0 && (
            <Field label="Equipe">
              <select className={selectCls} value={conv.teamId ?? ""} onChange={(e) => act(convAction(conv.id, { action: "team", teamId: e.target.value || null }))} aria-label="Equipe">
                <option value="">Nenhuma</option>
                {boot.teams.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
            </Field>
          )}
          {boot.accounts.length > 1 && <p className="text-xs text-wa-muted">Número: {accountName(boot, conv.accountId)}</p>}
        </Section>

        {/* Funil */}
        <Section title="Etapa do funil">
          <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Etapa do funil">
            {boot.stages.map((s) => (
              <button
                key={s.id}
                type="button"
                role="radio"
                aria-checked={s.id === c.stageId}
                onClick={() => s.id !== c.stageId && act(contactAction(c.id, { action: "stage", stageId: s.id }))}
                className={cx("inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold ring-1 transition", s.id === c.stageId ? "text-white ring-transparent" : "text-wa-muted ring-wa-line hover:bg-wa-hover")}
                style={s.id === c.stageId ? { background: s.color } : undefined}
              >
                {s.id !== c.stageId && <span className="h-2 w-2 rounded-full" style={{ background: s.color }} />}
                {s.name}
              </button>
            ))}
          </div>
          {!stage && <p className="mt-1 text-xs text-wa-faint">Sem etapa</p>}
        </Section>

        {/* Etiquetas */}
        <Section
          title="Etiquetas"
          action={
            <button ref={tagRef} type="button" onClick={() => setTagOpen((v) => !v)} className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-xs font-semibold text-wa-accent hover:bg-wa-hover" aria-expanded={tagOpen}>
              <Plus className="h-3.5 w-3.5" /> Adicionar
            </button>
          }
        >
          {tags.length === 0 ? (
            <p className="text-xs text-wa-faint">Nenhuma etiqueta</p>
          ) : (
            <div className="flex flex-wrap gap-1.5">
              {tags.map((t) => (
                <span key={t.id} className="inline-flex items-center gap-1 rounded-full py-0.5 pl-2 pr-1 text-xs font-semibold" style={{ background: `color-mix(in oklab, ${t.color} 16%, transparent)`, color: t.color }}>
                  <Tag className="h-3 w-3" />
                  {t.name}
                  <button type="button" onClick={() => act(contactAction(c.id, { action: "tag_remove", tagId: t.id }))} className="grid h-4 w-4 place-items-center rounded-full hover:bg-black/10" aria-label={`Tirar etiqueta ${t.name}`}>
                    <X className="h-3 w-3" />
                  </button>
                </span>
              ))}
            </div>
          )}
          <Popover open={tagOpen} onClose={() => setTagOpen(false)} anchor={tagRef} align="end" width={240}>
            <div className="p-1.5">
              <input
                autoFocus
                className={cx(inputCls, "h-8")}
                placeholder={boot.me.isAdmin ? "Buscar ou criar etiqueta" : "Buscar etiqueta"}
                value={tagQ}
                onChange={(e) => setTagQ(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key !== "Enter") return;
                  e.preventDefault();
                  if (freeTags[0]) pickTag(freeTags[0].id);
                  else if (canCreateTag) createTag();
                }}
                aria-label="Buscar etiqueta"
              />
            </div>
            {canCreateTag && (
              <button type="button" onClick={createTag} className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-[13px] font-semibold text-wa-accent hover:bg-wa-hover">
                <Plus className="h-3.5 w-3.5" /> Criar etiqueta “{tagQ.trim()}”
              </button>
            )}
            {freeTags.length === 0 && !canCreateTag && (
              <p className="px-3 py-2 text-xs text-wa-muted">{tagQ.trim() ? "Nenhuma etiqueta com esse nome" : boot.tags.length ? "Nenhuma outra etiqueta" : "Peça a um administrador para criar etiquetas"}</p>
            )}
            {freeTags.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => pickTag(t.id)}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-[13px] hover:bg-wa-hover"
              >
                <span className="h-2.5 w-2.5 rounded-full" style={{ background: t.color }} />
                {t.name}
              </button>
            ))}
          </Popover>
        </Section>

        {/* Campos */}
        {boot.fields.length > 0 && (
          <Section title="Dados da viagem">
            <div className="space-y-2.5">
              {boot.fields.map((f) => (
                <CustomField key={f.key} field={f} value={c.custom[f.key] ?? ""} onSave={(v) => act(contactAction(c.id, { action: "field", key: f.key, value: v }))} />
              ))}
            </div>
          </Section>
        )}

        {/* Automações */}
        <Section title="Automações">
          {c.runs.length === 0 ? (
            <p className="text-xs text-wa-faint">Nenhuma rodando para este contato</p>
          ) : (
            <ul className="space-y-1.5">
              {c.runs.map((r) => (
                <li key={r.id} className="flex items-center gap-2 text-[13px]">
                  <Bot className="h-4 w-4 shrink-0 text-wa-muted" />
                  <span className="min-w-0 flex-1 truncate">{r.automationName}</span>
                  <span className={badge(r.status === "RUNNING" ? "info" : "neutral")} title={`Próximo passo ${fullDate(r.nextRunAt)}`}>
                    {RUN_STATUS[r.status] ?? r.status}
                  </span>
                </li>
              ))}
            </ul>
          )}
          {boot.automations.length > 0 && (
            <div className="mt-2 flex gap-2">
              <select className={cx(selectCls, "h-9 text-[13px]")} value={runPick} onChange={(e) => setRunPick(e.target.value)} aria-label="Automação para iniciar">
                <option value="">Iniciar automação…</option>
                {boot.automations.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </select>
              <button
                type="button"
                disabled={!runPick}
                onClick={() => {
                  const id = runPick;
                  setRunPick("");
                  act(contactAction(c.id, { action: "run", automationId: id, conversationId: conv.id }), "Automação iniciada");
                }}
                className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-wa-accent-soft text-wa-accent disabled:opacity-40"
                aria-label="Iniciar"
              >
                <Play className="h-4 w-4" />
              </button>
            </div>
          )}
        </Section>

        {/* Pedidos */}
        <Section title="Pedidos na loja">
          {c.orders.length === 0 ? (
            <p className="text-xs text-wa-faint">Nenhum pedido com este telefone ou e-mail</p>
          ) : (
            <ul className="space-y-1">
              {c.orders.map((o) => (
                <li key={o.id}>
                  <Link href={`/afiliado/pedidos/${o.id}`} className="flex items-center gap-2 rounded-lg px-2 py-1.5 text-[13px] hover:bg-wa-hover">
                    <Receipt className="h-4 w-4 shrink-0 text-wa-muted" />
                    <span className="font-semibold">#{o.number}</span>
                    <span className="min-w-0 flex-1 truncate text-wa-muted">{ORDER_STATUS_LABEL[o.status] ?? o.status}</span>
                    <span className="shrink-0 tabular-nums">{brl(Number(o.total))}</span>
                    <ExternalLink className="h-3 w-3 shrink-0 text-wa-faint" />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Section>

        {c.otherConversations.length > 0 && (
          <Section title="Em outros números">
            <ul className="space-y-1">
              {c.otherConversations.map((o) => (
                <li key={o.id}>
                  <button type="button" onClick={() => onOpenConversation(o.id)} className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-[13px] hover:bg-wa-hover">
                    <span className="min-w-0 flex-1 truncate">{accountName(boot, o.accountId)}</span>
                    <span className="text-xs text-wa-muted">{listTime(o.lastMessageAt)}</span>
                  </button>
                </li>
              ))}
            </ul>
          </Section>
        )}

        {/* Privacidade */}
        <Section title="Envios e bloqueio">
          <label className="flex items-center justify-between gap-3 text-[13px]">
            <span>
              <span className="block font-semibold">Recebe automações e disparos</span>
              <span className="block text-xs text-wa-muted">Desligue se o cliente pediu para não receber</span>
            </span>
            <Switch checked={!c.optedOut} onChange={(v) => act(contactAction(c.id, { action: "optout", value: !v }))} label="Recebe automações e disparos" />
          </label>
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" onClick={() => act(contactAction(c.id, { action: "block", value: !c.blocked }), c.blocked ? "Contato desbloqueado" : "Contato bloqueado")} className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-wa-muted ring-1 ring-wa-line hover:bg-wa-hover">
              {c.blocked ? <ShieldOff className="h-3.5 w-3.5" /> : <Ban className="h-3.5 w-3.5" />}
              {c.blocked ? "Desbloquear" : "Bloquear"}
            </button>
            {boot.me.isAdmin && (
              <button type="button" onClick={() => setConfirmDelete(true)} className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-wa-danger ring-1 ring-wa-line hover:bg-wa-hover">
                <Trash2 className="h-3.5 w-3.5" /> Excluir contato
              </button>
            )}
          </div>
        </Section>
      </div>

      <Dialog
        open={confirmDelete}
        onClose={() => setConfirmDelete(false)}
        title="Excluir contato?"
        size="sm"
        footer={
          <>
            <button type="button" className="h-8 rounded-lg px-3 text-[13px] font-semibold ring-1 ring-wa-line hover:bg-wa-hover" onClick={() => setConfirmDelete(false)}>
              Cancelar
            </button>
            <button
              type="button"
              className="h-8 rounded-lg bg-wa-danger px-3 text-[13px] font-semibold text-white"
              onClick={async () => {
                setConfirmDelete(false);
                try {
                  await contactAction(c.id, { action: "delete" });
                  toast({ tone: "ok", text: "Contato excluído" });
                  onClose?.();
                  onChanged();
                } catch (e) {
                  toast({ tone: "error", text: e instanceof Error ? e.message : "Não foi possível excluir" });
                }
              }}
            >
              Excluir para sempre
            </button>
          </>
        }
      >
        <p className="text-[13px] text-wa-muted">
          Some o contato <strong className="text-wa-text">{name}</strong>, todas as conversas, mensagens e notas dele. Não dá para desfazer. Se o cliente escrever de novo, ele volta como contato novo.
        </p>
      </Dialog>
    </div>
  );
}

function Section({ title, children, action }: { title: string; children: ReactNode; action?: ReactNode }) {
  return (
    <section>
      <div className="mb-2 flex items-center justify-between">
        <h3 className="text-[11px] font-semibold uppercase tracking-wide text-wa-faint">{title}</h3>
        {action}
      </div>
      {children}
    </section>
  );
}

function Row({ icon, children }: { icon: ReactNode; children: ReactNode }) {
  return (
    <div className="flex min-h-8 items-center gap-2.5 [&>svg]:h-4 [&>svg]:w-4 [&>svg]:shrink-0 [&>svg]:text-wa-faint">
      {icon}
      {children}
    </div>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="mb-2">
      <span className="mb-1 block text-xs text-wa-muted">{label}</span>
      {children}
    </div>
  );
}

function InlineText({ value, placeholder, onSave, className, type = "text", label }: { value: string; placeholder: string; onSave: (v: string) => void; className?: string; type?: string; label: string }) {
  const [edit, setEdit] = useState(false);
  const [v, setV] = useState(value);
  useEffect(() => setV(value), [value]);
  if (!edit)
    return (
      <button type="button" onClick={() => setEdit(true)} className={cx("group inline-flex max-w-full items-center gap-1.5 rounded-md px-1 hover:bg-wa-hover", className)} aria-label={`Editar ${label}`}>
        <span className={cx("truncate", !value && "text-wa-faint")}>{value || placeholder}</span>
        <Pencil className="h-3 w-3 shrink-0 text-wa-faint opacity-0 transition group-hover:opacity-100" />
      </button>
    );
  const commit = () => {
    setEdit(false);
    if (v.trim() !== value) onSave(v.trim());
  };
  return (
    <div className="flex w-full items-center gap-1">
      <input
        autoFocus
        type={type}
        value={v}
        onChange={(e) => setV(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === "Enter") commit();
          if (e.key === "Escape") {
            e.stopPropagation();
            setV(value);
            setEdit(false);
          }
        }}
        className={cx(inputCls, "h-8")}
        aria-label={label}
      />
      <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={commit} className="grid h-8 w-8 shrink-0 place-items-center rounded-md text-wa-ok hover:bg-wa-hover" aria-label="Salvar">
        <Check className="h-4 w-4" />
      </button>
    </div>
  );
}

function CustomField({ field, value, onSave }: { field: Bootstrap["fields"][number]; value: string; onSave: (v: string) => void }) {
  const [v, setV] = useState(value);
  useEffect(() => setV(value), [value]);
  const id = `cf-${field.key}`;
  const commit = (nv = v) => {
    if (nv !== value) onSave(nv);
  };
  let control: ReactNode;
  switch (field.type) {
    case "LIST":
      control = (
        <select id={id} className={cx(selectCls, "h-9 text-[13px]")} value={v} onChange={(e) => (setV(e.target.value), commit(e.target.value))}>
          <option value="">Não informado</option>
          {field.options.map((o) => (
            <option key={o} value={o}>
              {o}
            </option>
          ))}
        </select>
      );
      break;
    case "CHECKBOX":
      control = (
        <div className="flex h-9 items-center">
          <Switch checked={v === "true"} onChange={(b) => (setV(String(b)), commit(String(b)))} label={field.label} />
        </div>
      );
      break;
    case "DATE":
      control = <input id={id} type="date" className={cx(inputCls, "h-9 text-[13px]")} value={v} onChange={(e) => setV(e.target.value)} onBlur={() => commit()} />;
      break;
    case "NUMBER":
      control = <input id={id} type="number" inputMode="decimal" className={cx(inputCls, "h-9 text-[13px]")} value={v} onChange={(e) => setV(e.target.value)} onBlur={() => commit()} onKeyDown={(e) => e.key === "Enter" && commit()} />;
      break;
    default:
      control = (
        <input
          id={id}
          type={field.type === "EMAIL" ? "email" : field.type === "URL" ? "url" : "text"}
          className={cx(inputCls, "h-9 text-[13px]")}
          value={v}
          onChange={(e) => setV(e.target.value)}
          onBlur={() => commit()}
          onKeyDown={(e) => e.key === "Enter" && commit()}
          placeholder="Não informado"
        />
      );
  }
  return (
    <div>
      <label htmlFor={id} className="mb-1 block text-xs text-wa-muted">
        {field.label}
      </label>
      {control}
    </div>
  );
}
