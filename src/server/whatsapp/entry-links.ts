import { randomInt } from "node:crypto";
import { and, asc, eq, sql } from "drizzle-orm";
import { db, type Tx } from "@/server/db";
import { waAccounts, waContacts, waEntryLinks, waStages, waTags, type WaEntryLink } from "@/server/db/whatsapp-schema";
import { WaError } from "./store";

/**
 * Captação: links curtos e QR codes que abrem o WhatsApp da agência com uma mensagem pronta.
 * A mensagem termina com "(cód. XXXXX)"; quando chega, o contato ganha a origem do link e a etiqueta
 * e a etapa configuradas. Anúncios de clique para WhatsApp da Meta chegam com "referral" e viram
 * origem sozinhos, sem configurar nada.
 */

const ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"; // sem 0/O, 1/I/L: dá para ditar e ler no papel
const CODE_RE = /c[óo]d(?:igo)?\.?\s*:?\s*([A-Z0-9]{5})\b/i;

export function newCode(): string {
  let s = "";
  for (let i = 0; i < 5; i++) s += ALPHABET[randomInt(ALPHABET.length)];
  return s;
}

/** Texto que vai no link: a mensagem da agência com o código no fim. */
export function linkText(l: Pick<WaEntryLink, "message" | "code">): string {
  return `${l.message.trim()} (cód. ${l.code})`;
}

const norm = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

export type Origin = { kind: "LINK" | "AD" | "FORM" | "COMMENT"; name: string; ref: string; tagId?: string | null; stageId?: string | null };

/** Anúncio (ou publicação impulsionada) que levou o cliente a mandar mensagem. */
export function originFromReferral(r: Record<string, unknown> | null | undefined): Origin | null {
  if (!r || typeof r !== "object") return null;
  const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");
  const id = str(r.source_id) || str(r.ctwa_clid) || str(r.source_url);
  if (!id) return null;
  const kind = str(r.source_type).toLowerCase();
  const title = str(r.headline) || str(r.body).split("\n")[0] || "";
  const name = title ? title.slice(0, 80) : kind === "post" ? "Publicação impulsionada" : "Anúncio da Meta";
  return { kind: "AD", name, ref: id.slice(0, 120) };
}

/** Link de captação citado na mensagem (pelo código ou, se o cliente apagou o código, pelo texto igual). */
export async function originFromText(tx: Tx, affiliateId: string, text: string | null | undefined): Promise<Origin | null> {
  if (!text?.trim()) return null;
  const m = text.match(CODE_RE);
  let link: WaEntryLink | undefined;
  if (m) [link] = await tx.select().from(waEntryLinks).where(and(eq(waEntryLinks.affiliateId, affiliateId), eq(waEntryLinks.code, m[1].toUpperCase())));
  if (!link) {
    const t = norm(text.replace(CODE_RE, ""));
    if (t.length < 8) return null;
    const all = await tx.select().from(waEntryLinks).where(eq(waEntryLinks.affiliateId, affiliateId));
    link = all.find((l) => norm(l.message) === t);
  }
  return link ? { kind: "LINK", name: link.name, ref: link.id, tagId: link.tagId, stageId: link.stageId } : null;
}

/** Grava a origem no contato se ele ainda não tiver uma (vale a primeira que deu para saber). */
export async function stampOrigin(tx: Tx, contactId: string, o: Origin, at: Date): Promise<boolean> {
  const r = await tx
    .update(waContacts)
    .set({ originKind: o.kind, originName: o.name, originRef: o.ref, originAt: at })
    .where(and(eq(waContacts.id, contactId), sql`${waContacts.originKind} is null`))
    .returning({ id: waContacts.id });
  return r.length > 0;
}

// ───── gestão ─────

export type LinkInput = { id?: string | null; name: string; message: string; accountId?: string | null; tagId?: string | null; stageId?: string | null; active?: boolean };

export async function saveLink(affiliateId: string, input: LinkInput): Promise<{ id: string; code: string }> {
  const name = input.name?.trim().slice(0, 60);
  if (!name) throw new WaError("Dê um nome ao link (ex.: Instagram, Site, Panfleto)");
  const message = input.message?.trim().replace(/\s*\(c[óo]d\.?\s*[A-Z0-9]{5}\)\s*$/i, "").slice(0, 500);
  if (!message) throw new WaError("Escreva a mensagem que o cliente vai mandar");
  if (input.accountId) {
    const [a] = await db.select({ id: waAccounts.id }).from(waAccounts).where(and(eq(waAccounts.id, input.accountId), eq(waAccounts.affiliateId, affiliateId)));
    if (!a) throw new WaError("Número não encontrado");
  }
  if (input.tagId) {
    const [t] = await db.select({ id: waTags.id }).from(waTags).where(and(eq(waTags.id, input.tagId), eq(waTags.affiliateId, affiliateId)));
    if (!t) throw new WaError("Etiqueta não encontrada");
  }
  if (input.stageId) {
    const [s] = await db.select({ id: waStages.id }).from(waStages).where(and(eq(waStages.id, input.stageId), eq(waStages.affiliateId, affiliateId)));
    if (!s) throw new WaError("Etapa não encontrada");
  }
  const values = { name, message, accountId: input.accountId || null, tagId: input.tagId || null, stageId: input.stageId || null, active: input.active ?? true, updatedAt: new Date() };
  try {
    if (input.id) {
      const [r] = await db
        .update(waEntryLinks)
        .set(values)
        .where(and(eq(waEntryLinks.id, input.id), eq(waEntryLinks.affiliateId, affiliateId)))
        .returning({ id: waEntryLinks.id, code: waEntryLinks.code });
      if (!r) throw new WaError("Link não encontrado", "NOT_FOUND");
      // nome novo: os contatos que já vieram por ele passam a mostrar o nome novo
      await db.update(waContacts).set({ originName: name }).where(and(eq(waContacts.affiliateId, affiliateId), eq(waContacts.originKind, "LINK"), eq(waContacts.originRef, r.id)));
      return r;
    }
    for (let i = 0; i < 8; i++) {
      const [r] = await db
        .insert(waEntryLinks)
        .values({ affiliateId, code: newCode(), ...values })
        .onConflictDoNothing({ target: waEntryLinks.code })
        .returning({ id: waEntryLinks.id, code: waEntryLinks.code });
      if (r) return r;
    }
    throw new WaError("Não foi possível gerar um código. Tente de novo.");
  } catch (e) {
    if (e instanceof WaError) throw e;
    if (String((e as { code?: string })?.code ?? (e as { cause?: { code?: string } })?.cause?.code) === "23505") throw new WaError("Já existe um link com esse nome");
    throw e;
  }
}

