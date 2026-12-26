"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Bot,
  Check,
  ExternalLink,
  RefreshCw,
  Clock,
  Copy,
  FileUp,
  GitBranch,
  History,
  MessageSquare,
  MoreHorizontal,
  Pencil,
  Plus,
  StickyNote,
  Tag,
  Trash2,
  UserRound,
  X,
  Zap,
} from "lucide-react";
import type { Bootstrap } from "@/lib/whatsapp-types";
import type { WaCommentTrigger, WaCondition, WaStep, WaTemplateParams, WaTrigger } from "@/server/db/whatsapp-schema";
import { Confirm, Field, PageBody, PageHeader, useAdmin, useLiveRefresh } from "../_components/page";
import { emptyTemplateValue, TemplateForm, templateProblem, type TemplateValue } from "../_components/template-form";
import { badge, btn, cx, input, select, textarea } from "../_components/styles";
import { Dialog, Empty, MenuItem, Popover, Spinner, Switch, useToast } from "../_components/ui";
import { api, uploadFile } from "../_components/inbox/api";
import { ago, fullDate } from "../_components/inbox/util";

export type AutomationRow = {
  id: string;
  name: string;
  accountId: string | null;
  kind: "FLOW" | "SEQUENCE";
  active: boolean;
  trigger: WaTrigger;
  steps: WaStep[];
  stopOnReply: boolean;
  oncePerContact: boolean;
  onlyBusinessHours: boolean;
  running: number;
  done: number;
  stopped: number;
  failed: number;
  /** Automação por comentário: comentários tratados e quantos receberam o Direct. */
  comments: { comments: number; sent: number; failed: number } | null;
  updatedAt: string;
};

type Draft = Omit<AutomationRow, "running" | "done" | "stopped" | "failed" | "updatedAt" | "id" | "comments"> & { id?: string };

const igAccounts = (boot: Bootstrap) => boot.accounts.filter((a) => a.channel === "INSTAGRAM" && a.status !== "DISABLED");
const MESSAGE_STEPS: WaStep["type"][] = ["SEND_TEXT", "SEND_TEMPLATE", "SEND_MEDIA"];
const IG_DM_LIMIT = 1000;
const bytes = (t: string) => new TextEncoder().encode(t).length;
const newCommentTrigger = (): WaCommentTrigger => ({ type: "IG_COMMENT", mediaIds: [], media: [], match: "contains", keywords: [], dm: "", publicReplies: [] });

const uid = () => Math.random().toString(36).slice(2, 10);

// ───────────── Textos ─────────────

const TRIGGERS: { type: WaTrigger["type"]; label: string; hint: string }[] = [
  { type: "CONVERSATION_OPENED", label: "Conversa começa", hint: "O cliente manda mensagem e abre uma conversa nova" },
  { type: "KEYWORD", label: "Palavra-chave", hint: "A mensagem do cliente tem uma palavra (ex.: PROMO, ORÇAMENTO)" },
  { type: "TAG_ADDED", label: "Etiqueta adicionada", hint: "Alguém da equipe (ou outra automação) marca o contato" },
  { type: "STAGE_CHANGED", label: "Mudou de etapa", hint: "O contato entra numa etapa do funil" },
  { type: "CONTACT_CREATED", label: "Contato novo", hint: "Primeira vez que o número fala com a agência" },
  { type: "FORM_LEAD", label: "Lead de formulário", hint: "Alguém preenche um formulário da Meta (Instagram ou Facebook). Comece com Enviar modelo: o cliente ainda não mandou mensagem, e o WhatsApp só aceita modelo aprovado." },
  { type: "CONVERSATION_CLOSED", label: "Conversa encerrada", hint: "Útil para pesquisa de satisfação ou pós-venda" },
  { type: "MANUAL", label: "Manual", hint: "A equipe inicia pelo painel do contato" },
  { type: "IG_COMMENT", label: "Comentou no Instagram", hint: "Alguém comenta num post ou reel e recebe a sua mensagem no Direct na hora. A Meta deixa mandar uma mensagem por comentário; a conversa continua quando a pessoa responder." },
];

const STEP_TYPES: { type: WaStep["type"]; label: string; icon: ReactNode; group: string }[] = [
  { type: "SEND_TEXT", label: "Enviar mensagem", icon: <MessageSquare className="h-4 w-4" />, group: "Mensagens" },
  { type: "SEND_TEMPLATE", label: "Enviar modelo", icon: <Zap className="h-4 w-4" />, group: "Mensagens" },
  { type: "SEND_MEDIA", label: "Enviar arquivo", icon: <FileUp className="h-4 w-4" />, group: "Mensagens" },
  { type: "WAIT", label: "Esperar", icon: <Clock className="h-4 w-4" />, group: "Tempo e regras" },
  { type: "WAIT_HOURS", label: "Esperar o horário de atendimento", icon: <Clock className="h-4 w-4" />, group: "Tempo e regras" },
  { type: "CONDITION", label: "Condição (se / senão)", icon: <GitBranch className="h-4 w-4" />, group: "Tempo e regras" },
  { type: "ADD_TAG", label: "Adicionar etiqueta", icon: <Tag className="h-4 w-4" />, group: "CRM" },
  { type: "REMOVE_TAG", label: "Tirar etiqueta", icon: <Tag className="h-4 w-4" />, group: "CRM" },
  { type: "SET_STAGE", label: "Mudar etapa do funil", icon: <ArrowDown className="h-4 w-4" />, group: "CRM" },
  { type: "SET_FIELD", label: "Preencher campo", icon: <Pencil className="h-4 w-4" />, group: "CRM" },
  { type: "ASSIGN", label: "Atribuir conversa", icon: <UserRound className="h-4 w-4" />, group: "Conversa" },
  { type: "ADD_NOTE", label: "Nota interna", icon: <StickyNote className="h-4 w-4" />, group: "Conversa" },
  { type: "CLOSE", label: "Encerrar conversa", icon: <X className="h-4 w-4" />, group: "Conversa" },
  { type: "STOP", label: "Parar aqui", icon: <X className="h-4 w-4" />, group: "Conversa" },
];

function triggerText(t: WaTrigger, boot: Bootstrap): string {
  switch (t.type) {
    case "KEYWORD":
      return `Quando a mensagem ${t.match === "contains" ? "tem" : "é"} ${t.keywords.map((k) => `"${k}"`).join(" ou ")}`;
    case "TAG_ADDED":
      return `Quando ganha a etiqueta ${boot.tags.find((x) => x.id === t.tagId)?.name ?? "?"}`;
    case "STAGE_CHANGED":
      return `Quando entra em ${boot.stages.find((x) => x.id === t.stageId)?.name ?? "?"}`;
    case "CONVERSATION_OPENED":
      return t.onlyNewContacts ? "Quando um contato novo começa a conversar" : "Quando uma conversa começa";
    case "IG_COMMENT": {
      const what = t.match === "any" || !t.keywords.length ? "comentam" : `comentam ${t.keywords.map((k) => `"${k}"`).join(" ou ")}`;
      const where = t.mediaIds.length ? `em ${t.mediaIds.length} post${t.mediaIds.length === 1 ? "" : "s"}` : "em qualquer post";
      return `Quando ${what} ${where} do Instagram`;
    }
    default:
      return TRIGGERS.find((x) => x.type === t.type)?.label ?? t.type;
  }
}

function newStep(type: WaStep["type"], boot: Bootstrap): WaStep {
  const id = uid();
  switch (type) {
    case "SEND_TEXT":
      return { id, type, text: "" };
    case "SEND_TEMPLATE":
      return { id, type, templateId: "", params: {} };
    case "SEND_MEDIA":
      return { id, type, fileId: "", mediaType: "document" };
    case "WAIT":
      return { id, type, amount: 1, unit: "days" };
    case "CONDITION":
      return { id, type, all: [{ field: "replied", op: "no" }], then: "next", else: "stop" };
    case "ADD_TAG":
    case "REMOVE_TAG":
      return { id, type, tagId: boot.tags[0]?.id ?? "" };
    case "SET_STAGE":
      return { id, type, stageId: boot.stages[0]?.id ?? "" };
    case "SET_FIELD":
      return { id, type, key: boot.fields[0]?.key ?? "", value: "" };
    case "ASSIGN":
      return { id, type, mode: "round_robin" };
    case "ADD_NOTE":
      return { id, type, text: "" };
    case "CLOSE":
      return { id, type };
    case "WAIT_HOURS":
      return { id, type };
    default:
      return { id, type: "STOP" };
  }
}

