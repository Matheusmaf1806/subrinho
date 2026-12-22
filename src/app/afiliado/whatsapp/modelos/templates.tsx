"use client";

import { useMemo, useState } from "react";
import { FileText, Plus, RefreshCw, Search, Trash2, X } from "lucide-react";
import type { WaTemplateComponent } from "@/server/db/whatsapp-schema";
import { Confirm, Field, PageBody, PageHeader, useAdmin, useLiveRefresh } from "../_components/page";
import { CATEGORY_LABEL, TemplatePreview } from "../_components/template-form";
import { badge, btn, cx, input, select, textarea } from "../_components/styles";
import { Dialog, Empty, Spinner } from "../_components/ui";
import { ago } from "../_components/inbox/util";

export type TemplatesData = {
  accounts: { id: string; label: string | null; displayPhone: string | null; status: string }[];
  templates: { id: string; accountId: string; name: string; language: string; category: string; status: string; rejectedReason: string | null; components: WaTemplateComponent[]; syncedAt: string | null }[];
};

const STATUS: Record<string, { label: string; tone: "ok" | "warn" | "danger" | "neutral" }> = {
  APPROVED: { label: "Aprovado", tone: "ok" },
  PENDING: { label: "Em análise", tone: "warn" },
  IN_APPEAL: { label: "Em recurso", tone: "warn" },
  REJECTED: { label: "Reprovado", tone: "danger" },
  PAUSED: { label: "Pausado", tone: "warn" },
  DISABLED: { label: "Desativado", tone: "neutral" },
  FLAGGED: { label: "Sinalizado", tone: "warn" },
};
const LANGS: Record<string, string> = { pt_BR: "Português (BR)", en_US: "Inglês (EUA)", en: "Inglês", es: "Espanhol", es_AR: "Espanhol (AR)", pt_PT: "Português (PT)" };

