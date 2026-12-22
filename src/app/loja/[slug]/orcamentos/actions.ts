"use server";

/** Ações da agência nos orçamentos. Toda ação confere a sessão da agência e se o orçamento é desta loja. */
import { redirect } from "next/navigation";
import type { ActionState } from "@/components/ui-client";
import { callName, manualItemSchema, manualLines, type ManualItemInput, type QuoteSelection } from "@/lib/quote";
import { BrandingError, storePublicImage } from "@/server/admin/branding";
import { recordAudit } from "@/server/audit";
import { searchCatalog } from "@/server/catalog";
import { db } from "@/server/db";
import type { Category } from "@/server/db/schema";
import { affiliatePctForPix, quoteDisplayPrice } from "@/server/pricing/cart-pricing";
import { grossUp, round2 } from "@/server/pricing/money";
import { getSettings } from "@/server/settings";
import { flightPriceRule, type FlightPriceRule } from "@/lib/flight-price";
import { bookingOffers, checkQuery, FlightSearchError, searchOutbound, searchReturn, type BookingOffer, type FlightOption, type FlightQuery } from "@/server/flights/google-flights";
import { date } from "@/lib/format";
import { todayLocal } from "@/lib/tz";
import { PricingError } from "@/server/pricing/engine";
import {
  addCatalogItem,
  archiveQuote,
  createQuote,
  defaultValidUntil,
  duplicateQuote,
  getQuote,
  moveQuoteItem,
  publishQuote,
  QuoteError,
  refreshQuotePrices,
  removeQuoteItem,
  saveManualItem,
  setItemMargin,
  setItemSelection,
  updateQuote,
  type QuoteInput,
  type QuoteRow,
} from "@/server/quotes/service";
import { parseProductRef, productRef } from "@/server/suppliers/refs";
import { getAdapter } from "@/server/suppliers/registry";
import { manualSupplierFor } from "@/server/suppliers/manual/adapter";
import { SupplierError, SupplierIntegrationError } from "@/server/suppliers/types";
import { parseSearch, supplierParams } from "../_components/search-params";
import { storeInsight } from "../_lib/insight";
import { getStore, getStorePricing, revalidateStore, storePath, viewerFor, type Store } from "../_lib/store";

type Result = { ok?: boolean; error?: string; message?: string };

async function agency(slug: string) {
  const store = await getStore(slug);
  const viewer = await viewerFor(store);
  if (viewer?.kind !== "AFFILIATE") throw new QuoteError("Entre com o acesso da agência para mexer nos orçamentos");
  return { store, viewer };
}

async function owned(slug: string, id: string) {
  const a = await agency(slug);
  const quote = await getQuote(db, a.store.id, { id });
  if (!quote) throw new QuoteError("Orçamento não encontrado");
  return { ...a, quote };
}

const messageOf = (e: unknown): string | null => {
  if (e instanceof SupplierIntegrationError) {
    console.error("[orçamento] fornecedor:", e.message, e.detail ?? "");
    return "Não conseguimos consultar o fornecedor agora. Tente novamente em instantes.";
  }
  return e instanceof QuoteError || e instanceof SupplierError || e instanceof PricingError || e instanceof BrandingError ? e.message : null;
};

/** Executa, atualiza as telas do orçamento e transforma erro de regra em mensagem. */
async function run(slug: string, id: string, fn: (c: Awaited<ReturnType<typeof owned>>) => Promise<string | void>): Promise<Result> {
  let c;
  try {
    c = await owned(slug, id);
    const message = await fn(c);
    refresh(c.store, c.quote);
    return { ok: true, ...(message ? { message } : {}) };
  } catch (e) {
    const error = messageOf(e);
    if (!error) throw e;
    if (c) refresh(c.store, c.quote);
    return { error };
  }
}

function refresh(store: Store, q: QuoteRow) {
  revalidateStore(store, `/orcamentos/${q.id}`);
  revalidateStore(store, `/orcamento/${q.token}`);
  revalidateStore(store, "/orcamentos");
}

const str = (fd: FormData, k: string) => {
  const v = fd.get(k);
  return typeof v === "string" && v.trim() ? v.trim() : null;
};

