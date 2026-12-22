/** Aeroportos mais usados por quem sai do Brasil (sugestões do campo; dá para digitar qualquer outro). */
export const AIRPORTS = [
  "São Paulo (GRU)", "São Paulo (CGH)", "Campinas (VCP)", "Rio de Janeiro (GIG)", "Rio de Janeiro (SDU)", "Belo Horizonte (CNF)", "Brasília (BSB)",
  "Salvador (SSA)", "Recife (REC)", "Fortaleza (FOR)", "Natal (NAT)", "Maceió (MCZ)", "João Pessoa (JPA)", "Aracaju (AJU)", "São Luís (SLZ)",
  "Porto Seguro (BPS)", "Porto Alegre (POA)", "Curitiba (CWB)", "Florianópolis (FLN)", "Navegantes (NVT)", "Foz do Iguaçu (IGU)", "Goiânia (GYN)",
  "Cuiabá (CGB)", "Campo Grande (CGR)", "Vitória (VIX)", "Belém (BEL)", "Manaus (MAO)",
  "Orlando (MCO)", "Miami (MIA)", "Fort Lauderdale (FLL)", "Tampa (TPA)", "Nova York (JFK)", "Nova York (LGA)", "Newark (EWR)", "Los Angeles (LAX)",
  "Las Vegas (LAS)", "São Francisco (SFO)", "Chicago (ORD)", "Boston (BOS)", "Washington (IAD)", "Atlanta (ATL)", "Dallas (DFW)", "Houston (IAH)",
  "Toronto (YYZ)", "Cancún (CUN)", "Cidade do México (MEX)", "Cidade do Panamá (PTY)", "Punta Cana (PUJ)", "Bogotá (BOG)", "Lima (LIM)",
  "Santiago (SCL)", "Buenos Aires (EZE)", "Buenos Aires (AEP)", "Bariloche (BRC)", "Montevidéu (MVD)",
  "Lisboa (LIS)", "Porto (OPO)", "Madri (MAD)", "Barcelona (BCN)", "Paris (CDG)", "Paris (ORY)", "Londres (LHR)", "Londres (LGW)", "Roma (FCO)",
  "Milão (MXP)", "Veneza (VCE)", "Florença (FLR)", "Amsterdã (AMS)", "Frankfurt (FRA)", "Munique (MUC)", "Zurique (ZRH)", "Viena (VIE)",
  "Istambul (IST)", "Dubai (DXB)", "Doha (DOH)", "Tóquio (HND)", "Tóquio (NRT)", "Joanesburgo (JNB)",
];

/** Onde fica cada aeroporto da lista (latitude, longitude): desenha a rota no globo do orçamento. */
const POINTS =
  "GRU -23.43 -46.47 CGH -23.63 -46.66 VCP -23.01 -47.13 GIG -22.81 -43.25 SDU -22.91 -43.16 CNF -19.62 -43.97 BSB -15.87 -47.92 SSA -12.91 -38.32 REC -8.13 -34.92 FOR -3.78 -38.53 " +
  "NAT -5.77 -35.38 MCZ -9.51 -35.79 JPA -7.15 -34.95 AJU -10.98 -37.07 SLZ -2.59 -44.23 BPS -16.44 -39.08 POA -29.99 -51.17 CWB -25.53 -49.18 FLN -27.67 -48.55 NVT -26.88 -48.65 " +
  "IGU -25.6 -54.49 GYN -16.63 -49.22 CGB -15.65 -56.12 CGR -20.47 -54.67 VIX -20.26 -40.29 BEL -1.38 -48.48 MAO -3.04 -60.05 MCO 28.43 -81.31 MIA 25.79 -80.29 FLL 26.07 -80.15 " +
  "TPA 27.98 -82.53 JFK 40.64 -73.78 LGA 40.78 -73.87 EWR 40.69 -74.17 LAX 33.94 -118.41 LAS 36.08 -115.15 SFO 37.62 -122.38 ORD 41.98 -87.9 BOS 42.36 -71.01 IAD 38.94 -77.46 " +
  "ATL 33.64 -84.43 DFW 32.9 -97.04 IAH 29.98 -95.34 YYZ 43.68 -79.63 CUN 21.04 -86.87 MEX 19.44 -99.07 PTY 9.07 -79.38 PUJ 18.57 -68.36 BOG 4.7 -74.15 LIM -12.02 -77.11 " +
  "SCL -33.39 -70.79 EZE -34.82 -58.54 AEP -34.56 -58.42 BRC -41.15 -71.16 MVD -34.84 -56.03 LIS 38.77 -9.13 OPO 41.24 -8.68 MAD 40.47 -3.56 BCN 41.3 2.08 CDG 49.01 2.55 " +
  "ORY 48.72 2.36 LHR 51.47 -0.45 LGW 51.15 -0.18 FCO 41.8 12.25 MXP 45.63 8.72 VCE 45.51 12.35 FLR 43.81 11.2 AMS 52.31 4.76 FRA 50.03 8.57 MUC 48.35 11.79 ZRH 47.46 8.55 " +
  "VIE 48.11 16.57 IST 41.28 28.74 DXB 25.25 55.36 DOH 25.27 51.61 HND 35.55 139.78 NRT 35.76 140.39 JNB -26.14 28.25";

