/**
 * Cadastros do WhatsApp da agência (feitos pelo gerente): configurações de atendimento do número,
 * etiquetas, funil, campos, respostas rápidas, equipes, automações, disparos e a lista de contatos.
 * Tudo é escopado pela agência: um id de outra agência é tratado como "não encontrado".
 */
import { and, asc, count, desc, eq, ilike, inArray, isNull, or, sql, type SQL } from "drizzle-orm";
import { db } from "@/server/db";
import { affiliateUsers } from "@/server/db/schema";
import {
  waAccounts,
  waAutomationRuns,
  waAutomations,
  waBroadcastRecipients,
  waBroadcasts,
  waContacts,
  waContactTags,
  waConversations,
  waFields,
  waSnippets,
  waStages,
  waTags,
  waTeamMembers,
  waTeams,
  waTemplates,
  type WaAudience,
  type WaBusinessHours,
  type WaStep,
  type WaTemplateParams,
  type WaTrigger,
} from "@/server/db/whatsapp-schema";
import { assertSteps, stopRuns } from "./automations";
import { commentStats } from "./instagram-comments";
import { IG_COMMENT_SEND_STEPS, normalizeCommentTrigger } from "./instagram-rules";
import { scheduleBroadcast, startBroadcast } from "./broadcasts";
import { formatPhone, keywordList } from "./rules";
import { clientFor, publish, WaError } from "./store";
import { templateName } from "./template-build";

const HEX = /^#[0-9a-f]{6}$/i;
const UUID = /^[0-9a-f-]{36}$/i;

function color(v: string | null | undefined, fallback: string) {
  const c = (v ?? "").trim();
  if (!c) return fallback;
  if (!HEX.test(c)) throw new WaError("Cor inválida (use o formato #RRGGBB)");
  return c.toUpperCase();
}

function name(v: string | null | undefined, what: string, max = 60) {
  const s = (v ?? "").replace(/\s+/g, " ").trim();
  if (!s) throw new WaError(`Dê um nome para ${what}`);
  if (s.length > max) throw new WaError(`Nome muito longo (até ${max} caracteres)`);
  return s;
}

async function touch(affiliateId: string) {
  await db.transaction((tx) => publish(tx, affiliateId, null, "account"));
}

function unique(e: unknown, msg: string): never {
  if (e && typeof e === "object" && "code" in e && (e as { code?: string }).code === "23505") throw new WaError(msg);
  const cause = (e as { cause?: { code?: string } })?.cause;
  if (cause?.code === "23505") throw new WaError(msg);
  throw e;
}

// ───────────── Número: atendimento ─────────────

export type AccountSettings = {
  label?: string | null;
  timezone?: string;
  businessHours?: WaBusinessHours;
  welcomeEnabled?: boolean;
  welcomeText?: string | null;
  awayEnabled?: boolean;
  awayText?: string | null;
  awayCooldownMinutes?: number;
  autoCloseHours?: number;
  autoAssign?: "NONE" | "ROUND_ROBIN" | "LEAST_OPEN";
  autoAssignTeamId?: string | null;
  agentVisibility?: "ALL" | "MINE";
  optOutKeywords?: string;
  optOutReply?: string | null;
  optInKeywords?: string;
  optInReply?: string | null;
  sendRatePerMinute?: number;
  csatEnabled?: boolean;
  csatQuestion?: string;
  csatAskComment?: boolean;
  csatThanks?: string;
  aiEnabled?: boolean;
  aiName?: string;
  aiInstructions?: string | null;
  aiKnowledge?: string | null;
  aiMode?: "ALWAYS" | "OUT_OF_HOURS" | "UNASSIGNED";
  aiHandoffKeywords?: string;
  aiMaxReplies?: number;
  aiHandoffTeamId?: string | null;
  callIconVisible?: boolean;
  coexistence?: boolean;
};

