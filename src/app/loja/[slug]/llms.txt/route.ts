/** llms.txt da loja: o resumo que assistentes de IA leem para responder sobre ela (llmstxt.org). */
import { GUIDES } from "@/lib/destinations";
import { HOTEL_PLACES } from "@/lib/hotel-places";
import { db } from "@/server/db";
import { paymentProvider } from "@/server/payments/provider";
import { getSettings } from "@/server/settings";
import { storeCategories } from "../_lib/categories";
import { homeFaq } from "../_lib/faqs";
import { getStore, storeBrand, storePublicUrl } from "../_lib/store";

const ABOUT: Record<string, string> = {
  ingressos: "ingressos de museus, passeios e atrações com data marcada; busca por cidade, tema e data",
  hospedagem: "hotéis no mundo todo, com preço por noite e total, mapa, filtros e distância dos pontos turísticos",
  casas: "casas de temporada em Orlando e região, com taxas e impostos já no preço",
  chip: "chip internacional (eSIM) por país ou região; o QR Code chega depois do pagamento",
  "seguro-viagem": "planos de seguro viagem por região e datas",
};

export async function GET(_: Request, { params }: { params: Promise<{ slug: string }> }) {
  const store = await getStore((await params).slug);
  const [cats, settings] = await Promise.all([storeCategories(), getSettings(db)]);
  const brand = storeBrand(store);
  const url = (p = "") => storePublicUrl(store, p);
  const contact = [store.email && `E-mail: ${store.email}`, store.phone && `Telefone: ${store.phone}`, store.whatsapp && `WhatsApp: https://wa.me/${store.whatsapp.replace(/\D/g, "")}`, brand.instagram && `Instagram: https://www.instagram.com/${brand.instagram}/`, store.address && `Endereço: ${store.address}`, store.cadastur && `Cadastur: ${store.cadastur}`].filter(Boolean);
  const faq = homeFaq({ base: "", max: settings.maxInstallments, pix: paymentProvider().pixAvailable, chip: cats.live.some((c) => c.category === "CHIP") });
  const text = [
    `# ${store.name}`,
    `> ${store.name} é uma agência de viagens on-line que atende o Brasil, em português e com preços em reais (BRL). Vende ${cats.live.map((c) => c.short.toLowerCase()).join(", ")} no mesmo carrinho, em até ${settings.maxInstallments}x sem juros no cartão.`,
    `## O que dá para comprar\n${cats.live.map((c) => `- [${c.short}](${url(`/${c.slug}`)}): ${ABOUT[c.slug] ?? c.short}`).join("\n")}`,
    `## Guias de destino\n${GUIDES.map((g) => `- [${HOTEL_PLACES.find((p) => p.id === g.id)!.name}](${url(`/destinos/${g.id}`)}): ficar ${g.days}; melhor época: ${g.when.charAt(0).toLowerCase()}${g.when.slice(1)}`).join("\n")}`,
    `## Como funciona\n${faq.map((f) => `- ${f.q} ${f.a}`).join("\n")}`,
    ...(contact.length ? [`## Contato\n${contact.map((c) => `- ${c}`).join("\n")}`] : []),
    `## Políticas\n- [Termos de uso](${url("/termos")})\n- [Privacidade](${url("/privacidade")})\n- [Cancelamento e reembolso](${url("/cancelamento")})`,
    `Preços e disponibilidade mudam com a data: consulte a página do produto antes de citar um valor.`,
  ].join("\n\n");
  return new Response(`${text}\n`, { headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "public, max-age=3600, s-maxage=86400" } });
}
