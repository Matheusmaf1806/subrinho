/**
 * Orçamentos (propostas) da loja.
 *
 * A agência monta a viagem com itens do catálogo (preço vivo do fornecedor) e itens digitados (voo,
 * carro, o que não está no catálogo). O preço de venda sai sempre do mesmo motor da loja: custo ×
 * câmbio + margem Subrinho + margem da agência. O cliente abre pelo link, escolhe e paga: a compra
 * vira um carrinho normal, então pagamento, repasse, e-mails e emissão seguem as regras de sempre.
 */
import { randomUUID } from "node:crypto";
import { and, asc, desc, eq, gt, inArray, sql, type SQL } from "drizzle-orm";
import type { Tx } from "@/server/db";
import { affiliateUsers, cartItems, carts, quoteItems, quotes, type PaxConfig } from "@/server/db/schema";
import { addQuoteToCart, createCart, type Cart } from "@/server/cart/service";
import { linesSignature } from "@/server/checkout/service";
import { affiliatePctForPix, minSellPriceOf, priceCart, type PricedItem, type PricingContext } from "@/server/pricing/cart-pricing";
import { loadPricingContext } from "@/server/pricing/context";
import { d, money, sum } from "@/server/pricing/money";
import { boughtItems } from "@/server/quotes/paid";
import { getSettings } from "@/server/settings";
import { getAdapter } from "@/server/suppliers/registry";
import { isManualSupplier, manualSupplierFor } from "@/server/suppliers/manual/adapter";
import { SupplierError, SupplierIntegrationError, type Quote as SupplierQuote, type QuoteRequest } from "@/server/suppliers/types";
import { buildManualItem, callName, manualItemSchema, resolveSelection, type QuoteItemDetails, type QuoteSelection } from "@/lib/quote";
import { flightPriceRule } from "@/lib/flight-price";
import { shortCode } from "@/lib/random";
import { noEmDash } from "@/lib/text";
import { addDays, daysBetween, localDate, startOfLocalDay, todayLocal } from "@/lib/tz";

export class QuoteError extends Error {}

export type QuoteRow = typeof quotes.$inferSelect;
export type QuoteItemRow = typeof quoteItems.$inferSelect;

export const MAX_ITEMS = 40;

/** Situação para a tela: o vencimento é calculado, não gravado. */
export function quoteState(q: Pick<QuoteRow, "status" | "validUntil">, today = todayLocal()): "DRAFT" | "SENT" | "EXPIRED" | "PAID" | "ARCHIVED" {
  return q.status === "SENT" && q.validUntil && q.validUntil < today ? "EXPIRED" : q.status;
}

// ───────── Dados do orçamento ─────────

export type QuoteInput = {
  title: string;
  clientName: string;
  clientEmail: string | null;
  clientPhone: string | null;
  destination: string | null;
  startDate: string | null;
  endDate: string | null;
  pax: PaxConfig;
  coverUrl: string | null;
  message: string | null;
  conditions: string | null;
  validUntil: string | null;
  showItemPrices: boolean;
};

const DATE = /^\d{4}-\d{2}-\d{2}$/;

function checkInput(i: Partial<QuoteInput>) {
  if (i.clientName !== undefined && i.clientName.trim().length < 2) throw new QuoteError("Informe o nome do cliente");
  if (i.title !== undefined && !i.title.trim()) throw new QuoteError("Dê um título para o orçamento");
  if (i.clientEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(i.clientEmail)) throw new QuoteError("E-mail do cliente inválido");
  for (const v of [i.startDate, i.endDate, i.validUntil]) if (v && !DATE.test(v)) throw new QuoteError("Data inválida");
  if (i.startDate && i.endDate && i.endDate < i.startDate) throw new QuoteError("A volta está antes da ida");
  if (i.pax && i.pax.adults + i.pax.children < 1) throw new QuoteError("Informe quantas pessoas viajam");
}

const clean = (i: Partial<QuoteInput>): Partial<QuoteInput> => ({
  ...i,
  ...(i.title !== undefined ? { title: noEmDash(i.title.trim()).slice(0, 120) } : {}),
  ...(i.clientName !== undefined ? { clientName: i.clientName.trim().slice(0, 120) } : {}),
  ...(i.message !== undefined ? { message: noEmDash(i.message)?.slice(0, 2000) ?? null } : {}),
  ...(i.conditions !== undefined ? { conditions: noEmDash(i.conditions)?.slice(0, 4000) ?? null } : {}),
});

