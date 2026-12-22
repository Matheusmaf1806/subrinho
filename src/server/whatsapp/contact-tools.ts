/**
 * Ferramentas de base de contatos: importar planilha (CSV) e encontrar/mesclar contatos repetidos.
 * Os dois respeitam o isolamento por agência e deixam rastro no histórico da conversa.
 */
import { and, eq, inArray, sql } from "drizzle-orm";
import { db, type Tx } from "@/server/db";
import {
  waContacts,
  waContactTags,
  waConversations,
  waFields,
  waStages,
  waTags,
  type WaContact,
} from "@/server/db/whatsapp-schema";
import { addEvent, type Actor } from "./inbox";
import { brVariants, formatPhone, normalizeText, normalizeWaId } from "./rules";
import { publish, WaError } from "./store";

// ───────────── Importação ─────────────

export type ImportRow = {
  phone: string;
  name?: string;
  email?: string;
  tags?: string;
  stage?: string;
  optOut?: string;
  custom?: Record<string, string>;
};
export type ImportInput = {
  rows: ImportRow[];
  /** Etiquetas aplicadas a todos os importados. */
  tagIds?: string[];
  /** Etapa para quem for criado (a coluna "etapa" da planilha tem prioridade). */
  stageId?: string | null;
  /** O que fazer com quem já existe: SKIP não mexe, FILL só preenche o que está vazio, OVERWRITE troca pelo da planilha. */
  existing: "SKIP" | "FILL" | "OVERWRITE";
  defaultCountry?: string;
  /** A agência confirma que esses contatos aceitaram receber mensagens. */
  consent: boolean;
};
export type ImportResult = {
  created: number;
  updated: number;
  unchanged: number;
  invalid: { line: number; value: string; reason: string }[];
  tagsCreated: string[];
  unknownStages: string[];
};

export const IMPORT_MAX_ROWS = 5000;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const TAG_COLORS = [
  "#2563eb",
  "#16a34a",
  "#db2777",
  "#ea580c",
  "#7c3aed",
  "#0891b2",
  "#ca8a04",
];
const YES = new Set(["sim", "s", "yes", "y", "1", "true", "x", "verdadeiro"]);

