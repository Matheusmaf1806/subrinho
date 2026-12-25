/** Busca e detalhe de produtos agregando fornecedores, já com o preço da loja do afiliado. */
import { recordSupplierFailure } from "@/server/monitoring";
import { eq } from "drizzle-orm";
import type { Tx } from "@/server/db";
import { suppliers, type Category } from "@/server/db/schema";
import { quoteDisplayPrice, type PricingContext } from "@/server/pricing/cart-pricing";
import { mediaUrl, mediaUrls } from "@/server/media";
import { stripSupplierMentions, stripSupplierMentionsList } from "@/lib/supplier-names";
import { noEmDash } from "@/lib/text";
import { adaptersFor, getAdapter } from "@/server/suppliers/registry";
import { SupplierError, type HotelContent, type OfferOption, type ProductDetail, type ProductSummary, type SearchParams, type SupplierAdapter } from "@/server/suppliers/types";
import { ptList, ptText } from "@/server/i18n/pt";
import type { Decimal } from "@/server/pricing/money";
import type { InstallmentPlan } from "@/server/pricing/engine";

/** Texto do parceiro pronto para a loja: sem nome de fornecedor e em português quando há tradução. */
const storeText = (t: string | null | undefined) => ptText(stripSupplierMentions(t));
const storeList = (l: string[] | null | undefined) => ptList(stripSupplierMentionsList(l));

export type DisplayPrice = { pix: Decimal; installment: Decimal; plan: InstallmentPlan; commission?: { amount: Decimal; pct: Decimal } };

/**
 * O que a loja mostra a mais para quem está logado com permissão (decidido no servidor, ver
 * storeInsight): a comissão da agência (ADMIN dela). Sem permissão, o campo nem entra nos dados da página.
 * O nome do fornecedor nunca sai daqui: só o Painel Subrinho mostra quem fornece.
 */
export type Reveal = { commission: boolean };
const NO_REVEAL: Reveal = { commission: false };
export type PricedSummary = ProductSummary & { price: DisplayPrice; offers: number };
export type PricedOption = OfferOption & { supplierCode: string; productId: string; price: DisplayPrice | null };
/** price = null quando o produto existe mas não há disponibilidade para os parâmetros (ex.: hotel lotado). */
export type PricedDetail = Omit<ProductDetail, "options"> & { price: DisplayPrice | null; options: PricedOption[] };

export async function activeSupplierCodes(tx: Tx): Promise<Set<string>> {
  const rows = await tx.select({ code: suppliers.code }).from(suppliers).where(eq(suppliers.active, true));
  return new Set(rows.map((r) => r.code));
}

function priceOf(ctx: PricingContext, s: { category: Category; supplierCode: string; productId: string }, optionId: string | null, o: Pick<OfferOption, "currency" | "lines" | "minSellPrice">, reveal: Reveal = NO_REVEAL) {
  try {
    return quoteDisplayPrice(ctx, { ...s, optionId }, o.currency, o.lines, o.minSellPrice, { commission: reveal.commission });
  } catch {
    return null;
  }
}

type SearchOpts = { onError?: (supplierCode: string, error: unknown) => void; reveal?: Reveal };

function runSearch(tx: Tx, a: SupplierAdapter, params: SearchParams, opts: SearchOpts): Promise<ProductSummary[]> {
  return a.search(params).catch(async (e) => {
    if (!(e instanceof SupplierError)) console.error(`[busca] ${a.code}:`, e);
    else if (e.message && !/^Informe|^Escolha|^Cada quarto|^O check|^Estadias/.test(e.message)) console.warn(`[busca] ${a.code}: ${e.message}`);
    opts.onError?.(a.code, e);
    await recordSupplierFailure(tx, a.code, e, "busca");
    return [] as ProductSummary[];
  });
}