export async function createQuote(tx: Tx, affiliateId: string, userId: string | null, input: QuoteInput): Promise<QuoteRow> {
  checkInput(input);
  if (input.validUntil && input.validUntil < todayLocal()) throw new QuoteError("A validade precisa ser de hoje em diante");
  const [q] = await tx
    .insert(quotes)
    .values({ ...(clean(input) as QuoteInput), token: shortCode(14), affiliateId, createdByAffiliateUserId: userId })
    .returning();
  return q;
}

export async function getQuote(tx: Tx, affiliateId: string, by: { id: string } | { token: string }): Promise<QuoteRow | null> {
  if ("id" in by && !/^[0-9a-f-]{36}$/i.test(by.id)) return null;
  const [q] = await tx
    .select()
    .from(quotes)
    .where(and(eq(quotes.affiliateId, affiliateId), "id" in by ? eq(quotes.id, by.id) : eq(quotes.token, by.token)));
  return q ?? null;
}

/** Trava a linha: duas pessoas mexendo (ou o cliente pagando enquanto a agência edita) entram em fila. */
async function lockEditable(tx: Tx, q: QuoteRow): Promise<QuoteRow> {
  const [row] = await tx.select().from(quotes).where(eq(quotes.id, q.id)).for("update");
  if (!row) throw new QuoteError("Orçamento não encontrado");
  if (row.status === "PAID") throw new QuoteError("Este orçamento já foi pago. Duplique para montar outro.");
  if (row.status === "ARCHIVED") throw new QuoteError("Este orçamento está arquivado. Reabra para editar.");
  return row;
}

const touch = (tx: Tx, id: string) => tx.update(quotes).set({ updatedAt: new Date() }).where(eq(quotes.id, id));

export async function updateQuote(tx: Tx, q: QuoteRow, input: Partial<QuoteInput>) {
  checkInput(input);
  await lockEditable(tx, q);
  if (input.validUntil && input.validUntil !== q.validUntil && input.validUntil < todayLocal()) throw new QuoteError("A validade precisa ser de hoje em diante");
  await tx
    .update(quotes)
    .set({ ...clean(input), updatedAt: new Date() })
    .where(eq(quotes.id, q.id));
}

/** Libera o link para o cliente. */
export async function publishQuote(tx: Tx, q: QuoteRow) {
  await lockEditable(tx, q);
  const items = await listQuoteItems(tx, q.id);
  if (!items.length) throw new QuoteError("Inclua pelo menos um item antes de enviar");
  if (q.validUntil && q.validUntil < todayLocal()) throw new QuoteError("A validade já passou. Escolha uma nova data antes de enviar.");
  await tx
    .update(quotes)
    .set({ status: "SENT", sentAt: q.sentAt ?? new Date(), updatedAt: new Date() })
    .where(eq(quotes.id, q.id));
}

export async function archiveQuote(tx: Tx, q: QuoteRow, archived: boolean) {
  if (q.status === "PAID") throw new QuoteError("Um orçamento pago não pode ser arquivado");
  await tx
    .update(quotes)
    .set({ status: archived ? "ARCHIVED" : q.sentAt ? "SENT" : "DRAFT", updatedAt: new Date() })
    .where(and(eq(quotes.id, q.id), sql`${quotes.status} <> 'PAID'`));
}

const firstName = callName;

/** Troca o primeiro nome do cliente antigo pelo do novo nos textos copiados ("Maria, montei…" → "João, montei…"). */
function renameIn(text: string | null, from: string, to: string): string | null {
  const a = firstName(from);
  if (!text || !a || a === firstName(to)) return text;
  const safe = a.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return text.replace(new RegExp(`(?<![\\p{L}\\p{N}])${safe}(?![\\p{L}\\p{N}])`, "gu"), () => firstName(to));
}

const shift = (v: string | null | undefined, days: number) => (v ? addDays(v, days) : v);

/** Item copiado para outra data de viagem: o serviço e os trechos do voo andam junto. */
function shiftItem<T extends { serviceDate: string | null; serviceEndDate: string | null; details: Record<string, unknown> }>(i: T, days: number): T {
  if (!days) return i;
  const seg = (i.details as QuoteItemDetails).segments;
  return {
    ...i,
    serviceDate: shift(i.serviceDate, days) ?? null,
    serviceEndDate: shift(i.serviceEndDate, days) ?? null,
    details: { ...i.details, ...(seg ? { segments: seg.map((s) => ({ ...s, date: shift(s.date, days), arrivalDate: shift(s.arrivalDate, days) })) } : {}) },
  };
}