// ───────────── Receitas prontas ─────────────

function recipes(boot: Bootstrap): { title: string; text: string; make: () => Draft }[] {
  const stage = (re: RegExp) => boot.stages.find((s) => re.test(s.name))?.id;
  const quote = stage(/or[çc]amento/i);
  const base = { accountId: null, active: false, stopOnReply: false, oncePerContact: true, onlyBusinessHours: false } as const;
  const ig = igAccounts(boot)[0];
  return [
    ...(ig
      ? [
          {
            title: "Comentou EU QUERO, recebeu no Direct",
            text: "Quem comenta EU QUERO num post recebe o roteiro no Direct na hora, o comentário ganha uma resposta pública e o contato vai para o funil.",
            make: (): Draft => ({
              ...base,
              accountId: ig.id,
              oncePerContact: false,
              name: "Comentou EU QUERO no Instagram",
              kind: "FLOW",
              trigger: {
                ...newCommentTrigger(),
                keywords: ["eu quero", "quero"],
                dm: "Oi, {{primeiro_nome}}! Que bom que você curtiu 😍 Aqui está o roteiro completo: [cole o link aqui]\n\nMe conta: para quando você está pensando em viajar?",
                publicReplies: ["Te mandei no Direct! 📩", "Acabei de te chamar no Direct 😉", "Corre lá no Direct! 💌"],
              },
              steps: [...(stage(/interess/i) ? [{ id: uid(), type: "SET_STAGE", stageId: stage(/interess/i)! } as WaStep] : []), ...(boot.tags[0] ? [{ id: uid(), type: "ADD_TAG", tagId: boot.tags[0].id } as WaStep] : [])],
            }),
          },
        ]
      : []),
    {
      title: "Acompanhar orçamento",
      text: "Quando o contato vai para Orçamento enviado, espera 1 dia. Se não respondeu, lembra com um modelo; espera mais 2 dias e avisa a equipe.",
      make: () => ({
        ...base,
        name: "Acompanhar orçamento enviado",
        kind: "SEQUENCE",
        stopOnReply: true,
        trigger: quote ? { type: "STAGE_CHANGED", stageId: quote } : { type: "MANUAL" },
        steps: (() => {
          const a = uid();
          return [
            { id: uid(), type: "WAIT", amount: 1, unit: "days" },
            { id: uid(), type: "WAIT_HOURS" },
            { id: a, type: "SEND_TEMPLATE", templateId: boot.templates.find((t) => t.status === "APPROVED")?.id ?? "", params: {} },
            { id: uid(), type: "WAIT", amount: 2, unit: "days" },
            { id: uid(), type: "ADD_NOTE", text: "Cliente não respondeu ao orçamento em 3 dias. Vale uma ligação." },
          ] as WaStep[];
        })(),
      }),
    },
    {
      title: "Boas-vindas e qualificação",
      text: "Na primeira conversa, pergunta destino e data, marca a etapa Interessado e distribui para a equipe.",
      make: () => ({
        ...base,
        name: "Boas-vindas e qualificação",
        kind: "FLOW",
        onlyBusinessHours: false,
        trigger: { type: "CONVERSATION_OPENED", onlyNewContacts: true },
        steps: [
          { id: uid(), type: "SEND_TEXT", text: "Olá, {{primeiro_nome}}! Que bom ter você aqui na {{agencia}}. Para adiantar, me conta: qual destino você está pensando e para quando?" },
          ...(stage(/interess/i) ? [{ id: uid(), type: "SET_STAGE", stageId: stage(/interess/i)! } as WaStep] : []),
          { id: uid(), type: "ASSIGN", mode: "round_robin" },
        ],
      }),
    },
    {
      title: "Palavra-chave PROMO",
      text: "Quem manda PROMO recebe as ofertas da semana e ganha a etiqueta de interesse.",
      make: () => ({
        ...base,
        name: "Palavra-chave PROMO",
        kind: "FLOW",
        trigger: { type: "KEYWORD", keywords: ["promo", "promoção"], match: "contains" },
        steps: [
          { id: uid(), type: "SEND_TEXT", text: "Oba! Estas são as promoções da semana, {{primeiro_nome}}. Quer que eu monte um orçamento para alguma delas?" },
          ...(boot.tags[0] ? [{ id: uid(), type: "ADD_TAG", tagId: boot.tags[0].id } as WaStep] : []),
        ],
      }),
    },
  ];
}

// ───────────── Lista ─────────────

export function Automations({ rows, boot }: { rows: AutomationRow[]; boot: Bootstrap }) {
  const [run, busy] = useAdmin();
  useLiveRefresh(["account"], 3000);
  const [edit, setEdit] = useState<Draft | null>(null);
  const [del, setDel] = useState<AutomationRow | null>(null);
  const [runs, setRuns] = useState<AutomationRow | null>(null);
  const blank = (): Draft => ({ name: "", accountId: null, kind: "FLOW", active: false, trigger: { type: "CONVERSATION_OPENED" }, steps: [], stopOnReply: false, oncePerContact: true, onlyBusinessHours: false });

  return (
    <>
      <PageHeader
        title="Automações"
        description="Respostas e sequências que rodam sozinhas: boas-vindas, acompanhamento de orçamento, palavras-chave, pós-viagem."
        actions={
          <button type="button" className={btn("primary", "sm")} onClick={() => setEdit(blank())}>
            <Plus className="h-4 w-4" /> Nova automação
          </button>
        }
      />
      <PageBody>
        {!rows.length && (
          <div className="mb-6">
            <Empty icon={<Bot className="h-6 w-6" />} title="Nenhuma automação ainda" className="py-8">
              Comece por uma receita pronta e ajuste do seu jeito.
            </Empty>
          </div>
        )}
        {rows.length > 0 && (
          <ul className="mb-8 space-y-3">
            {rows.map((a) => (
              <li key={a.id} className="flex flex-wrap items-center gap-3 rounded-2xl bg-wa-panel p-4 ring-1 ring-wa-line">
                <Switch checked={a.active} label={a.active ? `Desligar ${a.name}` : `Ligar ${a.name}`} disabled={!!busy} onChange={(v) => run("automation.active", { id: a.id, active: v }, { ok: v ? "Automação ligada" : "Automação desligada. Quem estava no meio parou." })} />
                <button type="button" className="min-w-0 flex-1 text-left" onClick={() => setEdit({ ...a })}>
                  <p className="flex flex-wrap items-center gap-2 text-[15px] font-semibold">
                    {a.name}
                    {a.kind === "SEQUENCE" && <span className={badge("info")}>Sequência</span>}
                    {!a.active && <span className={badge("neutral")}>Desligada</span>}
                  </p>
                  <p className="mt-0.5 truncate text-[12.5px] text-wa-muted">
                    {triggerText(a.trigger, boot)}
                    {a.trigger.type === "IG_COMMENT" ? (a.steps.length ? ` · ${a.steps.length} etapa${a.steps.length === 1 ? "" : "s"} depois do Direct` : "") : ` · ${a.steps.length} etapa${a.steps.length === 1 ? "" : "s"}`}
                    {a.stopOnReply && " · para se o cliente responder"}
                  </p>
                </button>
                {a.comments ? (
                  <div className="flex items-center gap-4 text-[12.5px] text-wa-muted tabular-nums">
                    <span title="Comentários que casaram com a automação">
                      <b className="text-wa-text">{a.comments.comments}</b> comentário{a.comments.comments === 1 ? "" : "s"}
                    </span>
                    <span title="Receberam a mensagem no Direct">
                      <b className="text-wa-text">{a.comments.sent}</b> no Direct
                    </span>
                    {a.comments.failed > 0 && (
                      <span className="text-wa-danger" title="A Meta recusou">
                        <b>{a.comments.failed}</b> com erro
                      </span>
                    )}
                  </div>
                ) : a.trigger.type === "IG_COMMENT" ? (
                  <span className="text-[12.5px] text-wa-muted">Nenhum comentário ainda</span>
                ) : (
                <div className="flex items-center gap-4 text-[12.5px] text-wa-muted tabular-nums">
                  <span title="Rodando agora">
                    <b className="text-wa-text">{a.running}</b> rodando
                  </span>
                  <span title="Concluídas" className="hidden sm:inline">
                    <b className="text-wa-text">{a.done}</b> concluídas
                  </span>
                  {a.failed > 0 && (
                    <span className="text-wa-danger" title="Com erro">
                      <b>{a.failed}</b> com erro
                    </span>
                  )}
                </div>
                )}
                <RowMenu
                  items={[
                    { label: "Editar", icon: <Pencil className="h-4 w-4" />, run: () => setEdit({ ...a }) },
                    { label: "Histórico", icon: <History className="h-4 w-4" />, run: () => setRuns(a) },
                    { label: "Duplicar", icon: <Copy className="h-4 w-4" />, run: () => run("automation.duplicate", { id: a.id }, { ok: "Cópia criada (desligada)" }) },
                    { label: "Excluir", icon: <Trash2 className="h-4 w-4" />, run: () => setDel(a), danger: true },
                  ]}
                />
              </li>
            ))}
          </ul>
        )}
        <h2 className="mb-3 text-[13px] font-semibold tracking-wide text-wa-muted uppercase">Receitas prontas</h2>
        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {recipes(boot).map((r) => (
            <li key={r.title}>
              <button type="button" onClick={() => setEdit(r.make())} className="flex h-full w-full flex-col items-start justify-start rounded-2xl bg-wa-panel p-4 text-left ring-1 ring-wa-line transition hover:ring-wa-accent">
                <p className="flex items-center gap-2 text-[14px] font-semibold">
                  <Zap className="h-4 w-4 text-wa-accent" /> {r.title}
                </p>
                <p className="mt-1 text-[12.5px] text-wa-muted">{r.text}</p>
              </button>
            </li>
          ))}
        </ul>
      </PageBody>
      <Editor value={edit} onClose={() => setEdit(null)} boot={boot} />
      <Runs row={runs} onClose={() => setRuns(null)} />
      <Confirm open={!!del} onClose={() => setDel(null)} title={`Excluir ${del?.name ?? ""}?`} confirmLabel="Excluir" busy={busy === "automation.delete"} onConfirm={async () => del && (await run("automation.delete", { id: del.id }, { ok: "Automação excluída" })) && setDel(null)}>
        Quem estiver no meio dela para na hora. O histórico some junto.
      </Confirm>
    </>
  );
}