export async function importContacts(
  affiliateId: string,
  actor: Actor,
  input: ImportInput,
): Promise<ImportResult> {
  if (!input.consent)
    throw new WaError(
      "Confirme que esses contatos aceitaram receber mensagens da agência no WhatsApp",
    );
  if (!Array.isArray(input.rows) || !input.rows.length)
    throw new WaError("A planilha está vazia");
  if (input.rows.length > IMPORT_MAX_ROWS)
    throw new WaError(
      `No máximo ${IMPORT_MAX_ROWS.toLocaleString("pt-BR")} linhas por vez. Divida a planilha.`,
    );
  const country = /^\d{1,3}$/.test(input.defaultCountry ?? "")
    ? input.defaultCountry!
    : "55";
  const mode =
    input.existing === "OVERWRITE" || input.existing === "SKIP"
      ? input.existing
      : "FILL";

  return db.transaction(async (tx) => {
    // uma conexão por transação: consultas em sequência (o pg não aceita duas ao mesmo tempo)
    const tags = await tx
      .select({ id: waTags.id, name: waTags.name })
      .from(waTags)
      .where(eq(waTags.affiliateId, affiliateId));
    const stages = await tx
      .select({
        id: waStages.id,
        name: waStages.name,
        isDefault: waStages.isDefault,
      })
      .from(waStages)
      .where(eq(waStages.affiliateId, affiliateId));
    const fields = await tx
      .select({ key: waFields.key })
      .from(waFields)
      .where(eq(waFields.affiliateId, affiliateId));
    const existing = await tx
      .select()
      .from(waContacts)
      .where(eq(waContacts.affiliateId, affiliateId));
    const forcedTags = (input.tagIds ?? []).filter((id) =>
      tags.some((t) => t.id === id),
    );
    const stageForNew =
      input.stageId && stages.some((s) => s.id === input.stageId)
        ? input.stageId
        : (stages.find((s) => s.isDefault)?.id ?? null);
    const tagByName = new Map(tags.map((t) => [normalizeText(t.name), t.id]));
    const stageByName = new Map(
      stages.map((s) => [normalizeText(s.name), s.id]),
    );
    const fieldKeys = new Set(fields.map((f) => f.key));
    const byWa = new Map<string, WaContact>();
    for (const c of existing)
      for (const v of brVariants(c.waId)) byWa.set(v, c);

    const res: ImportResult = {
      created: 0,
      updated: 0,
      unchanged: 0,
      invalid: [],
      tagsCreated: [],
      unknownStages: [],
    };
    const seen = new Set<string>();
    let colorIdx = tags.length;
    const fresh: { line: number; waId: string; tags: Set<string>; values: typeof waContacts.$inferInsert }[] = [];
    const links: { contactId: string; tagId: string }[] = [];

    for (let i = 0; i < input.rows.length; i++) {
      const r = input.rows[i];
      const line = i + 2; // linha 1 é o cabeçalho
      const waId = normalizeWaId(String(r.phone ?? ""), country);
      if (!waId) {
        res.invalid.push({
          line,
          value: String(r.phone ?? ""),
          reason: "Telefone inválido",
        });
        continue;
      }
      if (seen.has(waId)) {
        res.invalid.push({
          line,
          value: formatPhone(waId),
          reason: "Repetido na planilha",
        });
        continue;
      }
      for (const v of brVariants(waId)) seen.add(v);
      const name = r.name?.trim().slice(0, 120) || null;
      let email = r.email?.trim().toLowerCase() || null;
      if (email && !EMAIL_RE.test(email)) email = null;
      const custom: Record<string, string> = {};
      for (const [k, v] of Object.entries(r.custom ?? {}))
        if (fieldKeys.has(k) && String(v).trim())
          custom[k] = String(v).trim().slice(0, 500);
      let stageId: string | null = null;
      if (r.stage?.trim()) {
        stageId = stageByName.get(normalizeText(r.stage)) ?? null;
        if (!stageId && !res.unknownStages.includes(r.stage.trim()))
          res.unknownStages.push(r.stage.trim());
      }
      const optOut = r.optOut ? YES.has(normalizeText(r.optOut)) : false;

      // etiquetas da planilha (cria as que não existem)
      const rowTags = new Set(forcedTags);
      for (const raw of (r.tags ?? "").split(/[,;|]/)) {
        const t = raw.trim().slice(0, 40);
        if (!t) continue;
        let id = tagByName.get(normalizeText(t));
        if (!id) {
          const [n] = await tx
            .insert(waTags)
            .values({
              affiliateId,
              name: t,
              color: TAG_COLORS[colorIdx++ % TAG_COLORS.length],
            })
            .onConflictDoNothing()
            .returning({ id: waTags.id });
          id =
            n?.id ??
            (
              await tx
                .select({ id: waTags.id })
                .from(waTags)
                .where(
                  and(
                    eq(waTags.affiliateId, affiliateId),
                    sql`lower(${waTags.name}) = lower(${t})`,
                  ),
                )
            )[0]?.id;
          if (id) {
            tagByName.set(normalizeText(t), id);
            res.tagsCreated.push(t);
          }
        }
        if (id) rowTags.add(id);
      }

      const found = byWa.get(waId);
      let contactId: string;
      if (!found) {
        // contatos novos vão em lotes depois do laço (uma consulta a cada 500 linhas, e não uma por linha)
        fresh.push({
          line,
          waId,
          tags: rowTags,
          values: {
            affiliateId,
            waId,
            name,
            email,
            custom,
            stageId: stageId ?? stageForNew,
            optedOut: optOut,
            optedOutAt: optOut ? new Date() : null,
            source: "IMPORT",
          },
        });
        continue;
      } else {
        contactId = found.id;
        if (mode === "SKIP") {
          res.unchanged++;
        } else {
          const take = <T>(
            cur: T | null | undefined,
            next: T | null | undefined,
          ) =>
            next == null || next === ""
              ? cur
              : mode === "OVERWRITE"
                ? next
                : cur || next;
          const patch: Partial<WaContact> = {
            name: take(found.name, name) ?? null,
            email: take(found.email, email) ?? null,
            stageId: take(found.stageId, stageId) ?? null,
            custom:
              mode === "OVERWRITE"
                ? { ...found.custom, ...custom }
                : {
                    ...custom,
                    ...Object.fromEntries(
                      Object.entries(found.custom ?? {}).filter(([, v]) => v),
                    ),
                  },
          };
          if (optOut && !found.optedOut)
            Object.assign(patch, { optedOut: true, optedOutAt: new Date() });
          const changed = (Object.keys(patch) as (keyof WaContact)[]).some(
            (k) => JSON.stringify(patch[k]) !== JSON.stringify(found[k]),
          );
          if (changed) {
            await tx
              .update(waContacts)
              .set({ ...patch, updatedAt: new Date() })
              .where(eq(waContacts.id, found.id));
            res.updated++;
          } else res.unchanged++;
        }
      }
      if (rowTags.size && !(mode === "SKIP" && !forcedTags.length))
        for (const tagId of rowTags) links.push({ contactId, tagId });
    }

    // grava os novos em lotes e liga as etiquetas
    for (let i = 0; i < fresh.length; i += 500) {
      const chunk = fresh.slice(i, i + 500);
      const made = await tx
        .insert(waContacts)
        .values(chunk.map((f) => f.values))
        .onConflictDoNothing()
        .returning({ id: waContacts.id, waId: waContacts.waId });
      const idByWa = new Map(made.map((m) => [m.waId, m.id]));
      for (const f of chunk) {
        const id = idByWa.get(f.waId);
        if (!id) {
          res.invalid.push({ line: f.line, value: formatPhone(f.waId), reason: "Já existe" });
          continue;
        }
        res.created++;
        for (const tagId of f.tags) links.push({ contactId: id, tagId });
      }
    }
    for (let i = 0; i < links.length; i += 1000)
      await tx
        .insert(waContactTags)
        .values(links.slice(i, i + 1000))
        .onConflictDoNothing();
    res.invalid.sort((x, y) => x.line - y.line);
    await publish(tx, affiliateId, null, "contact");
    void actor;
    return res;
  });
}

