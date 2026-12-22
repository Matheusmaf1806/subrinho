"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { CalendarClock, CircleAlert, Megaphone, Pause, Play, Plus, Square, Trash2 } from "lucide-react";
import type { Bootstrap } from "@/lib/whatsapp-types";
import type { WaAudience } from "@/server/db/whatsapp-schema";
import { Confirm, Field, PageBody, PageHeader, Section, useAdmin, useLiveRefresh } from "../_components/page";
import { emptyTemplateValue, TemplateForm, templateProblem, type TemplateValue } from "../_components/template-form";
import { badge, btn, cx, input, select } from "../_components/styles";
import { Dialog, Empty, Spinner, Switch } from "../_components/ui";
import { api } from "../_components/inbox/api";
import { fullDate } from "../_components/inbox/util";

export type BroadcastRow = {
  id: string;
  name: string;
  status: string;
  account: string;
  templateName: string | null;
  total: number;
  pending: number;
  sent: number;
  delivered: number;
  read: number;
  failed: number;
  skipped: number;
  replied: number;
  ratePerMinute: number | null;
  lastError: string | null;
  scheduledAt: string | null;
  startedAt: string | null;
  finishedAt: string | null;
  createdAt: string;
};

const STATUS: Record<string, { label: string; tone: "ok" | "warn" | "danger" | "neutral" | "info" }> = {
  DRAFT: { label: "Rascunho", tone: "neutral" },
  SCHEDULED: { label: "Agendado", tone: "info" },
  SENDING: { label: "Enviando", tone: "ok" },
  PAUSED: { label: "Pausado", tone: "warn" },
  DONE: { label: "Concluído", tone: "neutral" },
  CANCELLED: { label: "Cancelado", tone: "neutral" },
  FAILED: { label: "Falhou", tone: "danger" },
};
const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : 0);

