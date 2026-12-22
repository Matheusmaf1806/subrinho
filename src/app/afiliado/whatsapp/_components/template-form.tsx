"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { ExternalLink, FileText, ImageIcon, Loader2, Search, Upload, Video } from "lucide-react";
import type { WaParam, WaTemplateComponent, WaTemplateParams } from "@/server/db/whatsapp-schema";
import { contactField, VARIABLES, type ContactVars } from "@/server/whatsapp/rules";
import { component, templateShape } from "@/server/whatsapp/template-build";
import { badge, cx, input as inputCls, label as labelCls, select as selectCls } from "./styles";
import { Empty, useToast } from "./ui";
import { uploadFile } from "./inbox/api";

export type TemplateLite = { id: string; accountId: string; name: string; language: string; category: string; status: string; components: unknown[] };
export type FieldLite = { key: string; label: string };

export const CATEGORY_LABEL: Record<string, string> = { MARKETING: "Marketing", UTILITY: "Utilidade", AUTHENTICATION: "Autenticação" };

export type TemplateValue = { templateId: string | null; params: WaTemplateParams; headerFileId: string | null; headerPreview: string | null };

export function emptyTemplateValue(): TemplateValue {
  return { templateId: null, params: {}, headerFileId: null, headerPreview: null };
}

/** Sugere um campo do contato pelo nome da variável ({{nome}} → primeiro nome). */
function guessParam(key: string, fields: FieldLite[] = []): WaParam {
  const k = key.toLowerCase();
  const plain = (x: string) => x.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "_");
  if (["nome", "name", "first_name", "primeiro_nome", "cliente"].includes(k)) return { kind: "field", field: "first_name", fallback: "cliente" };
  if (["agente", "atendente", "agent"].includes(k)) return { kind: "field", field: "agent", fallback: "" };
  if (["agencia", "agência", "agency", "empresa"].includes(k)) return { kind: "field", field: "agency", fallback: "" };
  // {{destino}} → campo "Destino de interesse" (pela chave ou pela primeira palavra do nome do campo)
  const pk = plain(k);
  const f = /^\d+$/.test(k) ? null : fields.find((x) => plain(x.key) === pk || plain(x.label) === pk || plain(x.label).split("_")[0] === pk || plain(x.key).split("_")[0] === pk);
  if (f) return { kind: "field", field: `custom:${f.key}`, fallback: "" };
  return { kind: "text", value: "" };
}

function resolve(p: WaParam | undefined, c: ContactVars | null, key: string, fields: FieldLite[] = []): string {
  if (!p) return `{{${key}}}`;
  if (p.kind === "text") return p.value || `{{${key}}}`;
  const v = c ? contactField(p.field, c) : "";
  const label = VARIABLES.find((x) => x.key === p.field)?.label ?? fields.find((f) => `custom:${f.key}` === p.field)?.label ?? p.field.replace(/^custom:/, "");
  return v || p.fallback || `[${label}]`;
}

/**
 * Escolha do modelo + preenchimento das variáveis com prévia ao vivo.
 * `contact` nulo = vários contatos (disparo): os campos aparecem como [Primeiro nome].
 */
