/**
 * Nome da casa em português. O anúncio chega como "4 BD/ 3 BA/ Storey Lake (2408 RT)"; quem compra lê
 * "Casa de 4 quartos em Storey Lake (2408 RT)". Fora desse formato, o título fica como veio.
 */
const SHAPE = /(\d+)\s*(?:BD|BR|Bedrooms?)\b\s*\/?\s*[\d.,½]+\s*(?:BA|Baths?|Bathrooms?)\b\s*[/,-]?\s*(.*)$/i;

export function houseTitlePt(raw: string, type = "Casa"): string {
  const m = raw.trim().match(SHAPE);
  if (!m) return raw.trim();
  const n = Number(m[1]);
  const place = m[2].replace(/\s+/g, " ").replace(/^the\s+/i, "").trim();
  if (!n || !place) return raw.trim();
  // "Coral Cay - 2425 CC" e "Solara (1568 CP)" → o mesmo jeito de mostrar o código
  const code = place.match(/^(.*?)\s*(?:-\s*|\(\s*)?(\d[\w-]*\s?[A-Z]{0,3})\s*\)?$/);
  const where = code?.[1] ? `${code[1].trim()} (${code[2].trim()})` : place;
  return `${type} de ${n} ${n === 1 ? "quarto" : "quartos"} em ${where}`;
}