function RowMenu({ items }: { items: { label: string; icon: ReactNode; run: () => void; danger?: boolean }[] }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLButtonElement>(null);
  return (
    <>
      <button ref={ref} type="button" className={btn("ghost", "xs")} aria-label="Mais ações" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        <MoreHorizontal className="h-4 w-4" />
      </button>
      <Popover open={open} onClose={() => setOpen(false)} anchor={ref} align="end" width={180}>
        {items.map((i) => (
          <MenuItem
            key={i.label}
            icon={i.icon}
            danger={i.danger}
            onClick={() => {
              setOpen(false);
              i.run();
            }}
          >
            {i.label}
          </MenuItem>
        ))}
      </Popover>
    </>
  );
}

// ───────────── Histórico ─────────────

type RunRow = { id: string; status: string; stepIndex: number; nextRunAt: string | null; startedAt: string; finishedAt: string | null; lastError: string | null; log: { at: string; msg: string; ok?: boolean }[]; conversationId: string | null; contactName: string | null; profileName: string | null; waId: string };
const RUN_STATUS: Record<string, { label: string; tone: "ok" | "warn" | "danger" | "neutral" | "info" }> = {
  RUNNING: { label: "Rodando", tone: "ok" },
  WAITING: { label: "Esperando", tone: "info" },
  DONE: { label: "Concluída", tone: "neutral" },
  STOPPED: { label: "Parada", tone: "warn" },
  FAILED: { label: "Erro", tone: "danger" },
};

type CommentRow = { id: string; username: string | null; text: string | null; status: string; detail: string | null; createdAt: string };
const COMMENT_STATUS: Record<string, { label: string; tone: "ok" | "warn" | "danger" | "neutral" | "info" }> = {
  SENT: { label: "Recebeu no Direct", tone: "ok" },
  PENDING: { label: "Na fila", tone: "info" },
  SKIPPED: { label: "Não enviado", tone: "neutral" },
  FAILED: { label: "Erro", tone: "danger" },
};