export function Broadcasts({ rows, boot }: { rows: BroadcastRow[]; boot: Bootstrap }) {
  const [run, busy] = useAdmin();
  useLiveRefresh(["broadcast", "message"], 2500);
  const [creating, setCreating] = useState(false);
  const [cancel, setCancel] = useState<BroadcastRow | null>(null);
  const [del, setDel] = useState<BroadcastRow | null>(null);
  const [fails, setFails] = useState<BroadcastRow | null>(null);
  const approved = boot.templates.filter((t) => t.status === "APPROVED");
  // datas no fuso do navegador só depois de montar: no servidor (UTC) o horário sairia diferente e quebraria a hidratação
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);

  return (
    <>
      <PageHeader
        title="Disparos"
        description="Envie um modelo aprovado para uma lista de contatos, no ritmo certo para proteger o número. Quem pediu para sair nunca recebe."
        actions={
          <button type="button" className={btn("primary", "sm")} disabled={!boot.accounts.length} onClick={() => setCreating(true)}>
            <Plus className="h-4 w-4" /> Novo disparo
          </button>
        }
      />
      <PageBody>
        {!boot.accounts.length ? (
          <Empty icon={<Megaphone className="h-6 w-6" />} title="Conecte um número primeiro" className="rounded-2xl bg-wa-panel py-14 ring-1 ring-wa-line">
            {boot.me.isAdmin ? (
              <Link href="/afiliado/whatsapp/configuracoes" className={cx(btn("primary", "sm"), "mt-3")}>
                Conectar número
              </Link>
            ) : (
              "Peça para um administrador da agência conectar o número em Configurações."
            )}
          </Empty>
        ) : !rows.length ? (
          <Empty icon={<Megaphone className="h-6 w-6" />} title="Nenhum disparo ainda" className="rounded-2xl bg-wa-panel py-14 ring-1 ring-wa-line">
            {approved.length ? "Avise clientes sobre promoções, lembre de documentos da viagem ou retome orçamentos parados." : "Antes, crie e aprove um modelo de mensagem em Modelos."}
          </Empty>
        ) : (
          <ul className="space-y-3">
            {rows.map((b) => {
              const st = STATUS[b.status] ?? { label: b.status, tone: "neutral" as const };
              const done = b.sent + b.failed + b.skipped;
              return (
                <li key={b.id} className="rounded-2xl bg-wa-panel p-4 ring-1 ring-wa-line">
                  <div className="flex flex-wrap items-start gap-3">
                    <div className="min-w-0 flex-1">
                      <p className="flex flex-wrap items-center gap-2 text-[15px] font-semibold">
                        {b.name} <span className={badge(st.tone)}>{st.label}</span>
                      </p>
                      <p className="mt-0.5 text-[12.5px] text-wa-muted">
                        <span className="font-mono">{b.templateName ?? "modelo excluído"}</span> · {b.account}
                        {mounted && b.status === "SCHEDULED" && b.scheduledAt && ` · começa ${fullDate(b.scheduledAt)}`}
                        {mounted && b.startedAt && b.status !== "SCHEDULED" && ` · começou ${fullDate(b.startedAt)}`}
                        {b.ratePerMinute ? ` · ${b.ratePerMinute}/min` : ""}
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {b.status === "SENDING" && (
                        <button type="button" className={btn("secondary", "xs")} disabled={!!busy} onClick={() => run("broadcast.pause", { id: b.id, pause: true }, { ok: "Disparo pausado" })}>
                          <Pause className="h-3.5 w-3.5" /> Pausar
                        </button>
                      )}
                      {b.status === "PAUSED" && (
                        <button type="button" className={btn("secondary", "xs")} disabled={!!busy} onClick={() => run("broadcast.pause", { id: b.id, pause: false }, { ok: "Disparo retomado" })}>
                          <Play className="h-3.5 w-3.5" /> Retomar
                        </button>
                      )}
                      {["SENDING", "PAUSED", "SCHEDULED"].includes(b.status) && (
                        <button type="button" className={btn("ghost", "xs")} onClick={() => setCancel(b)}>
                          <Square className="h-3.5 w-3.5" /> {b.status === "SCHEDULED" ? "Desagendar" : "Cancelar"}
                        </button>
                      )}
                      {["DONE", "CANCELLED", "DRAFT", "FAILED"].includes(b.status) && (
                        <button type="button" className={btn("ghost", "xs", "text-wa-danger")} onClick={() => setDel(b)} aria-label={`Excluir ${b.name}`}>
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                  {b.lastError &&
                    (b.lastError.startsWith("Limite diário da Meta") ? (
                      <p className="mt-2 flex items-center gap-1.5 text-[12.5px] text-wa-warn"><CalendarClock className="h-3.5 w-3.5" /> {b.lastError}</p>
                    ) : (
                      <p className="mt-2 flex items-center gap-1.5 text-[12.5px] text-wa-danger"><CircleAlert className="h-3.5 w-3.5" /> {b.lastError}</p>
                    ))}
                  {b.total > 0 && (
                    <>
                      <div className="mt-3 h-2 overflow-hidden rounded-full bg-wa-sunken" role="progressbar" aria-valuenow={pct(done, b.total)} aria-valuemin={0} aria-valuemax={100} aria-label="Progresso do envio">
                        <div className="flex h-full">
                          <div className="bg-wa-read transition-all" style={{ width: `${pct(b.read, b.total)}%` }} />
                          <div className="bg-wa-green transition-all" style={{ width: `${pct(b.sent - b.read, b.total)}%` }} />
                          <div className="bg-wa-danger transition-all" style={{ width: `${pct(b.failed, b.total)}%` }} />
                          <div className="bg-wa-faint transition-all" style={{ width: `${pct(b.skipped, b.total)}%` }} />
                        </div>
                      </div>
                      <dl className="mt-3 grid grid-cols-3 gap-2 text-[12.5px] sm:grid-cols-6">
                        <Metric label="Público" value={b.total} />
                        <Metric label="Enviadas" value={b.sent} sub={`${pct(b.sent, b.total)}%`} />
                        <Metric label="Entregues" value={b.delivered} sub={`${pct(b.delivered, b.sent)}%`} />
                        <Metric label="Lidas" value={b.read} sub={`${pct(b.read, b.delivered)}%`} />
                        <Metric label="Responderam" value={b.replied} sub={`${pct(b.replied, b.delivered)}%`} tone="ok" />
                        <Metric
                          label="Falhas"
                          value={b.failed + b.skipped}
                          tone={b.failed ? "danger" : undefined}
                          action={b.failed + b.skipped > 0 ? () => setFails(b) : undefined}
                        />
                      </dl>
                    </>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </PageBody>
      <NewBroadcast open={creating} onClose={() => setCreating(false)} boot={boot} />
      <Failures row={fails} onClose={() => setFails(null)} />
      <Confirm open={!!cancel} onClose={() => setCancel(null)} title={cancel?.status === "SCHEDULED" ? "Desagendar o disparo?" : "Cancelar o disparo?"} confirmLabel={cancel?.status === "SCHEDULED" ? "Desagendar" : "Cancelar envio"} busy={busy === "broadcast.cancel"} onConfirm={async () => cancel && (await run("broadcast.cancel", { id: cancel.id }, { ok: "Disparo cancelado" })) && setCancel(null)}>
        {cancel?.status === "SCHEDULED" ? "Ele volta a ser rascunho e não sai na hora marcada." : "Quem ainda não recebeu não vai receber. As mensagens já enviadas continuam com os clientes."}
      </Confirm>
      <Confirm open={!!del} onClose={() => setDel(null)} title="Excluir este disparo?" confirmLabel="Excluir" busy={busy === "broadcast.delete"} onConfirm={async () => del && (await run("broadcast.delete", { id: del.id }, { ok: "Disparo excluído" })) && setDel(null)}>
        Some só desta lista e dos números do relatório de disparos. As mensagens continuam nas conversas.
      </Confirm>
    </>
  );
}

function Metric({ label: l, value, sub, tone, action }: { label: string; value: number; sub?: string; tone?: "ok" | "danger"; action?: () => void }) {
  const body = (
    <>
      <dt className="text-wa-muted">{l}</dt>
      <dd className={cx("text-[15px] font-semibold tabular-nums", tone === "ok" && "text-wa-ok", tone === "danger" && "text-wa-danger")}>
        {value.toLocaleString("pt-BR")} {sub && <span className="text-[12px] font-normal text-wa-faint">{sub}</span>}
      </dd>
    </>
  );
  return action ? (
    <button type="button" onClick={action} className="rounded-lg text-left underline-offset-2 hover:underline">
      {body}
    </button>
  ) : (
    <div>{body}</div>
  );
}

function Failures({ row, onClose }: { row: BroadcastRow | null; onClose: () => void }) {
  const [rows, setRows] = useState<{ name: string | null; profileName: string | null; waId: string; status: string; error: string | null }[] | null>(null);
  useEffect(() => {
    if (!row) return setRows(null);
    api<{ rows: NonNullable<typeof rows> }>("/api/afiliado/whatsapp/admin", { method: "POST", json: { op: "broadcast.failures", id: row.id } })
      .then((r) => setRows(r.rows))
      .catch(() => setRows([]));
  }, [row]);
  return (
    <Dialog open={!!row} onClose={onClose} title={`Não entregues: ${row?.name ?? ""}`} size="lg">
      {!rows ? (
        <div className="grid place-items-center py-10">
          <Spinner className="h-6 w-6" />
        </div>
      ) : (
        <ul className="divide-y divide-wa-line text-[13.5px]">
          {rows.map((r, i) => (
            <li key={i} className="flex flex-wrap gap-x-3 py-2">
              <span className="font-medium">{r.name || r.profileName || `+${r.waId}`}</span>
              <span className="text-wa-muted">+{r.waId}</span>
              <span className={badge(r.status === "FAILED" ? "danger" : "neutral", "ml-auto")}>{r.status === "FAILED" ? "Falhou" : "Pulado"}</span>
              {r.error && <span className="w-full text-[12.5px] text-wa-muted">{r.error}</span>}
            </li>
          ))}
        </ul>
      )}
    </Dialog>
  );
}

// ───────────── Novo disparo ─────────────

function NewBroadcast({ open, onClose, boot }: { open: boolean; onClose: () => void; boot: Bootstrap }) {
  const [run, busy] = useAdmin();
  const [name, setName] = useState("");
  const [accountId, setAccountId] = useState(boot.accounts[0]?.id ?? "");
  const [tpl, setTpl] = useState<TemplateValue>(emptyTemplateValue());
  const [aud, setAud] = useState<WaAudience>({ all: true });
  const [rate, setRate] = useState<number | "">("");
  const [later, setLater] = useState(false);
  const [when, setWhen] = useState("");
  const [count, setCount] = useState<{ total: number; optedOut: number; limit: number | null; remainingToday: number | null } | null>(null);
  const [step, setStep] = useState(1);
  const templates = boot.templates.filter((t) => t.accountId === accountId);
  const template = templates.find((t) => t.id === tpl.templateId);
  useEffect(() => {
    if (!open) return;
    setName(`Disparo ${new Date().toLocaleDateString("pt-BR")}`);
    setStep(1);
  }, [open]);
  useEffect(() => setTpl(emptyTemplateValue()), [accountId]);
  // tamanho do público, ao vivo
  const audKey = JSON.stringify(aud);
  useEffect(() => {
    if (!open) return;
    setCount(null);
    const t = setTimeout(() => {
      api<{ total: number; optedOut: number; limit: number | null; remainingToday: number | null }>("/api/afiliado/whatsapp/admin", { method: "POST", json: { op: "audience.count", audience: JSON.parse(audKey), accountId } })
        .then(setCount)
        .catch(() => setCount(null));
    }, 250);
    return () => clearTimeout(t);
  }, [audKey, open, accountId]);

  const tplProblem = templateProblem(template, tpl, null);
  const whenProblem = later && (!when || new Date(when).getTime() < Date.now() + 60_000) ? "Escolha um horário no futuro" : null;
  const audProblem = !aud.all && !aud.tagIds?.length && !aud.stageIds?.length ? "Escolha quem recebe" : count?.total === 0 ? "Ninguém nesse público" : null;
  const problem = !name.trim() ? "Dê um nome" : tplProblem || audProblem || whenProblem;

  async function save() {
    const r = await run<{ id: string; total?: number; scheduled?: boolean }>(
      "broadcast.create",
      {
        broadcast: {
          name,
          accountId,
          templateId: tpl.templateId,
          params: { ...tpl.params, ...(tpl.headerFileId ? { headerMedia: { fileId: tpl.headerFileId } } : {}) },
          audience: aud,
          ratePerMinute: rate === "" ? null : rate,
          scheduledAt: later ? new Date(when).toISOString() : null,
        },
      },
      { key: "create" },
    );
    if (r) {
      onClose();
      setTpl(emptyTemplateValue());
    }
  }

  const toggle = (k: "tagIds" | "excludeTagIds" | "stageIds", id: string) =>
    setAud((a) => {
      const cur = new Set(a[k] ?? []);
      if (cur.has(id)) cur.delete(id);
      else cur.add(id);
      // tirar etiquetas vale nos dois modos; só escolher quem entra muda para "só quem tem"
      return { ...a, all: k === "excludeTagIds" ? a.all : false, [k]: [...cur] };
    });

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Novo disparo"
      size="xl"
      footer={
        <>
          {(step === 1 ? tplProblem : problem) && <span className="mr-auto max-w-[60%] text-[12px] text-wa-muted">{step === 1 ? tplProblem : problem}</span>}
          {step === 1 ? (
            <>
              <button type="button" className={btn("ghost")} onClick={onClose}>
                Cancelar
              </button>
              <button type="button" className={btn("primary")} disabled={!!tplProblem || !name.trim()} onClick={() => setStep(2)} title={tplProblem ?? undefined}>
                Escolher público
              </button>
            </>
          ) : (
            <>
              <button type="button" className={btn("ghost")} onClick={() => setStep(1)}>
                Voltar
              </button>
              <button type="button" className={btn("primary")} disabled={!!problem || busy === "create"} onClick={save}>
                {busy === "create" && <Spinner />}
                {later ? <CalendarClock className="h-4 w-4" /> : <Megaphone className="h-4 w-4" />}
                {later ? "Agendar" : `Enviar para ${count?.total ?? "…"}`}
              </button>
            </>
          )}
        </>
      }
    >
      {step === 1 ? (
        <div className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Nome do disparo" hint="Só a equipe vê">
              <input className={input} value={name} onChange={(e) => setName(e.target.value)} maxLength={80} />
            </Field>
            {boot.accounts.length > 1 && (
              <Field label="Sai pelo número">
                <select className={select} value={accountId} onChange={(e) => setAccountId(e.target.value)}>
                  {boot.accounts.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.label || a.displayPhone}
                    </option>
                  ))}
                </select>
              </Field>
            )}
          </div>
          <TemplateForm templates={templates} fields={boot.fields.map((f) => ({ key: f.key, label: f.label }))} contact={null} value={tpl} onChange={setTpl} />
        </div>
      ) : (
        <div className="grid gap-5 lg:grid-cols-[1fr_280px]">
          <div className="space-y-5">
            <fieldset>
              <legend className="mb-2 text-[13px] font-semibold">Quem recebe</legend>
              <div className="flex flex-wrap gap-2">
                <button type="button" className={btn(aud.all ? "soft" : "ghost", "sm", aud.all ? "ring-1 ring-wa-accent" : "")} onClick={() => setAud({ all: true, excludeTagIds: aud.excludeTagIds, activeDays: aud.activeDays })}>
                  Todos os contatos
                </button>
                <button type="button" className={btn(!aud.all ? "soft" : "ghost", "sm", !aud.all ? "ring-1 ring-wa-accent" : "")} onClick={() => setAud({ ...aud, all: false })}>
                  Só quem tem etiqueta ou etapa
                </button>
              </div>
            </fieldset>
            {!aud.all && (
              <>
                <ChipGroup title="Com qualquer uma destas etiquetas" items={boot.tags} selected={aud.tagIds ?? []} onToggle={(id) => toggle("tagIds", id)} />
                <ChipGroup title="Ou em uma destas etapas" items={boot.stages} selected={aud.stageIds ?? []} onToggle={(id) => toggle("stageIds", id)} />
              </>
            )}
            <ChipGroup title="Tirar quem tem estas etiquetas" items={boot.tags} selected={aud.excludeTagIds ?? []} onToggle={(id) => toggle("excludeTagIds", id)} danger />
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Só quem falou com a agência nos últimos" hint="dias (vazio = qualquer época)">
                <input type="number" min={1} max={3650} className={input} value={aud.activeDays ?? ""} onChange={(e) => setAud({ ...aud, activeDays: e.target.value ? Number(e.target.value) : null })} placeholder="90" />
              </Field>
              <Field label="Mensagens por minuto" hint="Vazio = o ritmo do número (Configurações)">
                <input type="number" min={1} max={1000} className={input} value={rate} onChange={(e) => setRate(e.target.value ? Number(e.target.value) : "")} placeholder="60" />
              </Field>
            </div>
            <div className="rounded-xl p-3 ring-1 ring-wa-line">
              <Switch inline checked={later} label="Agendar para depois" onChange={setLater} />
              {later && <input type="datetime-local" className={cx(input, "mt-3 max-w-xs")} value={when} onChange={(e) => setWhen(e.target.value)} min={new Date(Date.now() + 5 * 60_000 - new Date().getTimezoneOffset() * 60_000).toISOString().slice(0, 16)} />}
            </div>
          </div>
          <Section title="Resumo" className="self-start">
            <p className="text-3xl font-bold tabular-nums">{count ? count.total.toLocaleString("pt-BR") : <Spinner className="h-6 w-6" />}</p>
            <p className="text-[13px] text-wa-muted">contatos vão receber</p>
            {count && count.optedOut > 0 && <p className="mt-2 text-[12.5px] text-wa-muted">{count.optedOut} descadastrado(s) ficam de fora sempre.</p>}
            <p className="mt-3 text-[12.5px] text-wa-muted">
              Modelo <span className="font-mono">{template?.name}</span>
              {template?.category === "MARKETING" && <> · marketing, cobrado por mensagem pela Meta</>}
            </p>
            <DailyLimitNote count={count} later={later} />
          </Section>
        </div>
      )}
    </Dialog>
  );
}

/** Explica, antes de enviar, quanto sai hoje e quanto fica para os próximos dias pelo limite diário da Meta. */
function DailyLimitNote({ count, later }: { count: { total: number; limit: number | null; remainingToday: number | null } | null; later: boolean }) {
  if (!count || count.limit == null || count.remainingToday == null) return <p className="mt-2 text-[12.5px] text-wa-muted">A Meta limita quantas pessoas cada número chama por dia. Se passar, o resto sai sozinho nos dias seguintes.</p>;
  const n = (x: number) => x.toLocaleString("pt-BR");
  // agendado: na hora de começar a cota pode estar cheia de novo, então mostra só a faixa
  const today = later ? count.limit : count.remainingToday;
  if (count.total <= today) return <p className="mt-2 text-[12.5px] text-wa-muted">Cabe inteiro no limite da Meta deste número ({n(count.limit)} pessoas por dia).</p>;
  const rest = count.total - today;
  const days = Math.ceil(rest / count.limit);
  return (
    <div className="mt-3 rounded-xl bg-wa-warn/10 p-3 text-[12.5px] ring-1 ring-wa-warn/30">
      <p className="font-semibold">Vai em {days + (today > 0 ? 1 : 0)} dias</p>
      <p className="mt-1 text-wa-muted">
        A Meta deixa este número chamar {n(count.limit)} pessoas por dia.{" "}
        {today > 0 ? <>Saem {n(today)} {later ? "no primeiro dia" : "agora"}</> : <>Hoje a cota já acabou</>} e as outras {n(rest)} saem sozinhas {days === 1 ? "no dia seguinte" : `nos ${days} dias seguintes`}, sem você fazer nada.
      </p>
      <p className="mt-1 text-wa-muted">A Meta aumenta o limite quando o número manda bem e recebe poucas denúncias.</p>
    </div>
  );
}

function ChipGroup({ title, items, selected, onToggle, danger }: { title: string; items: { id: string; name: string; color: string }[]; selected: string[]; onToggle: (id: string) => void; danger?: boolean }) {
  const set = useMemo(() => new Set(selected), [selected]);
  if (!items.length) return null;
  return (
    <fieldset>
      <legend className="mb-2 text-[13px] font-semibold">{title}</legend>
      <div className="flex flex-wrap gap-1.5">
        {items.map((i) => {
          const on = set.has(i.id);
          return (
            <button
              key={i.id}
              type="button"
              aria-pressed={on}
              onClick={() => onToggle(i.id)}
              className={cx("inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[13px] ring-1 transition", on ? (danger ? "bg-wa-danger/12 text-wa-danger ring-wa-danger" : "bg-wa-accent-soft text-wa-accent ring-wa-accent") : "ring-wa-line hover:bg-wa-hover")}
            >
              <span className="h-2 w-2 rounded-full" style={{ background: i.color }} />
              {i.name}
            </button>
          );
        })}
      </div>
    </fieldset>
  );
}
