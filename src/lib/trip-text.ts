/**
 * Lê o pedido do cliente (conversa do WhatsApp, e-mail, anotação) e preenche os dados da viagem.
 * São regras fixas, sem IA: responde na hora, não custa nada e o texto não sai do navegador.
 * O que não está claro fica de fora: a agência completa, nunca corrige um chute.
 */
import { AIRPORTS } from "./airports";
import { PLACE_NAMES } from "./places";
import { addDays } from "./tz";

export type TripText = {
  clientName?: string;
  clientPhone?: string;
  clientEmail?: string;
  destination?: string;
  /** Outros lugares citados ("Paris e Roma"): o orçamento guarda um destino só. */
  others: string[];
  origin?: string;
  startDate?: string;
  endDate?: string;
  adults?: number;
  /** Uma posição por criança; null = a idade não foi dita. Ausente = o texto não fala de crianças. */
  ages?: (number | null)[];
};

/** Sem acento e minúsculo, com o MESMO comprimento: a posição achada aqui vale no texto original. */
export const foldSame = (t: string) => Array.from(t, (c) => (c.length === 1 ? (c.normalize("NFD")[0] ?? c).toLowerCase()[0] : "  ")).join("");

// ───────── Datas ─────────

const MONTHS = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
const MONTH = "(janeiro|fevereiro|marco|abril|maio|junho|julho|agosto|setembro|outubro|novembro|dezembro|jan|fev|mar|abr|mai|jun|jul|ago|set|out|nov|dez)\\b\\.?";
const pad = (n: number) => String(n).padStart(2, "0");

function iso(y: number, m: number, d: number): string | null {
  const t = new Date(Date.UTC(y, m - 1, d));
  return m >= 1 && m <= 12 && t.getUTCMonth() === m - 1 && t.getUTCDate() === d ? `${y}-${pad(m)}-${pad(d)}` : null;
}

/** Dia e mês sem ano: a próxima vez que essa data acontece depois de `after`. */
export function nextDate(d: number, m: number, after: string): string | null {
  const y = Number(after.slice(0, 4));
  for (let k = 0; k < 5; k++) {
    const v = iso(y + k, m, d);
    if (v && v > after) return v;
  }
  return null;
}

type RawDate = { at: number; d: number; m: number; y?: number };

function datesIn(t: string, today: string): [string?, string?] {
  const month = (s: string) => MONTHS.indexOf(s.slice(0, 3)) + 1;
  const year = (s?: string) => (s ? Number(s.length === 2 ? `20${s}` : s) : undefined);
  const found: RawDate[] = [];
  let rest = t;
  const take = (re: RegExp, fn: (m: RegExpMatchArray) => RawDate[]) => {
    for (const m of [...rest.matchAll(re)]) {
      found.push(...fn(m));
      rest = rest.slice(0, m.index) + " ".repeat(m[0].length) + rest.slice(m.index! + m[0].length);
    }
  };
  const to = "\\s*(?:a|ao|ate|ate o|-|–)\\s*(?:o\\s+)?(?:dia\\s+)?";
  const pair = (at: number, d1: string, d2: string, m: number, y?: number): RawDate[] => {
    const [a, b] = [Number(d1), Number(d2)];
    // "28 a 5 de janeiro": o primeiro dia é do mês anterior
    const back = a > b;
    return [{ at, d: a, m: back ? (m === 1 ? 12 : m - 1) : m, y: y && back && m === 1 ? y - 1 : y }, { at: at + 1, d: b, m, y }];
  };
  take(/\b(20\d{2})-(\d{2})-(\d{2})\b/g, (m) => [{ at: m.index!, y: Number(m[1]), m: Number(m[2]), d: Number(m[3]) }]);
  take(new RegExp(`\\b(\\d{1,2})${to}(\\d{1,2})\\s*(?:de\\s+|/)?${MONTH}(?:\\s*(?:de\\s+|/)?(20\\d{2}))?`, "g"), (m) => pair(m.index!, m[1], m[2], month(m[3]), year(m[4])));
  take(new RegExp(`(?<![\\d/])(\\d{1,2})${to}(\\d{1,2})/(\\d{1,2})(?:/(20\\d{2}|\\d{2}))?(?![\\d/])`, "g"), (m) => pair(m.index!, m[1], m[2], Number(m[3]), year(m[4])));
  take(new RegExp(`\\b(\\d{1,2})o?\\s*(?:de\\s+|/)?${MONTH}(?:\\s*(?:de\\s+|/)?(20\\d{2}))?`, "g"), (m) => [{ at: m.index!, d: Number(m[1]), m: month(m[2]), y: year(m[3]) }]);
  take(/(?<![\d/.,-])(\d{1,2})[/.-](\d{1,2})(?:[/.-](20\d{2}|\d{2}))?(?![\d/]|[.,]\d|,?\s*as\s+\d)/g, (m) => [{ at: m.index!, d: Number(m[1]), m: Number(m[2]), y: year(m[3]) }]);

  // "em janeiro, dia 15 a 22": o mês veio antes dos dias
  if (!found.length) take(new RegExp(`\\b${MONTH}[^\\d\\n]{0,14}?\\bdias?\\s+(\\d{1,2})${to}(\\d{1,2})\\b`, "g"), (m) => pair(m.index!, m[2], m[3], month(m[1])));

  const list = found.sort((a, b) => a.at - b.at);
  let start: string | undefined;
  for (const f of list) {
    const v = f.y ? iso(f.y, f.m, f.d) : nextDate(f.d, f.m, start ?? today);
    if (!v || v <= today) continue; // nascimento, data que já passou ou "31/02"
    if (!start) start = v;
    else if (v > start) return [start, v];
  }
  const nights = start && t.match(new RegExp(`\\b${NUM}\\s*(?:noites?|diarias?)\\b`));
  return [start, nights ? addDays(start!, count(nights[1])) : undefined];
}

