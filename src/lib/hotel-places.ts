/**
 * Destinos de hospedagem com foto, posição e pontos de referência: alimentam o globo da página de
 * hotéis, o "Perto de" dos filtros e a distância mostrada em cada hotel. `id` é o mesmo de
 * POPULAR_DESTINATIONS (a busca usa a chave "p:<id>"). Distâncias são sempre em linha reta.
 */
import type { PhotoKey } from "./images";

export type LatLng = { lat: number; lng: number };
export type Landmark = LatLng & { id: string; name: string; kind?: "airport" };
export type Region = "Estados Unidos" | "Europa" | "Caribe e México" | "América do Sul" | "Ásia e Oriente Médio";
export type HotelPlace = LatLng & { id: string; name: string; country: string; region: Region; image: PhotoKey; landmarks: Landmark[] };

const L = (id: string, name: string, lat: number, lng: number, kind?: "airport"): Landmark => ({ id, name, lat, lng, ...(kind ? { kind } : {}) });
const air = (code: string, lat: number, lng: number) => L(code.toLowerCase(), `Aeroporto (${code})`, lat, lng, "airport");

export const HOTEL_PLACES: HotelPlace[] = [
  { id: "orlando", name: "Orlando", country: "Estados Unidos", region: "Estados Unidos", image: "castle2", lat: 28.42, lng: -81.5, landmarks: [L("magic-kingdom", "Magic Kingdom", 28.4177, -81.5812), L("epcot", "EPCOT", 28.3747, -81.5494), L("disney-springs", "Disney Springs", 28.3706, -81.5193), L("universal", "Universal Studios", 28.4752, -81.4664), L("seaworld", "SeaWorld", 28.4114, -81.4612), air("MCO", 28.4312, -81.3081)] },
  { id: "miami", name: "Miami", country: "Estados Unidos", region: "Estados Unidos", image: "miami", lat: 25.78, lng: -80.17, landmarks: [L("south-beach", "South Beach", 25.7826, -80.1341), L("brickell", "Brickell", 25.7617, -80.1918), air("MIA", 25.7959, -80.287)] },
  { id: "nova-york", name: "Nova York", country: "Estados Unidos", region: "Estados Unidos", image: "nycSkyline", lat: 40.755, lng: -73.985, landmarks: [L("times-square", "Times Square", 40.758, -73.9855), L("central-park", "Central Park", 40.7712, -73.9742), L("empire-state", "Empire State", 40.7484, -73.9857), L("wall-street", "Wall Street", 40.706, -74.0088), air("JFK", 40.6413, -73.7781)] },
  { id: "las-vegas", name: "Las Vegas", country: "Estados Unidos", region: "Estados Unidos", image: "lasVegas", lat: 36.12, lng: -115.17, landmarks: [L("bellagio", "Fontes do Bellagio", 36.1126, -115.1743), L("sphere", "Sphere", 36.121, -115.1617), L("fremont", "Fremont Street", 36.1707, -115.1443), air("LAS", 36.084, -115.1537)] },
  { id: "los-angeles", name: "Los Angeles", country: "Estados Unidos", region: "Estados Unidos", image: "floridaPalms", lat: 34.05, lng: -118.3, landmarks: [L("hollywood", "Calçada da Fama", 34.1016, -118.3267), L("santa-monica", "Píer de Santa Monica", 34.0094, -118.4973), L("disneyland", "Disneyland", 33.8121, -117.919), air("LAX", 33.9416, -118.4085)] },
  { id: "sao-francisco", name: "São Francisco", country: "Estados Unidos", region: "Estados Unidos", image: "sanFrancisco", lat: 37.785, lng: -122.42, landmarks: [L("golden-gate", "Golden Gate", 37.8199, -122.4783), L("union-square", "Union Square", 37.788, -122.4075), L("fishermans", "Fisherman's Wharf", 37.808, -122.4177)] },
  { id: "paris", name: "Paris", country: "França", region: "Europa", image: "eiffel", lat: 48.861, lng: 2.33, landmarks: [L("eiffel", "Torre Eiffel", 48.8584, 2.2945), L("louvre", "Louvre", 48.8606, 2.3376), L("arco-do-triunfo", "Arco do Triunfo", 48.8738, 2.295), L("montmartre", "Montmartre", 48.8867, 2.3431), L("disney-paris", "Disneyland Paris", 48.8722, 2.7758), air("CDG", 49.0097, 2.5479)] },
  { id: "roma", name: "Roma", country: "Itália", region: "Europa", image: "colosseum", lat: 41.9, lng: 12.485, landmarks: [L("coliseu", "Coliseu", 41.8902, 12.4922), L("vaticano", "Vaticano", 41.9022, 12.4539), L("trevi", "Fontana di Trevi", 41.9009, 12.4833), L("termini", "Estação Termini", 41.901, 12.5018)] },
  { id: "lisboa", name: "Lisboa", country: "Portugal", region: "Europa", image: "lisbon", lat: 38.72, lng: -9.145, landmarks: [L("comercio", "Praça do Comércio", 38.7075, -9.1364), L("belem", "Torre de Belém", 38.6916, -9.216), L("oceanario", "Oceanário", 38.7636, -9.0937), air("LIS", 38.7742, -9.1342)] },
  { id: "londres", name: "Londres", country: "Inglaterra", region: "Europa", image: "london", lat: 51.508, lng: -0.125, landmarks: [L("big-ben", "Big Ben", 51.5007, -0.1246), L("tower-bridge", "Tower Bridge", 51.5055, -0.0754), L("buckingham", "Palácio de Buckingham", 51.5014, -0.1419), air("LHR", 51.47, -0.4543)] },
  { id: "barcelona", name: "Barcelona", country: "Espanha", region: "Europa", image: "barcelona", lat: 41.39, lng: 2.17, landmarks: [L("sagrada-familia", "Sagrada Família", 41.4036, 2.1744), L("ramblas", "Las Ramblas", 41.3809, 2.1734), L("camp-nou", "Camp Nou", 41.3809, 2.1228), air("BCN", 41.2974, 2.0833)] },
  { id: "madri", name: "Madri", country: "Espanha", region: "Europa", image: "madrid", lat: 40.42, lng: -3.7, landmarks: [L("sol", "Puerta del Sol", 40.4169, -3.7035), L("prado", "Museu do Prado", 40.4138, -3.6921), L("bernabeu", "Santiago Bernabéu", 40.4531, -3.6883), air("MAD", 40.4983, -3.5676)] },
  { id: "florenca", name: "Florença", country: "Itália", region: "Europa", image: "florence", lat: 43.771, lng: 11.254, landmarks: [L("duomo", "Duomo", 43.7731, 11.256), L("ponte-vecchio", "Ponte Vecchio", 43.768, 11.2531), L("smn", "Estação Santa Maria Novella", 43.7764, 11.248)] },
  { id: "veneza", name: "Veneza", country: "Itália", region: "Europa", image: "venice", lat: 45.438, lng: 12.335, landmarks: [L("san-marco", "Praça São Marcos", 45.4341, 12.3388), L("rialto", "Ponte de Rialto", 45.438, 12.3359), L("santa-lucia", "Estação Santa Lucia", 45.441, 12.321)] },
  { id: "milao", name: "Milão", country: "Itália", region: "Europa", image: "milanDuomo", lat: 45.467, lng: 9.19, landmarks: [L("duomo-milao", "Duomo", 45.4641, 9.1919), L("centrale", "Estação Centrale", 45.4861, 9.2046), L("san-siro", "San Siro", 45.4781, 9.124)] },
  { id: "amsterda", name: "Amsterdã", country: "Holanda", region: "Europa", image: "amsterdam", lat: 52.37, lng: 4.89, landmarks: [L("dam", "Praça Dam", 52.3731, 4.8926), L("museumplein", "Museumplein", 52.3579, 4.8817), L("anne-frank", "Casa de Anne Frank", 52.3752, 4.884)] },
  { id: "atenas", name: "Atenas", country: "Grécia", region: "Europa", image: "athens", lat: 37.976, lng: 23.73, landmarks: [L("acropole", "Acrópole", 37.9715, 23.7257), L("syntagma", "Praça Syntagma", 37.9755, 23.7348)] },
  { id: "santorini", name: "Santorini", country: "Grécia", region: "Europa", image: "santorini", lat: 36.42, lng: 25.42, landmarks: [L("oia", "Oia", 36.4618, 25.3753), L("fira", "Fira", 36.4166, 25.4324)] },
  { id: "cancun", name: "Cancún", country: "México", region: "Caribe e México", image: "cancun", lat: 21.13, lng: -86.8, landmarks: [L("delfines", "Playa Delfines", 21.0606, -86.7795), L("centro-cancun", "Centro", 21.1619, -86.8515), air("CUN", 21.0365, -86.8771)] },
  { id: "punta-cana", name: "Punta Cana", country: "República Dominicana", region: "Caribe e México", image: "puntaCana", lat: 18.62, lng: -68.4, landmarks: [air("PUJ", 18.5674, -68.3634)] },
  { id: "buenos-aires", name: "Buenos Aires", country: "Argentina", region: "América do Sul", image: "buenosAires", lat: -34.605, lng: -58.385, landmarks: [L("obelisco", "Obelisco", -34.6037, -58.3816), L("puerto-madero", "Puerto Madero", -34.6118, -58.3632), L("caminito", "Caminito", -34.6394, -58.3629), air("AEP", -34.5592, -58.4156)] },
  { id: "santiago", name: "Santiago", country: "Chile", region: "América do Sul", image: "santiago", lat: -33.43, lng: -70.63, landmarks: [L("plaza-de-armas", "Plaza de Armas", -33.4378, -70.6505), L("costanera", "Costanera Center", -33.4178, -70.6066), air("SCL", -33.393, -70.7858)] },
  { id: "rio-de-janeiro", name: "Rio de Janeiro", country: "Brasil", region: "América do Sul", image: "rio", lat: -22.965, lng: -43.19, landmarks: [L("copacabana", "Copacabana", -22.9711, -43.1822), L("ipanema", "Ipanema", -22.9838, -43.2045), L("pao-de-acucar", "Pão de Açúcar", -22.9486, -43.1566), L("cristo", "Cristo Redentor", -22.9519, -43.2105)] },
  { id: "dubai", name: "Dubai", country: "Emirados Árabes", region: "Ásia e Oriente Médio", image: "dubai", lat: 25.17, lng: 55.23, landmarks: [L("burj-khalifa", "Burj Khalifa", 25.1972, 55.2744), L("marina", "Dubai Marina", 25.0805, 55.1403), L("palm", "Palm Jumeirah", 25.1124, 55.139), air("DXB", 25.2532, 55.3657)] },
  { id: "istambul", name: "Istambul", country: "Turquia", region: "Ásia e Oriente Médio", image: "istanbul", lat: 41.02, lng: 28.98, landmarks: [L("mesquita-azul", "Mesquita Azul", 41.0054, 28.9768), L("taksim", "Praça Taksim", 41.0369, 28.985)] },
  { id: "toquio", name: "Tóquio", country: "Japão", region: "Ásia e Oriente Médio", image: "tokyo", lat: 35.68, lng: 139.75, landmarks: [L("shibuya", "Shibuya", 35.6595, 139.7005), L("shinjuku", "Shinjuku", 35.6896, 139.7006), L("senso-ji", "Templo Senso-ji", 35.7148, 139.7967), L("disney-toquio", "Tokyo Disneyland", 35.6329, 139.8804)] },
  { id: "bangkok", name: "Bangkok", country: "Tailândia", region: "Ásia e Oriente Médio", image: "bangkok", lat: 13.745, lng: 100.53, landmarks: [L("grande-palacio", "Grande Palácio", 13.75, 100.4913), L("siam", "Siam", 13.746, 100.534)] },
];

