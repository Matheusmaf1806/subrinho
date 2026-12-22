/**
 * Monta o envio de um modelo (template) aprovado: variáveis {{1}} ou {{nome}} no cabeçalho, corpo e
 * botões de URL, resolvidas com os dados do contato. Puro: usado pela caixa de entrada, automações e disparos.
 */
import type { WaParam, WaTemplateComponent, WaTemplateParams } from "@/server/db/whatsapp-schema";
import { contactField, type ContactVars } from "./rules";

/** Variáveis do texto na ordem em que aparecem, sem repetição: ["1","2"] ou ["nome","data"]. */
export function placeholders(text: string | null | undefined): string[] {
  const out: string[] = [];
  for (const m of (text ?? "").matchAll(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g)) if (!out.includes(m[1])) out.push(m[1]);
  return out;
}

export function isNamed(keys: string[]): boolean {
  return keys.some((k) => !/^\d+$/.test(k));
}

export function component(components: WaTemplateComponent[], type: WaTemplateComponent["type"]) {
  return components.find((c) => c.type === type);
}

export type TemplateShape = {
  headerFormat: string | null;
  headerVars: string[];
  bodyVars: string[];
  /** Índices dos botões de URL com variável. */
  urlButtons: number[];
  named: boolean;
};

export function templateShape(components: WaTemplateComponent[]): TemplateShape {
  const header = component(components, "HEADER");
  const body = component(components, "BODY");
  const buttons = component(components, "BUTTONS")?.buttons ?? [];
  const headerVars = header?.format === "TEXT" ? placeholders(header.text) : [];
  const bodyVars = placeholders(body?.text);
  return {
    headerFormat: header?.format ?? null,
    headerVars,
    bodyVars,
    urlButtons: buttons.map((b, i) => (b.type === "URL" && /\{\{/.test(b.url ?? "") ? i : -1)).filter((i) => i >= 0),
    named: isNamed([...headerVars, ...bodyVars]),
  };
}

export function resolveParam(p: WaParam | undefined, c: ContactVars): string {
  if (!p) return "";
  if (p.kind === "text") return p.value;
  const v = contactField(p.field, c).trim();
  return v || p.fallback || "";
}

export class TemplateParamError extends Error {}

function fill(text: string, keys: string[], values: string[]): string {
  let out = text;
  keys.forEach((k, i) => {
    out = out.replace(new RegExp(`\\{\\{\\s*${k}\\s*\\}\\}`, "g"), values[i] ?? "");
  });
  return out;
}

/** WhatsApp recusa variável vazia, com quebra de linha, tabulação ou mais de 4 espaços seguidos. */
function clean(v: string): string {
  return v.replace(/[\r\n\t]+/g, " ").replace(/ {4,}/g, "   ").trim();
}

export type BuiltTemplate = {
  /** Objeto "template" da Cloud API. */
  template: Record<string, unknown>;
  /** Texto final (para mostrar na conversa). */
  preview: string;
  headerText: string | null;
  footer: string | null;
  buttons: { type: string; text: string; url?: string }[];
};

export function buildTemplate(
  t: { name: string; language: string; components: WaTemplateComponent[] },
  params: WaTemplateParams,
  c: ContactVars,
  headerMedia?: { id?: string; link?: string; filename?: string } | null,
): BuiltTemplate {
  const shape = templateShape(t.components);
  const comps: Record<string, unknown>[] = [];
  const header = component(t.components, "HEADER");
  const body = component(t.components, "BODY");
  const footer = component(t.components, "FOOTER");
  const buttons = component(t.components, "BUTTONS")?.buttons ?? [];

  const val = (list: WaParam[] | undefined, keys: string[], where: string) =>
    keys.map((k, i) => {
      const v = clean(resolveParam(list?.[i], c));
      if (!v) throw new TemplateParamError(`Preencha a variável {{${k}}} do ${where}`);
      return v;
    });

  let headerText: string | null = null;
  if (header) {
    if (header.format === "TEXT") {
      const values = val(params.header, shape.headerVars, "cabeçalho");
      headerText = fill(header.text ?? "", shape.headerVars, values);
      if (values.length)
        comps.push({ type: "header", parameters: values.map((v, i) => ({ type: "text", text: v, ...(shape.named ? { parameter_name: shape.headerVars[i] } : {}) })) });
    } else if (header.format === "IMAGE" || header.format === "VIDEO" || header.format === "DOCUMENT") {
      const kind = header.format.toLowerCase();
      if (!headerMedia?.id && !headerMedia?.link) throw new TemplateParamError("Escolha o arquivo do cabeçalho do modelo");
      const media: Record<string, unknown> = headerMedia.id ? { id: headerMedia.id } : { link: headerMedia.link };
      if (kind === "document" && headerMedia.filename) media.filename = headerMedia.filename;
      comps.push({ type: "header", parameters: [{ type: kind, [kind]: media }] });
    }
  }

  const bodyValues = val(params.body, shape.bodyVars, "corpo");
  if (bodyValues.length)
    comps.push({ type: "body", parameters: bodyValues.map((v, i) => ({ type: "text", text: v, ...(shape.named ? { parameter_name: shape.bodyVars[i] } : {}) })) });

  const btnOut: BuiltTemplate["buttons"] = [];
  buttons.forEach((b, i) => {
    if (b.type === "URL" && /\{\{/.test(b.url ?? "")) {
      const v = clean(resolveParam(params.buttons?.[String(i)], c));
      if (!v) throw new TemplateParamError(`Preencha a variável do botão "${b.text}"`);
      comps.push({ type: "button", sub_type: "url", index: String(i), parameters: [{ type: "text", text: v }] });
      btnOut.push({ type: b.type, text: b.text, url: (b.url ?? "").replace(/\{\{\s*\w+\s*\}\}/, v) });
    } else btnOut.push({ type: b.type, text: b.text, url: b.url });
  });

  const bodyText = fill(body?.text ?? "", shape.bodyVars, bodyValues);
  return {
    template: { name: t.name, language: { code: t.language }, ...(comps.length ? { components: comps } : {}) },
    preview: [headerText ? `*${headerText}*` : null, bodyText, footer?.text ? `_${footer.text}_` : null].filter(Boolean).join("\n\n"),
    headerText,
    footer: footer?.text ?? null,
    buttons: btnOut,
  };
}

/** Prévia sem contato (na tela de modelos): mostra os exemplos ou o nome da variável. */
export function samplePreview(components: WaTemplateComponent[]): string {
  const body = component(components, "BODY");
  return (body?.text ?? "").replace(/\{\{\s*(\w+)\s*\}\}/g, (_m, k) => `[${k}]`);
}

/** Nome aceito pela Meta: minúsculas, números e _. */
export function templateName(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 512);
}
