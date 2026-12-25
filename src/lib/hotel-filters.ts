/**
 * Filtros da lista de hotéis. Tudo roda no navegador sobre o resultado que já chegou (resposta na hora,
 * sem consultar os fornecedores de novo) e fica no endereço, para voltar do hotel com a mesma lista.
 */
import { kmBetween, type Landmark, type LatLng } from "./hotel-places";

export type HotelVM = {
  ref: string;
  href: string;
  title: string;
  area: string | null;
  destination: string;
  image: string | null;
  stars: number | null;
  rating: number | null;
  breakfast: boolean;
  refundable: boolean;
  /** Total da estadia, já no preço que a loja mostra. */
  total: number;
  night: number;
  plan: { count: number; value: number };
  geo: LatLng | null;
  /** Só vem para o ADMIN da agência. */
  commission?: { amount: number; pct: number };
};

export type HotelSort = "recomendados" | "preco" | "preco-desc" | "estrelas" | "perto";
export type HotelView = "grade" | "lista" | "mapa";
export type HotelFilters = {
  vista: HotelView;
  ordem: HotelSort;
  nome: string;
  estrelas: number[];
  cafe: boolean;
  reembolsavel: boolean;
  /** Preço por noite. */
  min: number | null;
  max: number | null;
  bairros: string[];
  /** Ponto de referência escolhido (id) e distância máxima em km. */
  perto: string | null;
  km: number | null;
};

export const NO_FILTERS: HotelFilters = { vista: "grade", ordem: "recomendados", nome: "", estrelas: [], cafe: false, reembolsavel: false, min: null, max: null, bairros: [], perto: null, km: null };

const SORTS: HotelSort[] = ["recomendados", "preco", "preco-desc", "estrelas", "perto"];
const VIEWS: HotelView[] = ["grade", "lista", "mapa"];
const plain = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const num = (v: string | undefined) => (v && Number.isFinite(Number(v)) && Number(v) > 0 ? Number(v) : null);

export function parseHotelFilters(raw: Record<string, string | string[] | undefined>): HotelFilters {
  const g = (k: string) => {
    const v = raw[k];
    return Array.isArray(v) ? v[0] : v;
  };
  const perto = g("perto")?.slice(0, 40) || null;
  const ordem = SORTS.includes(g("ordem") as HotelSort) ? (g("ordem") as HotelSort) : "recomendados";
  return {
    vista: VIEWS.includes(g("vista") as HotelView) ? (g("vista") as HotelView) : "grade",
    ordem: ordem === "perto" && !perto ? "recomendados" : ordem,
    nome: (g("nome") ?? "").slice(0, 60),
    estrelas: [...new Set((g("estrelas") ?? "").split(",").map(Number).filter((n) => Number.isInteger(n) && n >= 1 && n <= 5))].sort(),
    cafe: g("cafe") === "1",
    reembolsavel: g("reembolsavel") === "1",
    min: num(g("min")),
    max: num(g("max")),
    bairros: (g("bairros") ?? "").split("|").map((x) => x.trim()).filter(Boolean).slice(0, 20),
    perto,
    km: perto ? num(g("km")) : null,
  };
}

/** Parâmetros dos filtros para o endereço (só o que foge do padrão). */
export function filterParams(f: HotelFilters): Record<string, string> {
  const p: Record<string, string> = {};
  if (f.vista !== "grade") p.vista = f.vista;
  if (f.ordem !== "recomendados") p.ordem = f.ordem;
  if (f.nome.trim()) p.nome = f.nome.trim();
  if (f.estrelas.length) p.estrelas = f.estrelas.join(",");
  if (f.cafe) p.cafe = "1";
  if (f.reembolsavel) p.reembolsavel = "1";
  if (f.min) p.min = String(f.min);
  if (f.max) p.max = String(f.max);
  if (f.bairros.length) p.bairros = f.bairros.join("|");
  if (f.perto) p.perto = f.perto;
  if (f.perto && f.km) p.km = String(f.km);
  return p;
}
export const FILTER_KEYS = ["vista", "ordem", "nome", "estrelas", "cafe", "reembolsavel", "min", "max", "bairros", "perto", "km"];

/** Quantos filtros estão ligados (vista e ordem não contam). */
export function activeCount(f: HotelFilters): number {
  return [f.nome.trim(), f.estrelas.length, f.cafe, f.reembolsavel, f.min || f.max, f.bairros.length, f.km].filter(Boolean).length;
}

export type Except = "estrelas" | "cafe" | "reembolsavel" | "preco" | "bairros";

/** Aplica os filtros. `except` deixa um grupo de fora, para contar as opções dele. */
export function filterHotels(list: HotelVM[], f: HotelFilters, near: LatLng | null, except?: Except): HotelVM[] {
  const words = plain(f.nome).split(/\s+/).filter(Boolean);
  return list.filter((h) => {
    if (words.length && !words.every((w) => plain(`${h.title} ${h.area ?? ""}`).includes(w))) return false;
    if (except !== "estrelas" && f.estrelas.length && !f.estrelas.includes(Math.floor(h.stars ?? 0))) return false;
    if (except !== "cafe" && f.cafe && !h.breakfast) return false;
    if (except !== "reembolsavel" && f.reembolsavel && !h.refundable) return false;
    if (except !== "preco" && ((f.min && h.night < f.min) || (f.max && h.night > f.max))) return false;
    if (except !== "bairros" && f.bairros.length && !f.bairros.includes(h.area ?? "")) return false;
    if (near && f.km && (!h.geo || kmBetween(near, h.geo) > f.km)) return false;
    return true;
  });
}

