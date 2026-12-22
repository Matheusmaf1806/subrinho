/**
 * Regras puras dos formulários da Meta (Lead Ads): ler o aviso do webhook e transformar as respostas em
 * nome, telefone, e-mail e perguntas com rótulo. Sem banco nem rede: testado em tests/whatsapp-leads.test.ts.
 */
import type { WaLeadAnswer, WaLeadQuestion } from "@/server/db/whatsapp-schema";
import { normalizeText, normalizeWaId } from "./rules";

export type LeadgenEvent = { leadgenId: string; pageId: string; formId: string | null; adId: string | null; at: Date };

/** Ids da Meta podem vir como número ou texto. */
const idOf = (v: unknown): string | null => {
  const s = typeof v === "string" ? v.trim() : typeof v === "number" && Number.isFinite(v) ? String(v) : "";
  return /^\d{1,30}$/.test(s) && s !== "0" ? s : null;
};

export function leadTime(v: unknown): Date | null {
  const d = typeof v === "number" || (typeof v === "string" && /^\d+$/.test(v)) ? new Date(Number(v) * 1000) : typeof v === "string" ? new Date(v) : null;
  return d && Number.isFinite(d.getTime()) && d.getTime() > 0 ? d : null;
}

/**
 * Os ids da Meta já passam de 2^53 em alguns objetos e vêm sem aspas no webhook: JSON.parse arredondaria
 * o número e o lead não seria encontrado. Põe aspas nos ids antes de ler.
 */
export function parseMetaJson(raw: string): unknown {
  return JSON.parse(raw.replace(/("(?:id|leadgen_id|page_id|form_id|ad_id|adgroup_id)"\s*:\s*)(\d+)/g, '$1"$2"'));
}

/** Leads avisados no POST da Meta (object "page", campo "leadgen"). Ignora o resto. */
export function parseLeadgen(body: unknown): LeadgenEvent[] {
  const b = body as { object?: unknown; entry?: unknown } | null;
  if (!b || b.object !== "page" || !Array.isArray(b.entry)) return [];
  const out: LeadgenEvent[] = [];
  for (const e of b.entry as { id?: unknown; changes?: unknown }[]) {
    if (!Array.isArray(e?.changes)) continue;
    for (const c of e.changes as { field?: unknown; value?: Record<string, unknown> }[]) {
      if (c?.field !== "leadgen" || !c.value) continue;
      const leadgenId = idOf(c.value.leadgen_id);
      const pageId = idOf(c.value.page_id) ?? idOf(e.id);
      if (!leadgenId || !pageId) continue;
      out.push({ leadgenId, pageId, formId: idOf(c.value.form_id), adId: idOf(c.value.ad_id), at: leadTime(c.value.created_time) ?? new Date() });
    }
  }
  return out;
}

export type LeadData = { name: string | null; email: string | null; phone: string | null; waId: string | null; answers: WaLeadAnswer[]; test: boolean };

type Kind = "name" | "first" | "last" | "email" | "phone" | null;

/** O que é cada campo padrão: pelo tipo da pergunta ou, sem ele, pelo nome do campo. */
function kindOf(key: string, type: string | undefined): Kind {
  const t = (type ?? "").toUpperCase();
  if (t && t !== "CUSTOM") {
    if (t === "FULL_NAME") return "name";
    if (t === "FIRST_NAME") return "first";
    if (t === "LAST_NAME") return "last";
    if (t === "EMAIL" || t === "WORK_EMAIL") return "email";
    if (t === "PHONE" || t === "PHONE_OTP" || t === "WORK_PHONE_NUMBER" || t === "WHATSAPP_NUMBER") return "phone";
    return null;
  }
  if (t === "CUSTOM") return null;
  const k = normalizeText(key).replace(/[_-]+/g, " ").trim();
  if (["full name", "nome completo", "nome", "name"].includes(k)) return "name";
  if (["first name", "primeiro nome"].includes(k)) return "first";
  if (["last name", "sobrenome"].includes(k)) return "last";
  if (["email", "e mail", "work email"].includes(k)) return "email";
  if (["phone number", "phone", "telefone", "numero de telefone", "celular", "whatsapp", "whatsapp number", "work phone number"].includes(k)) return "phone";
  return null;
}