export function validTimezone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat("pt-BR", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

/** Faixas de cada dia: de/até em minutos, sem sobreposição, até 3 por dia. */
export function cleanHours(h: WaBusinessHours): WaBusinessHours {
  const out: WaBusinessHours = {};
  for (const day of ["0", "1", "2", "3", "4", "5", "6"]) {
    const ranges = (h[day] ?? []).filter((r) => r && Number.isFinite(r.from) && Number.isFinite(r.to));
    if (!ranges.length) continue;
    if (ranges.length > 3) throw new WaError("Até 3 faixas de horário por dia");
    const sorted = [...ranges].sort((a, b) => a.from - b.from);
    for (let i = 0; i < sorted.length; i++) {
      const r = sorted[i];
      if (r.from < 0 || r.to > 1440 || r.from >= r.to) throw new WaError("Horário inválido: o fim precisa ser depois do início");
      if (i > 0 && r.from < sorted[i - 1].to) throw new WaError("Faixas de horário do mesmo dia se sobrepõem");
    }
    out[day] = sorted.map((r) => ({ from: Math.round(r.from), to: Math.round(r.to) }));
  }
  return out;
}

export async function updateAccountSettings(affiliateId: string, accountId: string, s: AccountSettings): Promise<void> {
  const [acc] = await db.select().from(waAccounts).where(and(eq(waAccounts.id, accountId), eq(waAccounts.affiliateId, affiliateId)));
  if (!acc) throw new WaError("Número não encontrado");
  const patch: Partial<typeof waAccounts.$inferInsert> = { updatedAt: new Date() };
  if (s.label !== undefined) patch.label = s.label?.trim().slice(0, 60) || null;
  if (s.timezone !== undefined) {
    if (!validTimezone(s.timezone)) throw new WaError("Fuso horário inválido");
    patch.timezone = s.timezone;
  }
  if (s.businessHours) patch.businessHours = cleanHours(s.businessHours);
  if (s.welcomeEnabled !== undefined) patch.welcomeEnabled = s.welcomeEnabled;
  if (s.welcomeText !== undefined) patch.welcomeText = s.welcomeText?.trim().slice(0, 4096) || null;
  if (s.awayEnabled !== undefined) patch.awayEnabled = s.awayEnabled;
  if (s.awayText !== undefined) patch.awayText = s.awayText?.trim().slice(0, 4096) || null;
  if ((s.welcomeEnabled ?? false) && !(s.welcomeText ?? "").trim()) throw new WaError("Escreva a mensagem de boas-vindas ou desligue-a");
  if ((s.awayEnabled ?? false) && !(s.awayText ?? "").trim()) throw new WaError("Escreva a mensagem de ausência ou desligue-a");
  if (s.awayCooldownMinutes !== undefined) {
    if (!(s.awayCooldownMinutes >= 0 && s.awayCooldownMinutes <= 10_080)) throw new WaError("Intervalo da mensagem de ausência inválido");
    patch.awayCooldownMinutes = Math.round(s.awayCooldownMinutes);
  }
  if (s.autoCloseHours !== undefined) {
    if (!(s.autoCloseHours >= 0 && s.autoCloseHours <= 720)) throw new WaError("Fechamento automático: de 0 (nunca) a 720 horas");
    patch.autoCloseHours = Math.round(s.autoCloseHours);
  }
  if (s.autoAssign !== undefined) {
    if (!["NONE", "ROUND_ROBIN", "LEAST_OPEN"].includes(s.autoAssign)) throw new WaError("Distribuição inválida");
    patch.autoAssign = s.autoAssign;
  }
  if (s.autoAssignTeamId !== undefined) {
    if (s.autoAssignTeamId) {
      const [t] = await db.select({ id: waTeams.id }).from(waTeams).where(and(eq(waTeams.id, s.autoAssignTeamId), eq(waTeams.affiliateId, affiliateId)));
      if (!t) throw new WaError("Equipe não encontrada");
    }
    patch.autoAssignTeamId = s.autoAssignTeamId || null;
  }
  if (s.agentVisibility !== undefined) {
    if (!["ALL", "MINE"].includes(s.agentVisibility)) throw new WaError("Visibilidade inválida");
    patch.agentVisibility = s.agentVisibility;
  }
  if (s.optOutKeywords !== undefined) {
    if (!keywordList(s.optOutKeywords).length) throw new WaError("Informe pelo menos uma palavra de descadastro (ex.: SAIR)");
    patch.optOutKeywords = s.optOutKeywords.trim().slice(0, 500);
  }
  if (s.optOutReply !== undefined) patch.optOutReply = s.optOutReply?.trim().slice(0, 1024) || null;
  if (s.optInKeywords !== undefined) patch.optInKeywords = s.optInKeywords.trim().slice(0, 500);
  if (s.optInReply !== undefined) patch.optInReply = s.optInReply?.trim().slice(0, 1024) || null;
  if (s.optInKeywords !== undefined && s.optOutKeywords !== undefined) {
    const out = new Set(keywordList(s.optOutKeywords));
    if (keywordList(s.optInKeywords).some((k) => out.has(k))) throw new WaError("Uma palavra não pode servir para sair e voltar ao mesmo tempo");
  }
  if (s.sendRatePerMinute !== undefined) {
    if (!(s.sendRatePerMinute >= 1 && s.sendRatePerMinute <= 1000)) throw new WaError("Ritmo de envio: de 1 a 1000 mensagens por minuto");
    patch.sendRatePerMinute = Math.round(s.sendRatePerMinute);
  }
  // pesquisa de satisfação
  if (s.csatEnabled !== undefined) patch.csatEnabled = s.csatEnabled;
  if (s.csatQuestion !== undefined) {
    const q = s.csatQuestion.trim();
    if (!q || q.length > 1024) throw new WaError("Escreva a pergunta da pesquisa (até 1.024 caracteres)");
    patch.csatQuestion = q;
  }
  if (s.csatAskComment !== undefined) patch.csatAskComment = s.csatAskComment;
  if (s.csatThanks !== undefined) patch.csatThanks = s.csatThanks.trim().slice(0, 1024) || "Obrigado pela avaliação!";
  // agente de IA
  if (s.aiEnabled !== undefined) patch.aiEnabled = s.aiEnabled;
  if (s.aiName !== undefined) patch.aiName = s.aiName.trim().slice(0, 40) || "Assistente virtual";
  if (s.aiInstructions !== undefined) patch.aiInstructions = s.aiInstructions?.trim().slice(0, 8000) || null;
  if (s.aiKnowledge !== undefined) patch.aiKnowledge = s.aiKnowledge?.trim().slice(0, 60_000) || null;
  if (s.aiMode !== undefined) {
    if (!["ALWAYS", "OUT_OF_HOURS", "UNASSIGNED"].includes(s.aiMode)) throw new WaError("Quando a IA atende: opção inválida");
    patch.aiMode = s.aiMode;
  }
  if (s.aiHandoffKeywords !== undefined) patch.aiHandoffKeywords = s.aiHandoffKeywords.trim().slice(0, 500);
  if (s.aiMaxReplies !== undefined) {
    if (!(s.aiMaxReplies >= 1 && s.aiMaxReplies <= 50)) throw new WaError("Respostas da IA por atendimento: de 1 a 50");
    patch.aiMaxReplies = Math.round(s.aiMaxReplies);
  }
  if (s.aiHandoffTeamId !== undefined) {
    if (s.aiHandoffTeamId) {
      const [t] = await db.select({ id: waTeams.id }).from(waTeams).where(and(eq(waTeams.id, s.aiHandoffTeamId), eq(waTeams.affiliateId, affiliateId)));
      if (!t) throw new WaError("Equipe não encontrada");
    }
    patch.aiHandoffTeamId = s.aiHandoffTeamId || null;
  }
  if (s.aiEnabled && !(s.aiInstructions ?? "").trim() && !(s.aiKnowledge ?? "").trim()) throw new WaError("Conte para a IA o que ela precisa saber (instruções ou base de conhecimento) antes de ligar");
  if (s.callIconVisible !== undefined) patch.callIconVisible = s.callIconVisible;
  if (s.coexistence !== undefined && acc.channel !== "INSTAGRAM") {
    patch.coexistence = s.coexistence;
    // a Meta não liga chamadas em número com coexistência: desliga lá também (sem travar se ela recusar)
    if (s.coexistence && acc.callingEnabled) {
      patch.callingEnabled = false;
      await clientFor(acc)
        .updateSettings({ calling: { status: "DISABLED" } })
        .catch(() => null);
    }
  }
  await db.update(waAccounts).set(patch).where(eq(waAccounts.id, accountId));
  await touch(affiliateId);
}

export async function setAccountEnabled(affiliateId: string, accountId: string, enabled: boolean): Promise<void> {
  const [acc] = await db.select().from(waAccounts).where(and(eq(waAccounts.id, accountId), eq(waAccounts.affiliateId, affiliateId)));
  if (!acc) throw new WaError("Número não encontrado");
  await db
    .update(waAccounts)
    .set({ status: enabled ? "PENDING" : "DISABLED", statusDetail: enabled ? "Teste a conexão para voltar a usar" : "Desligado pela agência", updatedAt: new Date() })
    .where(eq(waAccounts.id, accountId));
  await touch(affiliateId);
}

/** Remove a conexão e tudo que é dela (conversas, mensagens, modelos). Os contatos ficam. */
export async function deleteAccount(affiliateId: string, accountId: string): Promise<void> {
  const r = await db.delete(waAccounts).where(and(eq(waAccounts.id, accountId), eq(waAccounts.affiliateId, affiliateId))).returning({ id: waAccounts.id });
  if (!r.length) throw new WaError("Número não encontrado");
  await touch(affiliateId);
}

export async function listAccounts(affiliateId: string) {
  return db.select().from(waAccounts).where(eq(waAccounts.affiliateId, affiliateId)).orderBy(asc(waAccounts.createdAt));
}

// ───────────── Etiquetas ─────────────

export async function saveTag(affiliateId: string, input: { id?: string | null; name: string; color?: string | null }): Promise<string> {
  const n = name(input.name, "a etiqueta", 40);
  const c = color(input.color, "#0EA5E9");
  try {
    if (input.id) {
      const r = await db.update(waTags).set({ name: n, color: c }).where(and(eq(waTags.id, input.id), eq(waTags.affiliateId, affiliateId))).returning({ id: waTags.id });
      if (!r.length) throw new WaError("Etiqueta não encontrada");
      await touch(affiliateId);
      return r[0].id;
    }
    const [t] = await db.insert(waTags).values({ affiliateId, name: n, color: c }).returning({ id: waTags.id });
    await touch(affiliateId);
    return t.id;
  } catch (e) {
    unique(e, "Já existe uma etiqueta com esse nome");
  }
}

export async function deleteTag(affiliateId: string, id: string): Promise<void> {
  const used = await db.select({ id: waAutomations.id, name: waAutomations.name, trigger: waAutomations.trigger, steps: waAutomations.steps }).from(waAutomations).where(eq(waAutomations.affiliateId, affiliateId));
  const inUse = used.find((a) => (a.trigger.type === "TAG_ADDED" && a.trigger.tagId === id) || a.steps.some((s) => ("tagId" in s && s.tagId === id) || (s.type === "CONDITION" && s.all.some((c) => c.field === "tag" && c.tagId === id))));
  if (inUse) throw new WaError(`A etiqueta está em uso na automação "${inUse.name}"`);
  const r = await db.delete(waTags).where(and(eq(waTags.id, id), eq(waTags.affiliateId, affiliateId))).returning({ id: waTags.id });
  if (!r.length) throw new WaError("Etiqueta não encontrada");
  await touch(affiliateId);
}

// ───────────── Funil (etapas do ciclo de vida) ─────────────

export async function saveStage(affiliateId: string, input: { id?: string | null; name: string; color?: string | null; isLost?: boolean }): Promise<string> {
  const n = name(input.name, "a etapa", 40);
  const c = color(input.color, "#64748B");
  if (input.id) {
    const r = await db
      .update(waStages)
      .set({ name: n, color: c, isLost: !!input.isLost })
      .where(and(eq(waStages.id, input.id), eq(waStages.affiliateId, affiliateId)))
      .returning({ id: waStages.id });
    if (!r.length) throw new WaError("Etapa não encontrada");
    await touch(affiliateId);
    return r[0].id;
  }
  const [{ n: total }] = await db.select({ n: count() }).from(waStages).where(eq(waStages.affiliateId, affiliateId));
  if (total >= 20) throw new WaError("Máximo de 20 etapas no funil");
  const [s] = await db.insert(waStages).values({ affiliateId, name: n, color: c, isLost: !!input.isLost, position: total, isDefault: total === 0 }).returning({ id: waStages.id });
  await touch(affiliateId);
  return s.id;
}

export async function moveStage(affiliateId: string, id: string, dir: -1 | 1): Promise<void> {
  const stages = await db.select().from(waStages).where(eq(waStages.affiliateId, affiliateId)).orderBy(asc(waStages.position), asc(waStages.createdAt));
  const i = stages.findIndex((s) => s.id === id);
  const j = i + dir;
  if (i < 0) throw new WaError("Etapa não encontrada");
  if (j < 0 || j >= stages.length) return;
  [stages[i], stages[j]] = [stages[j], stages[i]];
  await db.transaction(async (tx) => {
    for (let k = 0; k < stages.length; k++) await tx.update(waStages).set({ position: k }).where(eq(waStages.id, stages[k].id));
  });
  await touch(affiliateId);
}

export async function setDefaultStage(affiliateId: string, id: string): Promise<void> {
  const [s] = await db.select({ id: waStages.id }).from(waStages).where(and(eq(waStages.id, id), eq(waStages.affiliateId, affiliateId)));
  if (!s) throw new WaError("Etapa não encontrada");
  await db.transaction(async (tx) => {
    await tx.update(waStages).set({ isDefault: false }).where(eq(waStages.affiliateId, affiliateId));
    await tx.update(waStages).set({ isDefault: true }).where(eq(waStages.id, id));
  });
  await touch(affiliateId);
}

export async function deleteStage(affiliateId: string, id: string, moveTo: string | null): Promise<void> {
  const stages = await db.select().from(waStages).where(eq(waStages.affiliateId, affiliateId));
  const st = stages.find((s) => s.id === id);
  if (!st) throw new WaError("Etapa não encontrada");
  if (stages.length <= 1) throw new WaError("O funil precisa de pelo menos uma etapa");
  if (moveTo && (moveTo === id || !stages.some((s) => s.id === moveTo))) throw new WaError("Escolha outra etapa para os contatos");
  const used = await db.select({ name: waAutomations.name, trigger: waAutomations.trigger, steps: waAutomations.steps }).from(waAutomations).where(eq(waAutomations.affiliateId, affiliateId));
  const inUse = used.find((a) => (a.trigger.type === "STAGE_CHANGED" && a.trigger.stageId === id) || a.steps.some((s) => (s.type === "SET_STAGE" && s.stageId === id) || (s.type === "CONDITION" && s.all.some((c) => c.field === "stage" && c.stageId === id))));
  if (inUse) throw new WaError(`A etapa está em uso na automação "${inUse.name}"`);
  await db.transaction(async (tx) => {
    await tx.update(waContacts).set({ stageId: moveTo }).where(and(eq(waContacts.affiliateId, affiliateId), eq(waContacts.stageId, id)));
    await tx.delete(waStages).where(eq(waStages.id, id));
    if (st.isDefault) {
      const next = stages.find((s) => s.id !== id);
      if (next) await tx.update(waStages).set({ isDefault: true }).where(eq(waStages.id, moveTo ?? next.id));
    }
  });
  await touch(affiliateId);
}

// ───────────── Campos personalizados ─────────────

export const FIELD_TYPES: Record<string, string> = { TEXT: "Texto", NUMBER: "Número", DATE: "Data", LIST: "Lista", CHECKBOX: "Sim ou não", EMAIL: "E-mail", URL: "Link" };

export function fieldKey(label: string): string {
  return templateName(label).slice(0, 40);
}

export async function saveField(affiliateId: string, input: { id?: string | null; label: string; type: string; options?: string[] }): Promise<string> {
  const label = name(input.label, "o campo", 50);
  if (!FIELD_TYPES[input.type]) throw new WaError("Tipo de campo inválido");
  const options = input.type === "LIST" ? [...new Set((input.options ?? []).map((o) => o.trim()).filter(Boolean))].slice(0, 50) : [];
  if (input.type === "LIST" && options.length < 2) throw new WaError("Uma lista precisa de pelo menos 2 opções");
  if (input.id) {
    const r = await db.update(waFields).set({ label, type: input.type, options }).where(and(eq(waFields.id, input.id), eq(waFields.affiliateId, affiliateId))).returning({ id: waFields.id });
    if (!r.length) throw new WaError("Campo não encontrado");
    await touch(affiliateId);
    return r[0].id;
  }
  const key = fieldKey(label);
  if (!key) throw new WaError("Use letras ou números no nome do campo");
  const [{ n: total }] = await db.select({ n: count() }).from(waFields).where(eq(waFields.affiliateId, affiliateId));
  if (total >= 50) throw new WaError("Máximo de 50 campos");
  try {
    const [f] = await db.insert(waFields).values({ affiliateId, key, label, type: input.type, options, position: total }).returning({ id: waFields.id });
    await touch(affiliateId);
    return f.id;
  } catch (e) {
    unique(e, "Já existe um campo com esse nome");
  }
}

export async function deleteField(affiliateId: string, id: string): Promise<void> {
  const [f] = await db.select().from(waFields).where(and(eq(waFields.id, id), eq(waFields.affiliateId, affiliateId)));
  if (!f) throw new WaError("Campo não encontrado");
  const used = await db.select({ name: waAutomations.name, steps: waAutomations.steps }).from(waAutomations).where(eq(waAutomations.affiliateId, affiliateId));
  const inUse = used.find((a) => a.steps.some((s) => (s.type === "SET_FIELD" && s.key === f.key) || (s.type === "CONDITION" && s.all.some((c) => c.field === "custom" && c.key === f.key))));
  if (inUse) throw new WaError(`O campo está em uso na automação "${inUse.name}"`);
  await db.transaction(async (tx) => {
    await tx.delete(waFields).where(eq(waFields.id, id));
    await tx.execute(sql`update wa_contacts set custom = custom - ${f.key} where affiliate_id = ${affiliateId} and custom ? ${f.key}`);
  });
  await touch(affiliateId);
}

// ───────────── Respostas rápidas ─────────────

export async function saveSnippet(affiliateId: string, input: { id?: string | null; shortcut: string; title: string; body: string; fileId?: string | null }): Promise<string> {
  const shortcut = input.shortcut.trim().replace(/^\//, "").toLowerCase();
  if (!/^[a-z0-9_-]{2,30}$/.test(shortcut)) throw new WaError("Atalho: de 2 a 30 letras minúsculas, números, - ou _ (sem espaço)");
  const title = name(input.title, "a resposta", 60);
  const body = (input.body ?? "").trim();
  if (!body) throw new WaError("Escreva o texto da resposta");
  if (body.length > 4096) throw new WaError("Texto muito longo (até 4096 caracteres, limite do WhatsApp)");
  try {
    if (input.id) {
      const r = await db
        .update(waSnippets)
        .set({ shortcut, title, body, fileId: input.fileId ?? null, updatedAt: new Date() })
        .where(and(eq(waSnippets.id, input.id), eq(waSnippets.affiliateId, affiliateId)))
        .returning({ id: waSnippets.id });
      if (!r.length) throw new WaError("Resposta não encontrada");
      await touch(affiliateId);
      return r[0].id;
    }
    const [s] = await db.insert(waSnippets).values({ affiliateId, shortcut, title, body, fileId: input.fileId ?? null }).returning({ id: waSnippets.id });
    await touch(affiliateId);
    return s.id;
  } catch (e) {
    unique(e, `Já existe uma resposta com o atalho /${shortcut}`);
  }
}

export async function deleteSnippet(affiliateId: string, id: string): Promise<void> {
  const r = await db.delete(waSnippets).where(and(eq(waSnippets.id, id), eq(waSnippets.affiliateId, affiliateId))).returning({ id: waSnippets.id });
  if (!r.length) throw new WaError("Resposta não encontrada");
  await touch(affiliateId);
}

// ───────────── Equipes ─────────────

export async function saveTeam(affiliateId: string, input: { id?: string | null; name: string; memberIds: string[] }): Promise<string> {
  const n = name(input.name, "a equipe", 40);
  const ids = [...new Set(input.memberIds.filter((x) => UUID.test(x)))];
  if (ids.length) {
    const ok = await db.select({ id: affiliateUsers.id }).from(affiliateUsers).where(and(eq(affiliateUsers.affiliateId, affiliateId), inArray(affiliateUsers.id, ids)));
    if (ok.length !== ids.length) throw new WaError("Usuário não encontrado na agência");
  }
  const id = await db.transaction(async (tx) => {
    let teamId = input.id ?? null;
    if (teamId) {
      const r = await tx.update(waTeams).set({ name: n }).where(and(eq(waTeams.id, teamId), eq(waTeams.affiliateId, affiliateId))).returning({ id: waTeams.id });
      if (!r.length) throw new WaError("Equipe não encontrada");
      await tx.delete(waTeamMembers).where(eq(waTeamMembers.teamId, teamId));
    } else {
      const [t] = await tx.insert(waTeams).values({ affiliateId, name: n }).returning({ id: waTeams.id });
      teamId = t.id;
    }
    if (ids.length) await tx.insert(waTeamMembers).values(ids.map((userId) => ({ teamId: teamId!, userId })));
    return teamId;
  });
  await touch(affiliateId);
  return id;
}

export async function deleteTeam(affiliateId: string, id: string): Promise<void> {
  await db.transaction(async (tx) => {
    const r = await tx.delete(waTeams).where(and(eq(waTeams.id, id), eq(waTeams.affiliateId, affiliateId))).returning({ id: waTeams.id });
    if (!r.length) throw new WaError("Equipe não encontrada");
    await tx.update(waConversations).set({ teamId: null }).where(eq(waConversations.teamId, id));
    await tx.update(waAccounts).set({ autoAssignTeamId: null }).where(eq(waAccounts.autoAssignTeamId, id));
    await tx.update(waAccounts).set({ aiHandoffTeamId: null }).where(eq(waAccounts.aiHandoffTeamId, id));
  });
  await touch(affiliateId);
}

// ───────────── Automações ─────────────

export type AutomationInput = {
  id?: string | null;
  name: string;
  accountId?: string | null;
  kind?: "FLOW" | "SEQUENCE";
  trigger: WaTrigger;
  steps: WaStep[];
  stopOnReply?: boolean;
  oncePerContact?: boolean;
  onlyBusinessHours?: boolean;
  active?: boolean;
};

async function assertRefs(affiliateId: string, a: AutomationInput) {
  const [tags, stages, templates, users, teams, fields] = await Promise.all([
    db.select({ id: waTags.id }).from(waTags).where(eq(waTags.affiliateId, affiliateId)),
    db.select({ id: waStages.id }).from(waStages).where(eq(waStages.affiliateId, affiliateId)),
    db.select({ id: waTemplates.id, accountId: waTemplates.accountId, status: waTemplates.status, name: waTemplates.name }).from(waTemplates).where(eq(waTemplates.affiliateId, affiliateId)),
    db.select({ id: affiliateUsers.id }).from(affiliateUsers).where(eq(affiliateUsers.affiliateId, affiliateId)),
    db.select({ id: waTeams.id }).from(waTeams).where(eq(waTeams.affiliateId, affiliateId)),
    db.select({ key: waFields.key }).from(waFields).where(eq(waFields.affiliateId, affiliateId)),
  ]);
  const has = (list: { id: string }[], id: string | undefined) => !!id && list.some((x) => x.id === id);
  const t = a.trigger;
  if (t.type === "TAG_ADDED" && !has(tags, t.tagId)) throw new WaError("Escolha a etiqueta do gatilho");
  if (t.type === "STAGE_CHANGED" && !has(stages, t.stageId)) throw new WaError("Escolha a etapa do gatilho");
  if (t.type === "KEYWORD") {
    const kw = (t.keywords ?? []).map((k) => k.trim()).filter(Boolean);
    if (!kw.length) throw new WaError("Informe pelo menos uma palavra-chave");
    t.keywords = kw.slice(0, 30);
    if (t.match !== "exact" && t.match !== "contains") t.match = "exact";
  }
  for (const s of a.steps) {
    if ((s.type === "ADD_TAG" || s.type === "REMOVE_TAG") && !has(tags, s.tagId)) throw new WaError("Etiqueta da etapa não encontrada");
    if (s.type === "SET_STAGE" && !has(stages, s.stageId)) throw new WaError("Etapa do funil não encontrada");
    if (s.type === "SET_FIELD" && !fields.some((f) => f.key === s.key)) throw new WaError("Campo da etapa não encontrado");
    if (s.type === "ASSIGN" && s.mode === "user" && !has(users, s.userId)) throw new WaError("Atendente da etapa não encontrado");
    if (s.type === "ASSIGN" && s.teamId && !has(teams, s.teamId)) throw new WaError("Equipe da etapa não encontrada");
    if (s.type === "SEND_TEMPLATE") {
      const tpl = templates.find((x) => x.id === s.templateId);
      if (!tpl) throw new WaError("Modelo da etapa não encontrado");
      if (a.accountId && tpl.accountId !== a.accountId) throw new WaError(`O modelo "${tpl.name}" é de outro número`);
    }
    if (s.type === "CONDITION")
      for (const c of s.all) {
        if (c.field === "tag" && !has(tags, c.tagId)) throw new WaError("Etiqueta da condição não encontrada");
        if (c.field === "stage" && !has(stages, c.stageId)) throw new WaError("Etapa da condição não encontrada");
        if (c.field === "custom" && !fields.some((f) => f.key === c.key)) throw new WaError("Campo da condição não encontrado");
      }
  }
}

export async function saveAutomation(affiliateId: string, userId: string, a: AutomationInput): Promise<string> {
  const n = name(a.name, "a automação", 80);
  const triggers = ["CONVERSATION_OPENED", "KEYWORD", "TAG_ADDED", "STAGE_CHANGED", "CONTACT_CREATED", "FORM_LEAD", "CONVERSATION_CLOSED", "MANUAL", "IG_COMMENT"];
  if (!a.trigger || !triggers.includes(a.trigger.type)) throw new WaError("Escolha o gatilho");
  assertSteps(a.steps);
  const comment = a.trigger.type === "IG_COMMENT";
  if (a.trigger.type === "IG_COMMENT") {
    // a resposta no Direct é a ação principal; as etapas (etiqueta, funil, atendente) são opcionais
    const r = normalizeCommentTrigger(a.trigger);
    if ("error" in r) throw new WaError(r.error);
    a.trigger = r.trigger;
    if (!a.accountId) throw new WaError("Escolha a conta do Instagram");
    if (a.steps.some((s) => IG_COMMENT_SEND_STEPS.includes(s.type)))
      throw new WaError("Depois da mensagem no Direct, o Instagram só deixa mandar outra quando a pessoa responder. Tire as etapas de envio: para continuar a conversa, use a IA ou uma automação de Palavra-chave.");
  } else if (!a.steps.length) throw new WaError("Adicione pelo menos uma etapa");
  if (a.accountId) {
    const [acc] = await db.select({ id: waAccounts.id, channel: waAccounts.channel }).from(waAccounts).where(and(eq(waAccounts.id, a.accountId), eq(waAccounts.affiliateId, affiliateId)));
    if (!acc) throw new WaError("Número não encontrado");
    if (comment && acc.channel !== "INSTAGRAM") throw new WaError("Comentário no Instagram precisa de uma conta do Instagram (ligue o Direct em Captação)");
  }
  await assertRefs(affiliateId, a);
  const values = {
    name: n,
    accountId: a.accountId || null,
    kind: a.kind === "SEQUENCE" ? "SEQUENCE" : "FLOW",
    trigger: a.trigger,
    steps: a.steps,
    stopOnReply: !!a.stopOnReply,
    oncePerContact: a.oncePerContact !== false,
    onlyBusinessHours: !!a.onlyBusinessHours,
    updatedAt: new Date(),
  };
  if (a.id) {
    const id = a.id;
    return db.transaction(async (tx) => {
      const [old] = await tx.select({ steps: waAutomations.steps }).from(waAutomations).where(and(eq(waAutomations.id, id), eq(waAutomations.affiliateId, affiliateId))).for("update");
      if (!old) throw new WaError("Automação não encontrada");
      await tx.update(waAutomations).set({ ...values, ...(a.active !== undefined ? { active: a.active } : {}) }).where(eq(waAutomations.id, id));
      // execuções em andamento guardam a posição da etapa: com as etapas mudadas, segue pela mesma etapa (pelo id)
      const oldIds = (old.steps ?? []).map((st) => st.id);
      const newIds = a.steps.map((st) => st.id);
      if (oldIds.join("|") !== newIds.join("|")) {
        const runs = await tx.select({ id: waAutomationRuns.id, stepIndex: waAutomationRuns.stepIndex }).from(waAutomationRuns).where(and(eq(waAutomationRuns.automationId, id), inArray(waAutomationRuns.status, ["RUNNING", "WAITING"])));
        for (const run of runs) {
          const at = newIds.indexOf(oldIds[run.stepIndex] ?? "");
          if (at >= 0) await tx.update(waAutomationRuns).set({ stepIndex: at }).where(eq(waAutomationRuns.id, run.id));
          else
            await tx
              .update(waAutomationRuns)
              .set({ status: "STOPPED", finishedAt: new Date(), lockedUntil: null, lastError: "A etapa em que estava foi apagada na edição da automação" })
              .where(eq(waAutomationRuns.id, run.id));
        }
      }
      return id;
    });
  }
  const [{ n: total }] = await db.select({ n: count() }).from(waAutomations).where(eq(waAutomations.affiliateId, affiliateId));
  if (total >= 100) throw new WaError("Máximo de 100 automações");
  const [r] = await db.insert(waAutomations).values({ affiliateId, createdById: userId, active: !!a.active, ...values }).returning({ id: waAutomations.id });
  return r.id;
}

export async function setAutomationActive(affiliateId: string, id: string, active: boolean): Promise<void> {
  const r = await db.update(waAutomations).set({ active, updatedAt: new Date() }).where(and(eq(waAutomations.id, id), eq(waAutomations.affiliateId, affiliateId))).returning({ id: waAutomations.id });
  if (!r.length) throw new WaError("Automação não encontrada");
  if (!active) await stopRuns(id, "Automação desligada");
}

export async function deleteAutomation(affiliateId: string, id: string): Promise<void> {
  const r = await db.delete(waAutomations).where(and(eq(waAutomations.id, id), eq(waAutomations.affiliateId, affiliateId))).returning({ id: waAutomations.id });
  if (!r.length) throw new WaError("Automação não encontrada");
}

export async function duplicateAutomation(affiliateId: string, userId: string, id: string): Promise<string> {
  const [a] = await db.select().from(waAutomations).where(and(eq(waAutomations.id, id), eq(waAutomations.affiliateId, affiliateId)));
  if (!a) throw new WaError("Automação não encontrada");
  const [r] = await db
    .insert(waAutomations)
    .values({ affiliateId, createdById: userId, name: `${a.name} (cópia)`.slice(0, 80), accountId: a.accountId, kind: a.kind, trigger: a.trigger, steps: a.steps, stopOnReply: a.stopOnReply, oncePerContact: a.oncePerContact, onlyBusinessHours: a.onlyBusinessHours, active: false })
    .returning({ id: waAutomations.id });
  return r.id;
}

export async function listAutomations(affiliateId: string) {
  const rows = await db.select().from(waAutomations).where(eq(waAutomations.affiliateId, affiliateId)).orderBy(desc(waAutomations.active), asc(waAutomations.name));
  const stats = await db
    .select({ automationId: waAutomationRuns.automationId, status: waAutomationRuns.status, n: count() })
    .from(waAutomationRuns)
    .where(eq(waAutomationRuns.affiliateId, affiliateId))
    .groupBy(waAutomationRuns.automationId, waAutomationRuns.status);
  const comments = await commentStats(rows.filter((a) => a.trigger?.type === "IG_COMMENT").map((a) => a.id));
  return rows.map((a) => {
    const s = stats.filter((x) => x.automationId === a.id);
    const by = (st: string[]) => s.filter((x) => st.includes(x.status)).reduce((acc, x) => acc + Number(x.n), 0);
    return { ...a, running: by(["RUNNING", "WAITING"]), done: by(["DONE"]), stopped: by(["STOPPED"]), failed: by(["FAILED"]), comments: comments.get(a.id) ?? null };
  });
}

export async function automationRuns(affiliateId: string, automationId: string, limit = 50) {
  return db
    .select({ id: waAutomationRuns.id, status: waAutomationRuns.status, stepIndex: waAutomationRuns.stepIndex, nextRunAt: waAutomationRuns.nextRunAt, startedAt: waAutomationRuns.startedAt, finishedAt: waAutomationRuns.finishedAt, lastError: waAutomationRuns.lastError, log: waAutomationRuns.log, conversationId: waAutomationRuns.conversationId, contactName: waContacts.name, profileName: waContacts.profileName, waId: waContacts.waId })
    .from(waAutomationRuns)
    .innerJoin(waContacts, eq(waContacts.id, waAutomationRuns.contactId))
    .where(and(eq(waAutomationRuns.affiliateId, affiliateId), eq(waAutomationRuns.automationId, automationId)))
    .orderBy(desc(waAutomationRuns.startedAt))
    .limit(limit);
}

// ───────────── Disparos ─────────────

export type BroadcastInput = {
  name: string;
  accountId: string;
  templateId: string;
  params: WaTemplateParams;
  audience: WaAudience;
  ratePerMinute?: number | null;
  /** ISO; vazio = começa agora. */
  scheduledAt?: string | null;
};

export async function createBroadcast(affiliateId: string, userId: string, input: BroadcastInput): Promise<{ id: string; total?: number; scheduled?: boolean }> {
  const n = name(input.name, "o disparo", 80);
  const [acc] = await db.select({ id: waAccounts.id }).from(waAccounts).where(and(eq(waAccounts.id, input.accountId), eq(waAccounts.affiliateId, affiliateId)));
  if (!acc) throw new WaError("Escolha o número que vai enviar");
  const [tpl] = await db.select({ id: waTemplates.id }).from(waTemplates).where(and(eq(waTemplates.id, input.templateId), eq(waTemplates.accountId, input.accountId)));
  if (!tpl) throw new WaError("Escolha um modelo aprovado deste número");
  const aud: WaAudience = {
    all: !!input.audience.all,
    tagIds: (input.audience.tagIds ?? []).filter((x) => UUID.test(x)),
    excludeTagIds: (input.audience.excludeTagIds ?? []).filter((x) => UUID.test(x)),
    stageIds: (input.audience.stageIds ?? []).filter((x) => UUID.test(x)),
    activeDays: input.audience.activeDays && input.audience.activeDays > 0 ? Math.min(365, Math.round(input.audience.activeDays)) : null,
  };
  const ids = [...aud.tagIds!, ...aud.excludeTagIds!];
  if (ids.length) {
    const ok = await db.select({ id: waTags.id }).from(waTags).where(and(eq(waTags.affiliateId, affiliateId), inArray(waTags.id, ids)));
    if (ok.length !== new Set(ids).size) throw new WaError("Etiqueta não encontrada");
  }
  if (aud.stageIds!.length) {
    const ok = await db.select({ id: waStages.id }).from(waStages).where(and(eq(waStages.affiliateId, affiliateId), inArray(waStages.id, aud.stageIds!)));
    if (ok.length !== aud.stageIds!.length) throw new WaError("Etapa não encontrada");
  }
  if (!aud.all && !aud.tagIds!.length && !aud.stageIds!.length && !aud.activeDays) throw new WaError("Escolha quem vai receber (todos, etiquetas, etapas ou contatos ativos)");
  const rate = input.ratePerMinute ? Math.round(input.ratePerMinute) : null;
  if (rate !== null && !(rate >= 1 && rate <= 1000)) throw new WaError("Ritmo: de 1 a 1000 por minuto");
  let at: Date | null = null;
  if (input.scheduledAt) {
    at = new Date(input.scheduledAt);
    if (Number.isNaN(at.getTime())) throw new WaError("Data do agendamento inválida");
    if (at.getTime() < Date.now() - 60_000) throw new WaError("O agendamento precisa ser no futuro");
  }
  const [b] = await db
    .insert(waBroadcasts)
    .values({ affiliateId, accountId: input.accountId, name: n, templateId: input.templateId, params: input.params ?? {}, audience: aud, ratePerMinute: rate, createdById: userId })
    .returning({ id: waBroadcasts.id });
  try {
    if (at && at.getTime() > Date.now() + 30_000) {
      await scheduleBroadcast(affiliateId, b.id, at);
      return { id: b.id, scheduled: true };
    }
    const r = await startBroadcast(affiliateId, b.id);
    return { id: b.id, total: r.total };
  } catch (e) {
    // não deixa rascunho órfão quando a validação falha
    await db.delete(waBroadcasts).where(and(eq(waBroadcasts.id, b.id), eq(waBroadcasts.status, "DRAFT")));
    throw e;
  }
}

export async function deleteBroadcast(affiliateId: string, id: string): Promise<void> {
  const [b] = await db.select({ status: waBroadcasts.status }).from(waBroadcasts).where(and(eq(waBroadcasts.id, id), eq(waBroadcasts.affiliateId, affiliateId)));
  if (!b) throw new WaError("Disparo não encontrado");
  if (["SENDING", "SCHEDULED", "PAUSED"].includes(b.status)) throw new WaError("Cancele o disparo antes de apagar");
  await db.delete(waBroadcasts).where(eq(waBroadcasts.id, id));
}

export async function listBroadcasts(affiliateId: string) {
  const rows = await db
    .select({ b: waBroadcasts, templateName: waTemplates.name, accountLabel: waAccounts.label, displayPhone: waAccounts.displayPhone })
    .from(waBroadcasts)
    .leftJoin(waTemplates, eq(waTemplates.id, waBroadcasts.templateId))
    .innerJoin(waAccounts, eq(waAccounts.id, waBroadcasts.accountId))
    .where(eq(waBroadcasts.affiliateId, affiliateId))
    .orderBy(desc(waBroadcasts.createdAt))
    .limit(100);
  const ids = rows.map((r) => r.b.id);
  const stats = ids.length
    ? await db
        .select({ id: waBroadcastRecipients.broadcastId, status: waBroadcastRecipients.status, replied: sql<number>`count(${waBroadcastRecipients.repliedAt})::int`, n: count() })
        .from(waBroadcastRecipients)
        .where(inArray(waBroadcastRecipients.broadcastId, ids))
        .groupBy(waBroadcastRecipients.broadcastId, waBroadcastRecipients.status)
    : [];
  return rows.map((r) => {
    const s = stats.filter((x) => x.id === r.b.id);
    const by = (st: string[]) => s.filter((x) => st.includes(x.status)).reduce((a, x) => a + Number(x.n), 0);
    const sent = by(["SENT", "DELIVERED", "READ"]);
    return {
      ...r.b,
      templateName: r.templateName,
      account: r.accountLabel || (r.displayPhone ? formatPhone(r.displayPhone.replace(/\D/g, "")) : "Número"),
      pending: by(["PENDING"]),
      sent,
      delivered: by(["DELIVERED", "READ"]),
      read: by(["READ"]),
      failed: by(["FAILED"]),
      skipped: by(["SKIPPED"]),
      replied: s.reduce((a, x) => a + Number(x.replied), 0),
    };
  });
}

export async function broadcastFailures(affiliateId: string, id: string) {
  return db
    .select({ name: waContacts.name, profileName: waContacts.profileName, waId: waContacts.waId, status: waBroadcastRecipients.status, error: waBroadcastRecipients.error })
    .from(waBroadcastRecipients)
    .innerJoin(waBroadcasts, eq(waBroadcasts.id, waBroadcastRecipients.broadcastId))
    .innerJoin(waContacts, eq(waContacts.id, waBroadcastRecipients.contactId))
    .where(and(eq(waBroadcasts.affiliateId, affiliateId), eq(waBroadcastRecipients.broadcastId, id), inArray(waBroadcastRecipients.status, ["FAILED", "SKIPPED"])))
    .limit(200);
}

// ───────────── Contatos (lista do CRM) ─────────────

export type ContactFilter = { q?: string; tagId?: string; stageId?: string; status?: "all" | "optedOut" | "blocked" | "noStage"; offset?: number; limit?: number };

export async function listContacts(affiliateId: string, f: ContactFilter) {
  const where: SQL[] = [eq(waContacts.affiliateId, affiliateId)];
  const term = f.q?.trim();
  if (term) {
    const like = `%${term.replace(/[%_\\]/g, "\\$&")}%`;
    const digits = term.replace(/\D/g, "");
    where.push(or(ilike(waContacts.name, like), ilike(waContacts.profileName, like), ilike(waContacts.email, like), ...(digits.length >= 4 ? [ilike(waContacts.waId, `%${digits}%`)] : []))!);
  }
  if (f.tagId && UUID.test(f.tagId)) where.push(sql`exists (select 1 from wa_contact_tags t where t.contact_id = ${waContacts.id} and t.tag_id = ${f.tagId}::uuid)`);
  if (f.stageId && UUID.test(f.stageId)) where.push(eq(waContacts.stageId, f.stageId));
  if (f.status === "optedOut") where.push(eq(waContacts.optedOut, true));
  if (f.status === "blocked") where.push(eq(waContacts.blocked, true));
  if (f.status === "noStage") where.push(isNull(waContacts.stageId));
  const limit = Math.min(f.limit ?? 50, 200);
  const rows = await db
    .select()
    .from(waContacts)
    .where(and(...where))
    .orderBy(desc(sql`coalesce(${waContacts.lastInboundAt}, ${waContacts.createdAt})`), desc(waContacts.id))
    .limit(limit + 1)
    .offset(f.offset ?? 0);
  const page = rows.slice(0, limit);
  const ids = page.map((c) => c.id);
  const tags = ids.length ? await db.select().from(waContactTags).where(inArray(waContactTags.contactId, ids)) : [];
  const convs = ids.length
    ? await db
        .select({ id: waConversations.id, contactId: waConversations.contactId, status: waConversations.status, assigneeId: waConversations.assigneeId, lastMessageAt: waConversations.lastMessageAt })
        .from(waConversations)
        .where(inArray(waConversations.contactId, ids))
        .orderBy(desc(waConversations.lastMessageAt))
    : [];
  const [{ n: total }] = await db.select({ n: count() }).from(waContacts).where(and(...where));
  return {
    total: Number(total),
    hasMore: rows.length > limit,
    rows: page.map((c) => ({
      id: c.id,
      name: c.name || c.profileName || formatPhone(c.waId),
      profileName: c.profileName,
      phone: formatPhone(c.waId),
      email: c.email,
      stageId: c.stageId,
      custom: c.custom,
      optedOut: c.optedOut,
      blocked: c.blocked,
      lastInboundAt: c.lastInboundAt?.toISOString() ?? null,
      createdAt: c.createdAt.toISOString(),
      tagIds: tags.filter((t) => t.contactId === c.id).map((t) => t.tagId),
      conversation: convs.find((x) => x.contactId === c.id) ?? null,
    })),
  };
}

/** CSV simples dos contatos (nome, telefone, e-mail, etapa, etiquetas, campos). */
export async function contactsCsv(affiliateId: string, f: ContactFilter): Promise<string> {
  const [stages, tags, fields] = await Promise.all([
    db.select().from(waStages).where(eq(waStages.affiliateId, affiliateId)),
    db.select().from(waTags).where(eq(waTags.affiliateId, affiliateId)),
    db.select().from(waFields).where(eq(waFields.affiliateId, affiliateId)).orderBy(asc(waFields.position)),
  ]);
  const esc = (v: string | null | undefined) => {
    const s = (v ?? "").replace(/^[=+\-@\t\r]/, "'$&");
    return /[";\n,]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const lines = [["Nome", "Telefone (com DDI)", "E-mail", "Etapa", "Etiquetas", "Descadastrado", ...fields.map((x) => x.label)].join(";")];
  for (let offset = 0; offset < 50_000; offset += 200) {
    const page = await listContacts(affiliateId, { ...f, offset, limit: 200 });
    for (const c of page.rows)
      lines.push(
        [
          esc(c.name),
          // "55 11 98765-4321": com espaço e hífen o Excel guarda como texto (só dígitos virava 5,51E+12)
          esc(formatPhone(c.phone.replace(/\D/g, "")).replace(/^\+/, "")),
          esc(c.email),
          esc(stages.find((s) => s.id === c.stageId)?.name),
          esc(c.tagIds.map((t) => tags.find((x) => x.id === t)?.name).filter(Boolean).join(", ")),
          c.optedOut ? "sim" : "não",
          ...fields.map((x) => esc(c.custom[x.key])),
        ].join(";"),
      );
    if (!page.hasMore) break;
  }
  return "\uFEFF" + lines.join("\r\n");
}
