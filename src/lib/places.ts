/**
 * Reconhece o destino de um item vendido pelo texto do local ("Lake Buena Vista, Orlando") e devolve a
 * posição aproximada no mapa. O que não é reconhecido fica fora do globo (nunca chutamos um lugar).
 */
export type Place = { name: string; lat: number; lon: number };

/** nome | latitude | longitude | outros nomes que levam ao mesmo lugar. Cidades antes de regiões e países. */
const TABLE = `
Orlando|28.54|-81.38|kissimmee,davenport,lake buena vista,walt disney world,disney world,universal orlando,seaworld,winter garden,celebration,clermont,championsgate
Miami|25.76|-80.19|miami beach,fort lauderdale,sunny isles,bal harbour
Tampa|27.95|-82.46|clearwater,busch gardens
Nova York|40.71|-74.01|new york,manhattan,nova iorque,brooklyn,newark
Los Angeles|34.05|-118.24|hollywood,anaheim,santa monica
Las Vegas|36.17|-115.14|
San Francisco|37.77|-122.42|sao francisco
San Diego|32.72|-117.16|
Chicago|41.88|-87.63|
Boston|42.36|-71.06|
Washington|38.91|-77.04|
Havaí|21.31|-157.86|hawaii,honolulu
Toronto|43.65|-79.38|
Montreal|45.5|-73.57|
Vancouver|49.28|-123.12|
Cancún|21.16|-86.85|riviera maya,playa del carmen,tulum
Cidade do México|19.43|-99.13|mexico city,ciudad de mexico
Los Cabos|22.89|-109.91|
Punta Cana|18.58|-68.4|bavaro
Aruba|12.52|-70.03|
Curaçao|12.17|-68.98|
Bahamas|25.04|-77.35|nassau
Jamaica|18.11|-77.3|montego bay
Havana|23.11|-82.37|varadero
Cartagena|10.39|-75.51|
San Andrés|12.58|-81.7|san andres
Bogotá|4.71|-74.07|
Buenos Aires|-34.6|-58.38|
Bariloche|-41.13|-71.31|
Mendoza|-32.89|-68.84|
Ushuaia|-54.8|-68.3|
Montevidéu|-34.9|-56.16|montevideo
Punta del Este|-34.96|-54.94|
Santiago|-33.45|-70.67|valle nevado
Atacama|-22.91|-68.2|san pedro de atacama
Cusco|-13.53|-71.97|machu picchu,cuzco
Lima|-12.05|-77.04|
Rio de Janeiro|-22.91|-43.17|
São Paulo|-23.55|-46.63|
Salvador|-12.97|-38.5|praia do forte
Porto Seguro|-16.45|-39.06|trancoso,arraial d ajuda
Maceió|-9.65|-35.71|maragogi
Recife|-8.05|-34.88|porto de galinhas
Natal|-5.79|-35.21|pipa
Fortaleza|-3.73|-38.52|jericoacoara,beto carrero fortaleza
Fernando de Noronha|-3.85|-32.42|
Florianópolis|-27.6|-48.55|balneario camboriu,beto carrero
Gramado|-29.38|-50.88|canela
Foz do Iguaçu|-25.52|-54.59|iguacu
Bonito|-21.13|-56.48|
Manaus|-3.12|-60.02|
Brasília|-15.79|-47.88|
Roma|41.9|12.5|rome,vaticano,vatican
Florença|43.77|11.26|florence,firenze,toscana
Veneza|45.44|12.32|venice,venezia
Milão|45.46|9.19|milan,milano
Pompeia|40.75|14.49|pompeii,napoles,naples,napoli,costa amalfitana,amalfi,sorrento
Paris|48.86|2.35|versailles
Nice|43.7|7.27|cannes,monaco
Lisboa|38.72|-9.14|lisbon,sintra
Porto|41.15|-8.61|
Madri|40.42|-3.7|madrid
Barcelona|41.39|2.17|
Sevilha|37.39|-5.98|sevilla
Ibiza|38.91|1.43|
Londres|51.51|-0.13|london
Edimburgo|55.95|-3.19|edinburgh
Dublin|53.35|-6.26|
Amsterdã|52.37|4.9|amsterdam
Bruxelas|50.85|4.35|brussels,bruges
Berlim|52.52|13.41|berlin
Munique|48.14|11.58|munich
Frankfurt|50.11|8.68|
Zurique|47.38|8.54|zurich,lucerna,interlaken
Viena|48.21|16.37|vienna
Praga|50.08|14.44|prague
Budapeste|47.5|19.04|budapest
Atenas|37.98|23.73|athens
Santorini|36.39|25.46|mykonos
Istambul|41.01|28.98|istanbul
Capadócia|38.64|34.83|cappadocia
Copenhague|55.68|12.57|copenhagen
Estocolmo|59.33|18.07|stockholm
Reykjavik|64.15|-21.94|
Dubai|25.2|55.27|
Abu Dhabi|24.45|54.38|
Doha|25.29|51.53|
Jerusalém|31.77|35.21|jerusalem,tel aviv
Cairo|30.04|31.24|gize
Marrakech|31.63|-7.99|marraquexe
Cidade do Cabo|-33.92|18.42|cape town
Joanesburgo|-26.2|28.05|johannesburg,kruger
Zanzibar|-6.16|39.2|
Maldivas|4.18|73.51|maldives
Bangkok|13.76|100.5|banguecoque
Phuket|7.88|98.39|
Bali|-8.41|115.19|
Singapura|1.35|103.82|singapore
Hong Kong|22.32|114.17|
Tóquio|35.68|139.69|tokyo
Quioto|35.01|135.77|kyoto,osaka
Seul|37.57|126.98|seoul
Pequim|39.9|116.41|beijing
Xangai|31.23|121.47|shanghai
Sydney|-33.87|151.21|
Melbourne|-37.81|144.96|
Auckland|-36.85|174.76|
Flórida|28.1|-81.6|florida
Califórnia|36.8|-119.4|california
Estados Unidos|39.5|-98.4|eua,usa,united states
Canadá|50|-97|canada
México|23.6|-102.5|mexico
Itália|42.5|12.8|italia,italy
França|46.6|2.4|franca,france
Portugal|39.6|-8|
Espanha|40|-3.7|spain
Reino Unido|52.6|-1.5|united kingdom,inglaterra
Alemanha|51|10.4|germany
Suíça|46.8|8.2|switzerland
Grécia|38.5|23|greece
Turquia|39|35|turkey
Japão|36.2|138.3|japan
Tailândia|15|101|thailand
Egito|27|30.5|egypt
Argentina|-35|-65|
Chile|-33|-71|
Peru|-10|-75.5|
Uruguai|-32.8|-56|uruguay
Colômbia|4.6|-73.5|colombia
Brasil|-14|-51|brazil
`;

/** Texto sem acento, minúsculo e só com palavras, com espaço nas pontas (para casar palavras inteiras). */
const plain = (s: string) => ` ${s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim()} `;

const PLACES = TABLE.trim()
  .split("\n")
  .map((l) => {
    const [name, lat, lon, alias] = l.split("|");
    return { place: { name, lat: Number(lat), lon: Number(lon) } satisfies Place, keys: [name, ...alias.split(",")].filter(Boolean).map(plain) };
  });

/** Nomes e apelidos de cada lugar (sem acento), para achar um destino no meio de uma conversa. Regiões e países vêm por último. */
export const PLACE_NAMES: { name: string; keys: string[]; region: boolean }[] = PLACES.map((p, n) => ({ name: p.place.name, keys: p.keys.map((k) => k.trim()), region: n >= PLACES.findIndex((x) => x.place.name === "Flórida") }));

/** Procura pelos textos na ordem dada (local primeiro, título depois). */
export function placeOf(...texts: (string | null | undefined)[]): Place | null {
  for (const t of texts) {
    if (!t) continue;
    const s = plain(t);
    const hit = PLACES.find((p) => p.keys.some((k) => s.includes(k)));
    if (hit) return hit.place;
  }
  return null;
}