function inputFrom(fd: FormData): QuoteInput {
  const n = (k: string, max: number) => Math.min(max, Math.max(0, Math.floor(Number(fd.get(k)) || 0)));
  const children = n("children", 20);
  const ages = String(fd.get("childrenAges") ?? "")
    .split(",")
    .filter((x) => x.trim() !== "")
    .map(Number)
    .filter((a) => Number.isInteger(a) && a >= 0 && a <= 17);
  if (ages.length < children) throw new QuoteError("Informe a idade de cada criança");
  const clientName = str(fd, "clientName") ?? "";
  const destination = str(fd, "destination")?.slice(0, 80) ?? null;
  return {
    clientName,
    title: str(fd, "title") ?? (destination ? `Viagem para ${destination}` : `Viagem de ${callName(clientName)}`),
    clientEmail: str(fd, "clientEmail")?.toLowerCase() ?? null,
    clientPhone: str(fd, "clientPhone")?.slice(0, 30) ?? null,
    destination,
    startDate: str(fd, "startDate"),
    endDate: str(fd, "endDate"),
    pax: { adults: n("adults", 30), children, ...(children ? { childrenAges: ages.slice(0, children) } : {}) },
    coverUrl: safeImage(str(fd, "coverUrl")),
    message: str(fd, "message"),
    conditions: str(fd, "conditions"),
    validUntil: str(fd, "validUntil"),
    showItemPrices: fd.get("showItemPrices") === "on",
  };
}