export function TemplateForm({
  templates,
  fields,
  contact,
  value,
  onChange,
  compact,
}: {
  templates: TemplateLite[];
  fields: FieldLite[];
  contact: ContactVars | null;
  value: TemplateValue;
  onChange: (v: TemplateValue) => void;
  compact?: boolean;
}) {
  const [q, setQ] = useState("");
  const approved = templates.filter((t) => t.status === "APPROVED");
  const list = approved.filter((t) => !q || t.name.toLowerCase().includes(q.toLowerCase()) || bodyText(t).toLowerCase().includes(q.toLowerCase()));
  const tpl = templates.find((t) => t.id === value.templateId) ?? null;
  const comps = (tpl?.components ?? []) as WaTemplateComponent[];
  const shape = useMemo(() => templateShape(comps), [comps]);

  function pick(t: TemplateLite) {
    const sh = templateShape(t.components as WaTemplateComponent[]);
    const buttons: Record<string, WaParam> = {};
    sh.urlButtons.forEach((i) => (buttons[String(i)] = { kind: "text", value: "" }));
    onChange({ templateId: t.id, params: { header: sh.headerVars.map((v) => guessParam(v, fields)), body: sh.bodyVars.map((v) => guessParam(v, fields)), buttons }, headerFileId: null, headerPreview: null });
  }

  const set = (where: "header" | "body", i: number, p: WaParam) => {
    const arr = [...(value.params[where] ?? [])];
    arr[i] = p;
    onChange({ ...value, params: { ...value.params, [where]: arr } });
  };

  return (
    <div className={cx("grid gap-4", !compact && "md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]")}>
      <div className="min-w-0 space-y-3">
        {!tpl || !compact ? (
          <div>
            <div className="relative mb-2">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-wa-faint" />
              <input className={cx(inputCls, "pl-9")} placeholder="Buscar modelo" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Buscar modelo" />
            </div>
            <div className="wa-scroll max-h-56 space-y-1 overflow-y-auto pr-1" role="listbox" aria-label="Modelos aprovados">
              {list.length === 0 && (
                <Empty title={approved.length ? "Nenhum modelo encontrado" : "Nenhum modelo aprovado neste número"} className="py-6">
                  {!approved.length && "Crie ou sincronize modelos em Modelos. A Meta precisa aprovar antes do uso."}
                </Empty>
              )}
              {list.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  role="option"
                  aria-selected={t.id === value.templateId}
                  onClick={() => pick(t)}
                  className={cx("block w-full rounded-lg px-3 py-2 text-left ring-1 transition", t.id === value.templateId ? "bg-wa-accent-soft ring-wa-accent" : "ring-wa-line hover:bg-wa-hover")}
                >
                  <span className="flex items-center gap-2">
                    <span className="truncate font-mono text-[13px] font-semibold">{t.name}</span>
                    <span className={badge("neutral")}>{CATEGORY_LABEL[t.category] ?? t.category}</span>
                    <span className="ml-auto text-[11px] uppercase text-wa-faint">{t.language}</span>
                  </span>
                  <span className="mt-0.5 line-clamp-2 text-[12px] text-wa-muted">{bodyText(t)}</span>
                </button>
              ))}
            </div>
          </div>
        ) : null}

        {tpl && (
          <div className="space-y-3">
            {(shape.headerFormat === "IMAGE" || shape.headerFormat === "VIDEO" || shape.headerFormat === "DOCUMENT") && (
              <HeaderMedia format={shape.headerFormat} value={value} onChange={onChange} />
            )}
            {shape.headerVars.map((k, i) => (
              <ParamInput key={`h${k}`} label={`Cabeçalho {{${k}}}`} value={value.params.header?.[i]} fields={fields} onChange={(p) => set("header", i, p)} />
            ))}
            {shape.bodyVars.map((k, i) => (
              <ParamInput key={`b${k}`} label={`Variável {{${k}}}`} value={value.params.body?.[i]} fields={fields} onChange={(p) => set("body", i, p)} />
            ))}
            {shape.urlButtons.map((bi) => {
              const b = component(comps, "BUTTONS")?.buttons?.[bi];
              return (
                <ParamInput
                  key={`u${bi}`}
                  label={`Final do link do botão "${b?.text ?? ""}"`}
                  hint={b?.url}
                  value={value.params.buttons?.[String(bi)]}
                  fields={fields}
                  onChange={(p) => onChange({ ...value, params: { ...value.params, buttons: { ...(value.params.buttons ?? {}), [String(bi)]: p } } })}
                />
              );
            })}
            {!shape.headerVars.length && !shape.bodyVars.length && !shape.urlButtons.length && shape.headerFormat !== "IMAGE" && shape.headerFormat !== "VIDEO" && shape.headerFormat !== "DOCUMENT" && (
              <p className="text-[13px] text-wa-muted">Este modelo não tem variáveis.</p>
            )}
          </div>
        )}
      </div>

      <div className="min-w-0">
        <p className={labelCls}>Prévia</p>
        <div className="wa-chat-bg rounded-xl p-4 ring-1 ring-wa-line">
          {tpl ? <TemplatePreview components={comps} params={value.params} contact={contact} headerPreview={value.headerPreview} fields={fields} /> : <p className="py-8 text-center text-[13px] text-wa-muted">Escolha um modelo para ver como fica</p>}
        </div>
      </div>
    </div>
  );
}

function bodyText(t: TemplateLite) {
  return (t.components as WaTemplateComponent[]).find((c) => c.type === "BODY")?.text ?? "";
}