// ───────────── Repetidos ─────────────

export type DuplicateContact = {
  id: string;
  waId: string;
  phone: string;
  name: string | null;
  profileName: string | null;
  email: string | null;
  createdAt: string;
  lastInboundAt: string | null;
  conversations: number;
  messages: number;
  tags: string[];
};
export type DuplicateGroup = {
  key: string;
  reason: string;
  contacts: DuplicateContact[];
};

/** Grupos de contatos que parecem ser a mesma pessoa: número com e sem o 9, mesmo e-mail ou mesmo nome completo. */
export async function findDuplicates(
  affiliateId: string,
): Promise<DuplicateGroup[]> {
  const rows = (
    await db.execute<{
      id: string;
      wa_id: string;
      name: string | null;
      profile_name: string | null;
      email: string | null;
      created_at: Date;
      last_inbound_at: Date | null;
      conversations: number;
      messages: number;
      tags: string[];
    }>(sql`
      select c.id, c.wa_id, c.name, c.profile_name, c.email, c.created_at, c.last_inbound_at,
        (select count(*) from wa_conversations w where w.contact_id = c.id)::int as conversations,
        (select count(*) from wa_messages m where m.contact_id = c.id and m.direction in ('IN','OUT'))::int as messages,
        coalesce((select array_agg(t.name order by t.name) from wa_contact_tags ct join wa_tags t on t.id = ct.tag_id where ct.contact_id = c.id), '{}') as tags
      from wa_contacts c where c.affiliate_id = ${affiliateId}`)
  ).rows;
  const contact = (r: (typeof rows)[number]): DuplicateContact => ({
    id: r.id,
    waId: r.wa_id,
    phone: formatPhone(r.wa_id),
    name: r.name,
    profileName: r.profile_name,
    email: r.email,
    createdAt: new Date(r.created_at).toISOString(),
    lastInboundAt: r.last_inbound_at
      ? new Date(r.last_inbound_at).toISOString()
      : null,
    conversations: Number(r.conversations),
    messages: Number(r.messages),
    tags: r.tags ?? [],
  });

  // união: cada contato entra em um grupo só, mesmo que bata por mais de um motivo
  const parent = new Map<string, string>();
  const find = (x: string): string => {
    const p = parent.get(x) ?? x;
    if (p === x) return x;
    const root = find(p);
    parent.set(x, root);
    return root;
  };
  const reasons = new Map<string, Set<string>>();
  const join = (ids: string[], why: string) => {
    if (ids.length < 2) return;
    for (const id of ids.slice(1)) {
      const a = find(ids[0]);
      const b = find(id);
      if (a !== b) parent.set(b, a);
    }
    for (const id of ids)
      (reasons.get(id) ?? reasons.set(id, new Set()).get(id)!).add(why);
  };
  const bucket = (
    key: (r: (typeof rows)[number]) => string | null,
    why: string,
  ) => {
    const m = new Map<string, string[]>();
    for (const r of rows) {
      const k = key(r);
      if (k) m.set(k, [...(m.get(k) ?? []), r.id]);
    }
    for (const ids of m.values()) join(ids, why);
  };
  bucket((r) => brVariants(r.wa_id).sort()[0], "Mesmo número (com e sem o 9)");
  bucket((r) => r.email?.trim().toLowerCase() || null, "Mesmo e-mail");
  bucket((r) => {
    const n = normalizeText(r.name || r.profile_name || "");
    return n.split(" ").filter(Boolean).length >= 2 ? n : null;
  }, "Mesmo nome completo");

  const groups = new Map<string, string[]>();
  for (const r of rows) {
    if (!reasons.has(r.id)) continue;
    const root = find(r.id);
    groups.set(root, [...(groups.get(root) ?? []), r.id]);
  }
  const byId = new Map(rows.map((r) => [r.id, r]));
  return [...groups.entries()]
    .filter(([, ids]) => ids.length > 1)
    .map(([key, ids]) => {
      const why = new Set<string>();
      for (const id of ids) for (const w of reasons.get(id) ?? []) why.add(w);
      const list = ids
        .map((id) => contact(byId.get(id)!))
        .sort(
          (a, b) =>
            b.messages - a.messages || a.createdAt.localeCompare(b.createdAt),
        );
      return { key, reason: [...why].join(" · "), contacts: list };
    })
    .sort((a, b) => b.contacts.length - a.contacts.length);
}

