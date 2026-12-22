/**
 * Itens digitados pela agência no orçamento (voo, carro e o que não está no catálogo).
 *
 * Funcionam como um fornecedor sem API: o "preço do fornecedor" é o que está gravado no orçamento
 * (quote_items), a cotação confere se o orçamento ainda vale e a reserva é sempre feita por gente
 * (`manualIssue`): depois de pago, a própria agência compra, emite e registra o localizador no painel dela.
 * A Subrinho não aprova o preço destes itens, e o custo deles volta para a agência no repasse.
 *
 * Não aparecem na vitrine: getAdapter() encontra, mas allAdapters()/adaptersFor() não listam.
 */
import { eq } from "drizzle-orm";
import { getDb, type Tx } from "@/server/db";
import { quoteItems, quotes, type Category } from "@/server/db/schema";
import { startOfLocalDay, todayLocal } from "@/lib/tz";
import { SupplierError, type SupplierAdapter } from "../types";

export const MANUAL_SUPPLIERS: { code: string; name: string; category: Category }[] = [
  { code: "MANUAL_FLIGHT", name: "Voo informado pela agência", category: "FLIGHT" },
  { code: "MANUAL_LODGING", name: "Hospedagem informada pela agência", category: "LODGING" },
  { code: "MANUAL_TICKETS", name: "Experiência informada pela agência", category: "TICKETS" },
  { code: "MANUAL_INSURANCE", name: "Seguro informado pela agência", category: "INSURANCE" },
  { code: "MANUAL_CAR", name: "Carro informado pela agência", category: "CAR_RENTAL" },
];

export const isManualSupplier = (code: string) => MANUAL_SUPPLIERS.some((m) => m.code === code);

export function manualSupplierFor(category: Category): string {
  const m = MANUAL_SUPPLIERS.find((x) => x.category === category);
  if (!m) throw new SupplierError("Esta categoria não aceita item digitado");
  return m.code;
}

async function readItem(id: string, tx?: Tx) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const [row] = await (tx ?? getDb()).select({ item: quoteItems, quote: quotes }).from(quoteItems).innerJoin(quotes, eq(quotes.id, quoteItems.quoteId)).where(eq(quoteItems.id, id));
  return row ?? null;
}

function createManualAdapter(m: (typeof MANUAL_SUPPLIERS)[number]): SupplierAdapter {
  return {
    code: m.code,
    name: m.name,
    category: m.category,
    defaultCurrency: "BRL",
    live: true,
    manualIssue: true,
    destinations: () => [],
    search: async () => [],
    getProduct: async () => null,
    async quote(req, ctx) {
      const row = await readItem(req.productId, ctx?.tx);
      if (!row || row.item.supplierCode !== m.code || row.quote.status === "ARCHIVED") throw new SupplierError("Este item não está mais disponível no orçamento");
      const { item, quote } = row;
      if (quote.validUntil && quote.validUntil < todayLocal()) throw new SupplierError("O orçamento venceu. Peça uma atualização para a agência");
      if (item.priceValidUntil && item.priceValidUntil <= new Date()) throw new SupplierError("O prazo deste preço terminou. Peça uma atualização para a agência");
      const { priceInput: _cost, ...details } = item.details as Record<string, unknown>;
      return {
        supplierCode: m.code,
        category: item.category,
        productId: item.productId,
        optionId: item.optionId,
        title: item.title,
        subtitle: item.subtitle,
        location: item.location,
        imageUrl: item.imageUrl,
        serviceDate: item.serviceDate,
        serviceEndDate: item.serviceEndDate,
        expiresAt: item.serviceDate ? startOfLocalDay(item.serviceDate) : null,
        currency: item.costCurrency,
        lines: item.lines,
        // o preço foi negociado para este grupo: a quantidade não muda no carrinho
        pax: item.pax,
        paxRules: [],
        // a observação interna segue só no pedido (painel Subrinho), nunca nas telas do cliente
        details: { ...details, quoteNumber: quote.number, ...(item.internalNote ? { internalNote: item.internalNote } : {}) },
        quoteRef: `ORC-${quote.number}`,
      };
    },
    async book() {
      throw new SupplierError("Item de orçamento: a reserva é feita pela agência e registrada no pedido");
    },
  };
}

export const MANUAL_ADAPTERS: ReadonlyMap<string, SupplierAdapter> = new Map(MANUAL_SUPPLIERS.map((m) => [m.code, createManualAdapter(m)]));
