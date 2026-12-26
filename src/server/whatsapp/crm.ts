/**
 * CRM do WhatsApp: contato, etiquetas, etapa do funil, campos personalizados e bloqueio. Cada mudança
 * vira evento na conversa mais recente (histórico) e pode disparar automações.
 */
import { and, desc, eq, sql } from "drizzle-orm";
import { db, type Tx } from "@/server/db";
import { waContacts, waContactTags, waConversations, waFields, waStages, waTags, type WaContact } from "@/server/db/whatsapp-schema";
import { addEvent, SYSTEM, type Actor } from "./inbox";
import { publish, WaError } from "./store";

type TriggerHook = (ev: { type: "TAG_ADDED"; tagId: string } | { type: "STAGE_CHANGED"; stageId: string }, ctx: { affiliateId: string; contactId: string; depth: number }) => Promise<void>;
let triggerHook: TriggerHook | null = null;
/** Ligado por automations.ts (evita import circular). */
export function onCrmTrigger(h: TriggerHook) {
  triggerHook = h;
}

async function latestConversation(tx: Tx, contactId: string) {
  const [c] = await tx.select().from(waConversations).where(eq(waConversations.contactId, contactId)).orderBy(desc(sql`coalesce(${waConversations.lastMessageAt}, ${waConversations.createdAt})`)).limit(1);
  return c ?? null;
}

async function contactOf(tx: Tx, affiliateId: string, contactId: string): Promise<WaContact> {
  const [c] = await tx.select().from(waContacts).where(and(eq(waContacts.id, contactId), eq(waContacts.affiliateId, affiliateId)));
  if (!c) throw new WaError("Contato não encontrado");
  return c;
}

async function logActivity(tx: Tx, contact: WaContact, text: string, actor: Actor) {
  const conv = await latestConversation(tx, contact.id);
  if (conv) {
    await addEvent(tx, conv, text, actor);
    await publish(tx, contact.affiliateId, conv.id, "message");
  }
  await publish(tx, contact.affiliateId, conv?.id ?? null, "contact");
}

export async function addTag(affiliateId: string, contactId: string, tagId: string, actor: Actor = SYSTEM, depth = 0): Promise<boolean> {
  const added = await db.transaction(async (tx) => {
    const c = await contactOf(tx, affiliateId, contactId);
    const [tag] = await tx.select().from(waTags).where(and(eq(waTags.id, tagId), eq(waTags.affiliateId, affiliateId)));
    if (!tag) throw new WaError("Etiqueta não encontrada");
    const [ins] = await tx.insert(waContactTags).values({ contactId, tagId }).onConflictDoNothing().returning();
    if (!ins) return false;
    await logActivity(tx, c, `${actor.name ?? "Sistema"} adicionou a etiqueta ${tag.name}`, actor);
    return true;
  });
  if (added && triggerHook) await triggerHook({ type: "TAG_ADDED", tagId }, { affiliateId, contactId, depth });
  return added;
}

export async function removeTag(affiliateId: string, contactId: string, tagId: string, actor: Actor = SYSTEM): Promise<void> {
  await db.transaction(async (tx) => {
    const c = await contactOf(tx, affiliateId, contactId);
    const [tag] = await tx.select().from(waTags).where(and(eq(waTags.id, tagId), eq(waTags.affiliateId, affiliateId)));
    const del = await tx.delete(waContactTags).where(and(eq(waContactTags.contactId, contactId), eq(waContactTags.tagId, tagId))).returning();
    if (del.length && tag) await logActivity(tx, c, `${actor.name ?? "Sistema"} removeu a etiqueta ${tag.name}`, actor);
  });
}

export async function setStage(affiliateId: string, contactId: string, stageId: string | null, actor: Actor = SYSTEM, depth = 0): Promise<void> {
  const changed = await db.transaction(async (tx) => {
    const c = await contactOf(tx, affiliateId, contactId);
    if (c.stageId === stageId) return false;
    let name = "sem etapa";
    if (stageId) {
      const [s] = await tx.select().from(waStages).where(and(eq(waStages.id, stageId), eq(waStages.affiliateId, affiliateId)));
      if (!s) throw new WaError("Etapa não encontrada");
      name = s.name;
    }
    await tx.update(waContacts).set({ stageId, updatedAt: new Date() }).where(eq(waContacts.id, contactId));
    await logActivity(tx, c, `${actor.name ?? "Sistema"} mudou a etapa do funil para ${name}`, actor);
    return true;
  });
  if (changed && stageId && triggerHook) await triggerHook({ type: "STAGE_CHANGED", stageId }, { affiliateId, contactId, depth });
}