export type CopyFor = { clientName: string; clientPhone: string | null; clientEmail: string | null; startDate: string | null; validUntil: string | null };

/**
 * Cópia para outro cliente ou para refazer uma proposta vencida (nasce como rascunho, sem validade).
 * Com `to`, já sai no nome do novo cliente e, se a ida mudar, a viagem inteira anda para a nova data.
 */
export async function duplicateQuote(tx: Tx, q: QuoteRow, userId: string | null, to?: CopyFor): Promise<QuoteRow> {
  if (to) {
    checkInput(to as Partial<QuoteInput>);
    if (to.startDate && to.startDate <= todayLocal()) throw new QuoteError("A ida precisa ser a partir de amanhã");
  }
  const days = to?.startDate && q.startDate ? daysBetween(q.startDate, to.startDate) : 0;
  const name = to ? to.clientName.trim().slice(0, 120) : q.clientName;
  const [copy] = await tx
    .insert(quotes)
    .values({
      token: shortCode(14),
      affiliateId: q.affiliateId,
      createdByAffiliateUserId: userId,
      title: renameIn(q.title, q.clientName, name)!,
      clientName: name,
      clientEmail: to ? to.clientEmail : q.clientEmail,
      clientPhone: to ? to.clientPhone : q.clientPhone,
      destination: q.destination,
      startDate: to?.startDate || q.startDate,
      endDate: shift(q.endDate, days),
      validUntil: to?.validUntil ?? null,
      pax: q.pax,
      coverUrl: q.coverUrl,
      message: renameIn(q.message, q.clientName, name),
      conditions: q.conditions,
      showItemPrices: q.showItemPrices,
    })
    .returning();
  const items = await listQuoteItems(tx, q.id);
  if (items.length)
    await tx.insert(quoteItems).values(
      items.map(({ createdAt: _c, ...raw }) => {
        const i = shiftItem(raw, days);
        const id = randomUUID();
        return { ...i, id, quoteId: copy.id, productId: isManualSupplier(i.supplierCode) ? id : i.productId, priceValidUntil: null, issue: null };
      }),
    );
  return copy;
}

// ───────── Itens ─────────

export async function listQuoteItems(tx: Tx, quoteId: string): Promise<QuoteItemRow[]> {
  return tx.select().from(quoteItems).where(eq(quoteItems.quoteId, quoteId)).orderBy(asc(quoteItems.position), asc(quoteItems.createdAt));
}

async function itemOf(tx: Tx, q: QuoteRow, itemId: string): Promise<QuoteItemRow> {
  if (!/^[0-9a-f-]{36}$/i.test(itemId)) throw new QuoteError("Item não encontrado");
  const [it] = await tx.select().from(quoteItems).where(and(eq(quoteItems.id, itemId), eq(quoteItems.quoteId, q.id)));
  if (!it) throw new QuoteError("Item não encontrado");
  return it;
}

async function nextPosition(tx: Tx, q: QuoteRow): Promise<number> {
  const [r] = await tx.select({ n: sql<number>`count(*)::int`, max: sql<number>`coalesce(max(${quoteItems.position}), 0)::int` }).from(quoteItems).where(eq(quoteItems.quoteId, q.id));
  if (r.n >= MAX_ITEMS) throw new QuoteError(`Cada orçamento aceita até ${MAX_ITEMS} itens`);
  return r.max + 1;
}

const fromSupplier = (s: SupplierQuote) => ({
  title: noEmDash(s.title),
  subtitle: noEmDash(s.subtitle),
  imageUrl: s.imageUrl,
  location: s.location,
  serviceDate: s.serviceDate,
  serviceEndDate: s.serviceEndDate,
  pax: s.pax,
  lines: s.lines,
  costCurrency: s.currency,
  details: s.details,
  quotedAt: new Date(),
  issue: null,
});

/** Item do catálogo, já cotado no fornecedor. */
export async function addCatalogItem(tx: Tx, q: QuoteRow, s: SupplierQuote): Promise<QuoteItemRow> {
  await lockEditable(tx, q);
  if (isManualSupplier(s.supplierCode)) throw new QuoteError("Produto indisponível");
  if (s.lines.reduce((t, l) => t + Number(l.unitCost) * l.quantity, 0) <= 0) throw new QuoteError("Este produto está sem preço para a data escolhida");
  const [it] = await tx
    .insert(quoteItems)
    .values({ ...fromSupplier(s), quoteId: q.id, position: await nextPosition(tx, q), category: s.category, supplierCode: s.supplierCode, productId: s.productId, optionId: s.optionId })
    .returning();
  await touch(tx, q.id);
  return it;
}

