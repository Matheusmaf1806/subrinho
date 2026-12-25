/** Vitrine de ingressos: quais vêm primeiro e os temas do filtro (a partir do título em português). */
import type { PricedSummary } from "@/server/catalog";

const ICONS = [/torre eiffel/i, /sagrada fam/i, /est[aá]tua da liberdade/i, /pante[aã]o de roma/i, /louvre/i, /castelo de santo [aâ]ngelo/i, /alhambra/i, /acr[oó]pole/i, /museu do prado|\bprado\b/i, /mesquita-catedral|real alc[aá]zar/i, /cristo redentor/i, /chich[eé]n itz/i, /one world/i, /versalhes/i, /grand canyon/i, /montju/i, /museu|catedral|pal[aá]cio/i];
const rank = (p: PricedSummary) => {
  // só o áudio, sem a entrada: não representa o lugar na vitrine
  if (/^audioguia\b/i.test(p.title)) return ICONS.length;
  const i = ICONS.findIndex((r) => r.test(p.title));
  return i < 0 ? ICONS.length : i;
};

/** Lugares famosos na frente, um de cada; o resto segue do menor para o maior preço. */
export function iconicFirst(list: PricedSummary[]): PricedSummary[] {
  const seen = new Set<number>();
  const top: PricedSummary[] = [];
  const rest: PricedSummary[] = [];
  for (const p of list) {
    const r = rank(p);
    if (r < ICONS.length && !seen.has(r)) {
      seen.add(r);
      top.push(p);
    } else rest.push(p);
  }
  return [...top.sort((a, b) => rank(a) - rank(b)), ...rest];
}

export const THEMES: { id: string; label: string; test: RegExp }[] = [
  { id: "museus", label: "Museus e monumentos", test: /museu|gal(eria|lery)|catedral|pal[aá]cio|castelo|alhambra|alc[aá]zar|pante[aã]o|acr[oó]pole|bas[ií]lica|torre|sagrada|louvre|mesquita/i },
  { id: "barco", label: "Barcos e cruzeiros", test: /barco|cruzeiro|catamar[aã]|veleiro|lancha|iate|sena|dan[uú]bio|balsa/i },
  { id: "onibus", label: "Ônibus turístico", test: /[oô]nibus|hop-on|big bus|tootbus/i },
  { id: "noite", label: "Noite e shows", test: /noite|noturn|show|flamenco|tango|fado|moulin|concerto|coco bongo/i },
  { id: "sabores", label: "Comida e vinho", test: /vinho|vin[ií]cola|tapas|degusta|cozinha|gastron|cerveja|u[ií]sque|jantar|comida|paella|bodega/i },
  { id: "natureza", label: "Natureza e aventura", test: /snorkel|cenote|trilha|parque nac|baleia|bugg|quadriciclo|tirolesa|bal[aã]o|surfe|caiaque|cachoeira|praia|ilha|isla|camelo|mergulho/i },
  { id: "bate-volta", label: "Bate e volta", test: /saindo d|bate e volta|em um dia/i },
];
