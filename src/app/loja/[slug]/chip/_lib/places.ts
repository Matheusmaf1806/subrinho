/** Lugares da página do chip: onde o globo pousa, a foto e o fuso (para a hora de verdade no celular). */
import type { PhotoKey } from "@/lib/images";

export type Place = { name: string; city: string; lat: number; lon: number; tz: string; image: PhotoKey };

/** `name` é o texto da busca (o mesmo que o cliente digitaria). */
export const PLACES: Place[] = [
  { name: "Itália", city: "Roma", lat: 41.9, lon: 12.5, tz: "Europe/Rome", image: "colosseum" },
  { name: "Estados Unidos", city: "Nova York", lat: 40.7, lon: -74, tz: "America/New_York", image: "nycSkyline" },
  { name: "Japão", city: "Tóquio", lat: 35.7, lon: 139.7, tz: "Asia/Tokyo", image: "tokyo" },
  { name: "França", city: "Paris", lat: 48.9, lon: 2.35, tz: "Europe/Paris", image: "eiffel" },
  { name: "Emirados Árabes", city: "Dubai", lat: 25.2, lon: 55.3, tz: "Asia/Dubai", image: "dubai" },
  { name: "Reino Unido", city: "Londres", lat: 51.5, lon: -0.1, tz: "Europe/London", image: "london" },
  { name: "Portugal", city: "Lisboa", lat: 38.7, lon: -9.1, tz: "Europe/Lisbon", image: "lisbon" },
  { name: "Espanha", city: "Barcelona", lat: 41.4, lon: 2.2, tz: "Europe/Madrid", image: "barcelona" },
  { name: "Holanda", city: "Amsterdã", lat: 52.4, lon: 4.9, tz: "Europe/Amsterdam", image: "amsterdam" },
  { name: "Canadá", city: "Toronto", lat: 43.7, lon: -79.4, tz: "America/Toronto", image: "toronto" },
  { name: "Tailândia", city: "Bangkok", lat: 13.8, lon: 100.5, tz: "Asia/Bangkok", image: "bangkok" },
  { name: "Coreia do Sul", city: "Seul", lat: 37.6, lon: 127, tz: "Asia/Seoul", image: "seoul" },
  { name: "Argentina", city: "Buenos Aires", lat: -34.6, lon: -58.4, tz: "America/Argentina/Buenos_Aires", image: "buenosAires" },
  { name: "México", city: "Cancún", lat: 21.2, lon: -86.8, tz: "America/Cancun", image: "cancun" },
];

/** Os que passam sozinhos na abertura: um giro que dá a volta no mundo. */
export const TOUR = PLACES.slice(0, 6);
/** Mais procurados, em foto. */
export const POPULAR = ["Estados Unidos", "Itália", "França", "Portugal", "Japão", "Emirados Árabes"];
export const MORE = ["Reino Unido", "Espanha", "Holanda", "Alemanha", "Suíça", "Grécia", "Canadá", "México", "Argentina", "Tailândia", "Coreia do Sul", "Turquia"];

const fold = (t: string) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();

/** Lugar conhecido para o texto buscado (país ou cidade); null quando não temos foto e ponto dele. */
export function placeFor(...texts: (string | null | undefined)[]): Place | null {
  for (const t of texts) {
    const q = fold((t ?? "").split(",")[0]);
    const hit = q && PLACES.find((p) => fold(p.name) === q || fold(p.city) === q);
    if (hit) return hit;
  }
  return fold(texts[0] ?? "") === "europa" ? PLACES[3] : null;
}
