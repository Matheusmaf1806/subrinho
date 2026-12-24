/**
 * Nome do quarto em português ("Standard Room 2 Double Beds" → "Quarto standard, 2 camas de casal").
 * Só traduz quando conhece todas as palavras: sobrou uma desconhecida (nome próprio do hotel), devolve
 * null e a página mostra o nome original.
 */
const NUM = "(?:(\\d+)\\s+)?";
type Rule = [RegExp, (m: RegExpMatchArray) => string];
const beds = (n: string | undefined, kind: string) => (!n || n === "1" ? `cama ${kind}` : `${n} camas ${kind}`);

const BEDS: Rule[] = [
  [/\bdouble or twin beds?\b/, () => "cama de casal ou 2 de solteiro"],
  [/\btwin or double beds?\b/, () => "cama de casal ou 2 de solteiro"],
  [new RegExp(`\\b${NUM}king(?: size)? beds?\\b`), (m) => beds(m[1], "king")],
  [new RegExp(`\\b${NUM}queen(?: size)? beds?\\b`), (m) => beds(m[1], "queen")],
  [new RegExp(`\\b${NUM}double beds?\\b`), (m) => beds(m[1], "de casal")],
  [new RegExp(`\\b${NUM}twin beds\\b`), (m) => `${m[1] ?? 2} camas de solteiro`],
  [new RegExp(`\\b${NUM}(?:single|twin) beds?\\b`), (m) => beds(m[1], "de solteiro")],
  [new RegExp(`\\b${NUM}sofa ?beds?\\b`), (m) => (m[1] && m[1] !== "1" ? `${m[1]} sofás-cama` : "sofá-cama")],
  [new RegExp(`\\b${NUM}bunk beds?\\b`), (m) => (m[1] && m[1] !== "1" ? `${m[1]} beliches` : "beliche")],
];
const EXTRAS: Rule[] = [
  [/\bwith view\b/, () => "com vista"],
  [/\bpark access\b/, () => "acesso ao parque"],
  [/\bliving area\b/, () => "com sala de estar"],
  [/\b(?:city|town) view\b/, () => "vista da cidade"],
  [/\bpool view\b/, () => "vista da piscina"],
  [/\bgarden view\b/, () => "vista do jardim"],
  [/\blake view\b/, () => "vista do lago"],
  [/\b(?:sea|ocean) view\b/, () => "vista do mar"],
  [/\bpark view\b/, () => "vista do parque"],
  [/\bbalcony\b/, () => "com varanda"],
  [/\bterrace\b/, () => "com terraço"],
  [/\bkitchenette\b/, () => "com cozinha compacta"],
  [/\bkitchen\b/, () => "com cozinha"],
  [/\bnon[- ]?smoking\b/, () => "não fumante"],
  [/\baccessible\b/, () => "acessível"],
];
// [palavra, no masculino (quarto, estúdio), no feminino (suíte)]
const CLASS: [RegExp, string, string][] = [
  [/\bstandard\b/, "standard", "standard"],
  [/\bsuperior\b/, "superior", "superior"],
  [/\bdeluxe\b/, "deluxe", "deluxe"],
  [/\bpremium\b/, "premium", "premium"],
  [/\bcomfort\b/, "conforto", "conforto"],
  [/\bexecutive\b/, "executivo", "executiva"],
  [/\bpresidential\b/, "presidencial", "presidencial"],
  [/\bjunior\b/, "júnior", "júnior"],
  [/\bfamily\b/, "família", "família"],
  [/\bclassic\b/, "clássico", "clássica"],
  [/\beconomy\b/, "econômico", "econômica"],
  [/\bquadruple\b/, "quádruplo", "quádrupla"],
  [/\btriple\b/, "triplo", "tripla"],
  [/\bsingle\b/, "individual", "individual"],
  [/\bdouble\b/, "duplo", "dupla"],
];

export function roomNamePt(raw: string): string | null {
  let rest = raw.toLowerCase().replace(/\s+/g, " ").trim();
  if (!rest) return null;
  const take = (rules: Rule[]) =>
    rules.flatMap(([re, pt]) => {
      const m = rest.match(re);
      if (!m) return [];
      rest = rest.replace(re, " ");
      return [pt(m)];
    });
  const bed = take(BEDS);
  const extra = take(EXTRAS);
  const suite = /\bsuite\b/.test(rest);
  const studio = /\bstudio\b/.test(rest);
  rest = rest.replace(/\b(?:suite|studio|rooms?)\b/g, " ");
  const cls = CLASS.flatMap(([re, m, f]) => {
    if (!re.test(rest)) return [];
    rest = rest.replace(re, " ");
    return [suite ? f : m];
  });
  // "and", "with" e pontuação que ligavam as partes
  if (rest.replace(/\b(?:and|with)\b/g, " ").replace(/[\s,&()/.-]+/g, "")) return null;
  const kind = suite ? (studio ? "Suíte estúdio" : "Suíte") : studio ? "Estúdio" : "Quarto";
  const bedText = bed.length > 1 ? `${bed.slice(0, -1).join(", ")} e ${bed.at(-1)}` : bed[0];
  return [[kind, ...cls].join(" "), bedText, ...extra].filter(Boolean).join(", ");
}
