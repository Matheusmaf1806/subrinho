"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowRight, CircleAlert, CircleCheck, FileSpreadsheet, GitMerge, Upload, Users } from "lucide-react";
import type { Bootstrap } from "@/lib/whatsapp-types";
import { decodeCsv, guessColumn, parseCsv } from "@/lib/csv";
import { Field, useAdmin } from "../_components/page";
import { btn, cx, select } from "../_components/styles";
import { Avatar, Dialog, Empty, Spinner, Switch } from "../_components/ui";
import { ago } from "../_components/inbox/util";

// ───────────── Importar planilha ─────────────

type ImportResult = { created: number; updated: number; unchanged: number; invalid: { line: number; value: string; reason: string }[]; tagsCreated: string[]; unknownStages: string[] };
const MAX_ROWS = 5000;

export function ImportDialog({ open, onClose, boot }: { open: boolean; onClose: () => void; boot: Bootstrap }) {
  const [run, busy] = useAdmin();
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [fileName, setFileName] = useState("");
  const [table, setTable] = useState<string[][]>([]);
  const [map, setMap] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [tagIds, setTagIds] = useState<string[]>([]);
  const [stageId, setStageId] = useState("");
  const [existing, setExisting] = useState<"SKIP" | "FILL" | "OVERWRITE">("FILL");
  const [consent, setConsent] = useState(false);
  const [result, setResult] = useState<ImportResult | null>(null);
  const [drag, setDrag] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const fields = boot.fields.map((f) => ({ key: f.key, label: f.label }));

  useEffect(() => {
    if (!open) return;
    setStep(1);
    setTable([]);
    setMap([]);
    setError(null);
    setResult(null);
    setConsent(false);
    setTagIds([]);
    setStageId("");
  }, [open]);

  async function load(f: File | undefined) {
    if (!f) return;
    setError(null);
    if (f.size > 10 * 1024 * 1024) return setError("Arquivo grande demais (máximo 10 MB)");
    if (/\.(xlsx?|ods|numbers)$/i.test(f.name)) return setError("Salve a planilha como CSV (Arquivo, Salvar como, CSV) e envie de novo.");
    const rows = parseCsv(decodeCsv(await f.arrayBuffer()));
    if (rows.length < 2) return setError("Não achei linhas de contatos. A primeira linha precisa ser o cabeçalho (Nome, Telefone...).");
    if (rows.length - 1 > MAX_ROWS) return setError(`A planilha tem ${(rows.length - 1).toLocaleString("pt-BR")} linhas. Envie no máximo ${MAX_ROWS.toLocaleString("pt-BR")} por vez.`);
    const guessed = rows[0].map((h) => guessColumn(h, fields));
    // a mesma coluna-destino só uma vez (a primeira ganha)
    const used = new Set<string>();
    setMap(guessed.map((g) => (g && !used.has(g) ? (used.add(g), g) : "")));
    setTable(rows);
    setFileName(f.name);
    setStep(2);
  }

  const header = table[0] ?? [];
  const body = table.slice(1);
  const phoneCol = map.indexOf("phone");
  const rows = useMemo(
    () =>
      body.map((r) => {
        const o: { phone: string; name?: string; email?: string; tags?: string; stage?: string; optOut?: string; custom: Record<string, string> } = { phone: "", custom: {} };
        map.forEach((m, i) => {
          const v = r[i] ?? "";
          if (!m || !v) return;
          if (m.startsWith("custom:")) o.custom[m.slice(7)] = v;
          else if (m === "tags" && o.tags) o.tags += `,${v}`;
          else (o as Record<string, unknown>)[m] = v;
        });
        return o;
      }),
    [body, map],
  );

  async function submit() {
    const r = await run<ImportResult>("contacts.import", { input: { rows, tagIds, stageId: stageId || null, existing, consent } }, { key: "import" });
    if (r) {
      setResult(r);
      setStep(3);
    }
  }

  const targets: [string, string][] = [
    ["", "Não importar"],
    ["phone", "Telefone (WhatsApp)"],
    ["name", "Nome"],
    ["email", "E-mail"],
    ["tags", "Etiquetas (separadas por vírgula)"],
    ["stage", "Etapa do funil (pelo nome)"],
    ["optOut", "Descadastrado (sim/não)"],
    ...fields.map((f) => [`custom:${f.key}`, f.label] as [string, string]),
  ];

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Importar contatos"
      size="xl"
      footer={
        step === 2 ? (
          <>
            <span className="mr-auto text-[12px] text-wa-muted">{phoneCol < 0 ? "Diga qual coluna é o telefone" : !consent ? "Confirme a autorização dos contatos" : `${body.length.toLocaleString("pt-BR")} linhas`}</span>
            <button type="button" className={btn("ghost")} onClick={() => setStep(1)}>
              Voltar
            </button>
            <button type="button" className={btn("primary")} disabled={phoneCol < 0 || !consent || busy === "import"} onClick={submit}>
              {busy === "import" ? <Spinner /> : <Upload className="h-4 w-4" />} Importar {body.length.toLocaleString("pt-BR")}
            </button>
          </>
        ) : step === 3 ? (
          <button type="button" className={btn("primary")} onClick={onClose}>
            Concluir
          </button>
        ) : undefined
      }
    >
      {step === 1 && (
        <div className="space-y-4">
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            onDragOver={(e) => {
              e.preventDefault();
              setDrag(true);
            }}
            onDragLeave={() => setDrag(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDrag(false);
              void load(e.dataTransfer.files[0]);
            }}
            className={cx("flex w-full flex-col items-center gap-2 rounded-2xl border-2 border-dashed px-6 py-12 text-center transition", drag ? "border-wa-accent bg-wa-accent-soft" : "border-wa-line-strong hover:bg-wa-hover")}
          >
            <FileSpreadsheet className="h-9 w-9 text-wa-accent" />
            <span className="text-[15px] font-semibold">Escolha ou arraste a planilha CSV</span>
            <span className="text-[13px] text-wa-muted">Do Excel ou Google Planilhas: Arquivo, Fazer download (ou Salvar como), CSV. Até {MAX_ROWS.toLocaleString("pt-BR")} contatos.</span>
          </button>
          <input ref={fileRef} type="file" accept=".csv,text/csv,text/plain" hidden onChange={(e) => void load(e.target.files?.[0]).finally(() => (e.target.value = ""))} />
          {error && (
            <p className="flex items-start gap-2 rounded-xl bg-wa-danger/10 p-3 text-[13px] text-wa-danger">
              <CircleAlert className="mt-0.5 h-4 w-4 shrink-0" /> {error}
            </p>
          )}
          <div className="rounded-xl bg-wa-sunken p-3 text-[12.5px] text-wa-muted">
            <p className="mb-1 font-semibold text-wa-text">Exemplo de planilha</p>
            <code className="block font-mono whitespace-pre">{"Nome;Telefone;E-mail;Etiquetas\nMaria Souza;(11) 98765-4321;maria@email.com;VIP, Família\nJoão Pereira;+55 21 99876-5432;;Lua de mel"}</code>
            <p className="mt-2">Telefone sem DDI vira número do Brasil (+55). Colunas com o nome dos seus campos (ex.: Destino de interesse) são reconhecidas sozinhas.</p>
          </div>
        </div>
      )}

      {step === 2 && (
        <div className="space-y-5">
          <p className="text-[13px] text-wa-muted">
            <b className="text-wa-text">{fileName}</b> · {body.length.toLocaleString("pt-BR")} linhas. Confira o que é cada coluna:
          </p>
          <div className="-mx-1 overflow-x-auto px-1">
            <table className="w-full min-w-[560px] border-separate border-spacing-0 text-[13px]">
              <thead>
                <tr>
                  {header.map((h, i) => (
                    <th key={i} className="min-w-[150px] border-b border-wa-line p-2 text-left align-top font-normal">
                      <span className="mb-1.5 block truncate text-[12px] font-semibold text-wa-muted" title={h}>
                        {h || `Coluna ${i + 1}`}
                      </span>
                      <select
                        className={cx(select, "h-9 text-[13px]", map[i] === "phone" && "ring-2 ring-wa-accent")}
                        value={map[i] ?? ""}
                        aria-label={`Coluna ${h}`}
                        onChange={(e) => setMap((m) => m.map((x, j) => (j === i ? e.target.value : x === e.target.value && e.target.value ? "" : x)))}
                      >
                        {targets.map(([v, l]) => (
                          <option key={v} value={v}>
                            {l}
                          </option>
                        ))}
                      </select>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {body.slice(0, 5).map((r, ri) => (
                  <tr key={ri}>
                    {header.map((_, i) => (
                      <td key={i} className={cx("max-w-[220px] truncate border-b border-wa-line px-2 py-1.5", !map[i] && "text-wa-faint")}>
                        {r[i]}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
            {body.length > 5 && <p className="mt-1 px-2 text-[12px] text-wa-faint">e mais {(body.length - 5).toLocaleString("pt-BR")} linhas</p>}
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Quem já está nos contatos">
              <select className={select} value={existing} onChange={(e) => setExisting(e.target.value as typeof existing)}>
                <option value="FILL">Completar só o que está vazio</option>
                <option value="OVERWRITE">Trocar pelos dados da planilha</option>
                <option value="SKIP">Não mexer</option>
              </select>
            </Field>
            <Field label="Etapa de quem for novo" hint="Se a planilha não tiver a coluna etapa">
              <select className={select} value={stageId} onChange={(e) => setStageId(e.target.value)}>
                <option value="">Etapa padrão</option>
                {boot.stages.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </Field>
          </div>
          {boot.tags.length > 0 && (
            <fieldset>
              <legend className="mb-2 text-[13px] font-semibold">Marcar todos com</legend>
              <div className="flex flex-wrap gap-1.5">
                {boot.tags.map((t) => {
                  const on = tagIds.includes(t.id);
                  return (
                    <button key={t.id} type="button" aria-pressed={on} onClick={() => setTagIds((x) => (on ? x.filter((y) => y !== t.id) : [...x, t.id]))} className={cx("inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[13px] ring-1", on ? "bg-wa-accent-soft text-wa-accent ring-wa-accent" : "ring-wa-line hover:bg-wa-hover")}>
                      <span className="h-2 w-2 rounded-full" style={{ background: t.color }} />
                      {t.name}
                    </button>
                  );
                })}
              </div>
            </fieldset>
          )}
          <label className="flex cursor-pointer items-start gap-3 rounded-xl p-3 ring-1 ring-wa-line">
            <input type="checkbox" className="mt-0.5 h-4 w-4 accent-[var(--color-wa-accent)]" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
            <span className="text-[13px]">
              <b>Esses contatos autorizaram receber mensagens da agência no WhatsApp.</b>
              <span className="block text-wa-muted">A Meta exige autorização para mensagens que a agência inicia. Mandar para quem não pediu derruba a qualidade do número e pode bloqueá-lo.</span>
            </span>
          </label>
        </div>
      )}

      {step === 3 && result && (
        <div className="space-y-4">
          <div className="flex items-center gap-3 rounded-2xl bg-wa-ok/10 p-4">
            <CircleCheck className="h-7 w-7 shrink-0 text-wa-ok" />
            <div>
              <p className="text-[15px] font-semibold">Importação concluída</p>
              <p className="text-[13px] text-wa-muted">
                {result.created.toLocaleString("pt-BR")} novos · {result.updated.toLocaleString("pt-BR")} atualizados · {result.unchanged.toLocaleString("pt-BR")} sem mudança
                {result.invalid.length > 0 && ` · ${result.invalid.length.toLocaleString("pt-BR")} não entraram`}
              </p>
            </div>
          </div>
          {result.tagsCreated.length > 0 && <p className="text-[13px] text-wa-muted">Etiquetas criadas: {result.tagsCreated.join(", ")}</p>}
          {result.unknownStages.length > 0 && <p className="text-[13px] text-wa-warn">Etapas que não existem no funil e foram ignoradas: {result.unknownStages.join(", ")}</p>}
          {result.invalid.length > 0 && (
            <div className="max-h-64 overflow-auto rounded-xl ring-1 ring-wa-line">
              <table className="w-full text-[13px]">
                <thead className="sticky top-0 bg-wa-panel text-left text-[12px] text-wa-muted">
                  <tr>
                    <th className="px-3 py-2 font-medium">Linha</th>
                    <th className="px-3 py-2 font-medium">Telefone</th>
                    <th className="px-3 py-2 font-medium">Motivo</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-wa-line">
                  {result.invalid.slice(0, 200).map((x, i) => (
                    <tr key={i}>
                      <td className="px-3 py-1.5 tabular-nums">{x.line}</td>
                      <td className="px-3 py-1.5">{x.value || "(vazio)"}</td>
                      <td className="px-3 py-1.5 text-wa-muted">{x.reason}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </Dialog>
  );
}

// ───────────── Contatos repetidos ─────────────

type Dup = { id: string; waId: string; phone: string; name: string | null; profileName: string | null; email: string | null; createdAt: string; lastInboundAt: string | null; conversations: number; messages: number; tags: string[] };
type Group = { key: string; reason: string; contacts: Dup[] };

export function DuplicatesDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [run, busy] = useAdmin();
  const [groups, setGroups] = useState<Group[] | null>(null);
  const [active, setActive] = useState<Group | null>(null);

  const load = async () => {
    setGroups(null);
    const r = await run<{ groups: Group[] }>("contacts.duplicates", {}, { refresh: false, key: "dups" });
    setGroups(r?.groups ?? []);
  };
  useEffect(() => {
    if (open) {
      setActive(null);
      void load();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  return (
    <Dialog open={open} onClose={onClose} title={active ? "Juntar contatos" : "Contatos repetidos"} size="xl">
      {active ? (
        <MergeForm
          group={active}
          busy={busy === "merge"}
          onBack={() => setActive(null)}
          onMerge={async (input) => {
            const r = await run("contacts.merge", { input }, { ok: "Contatos juntados", key: "merge" });
            if (r) {
              setActive(null);
              await load();
            }
          }}
        />
      ) : !groups ? (
        <div className="grid place-items-center py-12">
          <Spinner className="h-6 w-6" />
        </div>
      ) : !groups.length ? (
        <Empty icon={<Users className="h-6 w-6" />} title="Nenhum contato repetido">
          Procuramos o mesmo número com e sem o 9, o mesmo e-mail e o mesmo nome completo.
        </Empty>
      ) : (
        <ul className="space-y-2">
          {groups.map((g) => (
            <li key={g.key} className="flex flex-wrap items-center gap-3 rounded-2xl p-3 ring-1 ring-wa-line">
              <div className="flex -space-x-2">
                {g.contacts.slice(0, 3).map((c) => (
                  <Avatar key={c.id} name={c.name || c.profileName || c.phone} size={34} className="ring-2 ring-wa-panel" />
                ))}
              </div>
              <div className="min-w-0 flex-1">
                <p className="truncate text-[14px] font-semibold">{[...new Set(g.contacts.map((c) => c.name || c.profileName || c.phone))].join(" · ")}</p>
                <p className="text-[12.5px] text-wa-muted">
                  {g.contacts.length} contatos · {g.reason}
                </p>
              </div>
              <button type="button" className={btn("secondary", "sm")} onClick={() => setActive(g)}>
                <GitMerge className="h-4 w-4" /> Revisar e juntar
              </button>
            </li>
          ))}
        </ul>
      )}
    </Dialog>
  );
}

function MergeForm({ group, busy, onBack, onMerge }: { group: Group; busy: boolean; onBack: () => void; onMerge: (i: { primaryId: string; otherIds: string[]; pick: Record<string, string> }) => void }) {
  const cs = group.contacts;
  const [primary, setPrimary] = useState(cs[0].id);
  const [include, setInclude] = useState<string[]>(cs.map((c) => c.id));
  const firstWith = (f: (c: Dup) => string | null) => (cs.find((c) => c.id === primary && f(c)) ?? cs.find((c) => f(c)))?.id ?? primary;
  const [pick, setPick] = useState<Record<string, string>>({ name: firstWith((c) => c.name ?? c.profileName), email: firstWith((c) => c.email), waId: firstWith((c) => c.lastInboundAt) });
  const chosen = cs.filter((c) => include.includes(c.id));
  const rows: { k: string; l: string; v: (c: Dup) => string | null }[] = [
    { k: "name", l: "Nome", v: (c) => c.name ?? (c.profileName ? `${c.profileName} (perfil do WhatsApp)` : null) },
    { k: "waId", l: "Número do WhatsApp", v: (c) => c.phone },
    { k: "email", l: "E-mail", v: (c) => c.email },
  ];
  return (
    <div className="space-y-4">
      <p className="text-[13px] text-wa-muted">
        Tudo vai para um contato só: conversas, mensagens, notas, etiquetas e campos. <b className="text-wa-text">Não dá para desfazer.</b> Prefira o número que mandou mensagem por último: é o que a Meta usa hoje.
      </p>
      <div className="-mx-1 overflow-x-auto px-1">
        <table className="w-full min-w-[520px] text-[13px]">
          <thead>
            <tr>
              <th className="w-40" />
              {cs.map((c) => (
                <th key={c.id} className="p-2 text-left align-top font-normal">
                  <label className={cx("flex cursor-pointer flex-col gap-1 rounded-xl p-2.5 ring-1", primary === c.id ? "bg-wa-accent-soft ring-wa-accent" : "ring-wa-line", !include.includes(c.id) && "opacity-50")}>
                    <span className="flex items-center gap-2">
                      <input type="radio" name="primary" checked={primary === c.id} onChange={() => (setPrimary(c.id), setInclude((x) => (x.includes(c.id) ? x : [...x, c.id])))} />
                      <span className="font-semibold">{primary === c.id ? "Fica este" : "Juntar neste"}</span>
                    </span>
                    <span className="text-[12px] text-wa-muted">
                      {c.messages} mensagens · {c.conversations} conversa{c.conversations === 1 ? "" : "s"}
                    </span>
                    <span className="text-[12px] text-wa-muted">{c.lastInboundAt ? `Falou ${ago(c.lastInboundAt)}` : "Nunca mandou mensagem"}</span>
                    {c.id !== primary && cs.length > 2 && (
                      <span className="mt-1">
                        <Switch inline checked={include.includes(c.id)} label="Incluir" onChange={(v) => setInclude((x) => (v ? [...x, c.id] : x.filter((y) => y !== c.id)))} />
                      </span>
                    )}
                  </label>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.k} className="border-t border-wa-line">
                <td className="py-2 pr-2 font-medium text-wa-muted">{r.l}</td>
                {cs.map((c) => {
                  const v = r.v(c);
                  return (
                    <td key={c.id} className="p-2">
                      {v ? (
                        <label className={cx("flex cursor-pointer items-center gap-2", !include.includes(c.id) && "opacity-50")}>
                          <input type="radio" name={r.k} checked={pick[r.k] === c.id} disabled={!include.includes(c.id)} onChange={() => setPick((p) => ({ ...p, [r.k]: c.id }))} />
                          <span className="truncate">{v}</span>
                        </label>
                      ) : (
                        <span className="text-wa-faint">vazio</span>
                      )}
                    </td>
                  );
                })}
              </tr>
            ))}
            <tr className="border-t border-wa-line">
              <td className="py-2 pr-2 font-medium text-wa-muted">Etiquetas</td>
              {cs.map((c) => (
                <td key={c.id} className="p-2 text-wa-muted">
                  {c.tags.join(", ") || "nenhuma"}
                </td>
              ))}
            </tr>
          </tbody>
        </table>
      </div>
      <p className="text-[12.5px] text-wa-muted">As etiquetas e os campos personalizados de todos são somados. Se algum pediu para sair dos envios, o contato final continua descadastrado.</p>
      <div className="flex flex-wrap justify-end gap-2 border-t border-wa-line pt-4">
        <button type="button" className={btn("ghost")} onClick={onBack}>
          Voltar
        </button>
        <button
          type="button"
          className={btn("primary")}
          disabled={busy || chosen.length < 2}
          onClick={() => onMerge({ primaryId: primary, otherIds: chosen.filter((c) => c.id !== primary).map((c) => c.id), pick: Object.fromEntries(Object.entries(pick).filter(([, id]) => include.includes(id))) })}
        >
          {busy ? <Spinner /> : <GitMerge className="h-4 w-4" />} Juntar {chosen.length} contatos <ArrowRight className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}