function Runs({ row, onClose }: { row: AutomationRow | null; onClose: () => void }) {
  const [rows, setRows] = useState<RunRow[] | null>(null);
  const [comments, setComments] = useState<CommentRow[]>([]);
  const [openId, setOpenId] = useState<string | null>(null);
  useEffect(() => {
    setComments([]);
    if (!row) return setRows(null);
    setRows(null);
    api<{ runs: RunRow[]; comments?: CommentRow[] }>("/api/afiliado/whatsapp/admin", { method: "POST", json: { op: "automation.runs", id: row.id } })
      .then((r) => {
        setRows(r.runs);
        setComments(r.comments ?? []);
      })
      .catch(() => setRows([]));
  }, [row]);
  if (row?.trigger.type === "IG_COMMENT")
    return (
      <Dialog open onClose={onClose} title={`Comentários: ${row.name}`} size="lg">
        {!rows ? (
          <div className="grid place-items-center py-10">
            <Spinner className="h-6 w-6" />
          </div>
        ) : !comments.length ? (
          <Empty title="Nenhum comentário ainda">Quando alguém comentar num post que vale para esta automação, aparece aqui.</Empty>
        ) : (
          <ul className="divide-y divide-wa-line">
            {comments.map((c) => {
              const st = COMMENT_STATUS[c.status] ?? { label: c.status, tone: "neutral" as const };
              return (
                <li key={c.id} className="py-2.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium">{c.username ? `@${c.username}` : "Instagram"}</span>
                    <span className={badge(st.tone)}>{st.label}</span>
                    <span className="ml-auto text-[12px] text-wa-muted">{ago(c.createdAt)}</span>
                  </div>
                  {c.text && <p className="mt-0.5 text-[13px] text-wa-muted">&ldquo;{c.text}&rdquo;</p>}
                  {c.detail && <p className={cx("mt-0.5 text-[12.5px]", c.status === "FAILED" ? "text-wa-danger" : "text-wa-faint")}>{c.detail}</p>}
                </li>
              );
            })}
          </ul>
        )}
      </Dialog>
    );
  return (
    <Dialog open={!!row} onClose={onClose} title={`Histórico: ${row?.name ?? ""}`} size="lg">
      {!rows ? (
        <div className="grid place-items-center py-10">
          <Spinner className="h-6 w-6" />
        </div>
      ) : !rows.length ? (
        <Empty title="Ainda não rodou para ninguém" />
      ) : (
        <ul className="divide-y divide-wa-line">
          {rows.map((r) => {
            const st = RUN_STATUS[r.status] ?? { label: r.status, tone: "neutral" as const };
            return (
              <li key={r.id} className="py-2.5">
                <button type="button" className="flex w-full flex-wrap items-center gap-2 text-left" onClick={() => setOpenId(openId === r.id ? null : r.id)}>
                  <span className="font-medium">{r.contactName || r.profileName || `+${r.waId}`}</span>
                  <span className={badge(st.tone)}>{st.label}</span>
                  <span className="ml-auto text-[12px] text-wa-muted">
                    {r.status === "WAITING" && r.nextRunAt ? `continua ${fullDate(r.nextRunAt)}` : `começou ${ago(r.startedAt)}`}
                  </span>
                </button>
                {r.lastError && <p className="mt-1 text-[12.5px] text-wa-danger">{r.lastError}</p>}
                {openId === r.id && (
                  <ol className="mt-2 space-y-1 rounded-lg bg-wa-sunken p-2.5 text-[12.5px]">
                    {r.log.map((l, i) => (
                      <li key={i} className={cx("flex gap-2", l.ok === false && "text-wa-danger")}>
                        <span className="shrink-0 text-wa-faint tabular-nums">{new Date(l.at).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}</span>
                        {l.msg}
                      </li>
                    ))}
                  </ol>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </Dialog>
  );
}

// ───────────── Editor ─────────────

function Editor({ value, onClose, boot }: { value: Draft | null; onClose: () => void; boot: Bootstrap }) {
  const [run, busy] = useAdmin();
  const toast = useToast();
  const [d, setD] = useState<Draft | null>(value);
  // comentário: "posts escolhidos" sem nenhum post não pode virar "qualquer post" ao salvar
  const [postMode, setPostMode] = useState<"any" | "some">("any");
  useEffect(() => {
    setD(value ? structuredClone(value) : null);
    setPostMode(value?.trigger.type === "IG_COMMENT" && value.trigger.mediaIds.length ? "some" : "any");
  }, [value]);
  if (!d) return null;
  const up = <K extends keyof Draft>(k: K, v: Draft[K]) => setD((x) => (x ? { ...x, [k]: v } : x));
  const setStep = (i: number, s: WaStep) => up("steps", d.steps.map((x, j) => (j === i ? s : x)));
  const move = (i: number, dir: -1 | 1) => {
    const s = [...d.steps];
    [s[i], s[i + dir]] = [s[i + dir], s[i]];
    up("steps", s);
  };
  const remove = (i: number) => {
    const gone = d.steps[i].id;
    // condições que apontavam para a etapa removida passam a seguir em frente
    up(
      "steps",
      d.steps.filter((_, j) => j !== i).map((s) => (s.type === "CONDITION" ? { ...s, then: s.then === gone ? "next" : s.then, else: s.else === gone ? "next" : s.else } : s)),
    );
  };
  const add = (type: WaStep["type"], at = d.steps.length) => up("steps", [...d.steps.slice(0, at), newStep(type, boot), ...d.steps.slice(at)]);
  const comment = d.trigger.type === "IG_COMMENT" ? d.trigger : null;
  const problem = !d.name.trim()
    ? "Dê um nome"
    : comment
      ? commentProblem(comment, d, postMode)
      : !d.steps.length
        ? "Adicione pelo menos uma etapa"
        : d.trigger.type === "KEYWORD" && !d.trigger.keywords.filter((k) => k.trim()).length
          ? "Informe a palavra-chave"
          : null;

  async function save(active?: boolean) {
    if (!d) return;
    const r = await run<{ id: string; ready?: { ok: boolean; problem: string | null } | null }>("automation.save", { automation: { ...d, active: active ?? d.active } }, { ok: active ? "Automação salva e ligada" : "Automação salva", key: "save" });
    if (r?.ready && !r.ready.ok && r.ready.problem) toast({ tone: "info", text: `Salva, mas ainda não responde: ${r.ready.problem}` });
    if (r) onClose();
  }

  return (
    <Dialog
      open
      onClose={onClose}
      title={d.id ? "Editar automação" : "Nova automação"}
      size="xl"
      footer={
        <>
          {problem && <span className="mr-auto text-[12px] text-wa-muted">{problem}</span>}
          <button type="button" className={btn("ghost")} onClick={onClose}>
            Cancelar
          </button>
          <button type="button" className={btn("secondary")} disabled={!!problem || busy === "save"} onClick={() => save()}>
            Salvar
          </button>
          {!d.active && (
            <button type="button" className={btn("primary")} disabled={!!problem || busy === "save"} onClick={() => save(true)}>
              {busy === "save" && <Spinner />} Salvar e ligar
            </button>
          )}
        </>
      }
    >
      <div className="space-y-5">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Nome">
            <input className={input} value={d.name} onChange={(e) => up("name", e.target.value)} maxLength={80} placeholder="Acompanhar orçamento" />
          </Field>
          {!comment && boot.accounts.length > 1 && (
            <Field label="Vale para">
              <select className={select} value={d.accountId ?? ""} onChange={(e) => up("accountId", e.target.value || null)}>
                <option value="">Todos os números</option>
                {boot.accounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.label || a.displayPhone}
                  </option>
                ))}
              </select>
            </Field>
          )}
        </div>

        {/* Gatilho */}
        <div className="rounded-2xl bg-wa-accent-soft/40 p-4 ring-1 ring-wa-accent/30">
          <p className="mb-2 flex items-center gap-2 text-[13px] font-semibold text-wa-accent">
            <Zap className="h-4 w-4" /> Começa quando
          </p>
          <div className="grid gap-3 sm:grid-cols-2">
            <select
              className={select}
              value={d.trigger.type}
              onChange={(e) => {
                const t = e.target.value as WaTrigger["type"];
                const trigger: WaTrigger =
                  t === "KEYWORD" ? { type: t, keywords: [], match: "contains" } : t === "TAG_ADDED" ? { type: t, tagId: boot.tags[0]?.id ?? "" } : t === "STAGE_CHANGED" ? { type: t, stageId: boot.stages[0]?.id ?? "" } : t === "IG_COMMENT" ? newCommentTrigger() : ({ type: t } as WaTrigger);
                const ig = igAccounts(boot);
                setPostMode("any");
                setD((x) =>
                  x
                    ? t === "IG_COMMENT"
                      ? // a conta é a do Instagram, e depois da resposta privada não dá para mandar outra mensagem
                        { ...x, trigger, accountId: ig.some((a) => a.id === x.accountId) ? x.accountId : (ig[0]?.id ?? null), steps: x.steps.filter((s) => !MESSAGE_STEPS.includes(s.type)), oncePerContact: false, onlyBusinessHours: false }
                      : { ...x, trigger, accountId: x.trigger.type === "IG_COMMENT" ? null : x.accountId }
                    : x,
                );
              }}
              aria-label="Gatilho"
            >
              {TRIGGERS.map((t) => (
                <option key={t.type} value={t.type}>
                  {t.label}
                </option>
              ))}
            </select>
            {comment ? <CommentAccount accountId={d.accountId} boot={boot} onChange={(id) => up("accountId", id)} /> : <TriggerConfig trigger={d.trigger} boot={boot} onChange={(t) => up("trigger", t)} />}
          </div>
          <p className="mt-2 text-[12px] text-wa-muted">{TRIGGERS.find((t) => t.type === d.trigger.type)?.hint}</p>
          {comment && <CommentConfig trigger={comment} accountId={d.accountId} mode={postMode} onMode={setPostMode} onChange={(t) => up("trigger", t)} />}
        </div>

        {comment && (
          <p className="text-[13px] font-semibold text-wa-muted">
            Depois do Direct (opcional) <span className="font-normal">etiqueta, etapa do funil, atendente</span>
          </p>
        )}

        {/* Etapas */}
        <ol className="space-y-2">
          {d.steps.map((s, i) => (
            <li key={s.id} className="relative">
              {i > 0 && <span className="absolute -top-2 left-6 h-2 w-px bg-wa-line-strong" aria-hidden />}
              <StepCard
                step={s}
                index={i}
                steps={d.steps}
                boot={boot}
                accountId={d.accountId}
                onChange={(x) => setStep(i, x)}
                onUp={i > 0 ? () => move(i, -1) : undefined}
                onDown={i < d.steps.length - 1 ? () => move(i, 1) : undefined}
                onRemove={() => remove(i)}
              />
            </li>
          ))}
        </ol>
        <AddStep onPick={(t) => add(t)} exclude={comment ? MESSAGE_STEPS : undefined} />

        {/* Opções */}
        {comment ? (
          <div className="grid gap-3 rounded-2xl p-4 ring-1 ring-wa-line sm:grid-cols-2">
            <Switch inline checked={d.oncePerContact} label="Uma mensagem por pessoa, mesmo comentando em outros posts" onChange={(v) => up("oncePerContact", v)} />
            <Switch inline checked={d.stopOnReply} label="Parar as etapas se a pessoa responder" onChange={(v) => up("stopOnReply", v)} />
          </div>
        ) : (
          <div className="grid gap-3 rounded-2xl p-4 ring-1 ring-wa-line sm:grid-cols-2">
            <Switch inline checked={d.stopOnReply} label="Parar se o cliente responder" onChange={(v) => up("stopOnReply", v)} />
            <Switch inline checked={d.oncePerContact} label="Rodar só uma vez por contato" onChange={(v) => up("oncePerContact", v)} />
            <Switch inline checked={d.onlyBusinessHours} label="Mandar mensagens só no horário de atendimento" onChange={(v) => up("onlyBusinessHours", v)} />
            <Switch inline checked={d.kind === "SEQUENCE"} label="É uma sequência (cadência com esperas)" onChange={(v) => up("kind", v ? "SEQUENCE" : "FLOW")} />
          </div>
        )}
        <p className="text-[12px] text-wa-muted">
          {comment
            ? "A mesma pessoa comentando de novo no mesmo post não recebe outra mensagem. Comentários com mais de 7 dias não recebem resposta (regra do Instagram). Quando a pessoa responder no Direct, a conversa abre na caixa de entrada e a IA ou a equipe continua."
            : "Mensagem de texto e arquivo só saem com a janela de 24 horas aberta (o cliente falou nas últimas 24 h). Fora dela, use Enviar modelo. Contatos descadastrados não recebem modelos de marketing."}
        </p>
      </div>
    </Dialog>
  );
}

function TriggerConfig({ trigger: t, boot, onChange }: { trigger: WaTrigger; boot: Bootstrap; onChange: (t: WaTrigger) => void }) {
  if (t.type === "KEYWORD")
    return (
      <div className="grid grid-cols-[minmax(0,1fr)_9rem] gap-2">
        <input className={input} value={t.keywords.join(", ")} onChange={(e) => onChange({ ...t, keywords: e.target.value.split(",").map((x) => x.trimStart()) })} placeholder="promo, promoção" aria-label="Palavras-chave separadas por vírgula" />
        <select className={select} value={t.match} onChange={(e) => onChange({ ...t, match: e.target.value as "exact" | "contains" })} aria-label="Como comparar">
          <option value="contains">contém</option>
          <option value="exact">é exatamente</option>
        </select>
      </div>
    );
  if (t.type === "TAG_ADDED")
    return (
      <select className={select} value={t.tagId} onChange={(e) => onChange({ ...t, tagId: e.target.value })} aria-label="Etiqueta">
        {!boot.tags.length && <option value="">Crie etiquetas em Configurações</option>}
        {boot.tags.map((x) => (
          <option key={x.id} value={x.id}>
            {x.name}
          </option>
        ))}
      </select>
    );
  if (t.type === "STAGE_CHANGED")
    return (
      <select className={select} value={t.stageId} onChange={(e) => onChange({ ...t, stageId: e.target.value })} aria-label="Etapa">
        {boot.stages.map((x) => (
          <option key={x.id} value={x.id}>
            {x.name}
          </option>
        ))}
      </select>
    );
  if (t.type === "CONVERSATION_OPENED")
    return (
      <div className="flex items-center">
        <Switch inline checked={!!t.onlyNewContacts} label="Só para contatos novos" onChange={(v) => onChange({ ...t, onlyNewContacts: v })} />
      </div>
    );
  return null;
}

// ───────────── Comentou no Instagram ─────────────

type Post = { id: string; caption: string | null; type: string; thumb: string | null; permalink: string | null; at: string | null };
type Ready = { ok: boolean; problem: string | null; username: string | null };

function commentProblem(t: WaCommentTrigger, d: Draft, postMode: "any" | "some"): string | null {
  if (!d.accountId) return "Escolha a conta do Instagram";
  if (postMode === "some" && !t.mediaIds.length) return "Escolha pelo menos um post (ou Qualquer post)";
  if (t.match !== "any" && !t.keywords.some((k) => k.trim())) return "Informe a palavra do comentário";
  if (!t.dm.trim()) return "Escreva a mensagem do Direct";
  if (bytes(t.dm) > IG_DM_LIMIT) return "A mensagem do Direct passou do limite";
  if (d.steps.some((s) => MESSAGE_STEPS.includes(s.type))) return "Tire as etapas de envio";
  return null;
}

function CommentAccount({ accountId, boot, onChange }: { accountId: string | null; boot: Bootstrap; onChange: (id: string) => void }) {
  const ig = igAccounts(boot);
  if (!ig.length) return <p className="self-center text-[13px] text-wa-warn">Ligue o Direct do Instagram em Captação primeiro.</p>;
  return (
    <select className={select} value={accountId ?? ""} onChange={(e) => onChange(e.target.value)} aria-label="Conta do Instagram">
      {ig.map((a) => (
        <option key={a.id} value={a.id}>
          {a.displayPhone || a.label || a.verifiedName}
        </option>
      ))}
    </select>
  );
}

function CommentConfig({ trigger: t, accountId, mode, onMode: setMode, onChange }: { trigger: WaCommentTrigger; accountId: string | null; mode: "any" | "some"; onMode: (m: "any" | "some") => void; onChange: (t: WaCommentTrigger) => void }) {
  const [posts, setPosts] = useState<{ media: Post[]; error: string | null; ready: Ready | null } | null>(null);
  const [tick, setTick] = useState(0);
  const [broken, setBroken] = useState<Set<string>>(() => new Set());
  useEffect(() => {
    if (!accountId) return;
    let live = true;
    setPosts(null);
    api<{ media: Post[]; error: string | null; ready: Ready }>("/api/afiliado/whatsapp/admin", { method: "POST", json: { op: "instagram.posts", accountId } })
      .then((r) => live && setPosts(r))
      .catch((e) => live && setPosts({ media: [], error: e instanceof Error ? e.message : "Não foi possível carregar os posts", ready: null }));
    return () => {
      live = false;
    };
  }, [accountId, tick]);

  const picked = new Set(t.mediaIds);
  // posts escolhidos antes que não aparecem mais entre os últimos continuam visíveis
  const known = posts?.media ?? [];
  const older: Post[] = (t.media ?? []).filter((m) => !known.some((k) => k.id === m.id)).map((m) => ({ ...m, type: "IMAGE", at: null }));
  const toggle = (p: Post) => {
    const on = !picked.has(p.id);
    const ids = on ? [...t.mediaIds, p.id] : t.mediaIds.filter((x) => x !== p.id);
    const cache = [...(t.media ?? []).filter((m) => m.id !== p.id), ...(on ? [{ id: p.id, caption: p.caption, thumb: p.thumb, permalink: p.permalink }] : [])];
    onChange({ ...t, mediaIds: ids, media: cache });
  };
  const used = bytes(t.dm);
  const replies = t.publicReplies.length ? t.publicReplies : [];

  return (
    <div className="mt-4 space-y-4 border-t border-wa-accent/20 pt-4">
      {posts?.ready && !posts.ready.ok && posts.ready.problem && (
        <p className="flex gap-2 rounded-xl bg-wa-warn/10 px-3 py-2.5 text-[13px] ring-1 ring-wa-warn/30">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-wa-warn" />
          <span>{posts.ready.problem}</span>
        </p>
      )}

      {/* Em qual post */}
      <div>
        <p className="mb-2 text-[13px] font-semibold">Em qual post</p>
        <div role="radiogroup" aria-label="Em qual post" className="inline-flex rounded-xl bg-wa-panel p-1 ring-1 ring-wa-line">
          {(
            [
              ["any", "Qualquer post ou reel"],
              ["some", "Posts escolhidos"],
            ] as const
          ).map(([k, l]) => (
            <button
              key={k}
              type="button"
              role="radio"
              aria-checked={mode === k}
              onClick={() => {
                setMode(k);
                if (k === "any") onChange({ ...t, mediaIds: [], media: [] });
              }}
              className={cx("rounded-lg px-3 py-1.5 text-[13px] font-medium transition", mode === k ? "bg-wa-accent text-white" : "text-wa-muted hover:text-wa-text")}
            >
              {l}
            </button>
          ))}
        </div>
        {mode === "some" && (
          <div className="mt-3">
            {!accountId ? null : !posts ? (
              <div className="grid h-24 place-items-center">
                <Spinner className="h-5 w-5" />
              </div>
            ) : posts.error && !known.length ? (
              <p className="flex items-center gap-2 text-[13px] text-wa-danger">
                Não foi possível carregar os posts: {posts.error}
                <button type="button" className={btn("ghost", "xs")} onClick={() => setTick((x) => x + 1)}>
                  <RefreshCw className="h-3.5 w-3.5" /> Tentar de novo
                </button>
              </p>
            ) : !known.length && !older.length ? (
              <p className="text-[13px] text-wa-muted">Nenhum post nesta conta ainda.</p>
            ) : (
              <>
                <ul className="grid grid-cols-3 gap-2 sm:grid-cols-6">
                  {[...older, ...known].map((p) => {
                    const on = picked.has(p.id);
                    return (
                      <li key={p.id}>
                        <button
                          type="button"
                          aria-pressed={on}
                          title={p.caption ?? "Post sem legenda"}
                          onClick={() => toggle(p)}
                          className={cx("relative block aspect-square w-full overflow-hidden rounded-xl bg-wa-sunken ring-2 transition", on ? "ring-wa-accent" : "ring-transparent hover:ring-wa-line-strong")}
                        >
                          {p.thumb && !broken.has(p.id) ? (
                            // miniaturas vêm do CDN do Instagram e expiram: sem imagem, mostra a legenda
                            <img src={p.thumb} alt={p.caption?.slice(0, 80) || "Post do Instagram"} loading="lazy" referrerPolicy="no-referrer" onError={() => setBroken((x) => new Set(x).add(p.id))} className={cx("h-full w-full object-cover", !on && picked.size > 0 && "opacity-60")} />
                          ) : (
                            <span className="grid h-full place-items-center p-2 text-center text-[11px] text-wa-muted">{p.caption?.slice(0, 60) || "Post"}</span>
                          )}
                          {(p.type === "REEL" || p.type === "VIDEO") && <span className="absolute bottom-1 left-1 rounded bg-black/60 px-1 text-[10px] font-medium text-white">Reel</span>}
                          {on && (
                            <span className="absolute top-1 right-1 grid h-5 w-5 place-items-center rounded-full bg-wa-accent text-white">
                              <Check className="h-3.5 w-3.5" />
                            </span>
                          )}
                        </button>
                      </li>
                    );
                  })}
                </ul>
                <p className="mt-2 text-[12px] text-wa-muted">{picked.size ? `${picked.size} escolhido${picked.size === 1 ? "" : "s"}. ` : "Toque nos posts que valem. "}Mostrando os últimos 30.</p>
              </>
            )}
          </div>
        )}
      </div>

      {/* Qual comentário */}
      <div>
        <p className="mb-2 text-[13px] font-semibold">Qual comentário</p>
        <div className="grid gap-2 sm:grid-cols-[12rem_minmax(0,1fr)]">
          <select className={select} value={t.match} onChange={(e) => onChange({ ...t, match: e.target.value as WaCommentTrigger["match"] })} aria-label="Qual comentário">
            <option value="contains">Tem a palavra</option>
            <option value="exact">É exatamente</option>
            <option value="any">Qualquer comentário</option>
          </select>
          {t.match !== "any" && <input className={input} value={t.keywords.join(", ")} onChange={(e) => onChange({ ...t, keywords: e.target.value.split(",").map((x) => x.trimStart()) })} placeholder="eu quero, quero, roteiro" aria-label="Palavras separadas por vírgula" />}
        </div>
        <p className="mt-1 text-[12px] text-wa-muted">{t.match === "any" ? "Todo comentário recebe a mensagem." : "Separe por vírgula. Maiúsculas e acentos não importam."}</p>
      </div>

      {/* Direct */}
      <div>
        <div className="mb-2 flex items-baseline justify-between gap-2">
          <p className="text-[13px] font-semibold">Mensagem no Direct</p>
          <span className={cx("text-[12px] tabular-nums", used > IG_DM_LIMIT ? "font-semibold text-wa-danger" : "text-wa-faint")}>
            {used}/{IG_DM_LIMIT}
          </span>
        </div>
        <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_15rem]">
          <textarea className={cx(textarea, "min-h-32")} value={t.dm} onChange={(e) => onChange({ ...t, dm: e.target.value })} placeholder="Oi, {{primeiro_nome}}! Aqui está o roteiro que você pediu: ..." aria-label="Mensagem no Direct" />
          <div className="rounded-2xl bg-wa-sunken p-3" aria-label="Prévia">
            <p className="mb-2 flex items-center gap-1.5 text-[11px] font-semibold tracking-wide text-wa-faint uppercase">
              <MessageSquare className="h-3.5 w-3.5" /> Prévia
            </p>
            <p className="ml-auto w-fit max-w-full rounded-2xl rounded-br-md bg-wa-accent px-3 py-2 text-[13px] break-words whitespace-pre-wrap text-white">{preview(t.dm) || "Sua mensagem aparece aqui"}</p>
          </div>
        </div>
        <p className="mt-1 text-[12px] text-wa-muted">
          Use {"{{primeiro_nome}}"} e {"{{agencia}}"}. No Instagram, o nome é o @ da pessoa até ela dizer o nome. Links aparecem clicáveis.
        </p>
      </div>

      {/* Resposta pública */}
      <div>
        <p className="mb-1 text-[13px] font-semibold">Resposta no comentário (opcional)</p>
        <p className="mb-2 text-[12px] text-wa-muted">Uma é sorteada para cada pessoa, para não parecer robô. Ajuda o post a crescer e mostra para os outros que vale comentar.</p>
        <ul className="space-y-2">
          {replies.map((r, i) => (
            <li key={i} className="flex gap-2">
              <input className={input} value={r} maxLength={300} onChange={(e) => onChange({ ...t, publicReplies: replies.map((x, j) => (j === i ? e.target.value : x)) })} placeholder="Te mandei no Direct! 📩" aria-label={`Resposta ${i + 1}`} />
              <button type="button" className={btn("ghost", "xs", "text-wa-danger")} aria-label={`Tirar resposta ${i + 1}`} onClick={() => onChange({ ...t, publicReplies: replies.filter((_, j) => j !== i) })}>
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </li>
          ))}
        </ul>
        {replies.length < 5 && (
          <button type="button" className={cx(btn("ghost", "xs"), "mt-2")} onClick={() => onChange({ ...t, publicReplies: [...replies, ""] })}>
            <Plus className="h-3.5 w-3.5" /> {replies.length ? "Outra variação" : "Responder no comentário"}
          </button>
        )}
      </div>

      {t.mediaIds.length > 0 && t.media?.some((m) => m.permalink) && (
        <p className="flex flex-wrap gap-x-3 gap-y-1 text-[12px]">
          {t.media
            .filter((m) => m.permalink)
            .slice(0, 6)
            .map((m) => (
              <a key={m.id} href={m.permalink!} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-wa-accent hover:underline">
                <ExternalLink className="h-3 w-3 shrink-0" /> {shortCaption(m.caption)}
              </a>
            ))}
        </p>
      )}
    </div>
  );
}

function shortCaption(caption: string | null): string {
  const first = (caption ?? "").split("\n")[0].trim();
  if (!first) return "Ver o post";
  return first.length > 40 ? `${first.slice(0, 38).trimEnd()}...` : first;
}

/** Prévia do Direct com um nome de exemplo. */
function preview(text: string): string {
  return text.replace(/\{\{\s*(primeiro_nome|first_name)\s*\}\}/gi, "Ana").replace(/\{\{\s*(nome|name)\s*\}\}/gi, "Ana Souza").replace(/\{\{\s*(agencia|agency)\s*\}\}/gi, "sua agência");
}

function AddStep({ onPick, compact, exclude }: { onPick: (t: WaStep["type"]) => void; compact?: boolean; exclude?: WaStep["type"][] }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLButtonElement>(null);
  const types = useMemo(() => STEP_TYPES.filter((s) => !exclude?.includes(s.type)), [exclude]);
  const groups = useMemo(() => [...new Set(types.map((s) => s.group))], [types]);
  return (
    <>
      <button ref={ref} type="button" className={btn(compact ? "ghost" : "soft", compact ? "xs" : "sm")} onClick={() => setOpen((v) => !v)} aria-expanded={open}>
        <Plus className="h-4 w-4" /> Adicionar etapa
      </button>
      <Popover open={open} onClose={() => setOpen(false)} anchor={ref} width={280}>
        {groups.map((g) => (
          <div key={g}>
            <p className="px-3 pt-2 pb-1 text-[11px] font-semibold tracking-wide text-wa-faint uppercase">{g}</p>
            {types.filter((s) => s.group === g).map((s) => (
              <MenuItem
                key={s.type}
                icon={s.icon}
                onClick={() => {
                  setOpen(false);
                  onPick(s.type);
                }}
              >
                {s.label}
              </MenuItem>
            ))}
          </div>
        ))}
      </Popover>
    </>
  );
}

function StepCard({ step: s, index, steps, boot, accountId, onChange, onUp, onDown, onRemove }: { step: WaStep; index: number; steps: WaStep[]; boot: Bootstrap; accountId: string | null; onChange: (s: WaStep) => void; onUp?: () => void; onDown?: () => void; onRemove: () => void }) {
  const meta = STEP_TYPES.find((x) => x.type === s.type);
  return (
    <div className="rounded-2xl bg-wa-panel ring-1 ring-wa-line">
      <div className="flex items-center gap-2 border-b border-wa-line px-3 py-2">
        <span className="grid h-6 w-6 place-items-center rounded-full bg-wa-sunken text-[11px] font-semibold text-wa-muted tabular-nums">{index + 1}</span>
        <span className="text-wa-muted">{meta?.icon}</span>
        <span className="flex-1 text-[13.5px] font-semibold">{meta?.label ?? s.type}</span>
        <button type="button" className={btn("ghost", "xs")} disabled={!onUp} onClick={onUp} aria-label="Subir etapa">
          <ArrowUp className="h-3.5 w-3.5" />
        </button>
        <button type="button" className={btn("ghost", "xs")} disabled={!onDown} onClick={onDown} aria-label="Descer etapa">
          <ArrowDown className="h-3.5 w-3.5" />
        </button>
        <button type="button" className={btn("ghost", "xs", "text-wa-danger")} onClick={onRemove} aria-label="Remover etapa">
          <Trash2 className="h-3.5 w-3.5" />
        </button>
      </div>
      {!["STOP", "CLOSE", "WAIT_HOURS"].includes(s.type) || s.type === "CLOSE" ? (
        <div className="p-3">
          <StepBody step={s} steps={steps} boot={boot} accountId={accountId} onChange={onChange} />
        </div>
      ) : (
        <p className="px-3 py-2.5 text-[12.5px] text-wa-muted">{s.type === "WAIT_HOURS" ? "Se estiver fora do horário de atendimento, espera até abrir." : "A automação termina aqui para este contato."}</p>
      )}
    </div>
  );
}

const VAR_HINT = "Variáveis: {{primeiro_nome}}, {{nome}}, {{agencia}}, {{atendente}} e os campos do contato";

function StepBody({ step: s, steps, boot, accountId, onChange }: { step: WaStep; steps: WaStep[]; boot: Bootstrap; accountId: string | null; onChange: (s: WaStep) => void }) {
  switch (s.type) {
    case "SEND_TEXT":
      return (
        <Field label="Mensagem" hint={VAR_HINT}>
          <textarea className={textarea} rows={3} value={s.text} onChange={(e) => onChange({ ...s, text: e.target.value })} maxLength={4096} />
        </Field>
      );
    case "ADD_NOTE":
      return (
        <Field label="Nota (só a equipe vê)">
          <textarea className={textarea} rows={2} value={s.text} onChange={(e) => onChange({ ...s, text: e.target.value })} maxLength={4096} />
        </Field>
      );
    case "SEND_TEMPLATE":
      return <TemplateStep step={s} boot={boot} accountId={accountId} onChange={onChange} />;
    case "SEND_MEDIA":
      return <MediaStep step={s} onChange={onChange} />;
    case "WAIT":
      return (
        <div className="flex items-center gap-2">
          <input type="number" min={1} max={365} className={cx(input, "w-24")} value={s.amount} onChange={(e) => onChange({ ...s, amount: Number(e.target.value) })} aria-label="Quanto tempo" />
          <select className={cx(select, "w-36")} value={s.unit} onChange={(e) => onChange({ ...s, unit: e.target.value as "minutes" | "hours" | "days" })} aria-label="Unidade">
            <option value="minutes">minutos</option>
            <option value="hours">horas</option>
            <option value="days">dias</option>
          </select>
        </div>
      );
    case "ADD_TAG":
    case "REMOVE_TAG":
      return (
        <select className={select} value={s.tagId} onChange={(e) => onChange({ ...s, tagId: e.target.value })} aria-label="Etiqueta">
          {!boot.tags.length && <option value="">Crie etiquetas em Configurações</option>}
          {boot.tags.map((x) => (
            <option key={x.id} value={x.id}>
              {x.name}
            </option>
          ))}
        </select>
      );
    case "SET_STAGE":
      return (
        <select className={select} value={s.stageId} onChange={(e) => onChange({ ...s, stageId: e.target.value })} aria-label="Etapa do funil">
          {boot.stages.map((x) => (
            <option key={x.id} value={x.id}>
              {x.name}
            </option>
          ))}
        </select>
      );
    case "SET_FIELD":
      return (
        <div className="grid gap-2 sm:grid-cols-2">
          <select className={select} value={s.key} onChange={(e) => onChange({ ...s, key: e.target.value })} aria-label="Campo">
            {!boot.fields.length && <option value="">Crie campos em Configurações</option>}
            {boot.fields.map((f) => (
              <option key={f.key} value={f.key}>
                {f.label}
              </option>
            ))}
          </select>
          <input className={input} value={s.value} onChange={(e) => onChange({ ...s, value: e.target.value })} placeholder="Valor" aria-label="Valor" />
        </div>
      );
    case "ASSIGN":
      return (
        <div className="grid gap-2 sm:grid-cols-2">
          <select className={select} value={s.mode} onChange={(e) => onChange({ ...s, mode: e.target.value as typeof s.mode })} aria-label="Como atribuir">
            <option value="round_robin">Um de cada vez (rodízio)</option>
            <option value="least_open">Quem tem menos conversas</option>
            <option value="user">Uma pessoa específica</option>
            <option value="unassign">Tirar o responsável</option>
          </select>
          {s.mode === "user" ? (
            <select className={select} value={s.userId ?? ""} onChange={(e) => onChange({ ...s, userId: e.target.value })} aria-label="Atendente">
              <option value="">Escolha</option>
              {boot.users.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.name}
                </option>
              ))}
            </select>
          ) : s.mode !== "unassign" ? (
            <select className={select} value={s.teamId ?? ""} onChange={(e) => onChange({ ...s, teamId: e.target.value || undefined })} aria-label="Equipe">
              <option value="">Toda a agência</option>
              {boot.teams.map((t) => (
                <option key={t.id} value={t.id}>
                  Equipe {t.name}
                </option>
              ))}
            </select>
          ) : null}
        </div>
      );
    case "CLOSE":
      return <input className={input} value={s.note ?? ""} onChange={(e) => onChange({ ...s, note: e.target.value })} placeholder="Observação ao encerrar (opcional)" aria-label="Observação" />;
    case "CONDITION":
      return <ConditionStep step={s} steps={steps} boot={boot} onChange={onChange} />;
    default:
      return null;
  }
}

function TemplateStep({ step: s, boot, accountId, onChange }: { step: Extract<WaStep, { type: "SEND_TEMPLATE" }>; boot: Bootstrap; accountId: string | null; onChange: (s: WaStep) => void }) {
  const templates = boot.templates.filter((t) => !accountId || t.accountId === accountId);
  const value: TemplateValue = { templateId: s.templateId || null, params: s.params, headerFileId: s.params.headerMedia?.fileId ?? null, headerPreview: null };
  const tpl = templates.find((t) => t.id === s.templateId);
  const problem = templateProblem(tpl, value, null);
  return (
    <div>
      <TemplateForm
        compact
        templates={templates}
        fields={boot.fields.map((f) => ({ key: f.key, label: f.label }))}
        contact={null}
        value={value}
        onChange={(v) => onChange({ ...s, templateId: v.templateId ?? "", params: { ...v.params, ...(v.headerFileId ? { headerMedia: { fileId: v.headerFileId } } : {}) } as WaTemplateParams })}
      />
      {problem && s.templateId && <p className="mt-2 text-[12px] text-wa-warn">{problem}</p>}
    </div>
  );
}

function MediaStep({ step: s, onChange }: { step: Extract<WaStep, { type: "SEND_MEDIA" }>; onChange: (s: WaStep) => void }) {
  const [up, setUp] = useState<number | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const ref = useRef<HTMLInputElement>(null);
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className={btn("secondary", "sm")} onClick={() => ref.current?.click()} disabled={up !== null}>
          {up !== null ? <Spinner /> : <FileUp className="h-4 w-4" />} {s.fileId ? "Trocar arquivo" : "Escolher arquivo"}
        </button>
        {s.fileId && <span className="truncate text-[13px] text-wa-muted">{s.filename ?? "Arquivo enviado"}</span>}
        {up !== null && <span className="text-[12px] text-wa-muted tabular-nums">{Math.round(up * 100)}%</span>}
        <input
          ref={ref}
          type="file"
          hidden
          onChange={async (e) => {
            const f = e.target.files?.[0];
            e.target.value = "";
            if (!f) return;
            setErr(null);
            setUp(0);
            try {
              const r = await uploadFile(f, f.name, { onProgress: setUp });
              const kind = r.kind === "sticker" ? "image" : r.kind;
              onChange({ ...s, fileId: r.fileId, mediaType: kind, filename: r.filename });
            } catch (x) {
              setErr(x instanceof Error ? x.message : "Não foi possível enviar o arquivo");
            } finally {
              setUp(null);
            }
          }}
        />
      </div>
      {err && <p className="text-[12px] text-wa-danger">{err}</p>}
      {s.mediaType !== "audio" && <input className={input} value={s.caption ?? ""} onChange={(e) => onChange({ ...s, caption: e.target.value })} placeholder="Legenda (opcional)" aria-label="Legenda" />}
    </div>
  );
}