export function validateField(type: string, value: string, options: string[]): string {
  const v = value.trim();
  if (!v) return "";
  switch (type) {
    case "NUMBER":
      if (!/^-?\d+([.,]\d+)?$/.test(v)) throw new WaError("Valor precisa ser um número");
      return v.replace(",", ".");
    case "DATE":
      if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) throw new WaError("Data inválida");
      return v;
    case "EMAIL":
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) throw new WaError("E-mail inválido");
      return v.toLowerCase();
    case "URL":
      if (!/^https?:\/\/\S+$/i.test(v)) throw new WaError("Link precisa começar com http:// ou https://");
      return v;
    case "LIST":
      if (!options.includes(v)) throw new WaError("Escolha uma das opções da lista");
      return v;
    case "CHECKBOX":
      return v === "true" || v === "on" || v === "1" || v === "sim" ? "true" : "false";
    default:
      return v.slice(0, 1000);
  }
}

export async function setField(affiliateId: string, contactId: string, key: string, value: string, actor: Actor = SYSTEM): Promise<void> {
  await db.transaction(async (tx) => {
    const c = await contactOf(tx, affiliateId, contactId);
    const [f] = await tx.select().from(waFields).where(and(eq(waFields.affiliateId, affiliateId), eq(waFields.key, key)));
    if (!f) throw new WaError("Campo não encontrado");
    const v = validateField(f.type, value, f.options);
    if ((c.custom[key] ?? "") === v) return;
    const custom = { ...c.custom };
    if (v) custom[key] = v;
    else delete custom[key];
    await tx.update(waContacts).set({ custom, updatedAt: new Date() }).where(eq(waContacts.id, contactId));
    await logActivity(tx, c, `${actor.name ?? "Sistema"} ${v ? `definiu ${f.label}: ${f.type === "CHECKBOX" ? (v === "true" ? "sim" : "não") : v}` : `limpou ${f.label}`}`, actor);
  });
}

export async function updateContact(affiliateId: string, contactId: string, patch: { name?: string | null; email?: string | null }, actor: Actor): Promise<void> {
  await db.transaction(async (tx) => {
    const c = await contactOf(tx, affiliateId, contactId);
    const set: Partial<WaContact> = {};
    if (patch.name !== undefined) set.name = patch.name?.trim().slice(0, 120) || null;
    if (patch.email !== undefined) {
      const e = patch.email?.trim().toLowerCase() || null;
      if (e && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) throw new WaError("E-mail inválido");
      set.email = e;
    }
    if (!Object.keys(set).length) return;
    await tx.update(waContacts).set({ ...set, updatedAt: new Date() }).where(eq(waContacts.id, contactId));
    const parts = [set.name !== undefined && set.name !== c.name ? `nome para ${set.name ?? "(vazio)"}` : null, set.email !== undefined && set.email !== c.email ? `e-mail para ${set.email ?? "(vazio)"}` : null].filter(Boolean);
    if (parts.length) await logActivity(tx, c, `${actor.name ?? "Sistema"} mudou ${parts.join(" e ")}`, actor);
  });
}

export async function setOptOut(affiliateId: string, contactId: string, optedOut: boolean, actor: Actor = SYSTEM, reason?: string): Promise<boolean> {
  return db.transaction(async (tx) => {
    const c = await contactOf(tx, affiliateId, contactId);
    if (c.optedOut === optedOut) return false;
    await tx.update(waContacts).set({ optedOut, optedOutAt: optedOut ? new Date() : null, updatedAt: new Date() }).where(eq(waContacts.id, contactId));
    if (optedOut) await tx.execute(sql`update wa_automation_runs set status = 'STOPPED', finished_at = now(), last_error = 'Contato descadastrado' where contact_id = ${contactId} and status in ('RUNNING','WAITING')`);
    await logActivity(tx, c, optedOut ? `Contato descadastrado de mensagens automáticas${reason ? ` (${reason})` : ""}` : `Contato voltou a receber mensagens automáticas${reason ? ` (${reason})` : ""}`, actor);
    return true;
  });
}

export async function setBlocked(affiliateId: string, contactId: string, blocked: boolean, actor: Actor): Promise<void> {
  await db.transaction(async (tx) => {
    const c = await contactOf(tx, affiliateId, contactId);
    if (c.blocked === blocked) return;
    await tx.update(waContacts).set({ blocked, updatedAt: new Date() }).where(eq(waContacts.id, contactId));
    if (blocked) {
      await tx.execute(sql`update wa_automation_runs set status = 'STOPPED', finished_at = now(), last_error = 'Contato bloqueado' where contact_id = ${contactId} and status in ('RUNNING','WAITING')`);
      await tx.update(waConversations).set({ status: "CLOSED", closedAt: new Date(), awaitingReply: false, unreadCount: 0 }).where(and(eq(waConversations.contactId, contactId), sql`${waConversations.status} <> 'CLOSED'`));
    }
    await logActivity(tx, c, `${actor.name ?? "Sistema"} ${blocked ? "bloqueou" : "desbloqueou"} o contato`, actor);
  });
}