function ParamInput({ label, hint, value, fields, onChange }: { label: string; hint?: string; value: WaParam | undefined; fields: FieldLite[]; onChange: (p: WaParam) => void }) {
  const v = value ?? { kind: "text", value: "" };
  const source = v.kind === "text" ? "__text" : v.field;
  return (
    <div>
      <span className={labelCls}>{label}</span>
      {hint && <p className="-mt-1 mb-1.5 truncate text-[11px] text-wa-faint">{hint}</p>}
      <div className="grid grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)] gap-2">
        <select
          className={selectCls}
          value={source}
          aria-label={`Origem de ${label}`}
          onChange={(e) => onChange(e.target.value === "__text" ? { kind: "text", value: "" } : { kind: "field", field: e.target.value, fallback: v.kind === "field" ? v.fallback : "" })}
        >
          <option value="__text">Texto fixo</option>
          <optgroup label="Dados do contato">
            {VARIABLES.map((x) => (
              <option key={x.key} value={x.key}>
                {x.label}
              </option>
            ))}
            {fields.map((f) => (
              <option key={f.key} value={`custom:${f.key}`}>
                {f.label}
              </option>
            ))}
          </optgroup>
        </select>
        {v.kind === "text" ? (
          <input className={inputCls} value={v.value} onChange={(e) => onChange({ kind: "text", value: e.target.value })} placeholder="Valor" aria-label={label} />
        ) : (
          <input className={inputCls} value={v.fallback ?? ""} onChange={(e) => onChange({ ...v, fallback: e.target.value })} placeholder="Se estiver vazio, usar…" aria-label={`Valor padrão de ${label}`} />
        )}
      </div>
    </div>
  );
}

function HeaderMedia({ format, value, onChange }: { format: "IMAGE" | "VIDEO" | "DOCUMENT"; value: TemplateValue; onChange: (v: TemplateValue) => void }) {
  const ref = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [link, setLink] = useState(value.params.headerMedia?.link ?? "");
  const toast = useToast();
  const accept = format === "IMAGE" ? "image/jpeg,image/png" : format === "VIDEO" ? "video/mp4" : "application/pdf,.pdf,.doc,.docx,.xls,.xlsx";
  const Icon = format === "IMAGE" ? ImageIcon : format === "VIDEO" ? Video : FileText;
  const what = format === "IMAGE" ? "a foto" : format === "VIDEO" ? "o vídeo" : "o documento";

  useEffect(() => setLink(value.params.headerMedia?.link ?? ""), [value.templateId, value.params.headerMedia?.link]);

  return (
    <div>
      <span className={labelCls}>Cabeçalho: {format === "IMAGE" ? "foto" : format === "VIDEO" ? "vídeo" : "documento"}</span>
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" disabled={busy} onClick={() => ref.current?.click()} className="inline-flex h-10 items-center gap-2 rounded-lg bg-wa-panel px-3 text-sm font-semibold ring-1 ring-wa-line hover:bg-wa-hover">
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
          {value.headerFileId ? "Trocar arquivo" : `Enviar ${what}`}
        </button>
        {value.headerFileId && (
          <span className={badge("ok")}>
            <Icon className="h-3 w-3" /> {value.params.headerMedia?.filename ?? "Arquivo pronto"}
          </span>
        )}
      </div>
      <input
        ref={ref}
        type="file"
        hidden
        accept={accept}
        onChange={async (e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (!f) return;
          setBusy(true);
          try {
            const up = await uploadFile(f, f.name);
            onChange({ ...value, headerFileId: up.fileId, headerPreview: format === "IMAGE" ? URL.createObjectURL(f) : null, params: { ...value.params, headerMedia: { fileId: up.fileId, filename: up.filename } } });
          } catch (err) {
            toast({ tone: "error", text: err instanceof Error ? err.message : "Falha ao enviar" });
          } finally {
            setBusy(false);
          }
        }}
      />
      {!value.headerFileId && (
        <input
          className={cx(inputCls, "mt-2")}
          placeholder="ou cole um link público (https://…)"
          value={link}
          onChange={(e) => {
            setLink(e.target.value);
            const l = e.target.value.trim();
            const ok = /^https:\/\//.test(l);
            // foto por link: a prévia mostra a própria foto
            onChange({ ...value, headerFileId: null, headerPreview: ok && format === "IMAGE" ? l : null, params: { ...value.params, headerMedia: ok ? { link: l } : null } });
          }}
          aria-label="Link do arquivo do cabeçalho"
        />
      )}
    </div>
  );
}