/** Resultados dos fornecedores → lista da loja: com preço, sem repetir hotel, do mais barato ao mais caro. */
function mergeResults(ctx: PricingContext, lists: ProductSummary[][], reveal: Reveal): PricedSummary[] {
  const priced: PricedSummary[] = [];
  for (const s of lists.flat()) {
    const price = priceOf(ctx, s, null, s, reveal);
    // sem tarifa (preço zero) não dá para vender: fica fora da vitrine e da busca
    if (price && price.pix.gt(0)) priced.push({ ...s, price, offers: 1 });
  }
  // Mesmo hotel em vários fornecedores → mostra o menor preço.
  const grouped = new Map<string, PricedSummary>();
  for (const p of priced) {
    const key = p.groupKey ?? `${p.supplierCode}:${p.productId}`;
    const cur = grouped.get(key);
    if (!cur) grouped.set(key, p);
    else {
      const best = p.price.pix.lt(cur.price.pix) ? p : cur;
      // a posição e a foto podem vir só de um dos fornecedores
      grouped.set(key, { ...best, geo: best.geo ?? cur.geo ?? p.geo, imageUrl: best.imageUrl ?? cur.imageUrl ?? p.imageUrl, offers: cur.offers + 1 });
    }
  }
  // fotos pelo domínio da loja (o endereço original revela o fornecedor)
  return [...grouped.values()].sort((a, b) => a.price.pix.comparedTo(b.price.pix)).map((p) => ({ ...p, title: noEmDash(p.title), subtitle: noEmDash(p.subtitle), location: noEmDash(p.location), imageUrl: mediaUrl(p.imageUrl) }));
}

export async function searchCatalog(tx: Tx, ctx: PricingContext, category: Category, params: SearchParams, opts: SearchOpts = {}): Promise<PricedSummary[]> {
  const active = await activeSupplierCodes(tx);
  const results = await Promise.all(adaptersFor(category, active).map((a) => runSearch(tx, a, params, opts)));
  return mergeResults(ctx, results, opts.reveal ?? NO_REVEAL);
}

/**
 * O que já está pronto para mostrar: a lista guardada do fornecedor lento (ou a consulta rápida dele, se não
 * houver) e a busca normal dos outros. Para vitrine: não dispara a busca pesada. O preço é conferido ao adicionar.
 */
export async function searchCatalogReady(tx: Tx, ctx: PricingContext, category: Category, params: SearchParams, opts: SearchOpts = {}): Promise<PricedSummary[]> {
  const adapters = adaptersFor(category, await activeSupplierCodes(tx));
  const lists = await Promise.all(adapters.map((a) => (a.quickSearch ? a.quickSearch(params).catch(() => [] as ProductSummary[]) : runSearch(tx, a, params, opts))));
  return mergeResults(ctx, lists, opts.reveal ?? NO_REVEAL);
}

/** Tempo dado à busca completa depois que já existe algo para mostrar. */
const GRACE_MS = 250;

/**
 * Busca em duas etapas, para fornecedor lento: `first` sai assim que há o que mostrar (lista guardada,
 * primeiros resultados ou um fornecedor mais rápido) e `rest` traz a lista completa e atual.
 * `rest` = null quando `first` já é a lista completa. Nunca rejeita.
 */
export async function searchCatalogLive(tx: Tx, ctx: PricingContext, category: Category, params: SearchParams, opts: SearchOpts = {}): Promise<{ first: PricedSummary[]; rest: Promise<PricedSummary[]> | null }> {
  const reveal = opts.reveal ?? NO_REVEAL;
  const adapters = adaptersFor(category, await activeSupplierCodes(tx));
  const got = new Map<string, ProductSummary[]>();
  let ready!: () => void;
  const something = new Promise<void>((r) => (ready = r));
  const full = Promise.all(
    adapters.map(async (a) => {
      const list = await runSearch(tx, a, params, opts);
      if (list.length || !got.has(a.code)) got.set(a.code, list);
      if (list.length) ready();
      return list;
    }),
  );
  for (const a of adapters)
    a.quickSearch?.(params)
      .then((list) => {
        if (!list.length || got.has(a.code)) return;
        got.set(a.code, list);
        ready();
      })
      .catch(() => {}); // a busca completa é quem informa a falha
  const done = await Promise.race([full.then(() => true), something.then(() => new Promise<false>((r) => setTimeout(() => r(false), GRACE_MS)))]);
  if (done) return { first: mergeResults(ctx, [...got.values()], reveal), rest: null };
  // `got` no fim: a lista completa de cada fornecedor (ou a guardada, se ele falhou agora)
  return { first: mergeResults(ctx, [...got.values()], reveal), rest: full.then(() => mergeResults(ctx, [...got.values()], reveal)) };
}