const COND_FIELDS: { field: WaCondition["field"]; label: string }[] = [
  { field: "replied", label: "Cliente respondeu desde o início" },
  { field: "window", label: "Janela de 24 h" },
  { field: "hours", label: "Horário de atendimento" },
  { field: "assigned", label: "Tem atendente" },
  { field: "tag", label: "Etiqueta" },
  { field: "stage", label: "Etapa do funil" },
  { field: "custom", label: "Campo do contato" },
];

function defaultCondition(field: WaCondition["field"], boot: Bootstrap): WaCondition {
  switch (field) {
    case "tag":
      return { field, op: "has", tagId: boot.tags[0]?.id ?? "" };
    case "stage":
      return { field, op: "is", stageId: boot.stages[0]?.id ?? "" };
    case "custom":
      return { field, key: boot.fields[0]?.key ?? "", op: "not_empty" };
    case "window":
    case "hours":
      return { field, op: "open" };
    default:
      return { field, op: "yes" } as WaCondition;
  }
}

function ConditionStep({ step: s, steps, boot, onChange }: { step: Extract<WaStep, { type: "CONDITION" }>; steps: WaStep[]; boot: Bootstrap; onChange: (s: WaStep) => void }) {
  const setC = (i: number, c: WaCondition) => onChange({ ...s, all: s.all.map((x, j) => (j === i ? c : x)) });
  const targets = steps
    .map((x, i) => ({ id: x.id, label: `Ir para a etapa ${i + 1}: ${STEP_TYPES.find((t) => t.type === x.type)?.label ?? x.type}` }))
    .filter((x) => x.id !== s.id);
  const branch = (v: string, set: (v: string) => void, l: string) => (
    <Field label={l}>
      <select className={select} value={v} onChange={(e) => set(e.target.value)}>
        <option value="next">Seguir para a próxima etapa</option>
        <option value="stop">Parar a automação</option>
        {targets.map((t) => (
          <option key={t.id} value={t.id}>
            {t.label}
          </option>
        ))}
      </select>
    </Field>
  );
  return (
    <div className="space-y-3">
      <p className="text-[12.5px] text-wa-muted">Se todas estas regras valerem:</p>
      {s.all.map((c, i) => (
        <div key={i} className="flex flex-wrap items-center gap-2">
          <select className={cx(select, "w-56")} value={c.field} onChange={(e) => setC(i, defaultCondition(e.target.value as WaCondition["field"], boot))} aria-label="Regra">
            {COND_FIELDS.map((f) => (
              <option key={f.field} value={f.field}>
                {f.label}
              </option>
            ))}
          </select>
          <CondOp c={c} boot={boot} onChange={(x) => setC(i, x)} />
          {s.all.length > 1 && (
            <button type="button" className="rounded p-1 text-wa-faint hover:text-wa-danger" onClick={() => onChange({ ...s, all: s.all.filter((_, j) => j !== i) })} aria-label="Remover regra">
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
      ))}
      <button type="button" className={btn("ghost", "xs")} onClick={() => onChange({ ...s, all: [...s.all, defaultCondition("tag", boot)] })} disabled={s.all.length >= 10}>
        <Plus className="h-3.5 w-3.5" /> E também
      </button>
      <div className="grid gap-3 sm:grid-cols-2">
        {branch(s.then, (v) => onChange({ ...s, then: v }), "Então")}
        {branch(s.else, (v) => onChange({ ...s, else: v }), "Senão")}
      </div>
    </div>
  );
}

function CondOp({ c, boot, onChange }: { c: WaCondition; boot: Bootstrap; onChange: (c: WaCondition) => void }) {
  const sel = (value: string, opts: [string, string][], set: (v: string) => void, l: string) => (
    <select className={cx(select, "w-44")} value={value} onChange={(e) => set(e.target.value)} aria-label={l}>
      {opts.map(([v, t]) => (
        <option key={v} value={v}>
          {t}
        </option>
      ))}
    </select>
  );
  switch (c.field) {
    case "replied":
    case "assigned":
      return sel(c.op, [["yes", "sim"], ["no", "não"]], (v) => onChange({ ...c, op: v as "yes" | "no" }), "Valor");
    case "window":
    case "hours":
      return sel(c.op, [["open", "aberta(o)"], ["closed", "fechada(o)"]], (v) => onChange({ ...c, op: v as "open" | "closed" }), "Valor");
    case "tag":
      return (
        <>
          {sel(c.op, [["has", "tem"], ["not_has", "não tem"]], (v) => onChange({ ...c, op: v as "has" | "not_has" }), "Operador")}
          {sel(c.tagId, boot.tags.map((t) => [t.id, t.name]), (v) => onChange({ ...c, tagId: v }), "Etiqueta")}
        </>
      );
    case "stage":
      return (
        <>
          {sel(c.op, [["is", "é"], ["is_not", "não é"]], (v) => onChange({ ...c, op: v as "is" | "is_not" }), "Operador")}
          {sel(c.stageId, boot.stages.map((t) => [t.id, t.name]), (v) => onChange({ ...c, stageId: v }), "Etapa")}
        </>
      );
    case "custom":
      return (
        <>
          {sel(c.key, boot.fields.map((f) => [f.key, f.label]), (v) => onChange({ ...c, key: v }), "Campo")}
          {sel(c.op, [["not_empty", "está preenchido"], ["empty", "está vazio"], ["equals", "é igual a"], ["not_equals", "é diferente de"], ["contains", "contém"]], (v) => onChange({ ...c, op: v as typeof c.op }), "Operador")}
          {["equals", "not_equals", "contains"].includes(c.op) && <input className={cx(input, "w-40")} value={c.value ?? ""} onChange={(e) => onChange({ ...c, value: e.target.value })} aria-label="Valor" />}
        </>
      );
  }
}