/**
 * Custo-benefício: estrelas a favor, preço por noite contra (comparado ao típico da busca), mais um pouco
 * por café, reembolso e proximidade dos pontos turísticos. Sem foto ou abaixo de 3 estrelas vai para baixo.
 */
export function valueScores(list: HotelVM[], landmarks: Landmark[] = []): Map<string, number> {
  const nights = list.map((h) => h.night).sort((a, b) => a - b);
  const typical = nights[Math.floor(nights.length / 2)] || 1;
  const spots = landmarks.filter((l) => l.kind !== "airport");
  return new Map(
    list.map((h) => {
      const stars = h.stars ?? 2;
      // barato demais não ganha ponto sem limite: abaixo de ~40% do típico já não conta a mais
      const price = Math.max(-0.9, Math.log(h.night / typical));
      const km = h.geo && spots.length ? Math.min(...spots.map((l) => kmBetween(l, h.geo!))) : null;
      return [h.ref, stars * 0.55 - price * 1.3 + (h.breakfast ? 0.15 : 0) + (h.refundable ? 0.15 : 0) - (stars < 3 ? 0.9 : 0) - (h.image ? 0 : 8) - Math.min(km ?? 5, 20) * 0.05];
    }),
  );
}

export function sortHotels(list: HotelVM[], ordem: HotelSort, near: LatLng | null, scores?: Map<string, number>): HotelVM[] {
  const price = (a: HotelVM, b: HotelVM) => a.total - b.total;
  const out = [...list];
  if (ordem === "recomendados") {
    const s = scores ?? valueScores(list);
    return out.sort((a, b) => (s.get(b.ref) ?? 0) - (s.get(a.ref) ?? 0) || price(a, b));
  }
  if (ordem === "preco-desc") return out.sort((a, b) => -price(a, b));
  if (ordem === "estrelas") return out.sort((a, b) => (b.stars ?? 0) - (a.stars ?? 0) || price(a, b));
  if (ordem === "perto" && near) {
    const d = new Map(out.map((h) => [h.ref, h.geo ? kmBetween(near, h.geo) : Infinity]));
    return out.sort((a, b) => d.get(a.ref)! - d.get(b.ref)! || price(a, b));
  }
  return out.sort(price);
}

/** Faixas de preço por noite para o gráfico: vai até o percentil 95, a última barra junta o resto. */
export function priceBands(list: HotelVM[], bars = 24): { low: number; high: number; counts: number[] } | null {
  if (list.length < 5) return null;
  const v = list.map((h) => h.night).sort((a, b) => a - b);
  const step = (x: number) => (x > 2000 ? 100 : x > 500 ? 50 : 10);
  const top = v[Math.floor((v.length - 1) * 0.95)];
  const low = Math.floor(v[0] / step(v[0])) * step(v[0]);
  const high = Math.ceil(top / step(top)) * step(top);
  if (high <= low) return null;
  const counts = Array<number>(bars).fill(0);
  for (const x of v) counts[Math.min(bars - 1, Math.max(0, Math.floor(((x - low) / (high - low)) * bars)))]++;
  return { low, high, counts };
}

/** Bairros com mais hotéis primeiro. */
export function areasOf(list: HotelVM[]): { name: string; n: number }[] {
  const m = new Map<string, number>();
  for (const h of list) if (h.area) m.set(h.area, (m.get(h.area) ?? 0) + 1);
  return [...m].map(([name, n]) => ({ name, n })).sort((a, b) => b.n - a.n || a.name.localeCompare(b.name, "pt-BR"));
}

export type Box = { west: number; south: number; east: number; north: number };
export const inBox = (g: LatLng, b: Box) => g.lat >= b.south && g.lat <= b.north && (b.west <= b.east ? g.lng >= b.west && g.lng <= b.east : g.lng >= b.west || g.lng <= b.east);

/** Enquadramento inicial do mapa: ignora os poucos hotéis muito afastados. */
export function mainBox(list: HotelVM[], all = false): Box | null {
  const g = list.flatMap((h) => (h.geo ? [h.geo] : []));
  if (!g.length) return null;
  const cut = all || g.length < 12 ? 0 : 0.04;
  const q = (v: number[], p: number) => v.sort((a, b) => a - b)[Math.round((v.length - 1) * p)];
  return { south: q(g.map((x) => x.lat), cut), north: q(g.map((x) => x.lat), 1 - cut), west: q(g.map((x) => x.lng), cut), east: q(g.map((x) => x.lng), 1 - cut) };
}

/** O que muda na lista já mostrada quando chega a completa: quem entra (ou mudou) e quem sai. */
export type HotelPatch = { add: HotelVM[]; drop: string[]; failed: boolean };
export function patchFor(shown: HotelVM[], full: HotelVM[], failed = false): HotelPatch {
  const before = new Map(shown.map((h) => [h.ref, JSON.stringify(h)]));
  const now = new Set(full.map((h) => h.ref));
  return { add: full.filter((h) => before.get(h.ref) !== JSON.stringify(h)), drop: shown.filter((h) => !now.has(h.ref)).map((h) => h.ref), failed };
}
export function applyPatch(list: HotelVM[], p: HotelPatch): HotelVM[] {
  if (!p.add.length && !p.drop.length) return list;
  const gone = new Set(p.drop);
  const fresh = new Map(p.add.map((h) => [h.ref, h]));
  const kept = list.filter((h) => !gone.has(h.ref)).map((h) => fresh.get(h.ref) ?? h);
  const have = new Set(kept.map((h) => h.ref));
  return [...kept, ...p.add.filter((h) => !have.has(h.ref))];
}
