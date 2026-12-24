/**
 * O que buscadores e assistentes de IA leem de cada página: endereço oficial, título, descrição e dados
 * estruturados (schema.org). Só entra informação que a página mostra ou que a agência cadastrou.
 */
import type { Metadata } from "next";
import type { PricedDetail, PricedSummary } from "@/server/catalog";
import { photo } from "@/lib/images";
import { productRef } from "@/server/suppliers/refs";
import { shown } from "./pay";
import { storeBrand, storePublicUrl, type Store } from "./store";

type Json = Record<string, unknown>;

/** Página que não é para aparecer em busca (carrinho, conta, pedido…). */
export const PRIVATE: Metadata["robots"] = { index: false, follow: false };

const clip = (s: string, n: number) => {
  const t = s.replace(/\s+/g, " ").trim();
  if (t.length <= n) return t;
  const cut = t.slice(0, n - 1);
  return `${cut.slice(0, Math.max(cut.lastIndexOf(" "), n - 25)).replace(/[\s,;:.]+$/, "")}…`;
};

/** Metadados completos de uma página pública. `path` sem datas nem filtros: é o endereço oficial dela. */
export function pageMeta(store: Store, o: { path: string; title: string; absolute?: boolean; description: string; image?: string | null; index?: boolean }): Metadata {
  const url = storePublicUrl(store, o.path);
  const description = clip(o.description, 158);
  const raw = o.image ?? photo("vernazza", 1200, 630);
  const image = raw.startsWith("/") ? new URL(raw, storePublicUrl(store)).toString() : raw;
  const full = o.absolute ? o.title : `${o.title} · ${store.name}`;
  return {
    title: o.absolute ? { absolute: o.title } : o.title,
    description,
    alternates: { canonical: url },
    openGraph: { type: "website", locale: "pt_BR", siteName: store.name, url, title: full, description, images: [image] },
    twitter: { card: "summary_large_image", title: full, description, images: [image] },
    ...(o.index === false ? { robots: { index: false, follow: true } } : {}),
  };
}

const orgId = (store: Store) => `${storePublicUrl(store)}#agencia`;

/** A agência: só os dados que ela cadastrou. */
export function agencyLd(store: Store): Json[] {
  const brand = storeBrand(store);
  const url = storePublicUrl(store);
  const abs = (u: string) => (u.startsWith("/") ? new URL(u, url).toString() : u);
  return [
    {
      "@type": "TravelAgency",
      "@id": orgId(store),
      name: store.name,
      url,
      slogan: brand.tagline,
      // foto que a agência escolheu ou o símbolo dela: nunca uma foto de banco de imagens
      image: abs(store.heroImageUrl || store.faviconUrl?.replace(/^data:.*/, "") || storePublicUrl(store, "/icone")),
      ...(store.logoUrl && !store.logoUrl.startsWith("data:") ? { logo: abs(store.logoUrl) } : {}),
      ...(store.legalName ? { legalName: store.legalName } : {}),
      ...(store.document ? { taxID: store.document } : {}),
      ...(store.email ? { email: store.email } : {}),
      ...(store.phone || store.whatsapp ? { telephone: store.phone || store.whatsapp } : {}),
      ...(store.address ? { address: store.address } : {}),
      ...(brand.instagram ? { sameAs: [`https://www.instagram.com/${brand.instagram}/`] } : {}),
      areaServed: { "@type": "Country", name: "Brasil" },
      currenciesAccepted: "BRL",
    },
    { "@type": "WebSite", "@id": `${url}#site`, url, name: store.name, inLanguage: "pt-BR", publisher: { "@id": orgId(store) } },
  ];
}

export function breadcrumbLd(store: Store, items: { name: string; path: string }[]): Json {
  return {
    "@type": "BreadcrumbList",
    itemListElement: [{ name: "Início", path: "" }, ...items].map((x, i) => ({ "@type": "ListItem", position: i + 1, name: x.name, item: storePublicUrl(store, x.path) })),
  };
}

export const faqLd = (items: { q: string; a: string }[]): Json => ({
  "@type": "FAQPage",
  mainEntity: items.map((x) => ({ "@type": "Question", name: x.q, acceptedAnswer: { "@type": "Answer", text: x.a } })),
});

const money = (p: PricedSummary["price"]) => Number(shown(p).toString()).toFixed(2);
const absImage = (store: Store, u: string) => (u.startsWith("/") ? new URL(u, storePublicUrl(store)).toString() : u);

export function listLd(store: Store, name: string, slug: string, list: PricedSummary[]): Json {
  return {
    "@type": "ItemList",
    name,
    numberOfItems: list.length,
    itemListElement: list.map((p, i) => ({ "@type": "ListItem", position: i + 1, name: p.title, url: storePublicUrl(store, `/${slug}/${productRef(p.supplierCode, p.productId)}`) })),
  };
}

/** Produto (ingresso, hotel ou casa) com o preço que a página mostra. */
export function productLd(store: Store, p: PricedDetail, path: string, description: string): Json {
  const url = storePublicUrl(store, path);
  const images = (p.hotel?.photos.map((x) => x.url) ?? p.gallery ?? (p.imageUrl ? [p.imageUrl] : [])).slice(0, 5).map((u) => absImage(store, u));
  const geo = p.hotel?.coordinates ?? p.geo;
  const offer = p.price
    ? { "@type": "Offer", url, price: money(p.price), priceCurrency: "BRL", availability: `https://schema.org/${p.options.some((o) => o.available) ? "InStock" : "OutOfStock"}`, seller: { "@id": orgId(store) } }
    : null;
  const place = { ...(geo ? { geo: { "@type": "GeoCoordinates", latitude: geo.lat, longitude: "lng" in geo ? geo.lng : (geo as { lon: number }).lon } } : {}), address: p.location };
  if (p.category === "LODGING")
    return { "@type": "Hotel", name: p.title, url, description, image: images, ...place, ...(p.stars ? { starRating: { "@type": "Rating", ratingValue: p.stars } } : {}), ...(offer ? { makesOffer: offer } : {}) };
  return {
    "@type": "Product",
    name: p.title,
    url,
    description,
    ...(images.length ? { image: images } : {}),
    category: p.category === "HOUSES" ? "Casa de temporada" : "Ingressos e passeios",
    ...(offer ? { offers: offer } : {}),
  };
}
