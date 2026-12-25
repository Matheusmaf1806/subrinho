/**
 * Textos dos parceiros em português. As descrições chegam em inglês ou espanhol; as traduções ficam prontas
 * em textos.pt.json (chave = resumo do trecho original, ver `textKey`), sem serviço de tradução na hora.
 * Trecho sem tradução volta igual: a página mostra o resumo em português e guarda o original recolhido.
 */
import { createHash } from "node:crypto";
import { textLang } from "@/lib/text-lang";
import raw from "./textos.pt.json";

const DICT = raw as Record<string, string>;

const norm = (s: string) => s.normalize("NFC").replace(/\s+/g, " ").trim().replace(/\.+$/, "").trim().toLowerCase();
export const textKey = (s: string) => createHash("sha1").update(norm(s)).digest("base64url").slice(0, 9);

const known = (s: string): string | null => {
  const t = DICT[textKey(s)];
  if (!t) return null;
  // o ponto final segue o original (a chave ignora esse detalhe)
  const bare = t.replace(/(?<!\.)\.$/, "");
  return /[^.]\.$/.test(s.trim()) && /[\p{L}\d)]$/u.test(bare) ? `${bare}.` : bare;
};

const SAFETY: [RegExp, string][] = [
  [/^an? carbon monoxide detector$/i, "detector de monóxido de carbono"],
  [/^an? fire extinguisher$/i, "extintor de incêndio"],
  [/^an? smoke detector$/i, "detector de fumaça"],
  [/^an? security system$/i, "sistema de segurança"],
  [/^an? first aid kit$/i, "kit de primeiros socorros"],
  [/^window guards$/i, "grades nas janelas"],
];
const listPt = (xs: string[]) => (xs.length > 1 ? `${xs.slice(0, -1).join(", ")} e ${xs.at(-1)}` : xs[0]);

/** Frases padronizadas dos hotéis em que só mudam números, moedas ou itens. */
const PATTERNS: [RegExp, (m: RegExpMatchArray) => string | null][] = [
  [
    /^Safety features at this property include (.+)$/i,
    (m) => {
      const items = m[1].split(/,\s*(?:and\s+)?|\s+and\s+/).map((x) => SAFETY.find(([re]) => re.test(x.trim()))?.[1]);
      return items.every(Boolean) ? `Itens de segurança do hotel: ${listPt(items as string[])}` : null;
    },
  ],
  [
    /^Cash transactions at this property cannot exceed ([A-Z]{3}) ([\d.,]+), due to national regulations(?:\. For further details, please contact the property using information in the booking confirmation)?$/i,
    (m) => `Pagamentos em dinheiro no hotel não podem passar de ${m[1]} ${m[2]}, por lei do país`,
  ],
  [
    /^(One child|Up to (\d+) children) (\d+) years old (?:and|or) younger stays? free when occupying the parent or guardian's room, using existing bedding$/i,
    (m) => (m[2] ? `Até ${m[2]} crianças de até ${m[3]} anos ficam de graça no quarto dos pais ou responsáveis, usando as camas existentes` : `Uma criança de até ${m[3]} anos fica de graça no quarto dos pais ou responsáveis, usando as camas existentes`),
  ],
];

function sentence(s: string): string | null {
  const hit = known(s);
  if (hit) return hit;
  const bare = s.trim().replace(/\.$/, "");
  for (const [re, make] of PATTERNS) {
    const m = bare.match(re);
    const t = m && make(m);
    if (t) return s.trim().endsWith(".") ? `${t}.` : t;
  }
  return null;
}

/** Um trecho: inteiro ou, sem isso, frase por frase (só quando todas são conhecidas: nada de meio a meio). */
function piece(s: string): string | null {
  const whole = sentence(s);
  if (whole) return whole;
  const parts = s.split(/(?<=[.!?])\s+/);
  if (parts.length < 2) return null;
  const out = parts.map((x) => sentence(x) ?? (textLang(x) === "pt" && /[ãõçáéíóúâê]/i.test(x) ? x : null));
  return out.every(Boolean) ? out.join(" ") : null;
}

function line(l: string): string {
  const t = l.trim();
  if (!t) return l;
  const list = t.match(/^(Inclui|Não inclui): (.*)$/);
  if (list) return `${list[1]}: ${list[2].replace(/\.+$/, "").split(/;\s+/).map((x) => piece(x) ?? x).join("; ")}.`;
  const lead = t.match(/^Antes de ir: (.*)$/);
  if (lead) return `Antes de ir: ${piece(lead[1]) ?? lead[1]}`;
  return piece(t) ?? l;
}

/** Alguns hotéis chegam em português de Portugal: troca só as palavras que soam estranhas aqui. */
const BR: [RegExp, string][] = [
  [/\balojamento(s?)\b/g, "hotel"],
  [/\bAlojamento\b/g, "Hotel"], [/\bAlojamentos\b/g, "Hotéis"],
  [/\bem numerário\b/gi, "em dinheiro"],
  [/\bnumerário\b/gi, "dinheiro"],
  [/\bconsoante a\b/gi, "conforme a"],
  [/\bidentificação oficial com fotografia\b/gi, "documento oficial com foto"],
  [/\birá solicitar-lhe\b/gi, "vai solicitar"],
  [/\bpequeno[- ]almoço\b/gi, "café da manhã"],
  [/\bcasa(s?) de banho\b/gi, "banheiro$1"],
  [/\brece[pç]ção\b/gi, "recepção"],
  [/\bterá de apresentar\b/gi, "você precisa apresentar"],
  [/\bpoderão incorrer em custos adicionais\b/gi, "podem ter custo adicional"],
];
const brazilian = (t: string) => BR.reduce((s, [re, to]) => s.replace(re, (m, g) => (/^alojamento/.test(m) ? (g ? "hotéis" : "hotel") : to.replace("$1", typeof g === "string" ? g : ""))), t);

/** Texto em português quando há tradução; senão, o original. */
export function ptText(text: string | null | undefined): string {
  if (!text) return "";
  return brazilian(text.split("\n").map(line).join("\n"));
}
export const ptList = (list: string[] | null | undefined): string[] => [...new Set((list ?? []).map(ptText))];