export const REGIONS: Region[] = ["Estados Unidos", "Europa", "Caribe e México", "América do Sul", "Ásia e Oriente Médio"];

const plain = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();

/** Destino conhecido da busca: pela chave ("p:orlando") ou pelo texto ("Orlando, Estados Unidos"). */
export function placeOf(dest: string | undefined, text: string | undefined): HotelPlace | null {
  const id = dest?.startsWith("p:") ? dest.slice(2) : null;
  if (id) return HOTEL_PLACES.find((p) => p.id === id) ?? null;
  const t = plain((text ?? "").split(/[,(]/)[0]);
  return t ? (HOTEL_PLACES.find((p) => plain(p.name) === t) ?? null) : null;
}

/** Distância em linha reta, em km. */
export function kmBetween(a: LatLng, b: LatLng): number {
  const r = Math.PI / 180;
  const dLat = (b.lat - a.lat) * r;
  const dLng = (b.lng - a.lng) * r;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLng / 2) ** 2;
  return 12742 * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function kmLabel(km: number): string {
  if (km < 1) return `${Math.max(50, Math.round((km * 1000) / 50) * 50)} m`;
  return `${km.toLocaleString("pt-BR", { maximumFractionDigits: km < 10 ? 1 : 0 })} km`;
}

/**
 * Destinos sem hotel à venda hoje: a busca não devolve nada no Reino Unido (conferido em 25/12/2026, Londres
 * e Edimburgo, várias datas). A busca continua aberta para eles; só não são oferecidos na vitrine.
 * Tirar daqui quando a oferta voltar.
 */
const NO_HOTELS = new Set(["londres", "edimburgo"]);
export const hotelsOffered = (id: string) => !NO_HOTELS.has(id);
export const OFFERED_PLACES = HOTEL_PLACES.filter((p) => hotelsOffered(p.id));