// ───────── Pessoas ─────────

const WORDS = ["zero", "um", "dois", "tres", "quatro", "cinco", "seis", "sete", "oito", "nove", "dez"];
const NUM = "(\\d{1,2}|uma?|dois|duas|tres|quatro|cinco|seis|sete|oito|nove|dez)";
const count = (s: string) => (/^\d/.test(s) ? Number(s) : s === "uma" ? 1 : s === "duas" ? 2 : WORDS.indexOf(s));

function agesIn(t: string, kids: number): number[] {
  const out: number[] = [];
  // "5 e 8 anos", "8 meses"; comemoração não é idade
  for (const m of t.matchAll(/((?:\d{1,2}\s*(?:anos?)?\s*(?:,\s*e|,|e|\/)\s*)*\d{1,2})\s*(anos?|aninhos?|mes(?:es)?)\b(?!\s*(?:de\s+)?(?:casad|casament|junt|namor|empresa))/g)) {
    if (/(?:faz|fazer|fazemos|completar|completamos|comemorar|celebrar|comemorando|ha)\s*(?:os\s+)?(?:nossos\s+)?$/.test(t.slice(0, m.index))) continue;
    const nums = m[1].match(/\d{1,2}/g)!.map(Number);
    if (m[2].startsWith("mes")) {
      const months = nums.pop()!;
      out.push(...nums, ...(/\d\s*anos?\s*e\s*$/.test(m[1].slice(0, m[1].lastIndexOf(String(months)))) ? [] : [0]));
    } else out.push(...nums);
  }
  if (out.length) return out;
  const labeled = t.match(/\bidades?\s*(?:das\s+criancas\s*)?[:=(]\s*((?:\d{1,2}\s*(?:,|e|\/)\s*)*\d{1,2})\b/)?.[1].match(/\d{1,2}/g)?.map(Number);
  if (labeled) return labeled;
  // "eu e as crianças (8 e 11)": o parêntese logo depois só pode ser idade
  if (!kids) return t.match(/\b(?:criancas|filh[oa]s)\s*\(((?:\d{1,2}\s*(?:,|e|\/)\s*)*\d{1,2})\)/)?.[1].match(/\d{1,2}/g)?.map(Number) ?? [];
  // "2 crianças (5 e 8)": sem "anos", só vale se a conta fecha com o número de crianças
  const m = t.match(/(?:crianc\w*|filh\w*|chd|kids?|menores)\s*(?:\(|:|de|com|idades?|,)*\s*(?:idades?:?\s*)?((?:\d{1,2}\s*(?:,|e|\/)\s*)*\d{1,2})\b(?!\s*(?:a|ao|ate|de|-|\/|adult|pess|noit|dia|crian))/);
  const nums = m?.[1].match(/\d{1,2}/g)?.map(Number) ?? [];
  return nums.length === kids ? nums : [];
}

function paxIn(source: string): { adults?: number; ages?: (number | null)[] } {
  // formulário: "Adultos: 2" vira "2 adultos"; a quebra de linha separa, para "2⏎Crianças" não juntar
  const t = source.replace(/\b(adultos?|criancas?|bebes?|pessoas|passageiros|viajantes)\s*\**\s*[:=]\s*\**\s*(\d{1,2})\b/g, " $2 $1 ;").replace(/\n/g, " ; ");
  const all = (re: string) => [...t.matchAll(new RegExp(re, "g"))];
  const first = (re: string) => {
    const m = t.match(new RegExp(re));
    return m ? count(m[1]) : undefined;
  };
  const babies = first(`\\b${NUM}\\s*(?:bebes?|inf)\\b`) ?? (/\b(?:meu|minha|nosso|nossa|com|o|a)\s+bebe\b/.test(t) ? 1 : 0);
  const counted = first(`\\b${NUM}\\s*(?:criancas?|chd|kids?|menores)\\b`) ?? first(`\\b${NUM}\\s*filh[oa]s?\\b`);
  const single = all("\\b(?:meu|minha|nosso|nossa)\\s+(?:filh[oa]|filhinh[oa]|net[oa]|sobrinh[oa]|entead[oa])\\b(?!s)").length || (/\b(?:e|com|mais)\s+(?:filh[oa]|crianca)\b/.test(t) ? 1 : 0);
  let kids = (counted ?? single) + babies;
  const spoken = agesIn(t, kids);
  const talksKids = /\b(?:filh|crianc|bebe|menin[oa]|net[oa]|sobrinh|chd|kid)/.test(t);
  const young = talksKids ? spoken.filter((a) => a <= 17) : [];
  const grown = talksKids && !/\badult/.test(t) ? spoken.filter((a) => a >= 18 && a <= 40).length : 0;
  // filho de 20 anos viaja como adulto
  if (grown && counted === undefined ? single : grown && young.length + grown === kids) kids = Math.max(young.length, kids - grown);
  if (!kids) kids = young.length;
  const said = counted !== undefined || babies > 0 || single > 0 || young.length > 0;
  const zero = /\b(?:sem|nenhuma)\s+criancas?\b/.test(t);
  const ages = zero ? [] : said ? Array.from({ length: Math.min(12, kids) }, (_, i) => (young.length === kids ? young[i] : null)) : undefined;

  let adults = first(`\\b${NUM}\\s*(?:adultos?|adultas?|adts?|adl)\\b`);
  if (adults === undefined) {
    const total = first(`\\b(?:somos|seremos|estamos em|vamos em|iremos em|familia de|grupo de|total de)\\s+(?:em\\s+)?${NUM}\\b(?!\\s*casais)`) ?? first(`\\b${NUM}\\s*(?:pessoas|pax|passageiros|viajantes|amig[oa]s)\\b`);
    if (total !== undefined && total > kids) adults = total - kids;
  }
  if (adults === undefined) {
    const couples = first(`\\b${NUM}\\s*casais\\b`);
    const partner = /\b(?:casal|marido|esposa|esposo|mulher|namorad[oa]|noiv[oa]|companheir[oa]|lua de mel)\b/.test(t);
    const parents = /\bmeus\s+(?:pais|sogros|avos)\b/.test(t) ? 2 : 0;
    const relatives = all("\\b(?:minha|meu)\\s+(?:mae|pai|sogr[oa]|irma|irmao|amig[oa]|av[oa]|ti[oa]|prim[oa]|cunhad[oa])\\b").length;
    const alone = /\b(?:sozinh[oa]|so eu|somente eu|apenas eu)\b/.test(t);
    if (couples) adults = couples * 2;
    else if (partner || parents || relatives) adults = 1 + (partner ? 1 : 0) + parents + relatives + grown;
    else if (alone || /\beu\s+e\s+(?:(?:meus?|minhas?|os|as|[a-z]+)\s+)?(?:filh|crianc)/.test(t)) adults = 1 + grown;
  }
  return { ...(adults && adults <= 30 ? { adults } : {}), ...(ages ? { ages } : {}) };
}

// ───────── Lugares ─────────

/** Lugares que a agência vende pelo próprio nome, mesmo que no mapa fiquem junto de uma cidade maior. */
const OWN = [
  "Maragogi", "Porto de Galinhas", "Jericoacoara", "Trancoso", "Arraial d'Ajuda", "Praia do Forte", "Pipa", "Balneário Camboriú", "Canela", "Riviera Maya", "Playa del Carmen", "Tulum",
  "Mykonos", "Miami Beach", "Fort Lauderdale", "Sintra", "Toscana", "Costa Amalfitana", "Machu Picchu", "Interlaken", "Lucerna", "Mônaco", "Nápoles", "Varadero", "Montego Bay", "Valle Nevado",
  "Osaka", "Tel Aviv", "Bruges", "Newark",
];
/** Como as pessoas escrevem no celular. */
const SLANG: Record<string, string> = {
  disney: "Orlando", "disney paris": "Paris", "disneyland paris": "Paris", disneyland: "Los Angeles", universal: "Orlando", ny: "Nova York", nyc: "Nova York", bh: "Belo Horizonte", sp: "São Paulo", rj: "Rio de Janeiro", rio: "Rio de Janeiro",
  poa: "Porto Alegre", floripa: "Florianópolis", foz: "Foz do Iguaçu", noronha: "Fernando de Noronha", jeri: "Jericoacoara", vegas: "Las Vegas", "estados unidos": "Estados Unidos", bsb: "Brasília", cwb: "Curitiba", guarulhos: "São Paulo", congonhas: "São Paulo", viracopos: "Campinas",
  "costa do sauipe": "Costa do Sauípe", "rio quente": "Rio Quente", "caldas novas": "Caldas Novas", "campos do jordao": "Campos do Jordão", "beto carrero": "Balneário Camboriú", "sao miguel dos milagres": "São Miguel dos Milagres", europa: "Europa", caribe: "Caribe", nordeste: "Nordeste",
};
const clean = (s: string) => foldSame(s).replace(/[^a-z0-9]+/g, " ").trim();
const DICT: { key: string; name: string; region: boolean }[] = (() => {
  const map = new Map<string, { name: string; region: boolean }>();
  for (const p of PLACE_NAMES) for (const k of p.keys) if (!map.has(k)) map.set(k, { name: p.name, region: p.region });
  for (const a of AIRPORTS) {
    const city = a.replace(/\s*\(.*$/, "");
    if (!map.has(clean(city))) map.set(clean(city), { name: city, region: false });
  }
  for (const n of OWN) map.set(clean(n), { name: n, region: false });
  for (const [k, name] of Object.entries(SLANG)) map.set(k, { name, region: ["europa", "caribe", "nordeste", "estados unidos"].includes(k) });
  return [...map].map(([key, v]) => ({ key, ...v })).sort((a, b) => b.key.length - a.key.length);
})();
/** Também são palavra comum, sobrenome ou festa: só valem depois de "para", "em", "conhecer"… */
const DOUBTFUL = new Set(["natal", "lima", "vitoria", "salvador", "porto", "belem", "florenca", "santiago", "nice", "bonito", "pipa", "canela", "celebration", "hollywood", "florence", "universal", "rio", "sp", "rj", "foz", "seul", "roma", "versailles", "havana", "peru", "brasil", "firenze", "tampa"]);
const PLACE_RE = new RegExp(`(?<![a-z0-9])(${DICT.map((d) => d.key.replace(/ /g, "[\\s'’-]+")).join("|")})(?![a-z0-9])`, "g");
const FROM = /(?:saindo|partindo|saida|saidas|embarque|embarcando|embarcar|origem|sair|partir|moro|moramos|sou|somos|resido|aeroporto)\s*(?:de|do|da|por|em|:|-)?\s*(?:o\s+|a\s+)?(?:aeroporto\s+(?:de|do)\s+)?$/;

function placesIn(t: string, raw: string): { destination?: string; others: string[]; origin?: string } {
  const hits: { name: string; region: boolean; at: number }[] = [];
  let origin: string | undefined;
  for (const m of t.matchAll(PLACE_RE)) {
    const key = m[1].replace(/[\s'’-]+/g, " ");
    const hit = DICT.find((d) => d.key === key);
    if (!hit) continue;
    const before = t.slice(Math.max(0, m.index - 40), m.index);
    const after = t.slice(m.index + m[0].length, m.index + m[0].length + 14);
    if (key === "usa" && raw.slice(m.index, m.index + 3) !== "USA") continue; // "minha filha usa…"
    if (FROM.test(before) || (/(?:^|\s)de\s+$/.test(before) && /^\s*(?:para|pra|->|→|x\s)/.test(after))) {
      origin ??= hit.name;
      continue;
    }
    if (DOUBTFUL.has(key) && !/(?:\b(?:para|pra|em|conhecer|visitar|a|destino:?|destino\s+e|quer|quero|queremos|pacote|viagem|ir|e|passar\s+por)|[:,/+])\s*$/.test(before)) continue;
    // sobrenome depois de nome próprio ("Ana e Lima") e lista de lugares ("Lisboa e Porto"): só a lista vale
    if (DOUBTFUL.has(key) && /(?:\be|[,/+])\s*$/.test(before) && !hits.length) continue;
    if (key === "natal" && /\b(?:e|a)\s*$/.test(before)) continue;
    hits.push({ name: hit.name, region: hit.region, at: m.index });
  }
  const names = [...new Set([...hits.filter((h) => !h.region), ...hits.filter((h) => h.region)].map((h) => h.name))].filter((n) => n !== origin);
  const cities = new Set(hits.filter((h) => !h.region).map((h) => h.name));
  return { destination: names[0], others: names.slice(1).filter((n) => cities.has(n)).slice(0, 4), origin };
}

// ───────── Cliente ─────────

const HEADER = /^[ \t\u200e]*(?:\[[^\]\n]*\d{1,2}:\d{2}[^\]\n]*\]|\d{1,2}\/\d{1,2}\/\d{2,4},?\s+\d{1,2}:\d{2}(?::\d{2})?\s*-)[ \t]*([^:\n]{1,60}):[ \t]?/gm;
const PHONE = /(?:\+\s?55[\s-]*)?(?:\(\d{2}\)\s*\d{4,5}[-\s.]?\d{4}|\b\d{2}[\s-]*9\d{4}[-\s.]?\d{4}|\b\d{2}[\s-]+\d{4}-\d{4})\b|\+(?!\s?55)\d[\d\s()-]{8,16}\d/;
const LETTERS = "[A-ZÀ-Ý][A-Za-zÀ-ÿ'’]+";
const PERSON = `(${LETTERS}(?:\\s+(?:(?:d[aeo]s?|e)\\s+)?${LETTERS}){0,4})`;

function personIn(body: string, senders: string[]): string | undefined {
  // nome escrito num formulário vale sempre
  const label = body.match(/^[ \t*•-]*(?:nome(?: do cliente| completo)?|cliente)\s*\*?\s*[:=-]\s*\*?\s*([^\n,;(\d]{2,80})/im)?.[1].trim();
  if (label) return label;
  // conversa com as duas pontas: "aqui é a Ana" pode ser a própria agência
  if (senders.length > 1) return undefined;
  const said = body.match(new RegExp(`(?:[Mm]eu nome (?:é|e)|[Mm]e chamo|[Aa]qui (?:é|e|quem fala é)|(?:^|[.,!?\\n]\\s*|[Oo]i,?\\s+|[Oo]l[áa],?\\s+)[Ss]ou)\\s+(?:o |a )?${PERSON}`))?.[1];
  const sender = senders[0]?.replace(/^~\s*/, "").replace(/[^\p{L}\p{N}\s.'’-]/gu, "").trim();
  if (said) return sender && sender.toLowerCase().startsWith(said.toLowerCase()) ? sender : said;
  return sender && /\p{L}{2}/u.test(sender) ? sender : undefined;
}

/** `today` = AAAA-MM-DD; datas sem ano viram a próxima ocorrência. */
export function parseTripText(input: string, today: string): TripText {
  const text = input.normalize("NFC").slice(0, 20_000);
  const senders = [...new Set([...text.matchAll(HEADER)].map((m) => m[1].trim()))];
  let body = text.replace(HEADER, "");
  const clientEmail = body.match(/[^\s@<>(),;:]+@[^\s@<>(),;:]+\.[A-Za-z]{2,}/)?.[0].toLowerCase();
  if (clientEmail) body = body.replace(/[^\s@<>(),;:]+@[^\s@<>(),;:]+\.[A-Za-z]{2,}/g, " ");
  const phone = body.match(PHONE)?.[0] ?? (senders.length === 1 ? senders[0].match(PHONE)?.[0] : undefined);
  body = body.replace(new RegExp(PHONE, "g"), " ");
  const clientName = personIn(body, senders);
  // o nome não pode virar destino ("Vitória", "Ana Lima")
  if (clientName) body = body.split(clientName).join(" ".repeat(clientName.length));
  const t = foldSame(body);
  const [startDate, endDate] = datesIn(t, today);
  const { destination, others, origin } = placesIn(t, body);
  return {
    others,
    ...(clientName ? { clientName: clientName.slice(0, 120) } : {}),
    ...(phone ? { clientPhone: phone.trim() } : {}),
    ...(clientEmail ? { clientEmail } : {}),
    ...(destination ? { destination } : {}),
    ...(origin ? { origin } : {}),
    ...(startDate ? { startDate } : {}),
    ...(endDate ? { endDate } : {}),
    ...paxIn(t),
  };
}
