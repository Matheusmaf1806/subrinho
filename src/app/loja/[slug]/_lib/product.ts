/**
 * Produto de uma página de detalhe. O React `cache` faz o cabeçalho (título, descrição) e a página usarem
 * a mesma consulta ao fornecedor, em vez de duas.
 */
import { cache } from "react";
import type { Metadata } from "next";
import { addDays } from "@/lib/tz";
import { db } from "@/server/db";
import { getProductDetail, type PricedDetail } from "@/server/catalog";
import type { Category } from "@/server/db/schema";
import { parseProductRef } from "@/server/suppliers/refs";
import type { HotelContent } from "@/server/suppliers/types";
import { parseSearch, supplierParams } from "../_components/search-params";
import { storeInsight } from "./insight";
import { pageMeta } from "./seo";
import { getStore, getStorePricing } from "./store";

type Kind = "tickets" | "lodging" | "houses";
const CATEGORY: Record<Kind, Category> = { tickets: "TICKETS", lodging: "LODGING", houses: "HOUSES" };

const load = cache(async (slug: string, ref: string, kind: Kind, search: string) => {
  const target = parseProductRef(ref);
  if (!target) return null;
  const raw = JSON.parse(search) as Record<string, string>;
  const store = await getStore(slug);
  const [ctx, reveal] = await Promise.all([getStorePricing(store.id), storeInsight(store.id)]);
  const { d: parsed, minDate } = parseSearch(raw);
  // casas: estadia padrão de 7 noites
  const d = kind === "houses" && !raw.checkout ? { ...parsed, checkout: addDays(parsed.checkin, 7) } : parsed;
  const p = await getProductDetail(db, ctx, target.supplierCode, target.productId, supplierParams(d, kind), { reveal }).catch((e) => {
    console.error(`[${kind}] ${target.supplierCode}/${target.productId}:`, e);
    return "busy" as const;
  });
  if (p === "busy") return p;
  if (!p || p.category !== CATEGORY[kind]) return null;
  return { target, store, ctx, reveal, raw, d, minDate, p };
});

/** null = não existe; "busy" = a consulta falhou agora (a página convida a tentar de novo, nunca diz que não existe). */
export const loadProduct = (slug: string, ref: string, kind: Kind, raw: Record<string, string>) => load(slug, ref, kind, JSON.stringify(raw));

const val = (p: PricedDetail, re: RegExp) => p.info.find((i) => re.test(i.label))?.value.split(";")[0].trim();
const inPlace = (p: PricedDetail) => (p.destination && !p.title.includes(p.destination) ? ` em ${p.destination}` : "");

const starsPt = (n: number) => String(n).replace(".", ",");

/** Resumo em português, só com dados do produto: vale para o buscador e para abrir a página. */
export function productSummary(p: PricedDetail): string {
  if (p.category === "TICKETS") {
    const [time, cancel] = [val(p, /^dura/i), val(p, /^cancel/i)];
    return [`${p.title}${inPlace(p)}.`, time && `Duração: ${time.toLowerCase()}.`, cancel && `${cancel.replace(/ até \d.*$/, "")}.`, "Ingresso no celular e preço em reais."].filter(Boolean).join(" ");
  }
  if (p.category === "HOUSES") {
    const h = p.house;
    const facts = h ? ` com ${h.bedrooms} ${h.bedrooms === 1 ? "quarto" : "quartos"}, para até ${h.maxGuests} hóspedes${h.privatePool ? " e piscina privativa" : ""}` : "";
    return `${p.title}: casa de temporada${facts}. Preço em reais, com taxas e impostos inclusos.`;
  }
  const near = p.hotel?.nearby?.[0];
  return `${p.title}${p.stars ? `, hotel ${starsPt(p.stars)} estrelas` : ", hotel"}${inPlace(p)}. ${near ? "Veja fotos, quartos, localização" : "Veja fotos, quartos"} e regras de cancelamento, com preço em reais e parcelado no cartão.`;
}

const PATH: Record<Kind, string> = { tickets: "ingressos", lodging: "hospedagem", houses: "casas" };
export async function productMeta(slug: string, ref: string, kind: Kind, raw: Record<string, string>): Promise<Metadata> {
  const hit = await loadProduct(slug, ref, kind, raw);
  if (!hit || hit === "busy") return { robots: { index: false, follow: true } };
  const { p, store } = hit;
  return pageMeta(store, {
    path: `/${PATH[kind]}/${ref}`,
    title: `${p.title}${inPlace(p)}`,
    description: productSummary(p),
    image: p.hotel?.photos[0]?.url ?? p.imageUrl,
  });
}

/** Abertura da página do hotel em português: estrelas, lugar, o que tem perto e o que oferece. */
export function hotelLead(p: PricedDetail, h: HotelContent, amenities: string[]): string {
  const near = h.nearby.slice(0, 2).map((n) => `${n.name}${n.distance ? ` (${n.distance})` : ""}`);
  const offers = amenities.slice(0, 5).map((a) => a.charAt(0).toLowerCase() + a.slice(1));
  return [
    `${p.title} é um hotel${p.stars ? ` ${starsPt(p.stars)} estrelas` : ""}${p.destination ? ` em ${p.destination}` : ""}.`,
    near.length ? `Fica perto de ${near.join(" e ")}.` : null,
    offers.length ? `Oferece ${offers.slice(0, -1).join(", ")}${offers.length > 1 ? " e " : ""}${offers.at(-1)}.` : null,
    h.times.checkInFrom ? `Check-in a partir das ${h.times.checkInFrom}${h.times.checkOutUntil ? ` e check-out até ${h.times.checkOutUntil}` : ""}.` : null,
  ]
    .filter(Boolean)
    .join(" ");
}