export async function deleteLink(affiliateId: string, id: string): Promise<void> {
  const r = await db.delete(waEntryLinks).where(and(eq(waEntryLinks.id, id), eq(waEntryLinks.affiliateId, affiliateId))).returning({ id: waEntryLinks.id });
  if (!r.length) throw new WaError("Link não encontrado", "NOT_FOUND");
}

export type LinkRow = WaEntryLink & { leads: number; leads30: number; text: string };

export async function listLinks(affiliateId: string): Promise<LinkRow[]> {
  const links = await db.select().from(waEntryLinks).where(eq(waEntryLinks.affiliateId, affiliateId)).orderBy(asc(waEntryLinks.createdAt));
  const counts = (await db.execute(sql`
    select origin_ref as ref, count(*)::int as leads, count(*) filter (where origin_at > now() - interval '30 days')::int as leads30
    from wa_contacts where affiliate_id = ${affiliateId} and origin_kind = 'LINK' group by origin_ref`)).rows as { ref: string; leads: number; leads30: number }[];
  const by = new Map(counts.map((c) => [c.ref, c]));
  return links.map((l) => ({ ...l, leads: by.get(l.id)?.leads ?? 0, leads30: by.get(l.id)?.leads30 ?? 0, text: linkText(l) }));
}

export type OriginRow = { key: string; kind: "LINK" | "AD" | "FORM" | "COMMENT" | "DIRECT" | "TEAM"; name: string; n: number };

/** Leads (contatos novos ou com origem marcada) no período, por origem. */
export async function originReport(affiliateId: string, from: Date, to: Date): Promise<{ rows: OriginRow[]; total: number }> {
  const rows = (await db.execute(sql`
    select origin_kind as kind, origin_ref as ref, max(origin_name) as name, source, count(*)::int as n
    from wa_contacts
    where affiliate_id = ${affiliateId} and coalesce(origin_at, created_at) between ${from} and ${to}
    group by origin_kind, origin_ref, source`)).rows as { kind: string | null; ref: string | null; name: string | null; source: string; n: number }[];
  const out = new Map<string, OriginRow>();
  const add = (r: OriginRow) => {
    const cur = out.get(r.key);
    if (cur) cur.n += r.n;
    else out.set(r.key, { ...r });
  };
  for (const r of rows) {
    if (r.kind === "LINK" || r.kind === "AD" || r.kind === "FORM" || r.kind === "COMMENT") add({ key: `${r.kind}:${r.ref}`, kind: r.kind, name: r.name || (r.kind === "AD" ? "Anúncio da Meta" : r.kind === "FORM" ? "Formulário da Meta" : r.kind === "COMMENT" ? "Post do Instagram" : "Link"), n: r.n });
    else if (r.source === "MANUAL") add({ key: "TEAM", kind: "TEAM", name: "Cadastrados pela equipe (manual ou planilha)", n: r.n });
    else add({ key: "DIRECT", kind: "DIRECT", name: "Chamaram direto (sem link nem anúncio)", n: r.n });
  }
  const list = [...out.values()].sort((a, b) => b.n - a.n);
  return { rows: list, total: list.reduce((a, b) => a + b.n, 0) };
}

// ───── link curto ─────

/** Conta o clique e devolve o endereço do WhatsApp (ou null se o link não existe ou está pausado). */
export async function openLink(code: string): Promise<string | null> {
  if (!/^[A-Z0-9]{5}$/i.test(code)) return null;
  const [l] = await db
    .update(waEntryLinks)
    .set({ clicks: sql`${waEntryLinks.clicks} + 1` })
    .where(and(eq(waEntryLinks.code, code.toUpperCase()), eq(waEntryLinks.active, true)))
    .returning();
  if (!l) return null;
  const accounts = await db
    .select({ id: waAccounts.id, phone: waAccounts.displayPhone, status: waAccounts.status })
    .from(waAccounts)
    .where(and(eq(waAccounts.affiliateId, l.affiliateId), eq(waAccounts.channel, "WHATSAPP")))
    .orderBy(asc(waAccounts.createdAt));
  const acc = accounts.find((a) => a.id === l.accountId && a.phone) ?? accounts.find((a) => a.status === "CONNECTED" && a.phone) ?? accounts.find((a) => a.phone);
  const digits = acc?.phone?.replace(/\D/g, "");
  if (!digits) return null;
  return `https://wa.me/${digits}?text=${encodeURIComponent(linkText(l))}`;
}