export async function getProductDetail(
  tx: Tx,
  ctx: PricingContext,
  supplierCode: string,
  productId: string,
  params: SearchParams,
  opts: { reveal?: Reveal } = {},
): Promise<PricedDetail | null> {
  const reveal = opts.reveal ?? NO_REVEAL;
  const active = await activeSupplierCodes(tx);
  if (!active.has(supplierCode)) return null;
  const adapter = getAdapter(supplierCode);
  const detail = await adapter.getProduct(productId, params).catch(async (e) => {
    await recordSupplierFailure(tx, supplierCode, e, "produto");
    throw e;
  });
  if (!detail) return null;

  let options: PricedOption[] = detail.options.map((o) => ({
    ...o,
    supplierCode,
    productId: detail.productId,
    price: priceOf(ctx, detail, o.optionId, o, reveal),
  }));

  // Hotel vendido por outros fornecedores: junta as opções e mantém a mais barata por quarto/regime.
  if (detail.groupKey) {
    for (const other of adaptersFor(detail.category, active)) {
      if (other.code === supplierCode) continue;
      const list = await other.search({ ...params, destination: detail.destination }).catch(() => []);
      const twin = list.find((x) => x.groupKey === detail.groupKey);
      if (!twin) continue;
      const od = await other.getProduct(twin.productId, params).catch(() => null);
      if (!od) continue;
      options.push(
        ...od.options.map((o) => ({ ...o, supplierCode: other.code, productId: od.productId, price: priceOf(ctx, od, o.optionId, o, reveal) })),
      );
    }
    const byTitle = new Map<string, PricedOption>();
    for (const o of options) {
      const cur = byTitle.get(o.title);
      if (!cur || (o.price && (!cur.price || o.price.pix.lt(cur.price.pix)))) byTitle.set(o.title, o);
    }
    options = [...byTitle.values()];
  }
  options.sort((a, b) => (a.price && b.price ? a.price.pix.comparedTo(b.price.pix) : a.price ? -1 : 1));
  const price = detail.lines.length ? priceOf(ctx, detail, null, detail, reveal) : null;
  // hospedagem/casa sem disponibilidade nas datas: a página aparece com o motivo (sem preço)
  const unavailable = options.length === 0 || options.every((o) => !o.available);
  if (!price && !((detail.category === "LODGING" || detail.category === "HOUSES" || detail.category === "TICKETS") && unavailable)) return null;
  return {
    ...detail,
    title: noEmDash(detail.title),
    subtitle: noEmDash(detail.subtitle),
    location: noEmDash(detail.location),
    description: storeText(detail.description),
    highlights: ptList(detail.highlights.map((h) => noEmDash(h))),
    info: detail.info.map((i) => ({ ...i, value: ptText(noEmDash(i.value)) })),
    imageUrl: mediaUrl(detail.imageUrl),
    gallery: detail.gallery ? mediaUrls(detail.gallery) : undefined,
    price,
    options: options.map((o) => ({
      ...o,
      title: noEmDash(o.title),
      description: ptText(noEmDash(o.description)),
      attributes: o.attributes?.map((a) => ({ ...a, value: noEmDash(a.value) })),
      notes: o.notes ? storeList(o.notes) : o.notes,
      room: o.room ? { ...o.room, photos: mediaUrls(o.room.photos), amenities: storeList(o.room.amenities) } : o.room,
    })),
    hotel: detail.hotel ? hotelForStore(detail.hotel) : detail.hotel,
  };
}