export type MergeInput = {
  primaryId: string;
  otherIds: string[];
  /** De qual contato vem cada dado (padrão: o principal, ou o primeiro que tiver). */
  pick?: { name?: string; email?: string; waId?: string; stage?: string };
};

/** Junta contatos repetidos no principal: conversas, mensagens, etiquetas, campos e histórico. Sem volta. */
export async function mergeContacts(
  affiliateId: string,
  actor: Actor,
  input: MergeInput,
): Promise<{ id: string; merged: number }> {
  const others = [...new Set(input.otherIds)].filter(
    (id) => id !== input.primaryId,
  );
  if (!others.length)
    throw new WaError("Escolha pelo menos um contato para juntar");
  if (others.length > 20) throw new WaError("No máximo 20 contatos por vez");
  return db.transaction(async (tx) => {
    const all = await tx
      .select()
      .from(waContacts)
      .where(
        and(
          eq(waContacts.affiliateId, affiliateId),
          inArray(waContacts.id, [input.primaryId, ...others]),
        ),
      )
      .for("update");
    const primary = all.find((c) => c.id === input.primaryId);
    if (!primary || all.length !== others.length + 1)
      throw new WaError("Contato não encontrado");
    const from = (k: keyof NonNullable<MergeInput["pick"]>) =>
      all.find((c) => c.id === input.pick?.[k]);
    const firstWith = <K extends keyof WaContact>(k: K) =>
      primary[k] ? primary : all.find((c) => c[k]);
    const name = (from("name") ?? firstWith("name"))?.name ?? null;
    const email = (from("email") ?? firstWith("email"))?.email ?? null;
    const stageId = (from("stage") ?? firstWith("stageId"))?.stageId ?? null;
    const waId = (from("waId") ?? primary).waId;
    const profileName = firstWith("profileName")?.profileName ?? null;
    const custom = Object.assign(
      {},
      ...[...all.filter((c) => c.id !== primary.id)]
        .reverse()
        .map((c) => c.custom ?? {}),
      Object.fromEntries(
        Object.entries(primary.custom ?? {}).filter(([, v]) => v),
      ),
    );
    const maxDate = (
      k: "lastInboundAt" | "callPermissionUntil" | "optedOutAt",
    ) =>
      all
        .map((c) => c[k])
        .filter(Boolean)
        .sort((a, b) => b!.getTime() - a!.getTime())[0] ?? null;
    const optedOut = all.some((c) => c.optedOut);
    const blocked = all.some((c) => c.blocked);
    const earliest = all
      .map((c) => c.createdAt)
      .sort((a, b) => a.getTime() - b.getTime())[0];

    for (const other of all.filter((c) => c.id !== primary.id)) {
      await tx.execute(
        sql`insert into wa_contact_tags (contact_id, tag_id, created_at) select ${primary.id}, tag_id, created_at from wa_contact_tags where contact_id = ${other.id} on conflict do nothing`,
      );
      // conversas: se as duas existem no mesmo número, a do repetido entra na do principal
      const convs = await tx
        .select()
        .from(waConversations)
        .where(eq(waConversations.contactId, other.id));
      for (const conv of convs) {
        const [target] = await tx
          .select()
          .from(waConversations)
          .where(
            and(
              eq(waConversations.accountId, conv.accountId),
              eq(waConversations.contactId, primary.id),
            ),
          );
        if (!target) {
          await tx
            .update(waConversations)
            .set({ contactId: primary.id, updatedAt: new Date() })
            .where(eq(waConversations.id, conv.id));
          await tx.execute(
            sql`update wa_messages set contact_id = ${primary.id} where conversation_id = ${conv.id}`,
          );
          await tx.execute(
            sql`update wa_calls set contact_id = ${primary.id} where conversation_id = ${conv.id}`,
          );
          continue;
        }
        await tx.execute(
          sql`update wa_messages set conversation_id = ${target.id}, contact_id = ${primary.id} where conversation_id = ${conv.id}`,
        );
        await tx.execute(
          sql`update wa_cycles set conversation_id = ${target.id} where conversation_id = ${conv.id}`,
        );
        await tx.execute(
          sql`update wa_calls set conversation_id = ${target.id}, contact_id = ${primary.id} where conversation_id = ${conv.id}`,
        );
        await tx.execute(
          sql`update wa_automation_runs set conversation_id = ${target.id} where conversation_id = ${conv.id}`,
        );
        // menções apontam para a conversa que fica
        await tx.execute(
          sql`update wa_mentions set conversation_id = ${target.id} where conversation_id = ${conv.id}`,
        );
        // as duas estavam abertas: o ciclo da que some é fechado (senão fica aberto para sempre nos relatórios)
        if (target.status === "OPEN" && conv.status === "OPEN" && conv.cycleId && conv.cycleId !== target.cycleId)
          await tx.execute(sql`update wa_cycles set closed_at = now(), close_category = 'Contatos juntados' where id = ${conv.cycleId} and closed_at is null`);
        const later = (a: Date | null, b: Date | null) =>
          !a ? b : !b ? a : a > b ? a : b;
        const newest =
          (conv.lastMessageAt ?? new Date(0)) >
          (target.lastMessageAt ?? new Date(0))
            ? conv
            : target;
        await tx
          .update(waConversations)
          .set({
            lastMessageAt: later(target.lastMessageAt, conv.lastMessageAt),
            lastInboundAt: later(target.lastInboundAt, conv.lastInboundAt),
            lastOutboundAt: later(target.lastOutboundAt, conv.lastOutboundAt),
            lastMessagePreview: newest.lastMessagePreview,
            lastMessageDirection: newest.lastMessageDirection,
            awaitingReply: newest.awaitingReply,
            unreadCount: target.unreadCount + conv.unreadCount,
            status:
              target.status === "OPEN" || conv.status === "OPEN"
                ? "OPEN"
                : target.status,
            cycleId:
              target.status === "OPEN"
                ? target.cycleId
                : conv.status === "OPEN"
                  ? conv.cycleId
                  : target.cycleId,
            assigneeId: target.assigneeId ?? conv.assigneeId,
            updatedAt: new Date(),
          })
          .where(eq(waConversations.id, target.id));
        await tx.delete(waConversations).where(eq(waConversations.id, conv.id));
      }
      await tx.execute(
        sql`update wa_messages set contact_id = ${primary.id} where contact_id = ${other.id}`,
      );
      await tx.execute(
        sql`update wa_leads set contact_id = ${primary.id} where contact_id = ${other.id}`,
      );
      // execuções e disparos: mantém os do principal quando os dois têm
      await tx.execute(
        sql`delete from wa_automation_runs r where r.contact_id = ${other.id} and exists (select 1 from wa_automation_runs p where p.contact_id = ${primary.id} and p.automation_id = r.automation_id and p.status in ('RUNNING','WAITING'))`,
      );
      await tx.execute(
        sql`update wa_automation_runs set contact_id = ${primary.id} where contact_id = ${other.id}`,
      );
      await tx.execute(
        sql`delete from wa_broadcast_recipients r where r.contact_id = ${other.id} and exists (select 1 from wa_broadcast_recipients p where p.contact_id = ${primary.id} and p.broadcast_id = r.broadcast_id)`,
      );
      await tx.execute(
        sql`update wa_broadcast_recipients set contact_id = ${primary.id} where contact_id = ${other.id}`,
      );
      await tx.delete(waContacts).where(eq(waContacts.id, other.id));
    }
    await tx
      .update(waContacts)
      .set({
        waId,
        name,
        email,
        stageId,
        profileName,
        custom,
        optedOut,
        optedOutAt: optedOut ? maxDate("optedOutAt") : null,
        blocked,
        lastInboundAt: maxDate("lastInboundAt"),
        callPermissionUntil: maxDate("callPermissionUntil"),
        createdAt: earliest,
        updatedAt: new Date(),
      })
      .where(eq(waContacts.id, primary.id));

    const label = (c: WaContact) =>
      c.name || c.profileName || formatPhone(c.waId);
    const [conv] = await tx
      .select()
      .from(waConversations)
      .where(eq(waConversations.contactId, primary.id))
      .orderBy(sql`${waConversations.lastMessageAt} desc nulls last`)
      .limit(1);
    if (conv) {
      await addEvent(
        tx,
        conv,
        `${actor.name ?? "Alguém"} juntou ${others.length === 1 ? "o contato" : "os contatos"} ${all
          .filter((c) => c.id !== primary.id)
          .map(label)
          .join(", ")} a este`,
        actor,
      );
      await publish(tx, affiliateId, conv.id, "conversation");
    }
    await publish(tx, affiliateId, null, "contact");
    return { id: primary.id, merged: others.length };
  });
}

export async function contactNames(tx: Tx, ids: string[]) {
  return tx
    .select({ id: waContacts.id, name: waContacts.name })
    .from(waContacts)
    .where(inArray(waContacts.id, ids));
}
