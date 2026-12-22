/** Modelos de tela dos orçamentos. O do cliente nunca leva custo, margem, observação interna nem fornecedor. */
import { choiceGroup, effectiveSelection, parseMoney, type ManualItemInput, type QuoteItemDetails, type QuoteSelection } from "@/lib/quote";
import { paxSummary } from "@/lib/format";
import { CATEGORY_PHOTO, photo } from "@/lib/images";
import { stripSupplierMentions } from "@/lib/supplier-names";
import { localDate } from "@/lib/tz";
import type { Category } from "@/server/db/schema";
import { mediaUrl } from "@/server/media";
import type { PricedItem } from "@/server/pricing/cart-pricing";
import { money } from "@/server/pricing/money";
import type { QuoteItemRow } from "@/server/quotes/service";
import type { BoughtItem } from "@/server/quotes/paid";
import { isManualSupplier } from "@/server/suppliers/manual/adapter";

const TEXT_KEYS = ["description", "cabin", "baggage", "hotelName", "room", "board", "startTime", "endTime", "checkinTime", "checkoutTime", "medical", "luggage", "carModel", "pickup", "dropoff", "coverage", "cancellation"] as const;

/** Só os campos conhecidos passam para o cliente (os detalhes do fornecedor têm dados internos). */
export function publicDetails(raw: Record<string, unknown>): QuoteItemDetails {
  const out: QuoteItemDetails = {};
  for (const k of TEXT_KEYS) {
    const v = raw[k];
    if (typeof v === "string" && v.trim()) out[k] = stripSupplierMentions(v);
  }
  if (Array.isArray(raw.segments)) out.segments = raw.segments as QuoteItemDetails["segments"];
  if (Array.isArray(raw.rooms)) out.rooms = raw.rooms.filter((r): r is string => typeof r === "string").map(stripSupplierMentions);
  if (typeof raw.stars === "number") out.stars = raw.stars;
  return out;
}

export type QuoteItemVM = {
  id: string;
  category: Category;
  group: string;
  selection: QuoteSelection;
  title: string;
  subtitle: string | null;
  location: string | null;
  imageUrl: string;
  /** true = foto ilustrativa da categoria (a agência não enviou uma). */
  stockPhoto: boolean;
  serviceDate: string | null;
  serviceEndDate: string | null;
  pax: string;
  details: QuoteItemDetails;
  pix: string;
  installment: string;
};

/** `bought`: orçamento pago mostra só o que entrou no pedido, pelo valor cobrado. */
export function toQuoteItemVMs(all: QuoteItemRow[], priced: Map<string, PricedItem>, bought?: Map<string, BoughtItem>): QuoteItemVM[] {
  const items = bought?.size ? all.filter((i) => bought.has(i.id)) : all;
  return items.map((i) => {
    const b = bought?.get(i.id);
    const f = priced.get(i.id)!.final;
    const own = mediaUrl(i.imageUrl);
    return {
      id: i.id,
      category: i.category,
      group: choiceGroup(i.category),
      selection: b ? "INCLUDED" : effectiveSelection(items, i),
      title: i.title,
      subtitle: i.subtitle,
      location: i.location,
      imageUrl: own ?? photo(CATEGORY_PHOTO[i.category] ?? "planeWing", 900),
      stockPhoto: !own,
      serviceDate: i.serviceDate,
      serviceEndDate: i.serviceEndDate,
      pax: paxSummary(i.pax),
      details: publicDetails(i.details),
      pix: b?.charged ?? money(f.finalPix),
      installment: b?.installment ?? money(f.finalInstallment),
    };
  });
}

export type AgencyItemVM = QuoteItemVM & {
  rawSelection: QuoteSelection;
  manual: boolean;
  issue: string | null;
  /** Orçamento pago: ficou de fora da compra. */
  skipped: boolean;
  internalNote: string | null;
  priceValidUntil: string | null;
  /** Só ADMIN da agência. */
  commission: string | null;
  margin: { pct: string; defaultPct: string; overridden: boolean } | null;
  /** Item digitado: formulário preenchido para editar. */
  form: ManualItemInput | null;
};