const safeImage = (v: string | null) => (v && (/^\/api\/public\/files\/[0-9a-f-]{36}$/i.test(v) || /^https:\/\/images\.unsplash\.com\//.test(v)) ? v : null);

export async function createQuoteAction(slug: string, _prev: ActionState, fd: FormData): Promise<ActionState> {
  let path: string;
  try {
    const { store, viewer } = await agency(slug);
    const q = await createQuote(db, store.id, viewer.user.id, inputFrom(fd));
    revalidateStore(store, "/orcamentos");
    path = await storePath(store, `/orcamentos/${q.id}`);
  } catch (e) {
    const error = messageOf(e);
    if (error) return { error };
    throw e;
  }
  redirect(path);
}

export async function updateQuoteAction(slug: string, id: string, _prev: ActionState, fd: FormData): Promise<ActionState> {
  return run(slug, id, async ({ quote }) => {
    await db.transaction(async (tx) => updateQuote(tx, quote, inputFrom(fd)));
    return "Dados da viagem salvos";
  });
}

export async function uploadQuoteImageAction(slug: string, fd: FormData): Promise<{ url?: string; error?: string }> {
  try {
    const { viewer } = await agency(slug);
    const file = fd.get("file");
    if (!(file instanceof File) || !file.size) return { error: "Escolha uma foto" };
    return { url: await storePublicImage(db, file, { label: "Foto", maxBytes: 3 * 1024 * 1024 }, { type: "AFFILIATE", id: viewer.user.id }) };
  } catch (e) {
    const error = messageOf(e);
    if (error) return { error };
    throw e;
  }
}

// ───────── Itens ─────────

export async function saveManualItemAction(slug: string, id: string, input: ManualItemInput): Promise<Result> {
  return run(slug, id, async ({ quote, store, viewer }) => {
    const ctx = input.category === "FLIGHT" && input.price?.public?.trim() ? await getStorePricing(store.id) : undefined;
    await db.transaction((tx) => saveManualItem(tx, quote, input, ctx && { ctx, userId: viewer.user.id }));
  });
}

export type PricePreview = {
  pix: string;
  installment: string;
  commission?: string;
  /** Voo pelo preço da companhia: a regra aplicada e, quando o custo não fecha, o motivo. */
  rule?: FlightPriceRule;
  limit?: "LOW" | "HIGH";
  /** Só o preço da companhia: falta o custo para saber a comissão. */
  needsCost?: boolean;
} | null;

/** Preço de venda enquanto a agência digita o custo (mesmas margens da loja). */
export async function previewPriceAction(slug: string, input: Pick<ManualItemInput, "category" | "adults" | "children" | "price">): Promise<PricePreview> {
  try {
    const { store } = await agency(slug);
    const parsed = manualItemSchema.pick({ category: true, adults: true, children: true, price: true }).safeParse(input);
    if (!parsed.success) return null;
    const { category, adults, children, price } = parsed.data;
    const [ctx, reveal] = await Promise.all([getStorePricing(store.id), storeInsight(store.id)]);
    const target = { category, supplierCode: manualSupplierFor(category), productId: "novo" };
    const rule = category === "FLIGHT" ? flightPriceRule(price.public) : null;
    let lines;
    try {
      lines = manualLines(price, { adults, children }, category);
    } catch (e) {
      if (!rule) throw e;
      // só o preço da companhia: já mostra o preço do cliente; a comissão espera o custo
      return { pix: rule.target, installment: round2(grossUp(rule.target, ctx.installmentFeePct)).toFixed(2), rule, needsCost: true };
    }
    if (rule && price.currency !== "BRL") return null;
    const r = rule ? affiliatePctForPix(ctx, target, price.currency, lines, rule.target, (await getSettings(db)).maxAffiliateMarginPct) : null;
    const p = quoteDisplayPrice(ctx, { ...target, affiliateMarginOverridePct: r ? r.pct.toFixed(4) : null }, price.currency, lines, null, { commission: reveal.commission });
    return {
      pix: p.pix.toFixed(2),
      installment: p.installment.toFixed(2),
      ...(p.commission ? { commission: p.commission.amount.toFixed(2) } : {}),
      ...(rule ? { rule, ...(r?.limit ? { limit: r.limit } : {}) } : {}),
    };
  } catch {
    return null; // valor incompleto: a tela só não mostra a prévia
  }
}

export type CatalogKind = "lodging" | "houses" | "tickets" | "insurance";
const KIND_CATEGORY: Record<CatalogKind, Category> = { lodging: "LODGING", houses: "HOUSES", tickets: "TICKETS", insurance: "INSURANCE" };

export type CatalogHit = { ref: string; title: string; subtitle: string | null; place: string; imageUrl: string | null; stars: number | null; rating: number | null; pix: string; optionId: string | null };
export type TripQuery = { destino: string; data: string; checkin: string; checkout: string; ida: string; volta: string; adultos: number; criancas: number; idades: number[]; quartos: number; seniores: number };

export async function searchQuoteCatalogAction(slug: string, kind: CatalogKind, fd: FormData): Promise<{ hits: CatalogHit[]; query?: TripQuery; error?: string }> {
  try {
    const { store } = await agency(slug);
    if (!KIND_CATEGORY[kind]) return { hits: [], error: "Categoria inválida" };
    const { d } = parseSearch(Object.fromEntries([...fd.entries()].filter((e): e is [string, string] => typeof e[1] === "string")));
    if (!d.destino) return { hits: [], error: "Informe o destino" };
    const [ctx, reveal] = await Promise.all([getStorePricing(store.id), storeInsight(store.id)]);
    let failed = false;
    const list = await searchCatalog(db, ctx, KIND_CATEGORY[kind], supplierParams(d, kind), { reveal: { ...reveal, supplier: false }, onError: () => (failed = true) });
    return {
      query: { destino: d.destino, data: d.data, checkin: d.checkin, checkout: d.checkout, ida: d.ida, volta: d.volta, adultos: d.adultos, criancas: d.criancas, idades: d.idades, quartos: d.quartos, seniores: d.seniores },
      hits: list.slice(0, 40).map((p) => ({
        ref: productRef(p.supplierCode, p.productId),
        title: p.title,
        subtitle: p.subtitle ?? null,
        place: p.area ?? p.location,
        imageUrl: p.imageUrl ?? null,
        stars: p.stars ?? null,
        rating: p.rating ?? null,
        pix: p.price.pix.toFixed(2),
        // seguro: a "opção" é a própria região buscada, não há segunda tela
        optionId: kind === "insurance" ? p.destination : null,
      })),
      ...(failed && !list.length ? { error: "Não conseguimos consultar agora. Tente de novo em instantes ou digite o item." } : {}),
    };
  } catch (e) {
    const error = messageOf(e);
    if (error) return { hits: [], error };
    throw e;
  }
}

export async function addCatalogItemAction(slug: string, id: string, kind: CatalogKind, ref: string, optionId: string | null, query: TripQuery): Promise<Result> {
  return run(slug, id, async ({ quote }) => {
    const target = parseProductRef(ref);
    if (!target) throw new QuoteError("Produto indisponível");
    const adapter = getAdapter(target.supplierCode);
    if (adapter.category !== KIND_CATEGORY[kind]) throw new QuoteError("Produto indisponível");
    const { d } = parseSearch({ ...Object.fromEntries(Object.entries(query).map(([k, v]) => [k, String(v)])) });
    const stay = kind === "lodging" || kind === "houses";
    const s = await adapter.quote({
      productId: target.productId,
      optionId,
      ...(stay ? { checkIn: d.checkin, checkOut: d.checkout } : kind === "insurance" ? { startDate: d.ida, endDate: d.volta } : { date: d.data }),
      pax:
        kind === "insurance"
          ? { adults: d.adultos, children: 0, seniors: d.seniores }
          : { adults: d.adultos, children: d.criancas, ...(d.criancas ? { childrenAges: d.idades } : {}), ...(kind === "lodging" ? { rooms: d.quartos } : {}) },
    });
    await db.transaction((tx) => addCatalogItem(tx, quote, s));
  });
}

export async function removeQuoteItemAction(slug: string, id: string, itemId: string): Promise<Result> {
  return run(slug, id, ({ quote }) => db.transaction((tx) => removeQuoteItem(tx, quote, itemId)));
}

export async function moveQuoteItemAction(slug: string, id: string, itemId: string, dir: -1 | 1): Promise<Result> {
  return run(slug, id, ({ quote }) => db.transaction((tx) => moveQuoteItem(tx, quote, itemId, dir === -1 ? -1 : 1)));
}

export async function setSelectionAction(slug: string, id: string, itemId: string, selection: QuoteSelection): Promise<Result> {
  return run(slug, id, async ({ quote }) => {
    if (!["INCLUDED", "OPTIONAL", "ALTERNATIVE"].includes(selection)) throw new QuoteError("Escolha inválida");
    await db.transaction((tx) => setItemSelection(tx, quote, itemId, selection));
  });
}

export async function setQuoteMarginAction(slug: string, id: string, itemId: string, pct: string | null): Promise<Result> {
  return run(slug, id, async ({ quote, viewer, store }) => {
    if (!viewer.adminMode) throw new QuoteError("Ligue o modo ADMIN para alterar a margem");
    const raw = pct === null ? null : pct.replace(",", ".").trim();
    if (raw !== null && (raw === "" || !Number.isFinite(Number(raw)))) throw new QuoteError("Informe a margem em %");
    await db.transaction((tx) => setItemMargin(tx, quote, itemId, raw, viewer.user));
    await recordAudit(db, {
      actor: { type: "AFFILIATE", id: viewer.user.id, name: viewer.user.name },
      affiliateId: store.id,
      action: "quote.margin_override",
      entity: "quote",
      entityId: quote.id,
      summary: raw === null ? `Restaurou a margem padrão de um item no orçamento ${quote.number}` : `Alterou a margem de um item no orçamento ${quote.number} para ${raw.replace(".", ",")}%`,
      data: { itemId },
    });
  });
}

export async function refreshPricesAction(slug: string, id: string): Promise<Result> {
  return run(slug, id, async ({ quote }) => {
    return refreshed(quote);
  });
}

async function refreshed(quote: QuoteRow): Promise<string> {
  const r = await refreshQuotePrices(db, quote);
  const parts = [
    r.changed.length ? `Preço novo em: ${r.changed.join(", ")}` : null,
    r.unavailable.length ? `Precisa de atenção: ${r.unavailable.join(", ")}` : null,
    r.down.length ? `Sem resposta agora: ${r.down.join(", ")}` : null,
  ].filter(Boolean);
  return parts.length ? parts.join(". ") : "Tudo certo: nenhum preço mudou";
}

/** Vários itens da mesma categoria viram "o cliente escolhe um". */
export async function makeAlternativesAction(slug: string, id: string, itemIds: string[]): Promise<Result> {
  return run(slug, id, ({ quote }) =>
    db.transaction(async (tx) => {
      for (const itemId of itemIds.slice(0, 40)) await setItemSelection(tx, quote, String(itemId), "ALTERNATIVE");
    }),
  );
}

// ───────── Situação ─────────

export async function publishQuoteAction(slug: string, id: string): Promise<Result> {
  return run(slug, id, async ({ quote, viewer, store }) => {
    await db.transaction((tx) => publishQuote(tx, quote));
    if (quote.status !== "SENT")
      await recordAudit(db, { actor: { type: "AFFILIATE", id: viewer.user.id, name: viewer.user.name }, affiliateId: store.id, action: "quote.publish", entity: "quote", entityId: quote.id, summary: `Liberou o orçamento ${quote.number} para ${quote.clientName}` });
  });
}

/** Orçamento vencido: nova validade e preços conferidos, num clique. */
export async function renewQuoteAction(slug: string, id: string): Promise<Result> {
  return run(slug, id, async ({ quote }) => {
    const validUntil = defaultValidUntil();
    await db.transaction((tx) => updateQuote(tx, quote, { validUntil }));
    return `Renovado até ${date(validUntil)}. ${await refreshed({ ...quote, validUntil })}`;
  });
}

export async function archiveQuoteAction(slug: string, id: string, archived: boolean): Promise<void> {
  await run(slug, id, ({ quote }) => archiveQuote(db, quote, archived));
}

/** Copia o orçamento para outro cliente e, se a ida mudar, leva a viagem para a nova data e confere os preços. */
export async function duplicateQuoteAction(slug: string, id: string, _prev: ActionState, fd: FormData): Promise<ActionState> {
  let path: string;
  try {
    const { store, quote, viewer } = await owned(slug, id);
    const copy = await db.transaction((tx) =>
      duplicateQuote(tx, quote, viewer.user.id, {
        clientName: str(fd, "clientName") ?? "",
        clientPhone: str(fd, "clientPhone")?.slice(0, 30) ?? null,
        clientEmail: str(fd, "clientEmail")?.toLowerCase() ?? null,
        startDate: str(fd, "startDate"),
        validUntil: defaultValidUntil(),
      }),
    );
    const moved = !!quote.startDate && copy.startDate !== quote.startDate;
    if (moved) await refreshQuotePrices(db, copy);
    revalidateStore(store, "/orcamentos");
    path = await storePath(store, `/orcamentos/${copy.id}?copia=${moved ? "datas" : "1"}`);
  } catch (e) {
    const error = messageOf(e);
    if (error) return { error };
    throw e;
  }
  redirect(path);
}

// ───────── Voo pelo Google Flights ─────────

export type FlightSearchInput = FlightQuery;
type FlightAnswer<T> = { data?: T; error?: string };

async function flightCall<T>(slug: string, q: FlightQuery, fn: (q: FlightQuery) => Promise<T>): Promise<FlightAnswer<T>> {
  try {
    await agency(slug);
    const clean: FlightQuery = {
      from: String(q.from ?? "").trim().toUpperCase(),
      to: String(q.to ?? "").trim().toUpperCase(),
      outbound: String(q.outbound ?? ""),
      inbound: q.inbound ? String(q.inbound) : null,
      adults: Math.floor(Number(q.adults) || 0),
      children: Math.floor(Number(q.children) || 0),
      cabin: String(q.cabin ?? ""),
    };
    const bad = checkQuery(clean, todayLocal());
    if (bad) return { error: bad };
    return { data: await fn(clean) };
  } catch (e) {
    if (e instanceof FlightSearchError || e instanceof QuoteError) return { error: e.message };
    console.error("[voos]", e);
    return { error: "Não conseguimos buscar no Google Flights agora. Tente de novo." };
  }
}

/** Opções de ida; com `departureToken`, as de volta daquela ida. */
export async function flightOptionsAction(slug: string, q: FlightSearchInput, departureToken?: string): Promise<FlightAnswer<FlightOption[]>> {
  return flightCall(slug, q, (c) => (departureToken ? searchReturn(c, String(departureToken)) : searchOutbound(c)));
}

/** Quem vende o voo escolhido e por quanto (a companhia primeiro). */
export async function flightOffersAction(slug: string, q: FlightSearchInput, bookingToken: string): Promise<FlightAnswer<BookingOffer[]>> {
  return flightCall(slug, q, (c) => bookingOffers(c, String(bookingToken)));
}
