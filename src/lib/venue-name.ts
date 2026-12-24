/** Nome do local como se escreve: "Plaza De La Bastilla" → "Plaza de la Bastilla". */
const LINK = /(?<=\S\s)(De|Del|Della|Di|Du|Des|La|Las|Los|Le|Les|El|Of|The|And|Y|Et|Da|Do|Das|Dos)(?=\s)/g;
const plain = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/** null quando não ajuda: repete a cidade, ou é a descrição do passeio no lugar do endereço. */
export function venueName(venue: string | null | undefined, city: string, rawCity: string, rawTitle: string): string | null {
  const v = (venue ?? "").replace(/\s+/g, " ").trim();
  if (!v) return null;
  const p = plain(v);
  if (p === plain(city) || p === plain(rawCity) || p === plain(rawTitle) || plain(rawTitle).startsWith(p) || p.startsWith(plain(rawTitle))) return null;
  if (/^selected hotels|\bwith an?\b|\bplus\b/i.test(v)) return null;
  return v.replace(LINK, (w) => w.toLowerCase());
}

/** Destaques que só repetem o lugar ("France", "Paris") não dizem nada. */
export const dropPlaces = (items: string[], places: string[]): string[] => {
  const skip = new Set(places.map(plain).filter(Boolean));
  return items.filter((x) => !skip.has(plain(x)));
};
