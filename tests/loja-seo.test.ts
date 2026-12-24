import { describe, expect, it } from "vitest";
import { GUIDES } from "@/lib/destinations";
import { HOTEL_PLACES } from "@/lib/hotel-places";
import { houseTitlePt } from "@/lib/house-title";
import { atWidth, fit } from "@/lib/images";
import { landDots } from "@/lib/globe";
import { cityPt, countryPt } from "@/lib/place-names";
import { textLang } from "@/lib/text-lang";
import { THEMES } from "@/app/loja/[slug]/_lib/tickets";
import { notOperating, ticketTitlePt, titleKey } from "@/server/suppliers/tue/titles";
import { TITLES_PT } from "@/server/suppliers/tue/titles.pt";

describe("nomes em português", () => {
  it("casas: os formatos que chegam viram uma frase só", () => {
    expect(houseTitlePt("2 Bedrooms/ 2 Bathrooms/ Champions Gate (1143DL)")).toBe("Casa de 2 quartos em Champions Gate (1143DL)");
    expect(houseTitlePt("4 BD/ 3 BA/ Rolling Hills Estates (7952 HE)")).toBe("Casa de 4 quartos em Rolling Hills Estates (7952 HE)");
    expect(houseTitlePt("Brand New! 5 BD/ 4.5 BA/ Windsor Cay - 16258 CC")).toBe("Casa de 5 quartos em Windsor Cay (16258 CC)");
    expect(houseTitlePt("3 Bedroom/ 2.5 bathroom Encantada Resort (3146 YL)", "Townhouse")).toBe("Townhouse de 3 quartos em Encantada Resort (3146 YL)");
    expect(houseTitlePt("Tennessee 2 BD/ 2 BA/ Pigeon Forge")).toBe("Casa de 2 quartos em Pigeon Forge");
  });
  it("casas: fora do formato, o título não muda", () => {
    expect(houseTitlePt("Fantastic Lake View/ Pool/ Hot Tub/ Near Disney")).toBe("Fantastic Lake View/ Pool/ Hot Tub/ Near Disney");
    expect(houseTitlePt("Casa H01 101")).toBe("Casa H01 101");
  });
  it("ingressos: chaves normalizadas, sem tradução vazia; desconhecido fica como veio", () => {
    for (const [k, v] of Object.entries(TITLES_PT)) {
      expect(titleKey(k)).toBe(k);
      expect(v.trim().length).toBeGreaterThan(3);
      expect(v).not.toContain("—");
    }
    expect(ticketTitlePt("Passeio Que Não Existe")).toBe("Passeio Que Não Existe");
  });
  it("passeio marcado como fora de operação não entra", () => {
    expect(notOperating("(No opera)Hop-On Hop-Off")).toBe(true);
    expect(notOperating("Ópera de Viena")).toBe(false);
  });
  it("cidades e países", () => {
    expect([cityPt("Venezia"), cityPt("London"), cityPt("Cascais"), countryPt("Italy")]).toEqual(["Veneza", "Londres", "Cascais", "Itália"]);
  });
});

it("idioma do texto do parceiro", () => {
  expect(textLang("Enjoy the best of the city with a guided tour of the museum and the old town.")).toBe("en");
  expect(textLang("Disfruta de la ciudad con una visita guiada por el museo y los barrios del centro.")).toBe("es");
  expect(textLang("Conheça o museu com um guia e veja as obras do acervo no seu ritmo.")).toBe("pt");
  expect(textLang("")).toBe("pt");
});

it("fotos: só o tamanho muda, endereço de fora fica igual", () => {
  expect(atWidth("/m/abc?w=960", 320)).toBe("/m/abc?w=320");
  expect(new URL(atWidth("https://images.unsplash.com/photo-1?w=1600&h=1000&fit=crop", 800)).searchParams.get("h")).toBe("500");
  expect(fit("https://outro.site/a.jpg", "100vw")).toEqual({ src: "https://outro.site/a.jpg" });
  expect(fit("/m/abc", "100vw", 640).srcSet).toBe("/m/abc?w=160 160w, /m/abc?w=320 320w, /m/abc?w=480 480w, /m/abc?w=640 640w");
});

it("guias: todo guia tem lugar no mapa, fuso válido e nada de travessão", () => {
  for (const g of GUIDES) {
    expect(HOTEL_PLACES.some((p) => p.id === g.id), g.id).toBe(true);
    expect(() => new Intl.DateTimeFormat("pt-BR", { timeZone: g.tz })).not.toThrow();
    expect(JSON.stringify(g)).not.toContain("—");
    expect(g.see.length).toBeGreaterThanOrEqual(4);
  }
  expect(new Set(GUIDES.map((g) => g.id)).size).toBe(GUIDES.length);
});

it("temas de ingresso: exemplos caem no tema certo", () => {
  const of = (t: string) => THEMES.filter((x) => x.test.test(t)).map((x) => x.id);
  expect(of("Cruzeiro pelo Sena")).toContain("barco");
  expect(of("Museu do Louvre: ingresso")).toContain("museus");
  expect(of("Museu do Louvre: ingresso")).not.toContain("barco");
});

it("globo: a malha de pontos fica pronta rápido", () => {
  const t = performance.now();
  expect(landDots(1.7).length).toBeGreaterThan(9000);
  expect(performance.now() - t).toBeLessThan(400);
});