export function TemplatePreview({ components, params, contact, headerPreview, fields }: { components: WaTemplateComponent[]; params?: WaTemplateParams; contact?: ContactVars | null; headerPreview?: string | null; fields?: FieldLite[] }) {
  const shape = templateShape(components);
  const header = component(components, "HEADER");
  const body = component(components, "BODY");
  const footer = component(components, "FOOTER");
  const buttons = component(components, "BUTTONS")?.buttons ?? [];
  const fill = (text: string, keys: string[], list?: WaParam[]) => {
    let out = text;
    keys.forEach((k, i) => {
      out = out.replace(new RegExp(`\\{\\{\\s*${k}\\s*\\}\\}`, "g"), params ? resolve(list?.[i], contact ?? null, k, fields) : `{{${k}}}`);
    });
    return out;
  };
  return (
    <div className="ml-auto max-w-[320px] rounded-2xl rounded-tr-md bg-wa-out p-2.5 text-[13.5px] text-wa-out-text shadow-sm">
      {header?.format === "IMAGE" &&
        (headerPreview ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={headerPreview} alt="" className="mb-1.5 max-h-44 w-full rounded-lg object-cover" />
        ) : (
          <div className="mb-1.5 grid h-28 place-items-center rounded-lg bg-black/10">
            <ImageIcon className="h-7 w-7 opacity-50" />
          </div>
        ))}
      {header?.format === "VIDEO" && (
        <div className="mb-1.5 grid h-28 place-items-center rounded-lg bg-black/10">
          <Video className="h-7 w-7 opacity-50" />
        </div>
      )}
      {header?.format === "DOCUMENT" && (
        <div className="mb-1.5 flex items-center gap-2 rounded-lg bg-black/10 p-2.5">
          <FileText className="h-5 w-5 opacity-60" /> <span className="text-[12px] opacity-70">Documento</span>
        </div>
      )}
      {header?.format === "TEXT" && <p className="mb-1 font-semibold">{fill(header.text ?? "", shape.headerVars, params?.header)}</p>}
      <p className="whitespace-pre-wrap break-words">{fill(body?.text ?? "", shape.bodyVars, params?.body)}</p>
      {footer?.text && <p className="mt-1 text-[12px] opacity-60">{footer.text}</p>}
      {buttons.length > 0 && (
        <div className="mt-2 divide-y divide-black/10 border-t border-black/10">
          {buttons.map((b, i) => (
            <span key={i} className="flex items-center justify-center gap-1.5 py-1.5 font-semibold text-wa-read">
              {b.type === "URL" && <ExternalLink className="h-3.5 w-3.5" />}
              {b.text}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

/** Confere se dá para enviar (todas as variáveis com valor). Devolve a mensagem de erro ou null. */
export function templateProblem(tpl: TemplateLite | undefined | null, v: TemplateValue, contact: ContactVars | null): string | null {
  if (!tpl) return "Escolha um modelo";
  const comps = tpl.components as WaTemplateComponent[];
  const shape = templateShape(comps);
  if ((shape.headerFormat === "IMAGE" || shape.headerFormat === "VIDEO" || shape.headerFormat === "DOCUMENT") && !v.headerFileId && !v.params.headerMedia?.link) return "Escolha o arquivo do cabeçalho";
  const check = (list: WaParam[] | undefined, keys: string[]) => {
    for (let i = 0; i < keys.length; i++) {
      const p = list?.[i];
      if (!p) return `Preencha {{${keys[i]}}}`;
      if (p.kind === "text" && !p.value.trim()) return `Preencha {{${keys[i]}}}`;
      if (p.kind === "field" && !(contact ? contactField(p.field, contact).trim() : "") && !p.fallback?.trim() && !contact) return `Informe um valor padrão para {{${keys[i]}}} (alguns contatos podem não ter esse dado)`;
      if (p.kind === "field" && contact && !contactField(p.field, contact).trim() && !p.fallback?.trim()) return `O contato não tem esse dado: preencha o valor padrão de {{${keys[i]}}}`;
    }
    return null;
  };
  return check(v.params.header, shape.headerVars) ?? check(v.params.body, shape.bodyVars) ?? (() => {
    for (const i of shape.urlButtons) {
      const p = v.params.buttons?.[String(i)];
      if (!p || (p.kind === "text" && !p.value.trim())) return "Preencha o final do link do botão";
    }
    return null;
  })();
}