export function toAgencyItemVMs(items: QuoteItemRow[], priced: Map<string, PricedItem>, o: { commission: boolean; margin: boolean; bought?: Map<string, BoughtItem> }): AgencyItemVM[] {
  const base = toQuoteItemVMs(items, priced);
  return items.map((i, n) => {
    const p = priced.get(i.id)!;
    const manual = isManualSupplier(i.supplierCode);
    const b = o.bought?.get(i.id);
    return {
      ...base[n],
      rawSelection: i.selection,
      manual,
      ...(b && { pix: b.charged, installment: b.installment }),
      skipped: !!o.bought?.size && !b,
      issue: i.issue,
      internalNote: i.internalNote,
      priceValidUntil: i.priceValidUntil?.toISOString() ?? null,
      commission: o.commission ? (b?.commission ?? money(p.final.affiliateCommission)) : null,
      margin: o.margin ? { pct: p.affiliateMargin.pct.toString(), defaultPct: p.affiliateDefaultMargin.pct.toString(), overridden: p.affiliateMargin.source === "OVERRIDE" } : null,
      form: manual ? formOf(i) : null,
    };
  });
}

export type SavedItem = { key: string; form: ManualItemInput; /** Quanto custou da última vez, para comparar. */ last: string | null };

/** Item já digitado → modelo para o próximo: sem data, horário nem preço, que mudam a cada viagem (o hotel mantém a hora do check-in). */
export function toSavedItems(items: QuoteItemRow[]): SavedItem[] {
  return items.map((i) => {
    const f = formOf(i);
    const p = f.price;
    const cost = p.mode === "TOTAL" ? p.total : p.adult || p.child;
    const n = parseMoney(cost);
    const sign = { BRL: "R$", USD: "US$", EUR: "€" }[p.currency];
    const people = f.adults + f.children;
    return {
      key: i.id,
      form: { ...f, id: null, startDate: "", endDate: "", priceUntilDate: "", priceUntilTime: "", ...(f.category === "LODGING" ? {} : { startTime: "", endTime: "" }), price: { ...p, adult: "", child: "", fees: "", total: "", public: "" } },
      last: n && `${sign} ${Number(n).toLocaleString("pt-BR", { minimumFractionDigits: 2 })} ${p.mode === "TOTAL" ? `no total, para ${people} ${people === 1 ? "pessoa" : "pessoas"}` : "por pessoa"}`,
    };
  });
}

/** Item gravado → formulário (inverso de buildManualItem). */
function formOf(i: QuoteItemRow): ManualItemInput {
  const d = i.details as QuoteItemDetails;
  const until = i.priceValidUntil;
  return {
    id: i.id,
    category: i.category as ManualItemInput["category"],
    title: i.title,
    location: i.location ?? "",
    imageUrl: i.imageUrl ?? "",
    description: d.description ?? "",
    startDate: i.serviceDate ?? "",
    endDate: i.serviceEndDate ?? "",
    startTime: d.startTime ?? d.checkinTime ?? "",
    endTime: d.endTime ?? d.checkoutTime ?? "",
    adults: i.pax.adults,
    children: i.pax.children,
    segments: d.segments ?? [],
    cabin: d.cabin ?? "",
    baggage: d.baggage ?? "",
    room: d.room ?? "",
    board: d.board ?? "",
    stars: d.stars ?? 0,
    medical: d.medical ?? "",
    luggage: d.luggage ?? "",
    carModel: d.carModel ?? "",
    pickup: d.pickup ?? "",
    dropoff: d.dropoff ?? "",
    coverage: d.coverage ?? "",
    cancellation: d.cancellation ?? "",
    internalNote: i.internalNote ?? "",
    priceUntilDate: until ? localDate(until) : "",
    priceUntilTime: until ? until.toLocaleTimeString("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit" }) : "",
    price: { public: "", ...(d.priceInput ?? { mode: "TOTAL", currency: i.costCurrency, adult: "", child: "", fees: "", total: "" }) },
  };
}