export function Templates({ data }: { data: TemplatesData }) {
  const [run, busy] = useAdmin();
  useLiveRefresh(["account"]);
  const [q, setQ] = useState("");
  const [status, setStatus] = useState("all");
  const [account, setAccount] = useState("all");
  const [creating, setCreating] = useState(false);
  const [del, setDel] = useState<TemplatesData["templates"][number] | null>(null);
  const list = data.templates.filter(
    (t) =>
      (account === "all" || t.accountId === account) &&
      (status === "all" || t.status === status) &&
      (!q || t.name.includes(q.toLowerCase()) || JSON.stringify(t.components).toLowerCase().includes(q.toLowerCase())),
  );
  const accName = (id: string) => {
    const a = data.accounts.find((x) => x.id === id);
    return a?.label || a?.displayPhone || "Número";
  };
  const lastSync = data.templates.map((t) => t.syncedAt).filter(Boolean).sort().at(-1);

  return (
    <>
      <PageHeader
        title="Modelos de mensagem"
        description="Mensagens aprovadas pela Meta. São a única forma de falar com o cliente depois de 24 horas sem resposta dele, e a base dos disparos."
        actions={
          <>
            <button
              type="button"
              className={btn("secondary", "sm")}
              aria-label="Buscar na Meta"
              title="Buscar os modelos na Meta"
              disabled={!data.accounts.length || !!busy}
              onClick={async () => {
                for (const [i, a] of data.accounts.entries()) {
                  const last = i === data.accounts.length - 1;
                  await run("templates.sync", { accountId: a.id }, { key: "sync", refresh: last, ok: last ? "Modelos atualizados com a Meta" : undefined });
                }
              }}
            >
              {busy === "sync" ? <Spinner /> : <RefreshCw className="h-3.5 w-3.5" />} <span className="hidden sm:inline">Buscar na Meta</span>
            </button>
            <button type="button" className={btn("primary", "sm")} disabled={!data.accounts.length} onClick={() => setCreating(true)}>
              <Plus className="h-4 w-4" /> Novo<span className="hidden sm:inline"> modelo</span>
            </button>
          </>
        }
      />
      <PageBody>
        <div className="mb-4 flex flex-wrap items-center gap-2">
          <div className="relative min-w-[200px] flex-1 sm:max-w-xs">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-wa-faint" />
            <input className={cx(input, "pl-9")} placeholder="Buscar modelo" value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
          <select className={cx(select, "max-w-[220px]")} value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Situação">
            <option value="all">Todas as situações</option>
            {Object.entries(STATUS).map(([k, v]) => (
              <option key={k} value={k}>
                {v.label}
              </option>
            ))}
          </select>
          {data.accounts.length > 1 && (
            <select className={cx(select, "max-w-[220px]")} value={account} onChange={(e) => setAccount(e.target.value)} aria-label="Número">
              <option value="all">Todos os números</option>
              {data.accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.label || a.displayPhone}
                </option>
              ))}
            </select>
          )}
          {lastSync && <span className="ml-auto text-[12px] text-wa-faint">Atualizado {ago(lastSync)}</span>}
        </div>

        {!data.accounts.length ? (
          <Empty icon={<FileText className="h-6 w-6" />} title="Conecte um número primeiro" className="rounded-2xl bg-wa-panel py-14 ring-1 ring-wa-line">
            Os modelos ficam na conta do WhatsApp Business de cada número.
          </Empty>
        ) : !list.length ? (
          <Empty icon={<FileText className="h-6 w-6" />} title={data.templates.length ? "Nada com esse filtro" : "Nenhum modelo ainda"} className="rounded-2xl bg-wa-panel py-14 ring-1 ring-wa-line">
            {!data.templates.length && "Crie um modelo para retomar conversas e fazer disparos. A Meta costuma aprovar em minutos."}
          </Empty>
        ) : (
          <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {list.map((t) => {
              const st = STATUS[t.status] ?? { label: t.status, tone: "neutral" as const };
              return (
                <li key={t.id} className="flex flex-col rounded-2xl bg-wa-panel ring-1 ring-wa-line">
                  <div className="flex items-start gap-2 px-4 pt-3.5">
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-mono text-[13px] font-semibold">{t.name}</p>
                      <p className="mt-0.5 text-[12px] text-wa-muted">
                        {CATEGORY_LABEL[t.category] ?? t.category} · {LANGS[t.language] ?? t.language}
                        {data.accounts.length > 1 && ` · ${accName(t.accountId)}`}
                      </p>
                    </div>
                    <span className={badge(st.tone)}>{st.label}</span>
                  </div>
                  {t.rejectedReason && t.status === "REJECTED" && <p className="mx-4 mt-2 rounded-lg bg-wa-danger/10 px-2.5 py-1.5 text-[12px] text-wa-danger">Motivo: {t.rejectedReason}</p>}
                  <div className="wa-chat-bg m-3 flex-1 rounded-xl p-3">
                    <TemplatePreview components={t.components} />
                  </div>
                  <div className="flex justify-end border-t border-wa-line px-2 py-1.5">
                    <button type="button" className={btn("ghost", "xs", "text-wa-danger")} onClick={() => setDel(t)}>
                      <Trash2 className="h-3.5 w-3.5" /> Excluir
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </PageBody>
      <NewTemplate open={creating} onClose={() => setCreating(false)} accounts={data.accounts} />
      <Confirm
        open={!!del}
        onClose={() => setDel(null)}
        title={`Excluir o modelo ${del?.name ?? ""}?`}
        confirmLabel="Excluir na Meta"
        busy={busy === "template.delete"}
        onConfirm={async () => del && (await run("template.delete", { id: del.id }, { ok: "Modelo excluído" })) && setDel(null)}
      >
        O modelo é apagado também na Meta. Disparos e automações que usam este modelo vão falhar. A Meta não deixa reusar o mesmo nome por 30 dias.
      </Confirm>
    </>
  );
}

// ───────────── Novo modelo ─────────────

type Btn = { type: "QUICK_REPLY" | "URL" | "PHONE_NUMBER"; text: string; url?: string; phone?: string; example?: string };
type Draft = {
  accountId: string;
  name: string;
  language: string;
  category: "MARKETING" | "UTILITY";
  headerFormat: "NONE" | "TEXT" | "IMAGE" | "VIDEO" | "DOCUMENT";
  headerText: string;
  headerExample: string;
  body: string;
  bodyExamples: string[];
  footer: string;
  buttons: Btn[];
};

const varsOf = (s: string) => [...new Set([...s.matchAll(/\{\{\s*(\w+)\s*\}\}/g)].map((m) => m[1]))];

/** Prévia montada no navegador (as regras de verdade são conferidas no servidor ao enviar). */
function previewComponents(d: Draft): WaTemplateComponent[] {
  const out: WaTemplateComponent[] = [];
  if (d.headerFormat === "TEXT" && d.headerText.trim()) out.push({ type: "HEADER", format: "TEXT", text: d.headerText });
  else if (d.headerFormat !== "NONE" && d.headerFormat !== "TEXT") out.push({ type: "HEADER", format: d.headerFormat });
  const vars = varsOf(d.body);
  let body = d.body || "Escreva o texto da mensagem";
  vars.forEach((v, i) => {
    if (d.bodyExamples[i]) body = body.replace(new RegExp(`\\{\\{\\s*${v}\\s*\\}\\}`, "g"), d.bodyExamples[i]);
  });
  out.push({ type: "BODY", text: body });
  if (d.footer.trim()) out.push({ type: "FOOTER", text: d.footer });
  const b = d.buttons.filter((x) => x.text.trim());
  if (b.length) out.push({ type: "BUTTONS", buttons: b.map((x) => ({ type: x.type, text: x.text })) });
  return out;
}

function NewTemplate({ open, onClose, accounts }: { open: boolean; onClose: () => void; accounts: TemplatesData["accounts"] }) {
  const [run, busy] = useAdmin();
  const blank = (): Draft => ({ accountId: accounts[0]?.id ?? "", name: "", language: "pt_BR", category: "UTILITY", headerFormat: "NONE", headerText: "", headerExample: "", body: "", bodyExamples: [], footer: "", buttons: [] });
  const [d, setD] = useState<Draft>(blank);
  const up = <K extends keyof Draft>(k: K, v: Draft[K]) => setD((x) => ({ ...x, [k]: v }));
  const vars = useMemo(() => varsOf(d.body), [d.body]);
  const comps = useMemo(() => previewComponents(d), [d]);
  const quick = d.buttons.filter((b) => b.type === "QUICK_REPLY").length;
  const cta = d.buttons.length - quick;
  const problem = !d.name.trim()
    ? "Dê um nome ao modelo"
    : !d.body.trim()
      ? "Escreva o texto"
      : /^\s*\{\{|\}\}\s*$/.test(d.body)
        ? "A Meta não aceita variável no começo ou no fim do texto"
        : vars.some((_, i) => !d.bodyExamples[i]?.trim())
          ? "Preencha um exemplo para cada variável"
          : d.headerFormat !== "NONE" && d.headerFormat !== "TEXT" && !/^https:\/\//.test(d.headerExample)
            ? "Informe um link público (https) de exemplo para o cabeçalho"
            : null;

  async function save() {
    const r = await run("template.create", { accountId: d.accountId, draft: { ...d, name: d.name, bodyExamples: d.bodyExamples.slice(0, vars.length) } }, { ok: "Modelo enviado para aprovação da Meta", key: "create" });
    if (r) {
      setD(blank());
      onClose();
    }
  }

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Novo modelo de mensagem"
      size="xl"
      footer={
        <>
          {problem && <span className="mr-auto text-[12px] text-wa-muted">{problem}</span>}
          <button type="button" className={btn("ghost")} onClick={onClose}>
            Cancelar
          </button>
          <button type="button" className={btn("primary")} disabled={!!problem || busy === "create"} onClick={save}>
            {busy === "create" && <Spinner />} Enviar para aprovação
          </button>
        </>
      }
    >
      <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
        <div className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Nome" hint="Só minúsculas, números e _ (ex.: retomar_atendimento)">
              <input className={cx(input, "font-mono")} value={d.name} onChange={(e) => up("name", e.target.value.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9_]/g, "_").replace(/_+/g, "_").slice(0, 60))} placeholder="confirmacao_reserva" autoFocus />
            </Field>
            {accounts.length > 1 && (
              <Field label="Número">
                <select className={select} value={d.accountId} onChange={(e) => up("accountId", e.target.value)}>
                  {accounts.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.label || a.displayPhone}
                    </option>
                  ))}
                </select>
              </Field>
            )}
            <Field label="Categoria" hint={d.category === "MARKETING" ? "Ofertas e novidades. Custa mais e pode ser limitada pela Meta." : "Avisos sobre algo que o cliente pediu (reserva, pagamento, viagem)."}>
              <select className={select} value={d.category} onChange={(e) => up("category", e.target.value as Draft["category"])}>
                <option value="UTILITY">Utilidade</option>
                <option value="MARKETING">Marketing</option>
              </select>
            </Field>
            <Field label="Idioma">
              <select className={select} value={d.language} onChange={(e) => up("language", e.target.value)}>
                {Object.entries(LANGS).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
            </Field>
          </div>

          <Field label="Cabeçalho (opcional)">
            <div className="flex flex-wrap gap-1.5">
              {(["NONE", "TEXT", "IMAGE", "VIDEO", "DOCUMENT"] as const).map((f) => (
                <button key={f} type="button" className={btn(d.headerFormat === f ? "soft" : "ghost", "xs", d.headerFormat === f ? "ring-1 ring-wa-accent" : "")} onClick={() => up("headerFormat", f)}>
                  {{ NONE: "Nenhum", TEXT: "Texto", IMAGE: "Imagem", VIDEO: "Vídeo", DOCUMENT: "Documento" }[f]}
                </button>
              ))}
            </div>
          </Field>
          {d.headerFormat === "TEXT" && <input className={input} value={d.headerText} onChange={(e) => up("headerText", e.target.value.slice(0, 60))} placeholder="Sua reserva está confirmada" />}
          {d.headerFormat !== "NONE" && d.headerFormat !== "TEXT" && (
            <Field label="Link público de um arquivo de exemplo" hint="A Meta usa só para avaliar. No envio, você escolhe o arquivo de verdade.">
              <input className={input} value={d.headerExample} onChange={(e) => up("headerExample", e.target.value.trim())} placeholder="https://…/exemplo.jpg" />
            </Field>
          )}

          <Field label="Texto da mensagem" hint="Use {{1}}, {{2}}… para as partes que mudam (nome, destino, data).">
            <textarea className={textarea} rows={6} value={d.body} onChange={(e) => up("body", e.target.value.slice(0, 1024))} placeholder="Olá, {{1}}! Sua viagem para {{2}} está confirmada. Qualquer dúvida, é só responder esta mensagem." />
          </Field>
          <div className="flex flex-wrap gap-1.5">
            <button type="button" className={btn("soft", "xs")} onClick={() => up("body", `${d.body}{{${vars.filter((v) => /^\d+$/.test(v)).length + 1}}}`)}>
              + Variável
            </button>
            {["*negrito*", "_itálico_"].map((s) => (
              <button key={s} type="button" className={btn("ghost", "xs")} onClick={() => up("body", `${d.body}${s}`)}>
                {s}
              </button>
            ))}
            <span className="ml-auto text-[12px] text-wa-faint tabular-nums">{d.body.length}/1024</span>
          </div>
          {vars.length > 0 && (
            <div className="grid gap-3 rounded-xl bg-wa-sunken p-3 sm:grid-cols-2">
              <p className="text-[12px] text-wa-muted sm:col-span-2">Exemplos para a Meta avaliar (não vão para o cliente):</p>
              {vars.map((v, i) => (
                <Field key={v} label={`{{${v}}}`}>
                  <input className={input} value={d.bodyExamples[i] ?? ""} onChange={(e) => up("bodyExamples", Object.assign([...d.bodyExamples], { [i]: e.target.value }))} placeholder={i === 0 ? "Maria" : "Gramado"} />
                </Field>
              ))}
            </div>
          )}

          <Field label="Rodapé (opcional)">
            <input className={input} value={d.footer} onChange={(e) => up("footer", e.target.value.slice(0, 60))} placeholder={d.category === "MARKETING" ? "Responda SAIR para não receber mais" : "Viagens da agência"} />
          </Field>

          <div>
            <p className="mb-1.5 text-[13px] font-semibold">Botões (opcional)</p>
            <div className="space-y-2">
              {d.buttons.map((b, i) => (
                <div key={i} className="flex flex-wrap items-center gap-2 rounded-xl p-2 ring-1 ring-wa-line">
                  <span className={badge("neutral")}>{b.type === "QUICK_REPLY" ? "Resposta" : b.type === "URL" ? "Link" : "Ligar"}</span>
                  <input className={cx(input, "min-w-[140px] flex-1 py-1.5")} value={b.text} onChange={(e) => up("buttons", d.buttons.map((x, j) => (j === i ? { ...x, text: e.target.value.slice(0, 25) } : x)))} placeholder="Texto do botão" />
                  {b.type === "URL" && <input className={cx(input, "min-w-[180px] flex-1 py-1.5")} value={b.url ?? ""} onChange={(e) => up("buttons", d.buttons.map((x, j) => (j === i ? { ...x, url: e.target.value.trim() } : x)))} placeholder="https://suaagencia.com.br/{{1}}" />}
                  {b.type === "PHONE_NUMBER" && <input className={cx(input, "min-w-[160px] flex-1 py-1.5")} value={b.phone ?? ""} onChange={(e) => up("buttons", d.buttons.map((x, j) => (j === i ? { ...x, phone: e.target.value } : x)))} placeholder="+55 11 4000-0000" />}
                  <button type="button" className="rounded p-1 text-wa-faint hover:text-wa-danger" onClick={() => up("buttons", d.buttons.filter((_, j) => j !== i))} aria-label="Remover botão">
                    <X className="h-4 w-4" />
                  </button>
                </div>
              ))}
            </div>
            <div className="mt-2 flex flex-wrap gap-1.5">
              <button type="button" className={btn("ghost", "xs")} disabled={quick >= 3 || d.buttons.length >= 10} onClick={() => up("buttons", [...d.buttons, { type: "QUICK_REPLY", text: "" }])}>
                + Resposta rápida
              </button>
              <button type="button" className={btn("ghost", "xs")} disabled={cta >= 2} onClick={() => up("buttons", [...d.buttons, { type: "URL", text: "", url: "https://" }])}>
                + Link
              </button>
              <button type="button" className={btn("ghost", "xs")} disabled={cta >= 2} onClick={() => up("buttons", [...d.buttons, { type: "PHONE_NUMBER", text: "Ligar", phone: "" }])}>
                + Ligar
              </button>
            </div>
          </div>
        </div>
        <div className="lg:sticky lg:top-0 lg:self-start">
          <p className="mb-2 text-[13px] font-semibold">Prévia</p>
          <div className="wa-chat-bg rounded-2xl p-4 ring-1 ring-wa-line">
            {/* os exemplos preenchidos aparecem na prévia, para ver a mensagem como o cliente vê */}
            <TemplatePreview components={comps} params={{ body: d.bodyExamples.map((v) => ({ kind: "text" as const, value: v ?? "" })) }} />
          </div>
          <p className="mt-2 text-[12px] text-wa-muted">A aprovação sai em minutos ou em até 24 horas. A situação atualiza sozinha aqui.</p>
        </div>
      </div>
    </Dialog>
  );
}