/** "Orlando (MCO)", "Orlando, EUA" ou "MCO" → ponto no mapa. Lugar fora da lista: null (o globo não chuta). */
export function airportPoint(place: string | null | undefined): { lat: number; lon: number } | null {
  const code = resolveAirport(place ?? "").match(/\(([A-Za-z]{3})\)/)?.[1].toUpperCase();
  const [, lat, lon] = (code && POINTS.match(new RegExp(`\\b${code} (-?[\\d.]+) (-?[\\d.]+)`))) || [];
  return lat ? { lat: Number(lat), lon: Number(lon) } : null;
}

const fold = (t: string) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();

/** "Orlando", "orlando, eua" ou "mco" → "Orlando (MCO)". Sem correspondência (ou já com sigla), devolve o que veio. */
export function resolveAirport(raw: string): string {
  const v = raw.trim();
  if (!v || /\([A-Za-z]{3}\)/.test(v)) return v;
  if (/^[A-Za-z]{3}$/.test(v)) return AIRPORTS.find((a) => a.endsWith(`(${v.toUpperCase()})`)) ?? v.toUpperCase();
  const city = fold(v.split(/[,/(]| - /)[0]);
  return AIRPORTS.find((a) => fold(a.replace(/\s*\(.*$/, "")) === city) ?? v;
}

const REGION_CODES: Record<string, string> = {
  "América do Norte": "MCO MIA FLL TPA JFK LGA EWR LAX LAS SFO ORD BOS IAD ATL DFW IAH YYZ CUN MEX",
  "América do Sul": "BOG LIM SCL EZE AEP BRC MVD",
  Europa: "LIS OPO MAD BCN CDG ORY LHR LGW FCO MXP VCE FLR AMS FRA MUC ZRH VIE",
};
const REGION_COUNTRIES: Record<string, string> = {
  "América do Norte": "estados unidos|eua|usa|canada|mexico|florida|california|kissimmee|nova iorque",
  "América do Sul": "argentina|chile|uruguai|peru|colombia|bolivia|paraguai|equador",
  Europa: "portugal|espanha|franca|italia|inglaterra|reino unido|alemanha|holanda|suica|austria|irlanda|grecia|europa",
};

/** Região do seguro viagem a partir do destino ("Orlando" → "América do Norte"). Na dúvida, null: a agência escolhe. */
export function insuranceRegion(destination: string): string | null {
  const code = resolveAirport(destination).match(/\(([A-Z]{3})\)$/)?.[1];
  const words = fold(destination).split(/[,/()-]/).map((w) => w.trim());
  const hit = Object.keys(REGION_CODES).filter((r) => (code && REGION_CODES[r].split(" ").includes(code)) || words.some((w) => REGION_COUNTRIES[r].split("|").includes(w)));
  return hit.length === 1 ? hit[0] : null;
}