/** "mais_de_r$_10_mil" → "Mais de r$ 10 mil" (quando a Meta manda a chave em vez do texto da opção). */
function prettify(v: string): string {
  if (!v.includes("_") || /\s/.test(v) || v.includes("@") || /^https?:/i.test(v)) return v;
  const s = v.replace(/_+/g, " ").trim();
  return s.charAt(0).toUpperCase() + s.slice(1);
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function readLead(fieldData: unknown, questions: WaLeadQuestion[] = []): LeadData {
  const byKey = new Map(questions.map((q) => [q.key, q]));
  const out: LeadData = { name: null, email: null, phone: null, waId: null, answers: [], test: false };
  let first = "";
  let last = "";
  const setPhone = (v: string) => {
    const waId = normalizeWaId(v);
    if (out.waId) return;
    if (waId || !out.phone) out.phone = v.slice(0, 60);
    if (waId) out.waId = waId;
  };
  for (const f of Array.isArray(fieldData) ? (fieldData as { name?: unknown; values?: unknown }[]) : []) {
    const key = typeof f?.name === "string" ? f.name : "";
    const values = (Array.isArray(f?.values) ? f.values : []).filter((v) => typeof v === "string" || typeof v === "number").map((v) => String(v).trim()).filter(Boolean);
    if (!key || !values.length) continue;
    if (values.some((v) => /^<test lead:/i.test(v))) out.test = true;
    const q = byKey.get(key);
    const kind = kindOf(key, q?.type);
    const v = values[0];
    if (kind === "name") out.name = v.slice(0, 120);
    else if (kind === "first") first = v;
    else if (kind === "last") last = v;
    else if (kind === "email") {
      if (EMAIL.test(v)) out.email = v.toLowerCase().slice(0, 200);
    } else if (kind === "phone") setPhone(v);
    else {
      const label = (q?.label?.trim() || prettify(key)).slice(0, 300);
      const text = values.map((x) => q?.options?.find((o) => o.key === x || o.value === x)?.value ?? prettify(x)).join(", ").slice(0, 1000);
      out.answers.push({ key, label, value: text });
    }
  }
  if (!out.name) out.name = `${first} ${last}`.trim().slice(0, 120) || null;
  // telefone só numa pergunta própria ("Qual o seu WhatsApp?")
  if (!out.waId) for (const a of out.answers) if (/whats|telefone|celular/.test(normalizeText(a.label)) && normalizeWaId(a.value)) setPhone(a.value);
  return out;
}

/** Nome de campo do CRM a partir da pergunta: curto, sem cortar palavra no meio. */
export function fieldLabel(question: string): string {
  const s = question.replace(/\s+/g, " ").replace(/[?:]+\s*$/, "").trim();
  if (s.length <= 50) return s;
  const cut = s.slice(0, 50);
  return (cut.lastIndexOf(" ") > 20 ? cut.slice(0, cut.lastIndexOf(" ")) : cut).trim();
}

/** Campo padrão do CRM que a pergunta preenche, se houver (a validação do tipo é de quem grava). */
export function standardField(label: string): "destino" | "viajantes" | "orcamento" | "data_viagem" | null {
  const l = normalizeText(label);
  if (/\bdestinos?\b|para onde/.test(l)) return "destino";
  if (/quantas pessoas|numero de (pessoas|viajantes|passageiros)|quantos (viajantes|passageiros)/.test(l)) return "viajantes";
  if (/orcamento|investi(r|mento)/.test(l)) return "orcamento";
  if (/data da viagem/.test(l)) return "data_viagem";
  return null;
}

/** Texto do lead na conversa: o que a pessoa respondeu e de onde veio. */
export function leadNote(l: { formName: string | null; adName: string | null; campaignName: string | null; email: string | null; answers: WaLeadAnswer[] }): string {
  const lines = [`*Novo lead do formulário${l.formName ? ` ${l.formName}` : ""}*`];
  for (const a of l.answers) lines.push(`${a.label.replace(/[:\s]+$/, "")}${/\?$/.test(a.label.trim()) ? "" : ":"} ${a.value}`);
  if (l.email) lines.push(`E-mail: ${l.email}`);
  if (l.adName) lines.push(`Anúncio: ${l.adName}`);
  if (l.campaignName) lines.push(`Campanha: ${l.campaignName}`);
  return lines.join("\n");
}

/** Espera até a próxima tentativa: 1 min, 5 min, 15 min, 1 h e depois a cada 6 h. */
export function retryDelayMs(attempt: number): number {
  return [60_000, 300_000, 900_000, 3_600_000][attempt - 1] ?? 21_600_000;
}
/** ~7 dias tentando antes de desistir (a Meta guarda o lead por 90 dias, e o botão Tentar de novo continua valendo). */
export const MAX_LEAD_ATTEMPTS = 30;