/**
 * Cria ou altera um item digitado pela agência.
 * Voo com o preço da companhia: o preço do cliente sai da regra das faixas (companhia − desconto) e a
 * comissão da agência é o que sobra entre o custo dela e esse preço (precisa de `pricing`).
 */
export async function saveManualItem(tx: Tx, q: QuoteRow, raw: unknown, pricing?: { ctx: PricingContext; userId: string }): Promise<QuoteItemRow> {
  await lockEditable(tx, q);
  const parsed = manualItemSchema.safeParse(raw);
  if (!parsed.success) throw new QuoteError(parsed.error.issues[0].message);
  const i = parsed.data;
  if (i.imageUrl && !/^https:\/\//.test(i.imageUrl) && !/^\/api\/public\/files\/[0-9a-f-]{36}$/i.test(i.imageUrl)) throw new QuoteError("Foto inválida: envie um arquivo ou use um link https://");
  let draft;
  try {
    draft = buildManualItem(i, todayLocal(), q.pax.childrenAges ?? []);
  } catch (e) {
    throw new QuoteError(e instanceof Error ? e.message : "Confira os dados do item");
  }
  let priceValidUntil: Date | null = null;
  if (i.priceUntilDate) {
    const [h, m] = (i.priceUntilTime || "23:59").split(":").map(Number);
    priceValidUntil = new Date(startOfLocalDay(i.priceUntilDate).getTime() + (h * 60 + m) * 60_000);
    if (priceValidUntil <= new Date()) throw new QuoteError("O prazo do preço já passou");
  }
  const cur = i.id ? await itemOf(tx, q, i.id) : null;
  const rule = i.category === "FLIGHT" ? flightPriceRule(i.price.public) : null;
  let margin: { affiliateMarginOverridePct: string | null; overrideByAffiliateUserId: string | null } | null = null;
  if (rule) {
    if (!pricing) throw new QuoteError("Não foi possível calcular o preço pela regra da companhia");
    if (draft.costCurrency !== "BRL") throw new QuoteError("Com o preço da companhia, informe o custo em reais");
    const s = await getSettings(tx);
    const r = affiliatePctForPix(pricing.ctx, { category: "FLIGHT", supplierCode: manualSupplierFor("FLIGHT"), productId: cur?.productId ?? "novo" }, draft.costCurrency, draft.lines, rule.target, s.maxAffiliateMarginPct);
    draft.details.priceRule = rule;
    margin = { affiliateMarginOverridePct: r.pct.toFixed(4), overrideByAffiliateUserId: pricing.userId };
  } else if ((cur?.details as QuoteItemDetails | null)?.priceRule) {
    margin = { affiliateMarginOverridePct: null, overrideByAffiliateUserId: null }; // deixou de usar a regra: volta à margem da loja
  }
  const values = { ...draft, ...margin, title: noEmDash(draft.title), subtitle: noEmDash(draft.subtitle), priceValidUntil, issue: null, quotedAt: new Date() };
  let row: QuoteItemRow;
  if (cur) {
    if (!isManualSupplier(cur.supplierCode) || cur.category !== i.category) throw new QuoteError("Este item vem do catálogo: remova e inclua de novo para trocar");
    [row] = await tx.update(quoteItems).set(values).where(eq(quoteItems.id, cur.id)).returning();
  } else {
    const id = randomUUID();
    [row] = await tx
      .insert(quoteItems)
      .values({ ...values, id, productId: id, quoteId: q.id, position: await nextPosition(tx, q), category: i.category, supplierCode: manualSupplierFor(i.category) })
      .returning();
  }
  await touch(tx, q.id);
  return row;
}

export async function removeQuoteItem(tx: Tx, q: QuoteRow, itemId: string) {
  await lockEditable(tx, q);
  await itemOf(tx, q, itemId);
  await tx.delete(quoteItems).where(eq(quoteItems.id, itemId));
  await touch(tx, q.id);
}

export async function setItemSelection(tx: Tx, q: QuoteRow, itemId: string, selection: QuoteSelection) {
  await lockEditable(tx, q);
  await itemOf(tx, q, itemId);
  await tx.update(quoteItems).set({ selection }).where(eq(quoteItems.id, itemId));
  await touch(tx, q.id);
}

export async function moveQuoteItem(tx: Tx, q: QuoteRow, itemId: string, dir: -1 | 1) {
  await lockEditable(tx, q);
  const items = await listQuoteItems(tx, q.id);
  const at = items.findIndex((i) => i.id === itemId);
  const to = at + dir;
  if (at < 0 || to < 0 || to >= items.length) return;
  [items[at], items[to]] = [items[to], items[at]];
  for (const [n, i] of items.entries()) await tx.update(quoteItems).set({ position: n + 1 }).where(eq(quoteItems.id, i.id));
  await touch(tx, q.id);
}

/** Margem da agência só neste item (mesma regra do carrinho: ADMIN, de 0% até o máximo da plataforma). */
export async function setItemMargin(tx: Tx, q: QuoteRow, itemId: string, pct: string | null, user: { id: string; affiliateId: string; role: string }) {
  if (user.affiliateId !== q.affiliateId || user.role !== "ADMIN") throw new QuoteError("Somente o ADMIN da agência pode alterar a margem");
  await lockEditable(tx, q);
  await itemOf(tx, q, itemId);
  if (pct !== null) {
    const v = Number(pct);
    const s = await getSettings(tx);
    if (!Number.isFinite(v) || v < 0) throw new QuoteError("A margem não pode ser menor que 0%");
    if (v > Number(s.maxAffiliateMarginPct)) throw new QuoteError(`A margem máxima permitida é ${Number(s.maxAffiliateMarginPct)}%`);
  }
  await tx
    .update(quoteItems)
    .set({ affiliateMarginOverridePct: pct === null ? null : d(pct).toFixed(4), overrideByAffiliateUserId: pct === null ? null : user.id })
    .where(eq(quoteItems.id, itemId));
  await touch(tx, q.id);
}

// ───────── Preço ─────────

export function priceQuoteItems(ctx: PricingContext, items: QuoteItemRow[]): Map<string, PricedItem> {
  const priced = priceCart(
    ctx,
    items.map((i) => ({
      id: i.id,
      category: i.category,
      supplierCode: i.supplierCode,
      productId: i.productId,
      optionId: i.optionId,
      costCurrency: i.costCurrency,
      lines: i.lines,
      affiliateMarginOverridePct: i.affiliateMarginOverridePct,
      minSellPrice: minSellPriceOf(i.details),
    })),
  );
  return new Map(priced.items.map((p) => [p.id, p]));
}

export const pixTotal = (priced: Map<string, PricedItem>, items: { id: string }[]): string => money(sum(items.map((i) => priced.get(i.id)!.final.finalPix)));

/** Filtros da lista: em aberto, para retomar (o cliente abriu e não pagou), pagos e arquivados. */
export type QuoteFilter = "OPEN" | "WARM" | "PAID" | "ARCHIVED";
const FILTER: Record<QuoteFilter, () => SQL> = {
  OPEN: () => inArray(quotes.status, ["DRAFT", "SENT"]),
  WARM: () => and(eq(quotes.status, "SENT"), gt(quotes.viewCount, 0))!,
  PAID: () => eq(quotes.status, "PAID"),
  ARCHIVED: () => eq(quotes.status, "ARCHIVED"),
};

// maiúsculas também: em bancos com locale "C" o lower() não mexe em letra acentuada
const ACCENTS = ["áàâãäéèêëíìîïóòôõöúùûüçñÁÀÂÃÄÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜÇÑ", "aaaaaeeeeiiiiooooouuuucnaaaaaeeeeiiiiooooouuuucn"] as const;
const plain = (v: string) => v.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

/** Busca sem ligar para acento: cliente, título, destino, número do orçamento ou telefone. */
function matching(raw: string): SQL | undefined {
  const words = plain(raw).split(/\s+/).filter(Boolean).slice(0, 6);
  const digits = raw.replace(/\D/g, "");
  if (!words.length) return undefined;
  const like = (w: string) => `%${w.replace(/[\\%_]/g, "\\$&")}%`;
  const text = sql`translate(lower(concat_ws(' ', ${quotes.clientName}, ${quotes.title}, ${quotes.destination}, ${quotes.clientEmail}, ${quotes.number}::text)), ${ACCENTS[0]}, ${ACCENTS[1]})`;
  const byText = and(...words.map((w) => sql`${text} like ${like(w)}`))!;
  return digits.length >= 4 ? sql`(${byText} or regexp_replace(coalesce(${quotes.clientPhone}, ''), '\\D', '', 'g') like ${like(digits)})` : byText;
}

/** Quantos orçamentos há em cada filtro (a loja toda, não só a página). */
export async function countQuotes(tx: Tx, affiliateId: string, search = ""): Promise<Record<QuoteFilter, number>> {
  const n = (f: QuoteFilter) => sql<number>`(count(*) filter (where ${FILTER[f]()}))::int`;
  const [r] = await tx
    .select({ OPEN: n("OPEN"), WARM: n("WARM"), PAID: n("PAID"), ARCHIVED: n("ARCHIVED") })
    .from(quotes)
    .where(and(eq(quotes.affiliateId, affiliateId), matching(search)));
  return r;
}

export type KnownClient = { name: string; phone: string; email: string };

/** Clientes de orçamentos anteriores, para preencher o próximo sem digitar de novo. */
export async function knownClients(tx: Tx, affiliateId: string, limit = 300): Promise<KnownClient[]> {
  const rows = await tx
    .select({ name: quotes.clientName, phone: quotes.clientPhone, email: quotes.clientEmail })
    .from(quotes)
    .where(eq(quotes.affiliateId, affiliateId))
    .orderBy(desc(quotes.createdAt))
    .limit(limit);
  const seen = new Map<string, KnownClient>();
  for (const r of rows) {
    const k = plain(r.name);
    if (!seen.has(k)) seen.set(k, { name: r.name, phone: r.phone ?? "", email: r.email ?? "" });
  }
  return [...seen.values()];
}

/** Condições do orçamento mais recente que tem alguma: a agência costuma repetir o mesmo texto. */
export async function lastConditions(tx: Tx, affiliateId: string, exceptId?: string): Promise<string | null> {
  const [r] = await tx
    .select({ text: quotes.conditions })
    .from(quotes)
    .where(and(eq(quotes.affiliateId, affiliateId), sql`btrim(coalesce(${quotes.conditions}, '')) <> ''`, exceptId ? sql`${quotes.id} <> ${exceptId}` : undefined))
    .orderBy(desc(quotes.createdAt))
    .limit(1);
  return r?.text ?? null;
}

/** Itens que a agência já digitou (menos voo, que muda sempre), do mais recente ao mais antigo e sem repetir. */
export async function typedItems(tx: Tx, affiliateId: string, limit = 60): Promise<QuoteItemRow[]> {
  const codes = (["LODGING", "TICKETS", "INSURANCE", "CAR_RENTAL"] as const).map(manualSupplierFor);
  const rows = await tx
    .select({ item: quoteItems })
    .from(quoteItems)
    .innerJoin(quotes, eq(quotes.id, quoteItems.quoteId))
    .where(and(eq(quotes.affiliateId, affiliateId), inArray(quoteItems.supplierCode, codes)))
    .orderBy(desc(quoteItems.createdAt))
    .limit(400);
  const seen = new Map<string, QuoteItemRow>();
  for (const { item } of rows) {
    const k = `${item.category}|${plain(item.title)}|${plain(item.location ?? "")}`;
    if (!seen.has(k)) seen.set(k, item);
  }
  return [...seen.values()].slice(0, limit);
}

export type QuoteListRow = { quote: QuoteRow; author: string | null; items: number; pix: string };

/** Orçamentos da agência, com o total pago ou, antes disso, o da escolha padrão (incluídos + primeira alternativa). */
export async function listQuotes(tx: Tx, affiliateId: string, o: { filter?: QuoteFilter; search?: string; limit?: number; offset?: number } = {}): Promise<QuoteListRow[]> {
  const rows = await tx
    .select({ quote: quotes, author: affiliateUsers.name })
    .from(quotes)
    .leftJoin(affiliateUsers, eq(affiliateUsers.id, quotes.createdByAffiliateUserId))
    .where(and(eq(quotes.affiliateId, affiliateId), o.filter && FILTER[o.filter](), matching(o.search ?? "")))
    .orderBy(...(o.filter === "WARM" ? [desc(quotes.lastViewedAt)] : []), desc(quotes.createdAt), desc(quotes.number))
    .limit(o.limit ?? 200)
    .offset(o.offset ?? 0);
  if (!rows.length) return [];
  const all = await tx.select().from(quoteItems).where(inArray(quoteItems.quoteId, rows.map((r) => r.quote.id))).orderBy(asc(quoteItems.position), asc(quoteItems.createdAt));
  const priced = priceQuoteItems(await loadPricingContext(tx, affiliateId), all);
  const bought = await boughtItems(tx, rows.map((r) => r.quote));
  return rows.map((r) => {
    const items = all.filter((i) => i.quoteId === r.quote.id);
    const paid = r.quote.status === "PAID" ? items.flatMap((i) => bought.get(i.id) ?? []) : [];
    if (paid.length) return { ...r, items: paid.length, pix: money(sum(paid.map((b) => d(b.charged)))) };
    return { ...r, items: items.length, pix: pixTotal(priced, resolveSelection(items, [])) };
  });
}

// ───────── Conferência com o fornecedor ─────────

const requestOf = (i: QuoteItemRow): QuoteRequest => ({
  productId: i.productId,
  optionId: i.optionId,
  date: i.serviceDate ?? undefined,
  checkIn: i.serviceDate ?? undefined,
  checkOut: i.serviceEndDate ?? undefined,
  startDate: i.serviceDate ?? undefined,
  endDate: i.serviceEndDate ?? undefined,
  pax: i.pax,
});

type Fresh = { item: QuoteItemRow; quote: SupplierQuote | null; issue: string | null; down: boolean };

/** Consulta os fornecedores em paralelo, fora de transação (podem demorar segundos). */
async function requote(tx: Tx, items: QuoteItemRow[]): Promise<Fresh[]> {
  return Promise.all(
    items.map(async (item): Promise<Fresh> => {
      try {
        if (item.serviceDate && item.serviceDate <= todayLocal()) return { item, quote: null, issue: "A data deste serviço já passou", down: false };
        const quote = await getAdapter(item.supplierCode).quote(requestOf(item), { tx });
        return { item, quote, issue: null, down: false };
      } catch (e) {
        if (e instanceof SupplierIntegrationError) {
          console.error(`[orçamento] fornecedor ${item.supplierCode}:`, e.message, e.detail ?? "");
          return { item, quote: null, issue: null, down: true };
        }
        if (e instanceof SupplierError) return { item, quote: null, issue: e.message, down: false };
        throw e;
      }
    }),
  );
}

const sameCost = (i: QuoteItemRow, s: SupplierQuote) =>
  linesSignature(i.lines) === linesSignature(s.lines) && i.costCurrency === s.currency && JSON.stringify(minSellPriceOf(i.details)) === JSON.stringify(minSellPriceOf(s.details));

/** Grava preços novos e problemas; devolve os títulos cujo preço mudou. */
async function storeFresh(tx: Tx, fresh: Fresh[]): Promise<string[]> {
  const changed: string[] = [];
  for (const f of fresh) {
    if (f.issue !== (f.item.issue ?? null) && !f.down) await tx.update(quoteItems).set({ issue: f.issue }).where(eq(quoteItems.id, f.item.id));
    if (!f.quote || isManualSupplier(f.item.supplierCode)) continue;
    if (!sameCost(f.item, f.quote)) changed.push(f.item.title);
    await tx
      .update(quoteItems)
      .set({ lines: f.quote.lines, costCurrency: f.quote.currency, details: f.quote.details, subtitle: noEmDash(f.quote.subtitle), quotedAt: new Date() })
      .where(eq(quoteItems.id, f.item.id));
  }
  return changed;
}

/** "Atualizar preços" da agência. */
export async function refreshQuotePrices(tx: Tx, q: QuoteRow): Promise<{ changed: string[]; unavailable: string[]; down: string[] }> {
  if (q.status === "PAID") throw new QuoteError("Este orçamento já foi pago");
  const fresh = await requote(tx, await listQuoteItems(tx, q.id));
  const changed = await storeFresh(tx, fresh);
  return { changed, unavailable: fresh.filter((f) => f.issue).map((f) => f.item.title), down: fresh.filter((f) => f.down).map((f) => f.item.title) };
}

// ───────── Cliente ─────────

/** Conta o acesso do cliente (a própria agência olhando não conta). */
export async function recordQuoteView(tx: Tx, q: QuoteRow) {
  if (q.status !== "SENT") return;
  await tx
    .update(quotes)
    .set({ viewCount: sql`${quotes.viewCount} + 1`, lastViewedAt: new Date(), firstViewedAt: sql`coalesce(${quotes.firstViewedAt}, now())` })
    .where(eq(quotes.id, q.id));
}

export type CheckoutResult = { cart: Cart } | { review: string };

/**
 * "Reservar e pagar": confirma tudo com os fornecedores e monta o carrinho com o que o cliente escolheu.
 * Preço ou disponibilidade mudou → grava no orçamento e devolve `review` (o cliente vê o valor novo
 * antes de pagar). Cada orçamento tem um único carrinho: clicar duas vezes não cobra duas vezes.
 */
export async function checkoutQuote(db: Tx, q: QuoteRow, input: { selected: string[]; expectedPix: string; version: number }): Promise<CheckoutResult> {
  const guard = (row: QuoteRow | undefined) => {
    if (!row || row.status === "ARCHIVED" || row.status === "DRAFT") throw new QuoteError("Este orçamento não está mais disponível. Fale com a agência.");
    if (row.status === "PAID") throw new QuoteError("Este orçamento já foi pago");
    if (quoteState(row) === "EXPIRED") throw new QuoteError("Este orçamento venceu. Peça uma atualização para a agência.");
  };
  guard(q);
  const chosen = resolveSelection(await listQuoteItems(db, q.id), input.selected);
  if (!chosen.length) throw new QuoteError("Escolha pelo menos um item");

  const fresh = await requote(db, chosen);
  const down = fresh.find((f) => f.down);
  if (down) throw new QuoteError(`Não conseguimos confirmar “${down.item.title}” agora. Tente novamente em instantes.`);
  const changed = await storeFresh(db, fresh);
  const gone = fresh.filter((f) => f.issue);
  if (gone.length) return { review: gone.map((g) => `${g.item.title}: ${g.issue}`).join(". ") };
  if (changed.length) return { review: `O preço mudou em ${changed.join(", ")}. Confira o novo total antes de reservar.` };

  return db.transaction(async (tx) => {
    const [row] = await tx.select().from(quotes).where(eq(quotes.id, q.id)).for("update");
    guard(row);
    // a agência pode ter mexido depois que o cliente abriu a página (ou enquanto consultávamos)
    const items = resolveSelection(await listQuoteItems(tx, q.id), input.selected);
    const priced = priceQuoteItems(await loadPricingContext(tx, q.affiliateId), items);
    const total = pixTotal(priced, items);
    if (row.updatedAt.getTime() !== input.version || total !== input.expectedPix || items.some((i) => !fresh.some((f) => f.item.id === i.id))) return { review: "O orçamento foi atualizado. Confira os itens e o novo total antes de reservar." };

    let [cart] = await tx.select().from(carts).where(eq(carts.quoteId, q.id)).for("update");
    if (cart?.status === "CONVERTED") throw new QuoteError("Este orçamento já foi pago");
    if (!cart) {
      cart = await createCart(tx, q.affiliateId, q.createdByAffiliateUserId ? { type: "AFFILIATE", id: q.createdByAffiliateUserId } : { type: "ANONYMOUS" });
      await tx.update(carts).set({ quoteId: q.id }).where(eq(carts.id, cart.id));
    }
    // troca só o que veio do orçamento: um chip que o cliente somou na loja continua no carrinho
    await tx
      .update(cartItems)
      .set({ status: "REMOVED", statusChangedAt: new Date(), noticeAcknowledged: true })
      .where(and(eq(cartItems.cartId, cart.id), inArray(cartItems.status, ["ACTIVE", "EXPIRED", "UNAVAILABLE"]), sql`${cartItems.details} ? 'quoteItemId'`));
    for (const i of items) {
      const s = fresh.find((f) => f.item.id === i.id)!.quote!;
      const added = await addQuoteToCart(tx, cart, { ...s, paxRules: [], details: { ...s.details, quoteItemId: i.id } }, { destination: q.destination });
      if (i.affiliateMarginOverridePct !== null)
        await tx
          .update(cartItems)
          .set({ affiliateMarginOverridePct: i.affiliateMarginOverridePct, overrideByAffiliateUserId: i.overrideByAffiliateUserId, overrideAt: new Date() })
          .where(eq(cartItems.id, added.id));
    }
    return { cart };
  });
}

/** Fim da validade sugerida para novos orçamentos (dias corridos a partir de hoje). */
export const defaultValidUntil = (days = 5) => localDate(new Date(Date.now() + days * 86_400_000));