/** Exclui o contato e todo o histórico (sem volta). */
export async function deleteContact(affiliateId: string, contactId: string): Promise<void> {
  await db.transaction(async (tx) => {
    const contact = await contactOf(tx, affiliateId, contactId);
    await tx.execute(sql`delete from wa_messages where contact_id = ${contactId}`);
    // comentários no Instagram: apaga o texto e o nome e guarda só os ids, para a automação não mandar de novo
    const igId = contact.waId.startsWith("ig:") ? contact.waId.slice(3) : null;
    await tx.execute(sql`update wa_ig_comments set text = '', username = null, dm_text = null, contact_id = null where affiliate_id = ${affiliateId} and (contact_id = ${contactId} or from_ig_id = ${igId})`);
    // respostas de formulário: apaga os dados e guarda só o id, para a conferência com a Meta não trazer a pessoa de volta
    await tx.execute(sql`update wa_leads set status = 'DELETED', raw = null, answers = '[]'::jsonb, name = null, email = null, phone = null, effects = null, contact_id = null where contact_id = ${contactId}`);
    await tx.delete(waContacts).where(eq(waContacts.id, contactId));
    await publish(tx, affiliateId, null, "contact");
  });
}

/** Etapas padrão do funil para agências de viagem (criadas na primeira visita). */
export const DEFAULT_STAGES = [
  { name: "Novo contato", color: "#64748B", isDefault: true },
  { name: "Interessado", color: "#0EA5E9" },
  { name: "Orçamento enviado", color: "#8B5CF6" },
  { name: "Negociando", color: "#F59E0B" },
  { name: "Cliente", color: "#10B981" },
  { name: "Perdido", color: "#EF4444", isLost: true },
];

export async function ensureDefaults(affiliateId: string): Promise<void> {
  const [has] = await db.select({ id: waStages.id }).from(waStages).where(eq(waStages.affiliateId, affiliateId)).limit(1);
  if (has) return;
  await db.transaction(async (tx) => {
    const lock = await tx.execute<{ ok: boolean }>(sql`select pg_try_advisory_xact_lock(hashtext(${"wa-defaults:" + affiliateId})) as ok`);
    if (!lock.rows[0]?.ok) return;
    const [again] = await tx.select({ id: waStages.id }).from(waStages).where(eq(waStages.affiliateId, affiliateId)).limit(1);
    if (again) return;
    await tx.insert(waStages).values(DEFAULT_STAGES.map((s, i) => ({ affiliateId, name: s.name, color: s.color, position: i, isDefault: !!s.isDefault, isLost: !!s.isLost })));
    await tx.insert(waTags).values([
      { affiliateId, name: "VIP", color: "#F59E0B" },
      { affiliateId, name: "Lua de mel", color: "#EC4899" },
      { affiliateId, name: "Família", color: "#10B981" },
      { affiliateId, name: "Internacional", color: "#0EA5E9" },
    ]).onConflictDoNothing();
    await tx.insert(waFields).values([
      { affiliateId, key: "destino", label: "Destino de interesse", type: "TEXT", position: 0 },
      { affiliateId, key: "data_viagem", label: "Data da viagem", type: "DATE", position: 1 },
      { affiliateId, key: "viajantes", label: "Número de viajantes", type: "NUMBER", position: 2 },
      { affiliateId, key: "orcamento", label: "Faixa de orçamento", type: "LIST", options: ["Até R$ 5 mil", "R$ 5 a 15 mil", "R$ 15 a 40 mil", "Acima de R$ 40 mil"], position: 3 },
    ]).onConflictDoNothing();
    await tx.execute(sql`insert into wa_snippets (affiliate_id, shortcut, title, body) values
      (${affiliateId}, 'ola', 'Saudação', 'Olá, {{primeiro_nome}}! Aqui é {{atendente}}, da {{agencia}}. Como posso ajudar na sua viagem?'),
      (${affiliateId}, 'orcamento', 'Pedir dados do orçamento', 'Para montar seu orçamento, me conte: destino, datas, quantas pessoas (adultos e crianças com idade) e se prefere hotel ou casa.'),
      (${affiliateId}, 'pix', 'Pagamento por PIX', 'Você pode pagar por PIX direto no link do seu pedido. Assim que o pagamento cair, a reserva é confirmada e você recebe o voucher.'),
      (${affiliateId}, 'obrigado', 'Encerramento', 'Obrigado pelo contato, {{primeiro_nome}}! Qualquer dúvida é só chamar por aqui. Boa viagem!')
      on conflict do nothing`);
  });
}