/** Conteúdo do hotel pelo domínio da loja: fotos cifradas e textos sem o nome do fornecedor. */
function hotelForStore(h: HotelContent): HotelContent {
  return {
    ...h,
    photos: h.photos.flatMap((p) => {
      const url = mediaUrl(p.url);
      return url ? [{ url, tag: p.tag }] : [];
    }),
    about: h.about.map((a) => ({ ...a, text: storeText(a.text) })).filter((a) => a.text),
    amenities: h.amenities.map((g) => ({ ...g, items: storeList(g.items) })).filter((g) => g.items.length),
    roomAmenities: storeList(h.roomAmenities),
    nearby: h.nearby.filter((n) => stripSupplierMentions(n.name)).map((n) => ({ ...n, name: noEmDash(n.name) })),
    policies: h.policies.map((p) => ({ ...p, items: storeList(p.items) })).filter((p) => p.items.length),
    issues: h.issues.map((i) => ({ ...i, text: storeText(i.text) })).filter((i) => i.text),
  };
}

// ───────── Conteúdo para o orçamento ─────────

/** O que o cliente lê sobre um hotel, casa ou passeio dentro do orçamento (sem preço e sem fornecedor). */
export type ProductStory = {
  photos: { url: string; tag: string | null }[];
  about: { title: string | null; text: string }[];
  amenities: string[];
  highlights: string[];
  nearby: { name: string; distance: string | null }[];
  policies: { title: string; items: string[] }[];
  map: { lat: number; lng: number } | null;
};

const STORY_TTL = 12 * 3_600_000;
const STORY_RETRY = 10 * 60_000;
const stories = new Map<string, { until: number; story: Promise<ProductStory | null> }>();

/**
 * Fotos e textos do produto, guardados por 12 h: o link do orçamento é aberto muitas vezes e o conteúdo quase não muda.
 * Nunca lança erro nem segura a página: fornecedor lento ou fora do ar = null (o orçamento aparece sem o extra).
 */
export function productStory(supplierCode: string, productId: string, params: SearchParams, waitMs = 9000): Promise<ProductStory | null> {
  const key = `${supplierCode}:${productId}`;
  const now = Date.now();
  let hit = stories.get(key);
  if (!hit || hit.until < now) {
    if (stories.size > 400) stories.delete(stories.keys().next().value!);
    const entry = { until: now + STORY_TTL, story: Promise.resolve<ProductStory | null>(null) };
    entry.story = (async () => storyOf(await getAdapter(supplierCode).getProduct(productId, params)))()
      .catch(() => null)
      .then((s) => {
        if (!s) entry.until = Date.now() + STORY_RETRY;
        return s;
      });
    stories.set(key, (hit = entry));
  }
  let timer: ReturnType<typeof setTimeout>;
  const late = new Promise<null>((done) => (timer = setTimeout(() => done(null), waitMs)));
  return Promise.race([hit.story, late]).finally(() => clearTimeout(timer));
}

function storyOf(d: ProductDetail | null): ProductStory | null {
  if (!d) return null;
  const h = d.hotel ? hotelForStore(d.hotel) : null;
  const photos = h?.photos.length ? h.photos.map((p) => ({ url: p.url, tag: p.tag })) : mediaUrls(d.gallery ?? []).map((url) => ({ url, tag: null }));
  const text = storeText(d.description);
  return {
    photos: photos.slice(0, 40),
    about: (h?.about.length ? h.about : text.split(/\n{2,}/).map((t) => ({ title: null, text: t.trim() }))).filter((a) => a.text).slice(0, 8),
    amenities: [...new Set([...(h?.amenities.flatMap((g) => g.items) ?? []), ...(h?.roomAmenities ?? [])])].slice(0, 60),
    highlights: storeList(d.highlights).map((x) => noEmDash(x)).slice(0, 12),
    nearby: (h?.nearby ?? []).map((n) => ({ name: n.name, distance: n.distance })).slice(0, 10),
    policies: (h?.policies ?? []).slice(0, 6),
    map: h?.coordinates ?? null,
  };
}
