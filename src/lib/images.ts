/**
 * Fotos (Unsplash — licença livre para uso comercial, sem atribuição obrigatória).
 * Servidas pelo CDN público images.unsplash.com com recorte/compressão por parâmetro.
 * Para trocar uma foto, substitua o ID (parte depois de "photo-").
 */
export const PHOTO = {
  // pessoas / campanha
  heroWoman: "1494790108377-be9c29b29330",
  heroMan: "1539571696357-5a69c17a67c6",
  travelerCity: "1520466809213-7b9a56adcd45",
  travelerDenim: "1517841905240-472988babdf9",
  travelerHiker: "1598966739654-5e9a252d8c32",
  friends: "1529156069898-49953e39b3ac",
  airportBoard: "1517400508447-f8dd518b86db",
  airportLounge: "1530521954074-e64f6810b32d",
  suitcaseSilhouette: "1504150558240-0b4fd8946624",
  planeWing: "1436491865332-7a61a109cc05",
  planeTakeoff: "1544016768-982d1554f0b9",
  infinityPool: "1551918120-9739cb430c6d",
  // destinos
  colosseum: "1552832230-c0197dd311b5",
  colosseumAerial: "1555992828-ca4dbe41d294",
  colosseumArches: "1515542622106-78bda8ba0e5b",
  vatican: "1531572753322-ad063cecc140",
  romeRiver: "1529260830199-42c24126f198",
  florence: "1541370976299-4d24ebbc9077",
  milanDuomo: "1610016302534-6f67f1c968d8",
  vernazza: "1499678329028-101435549a4e",
  venice: "1523906834658-6e24ef2386f9",
  paris: "1499856871958-5b9627545d1a",
  eiffel: "1502602898657-3e91760cbb34",
  museum: "1499426600726-a950358acf16",
  nycSkyline: "1485871981521-5b1fd3805eee",
  timesSquare: "1496442226666-8d4d0e62e6e9",
  lisbon: "1585208798174-6cedd86e019a",
  floridaPalms: "1605723517503-3cadb5818a0c",
  castle: "1597466599360-3b9775841aec",
  castle2: "1575089776834-8be34696ffb9",
  fireworks: "1498931299472-f7a63a5a1cfa",
  carousel: "1513889961551-628c1e5e2ee9",
  tokyo: "1540959733332-eab4deabeeaf",
  dubai: "1512453979798-5ea266f8880c",
  london: "1513635269975-59663e0ac1ad",
  barcelona: "1583422409516-2895a77efded",
  toronto: "1517935706615-2717063c2225",
  bangkok: "1508009603885-50cf7c579365",
  seoul: "1538485399081-7191377e8241",
  amsterdam: "1534351590666-13e3e96b5017",
  buenosAires: "1589909202802-8f4aadce1849",
  cancun: "1552074284-5e88ef1aef18",
  miami: "1535498730771-e735b998cd64",
  lasVegas: "1605833556294-ea5c7a74f57d",
  sanFrancisco: "1501594907352-04cda38ebc29",
  madrid: "1539037116277-4db20889f2d4",
  puntaCana: "1692017827893-f97d95397b49",
  santiago: "1689850543263-01a52ccc6943",
  athens: "1603565816030-6b389eeb23cb",
  santorini: "1570077188670-e3a8d69ac5ff",
  istanbul: "1623439844752-524658b16ce6",
  rio: "1483729558449-99ef09a8c325",
  // hospedagem / casas
  resortWood: "1566073771259-6a8506099945",
  hotelPoolNight: "1542314831-068cd1dbfeeb",
  tropicalResort: "1520250497591-112f2f40a3f4",
  palmPool: "1551882547-ff40c63fe5fa",
  hotelRoomWarm: "1582719478250-c89cae4dc85b",
  hotelRoomModern: "1631049307264-da0ec9d70304",
  hotelLounge: "1571896349842-33c89424de2d",
  villaPool: "1613977257363-707ba9348227",
  modernHouse: "1580587771525-78b9dba3b914",
  housePool: "1512917774080-9991f1c4c750",
  whiteHouse: "1600596542815-ffad4c1539a9",
  // chip
  phone: "1511707171634-5f897ff02aa9",
  phones: "1556656793-08538906a9f8",
  phoneTrevi: "1765985268186-fe9e02a42bd9",
  phoneSantorini: "1781456507274-c90c7747db68",
  phoneLisbon: "1691621184544-9af7d0658687",
} as const;

export type PhotoKey = keyof typeof PHOTO;

export function photo(idOrKey: PhotoKey | string, w = 1200, h?: number): string {
  const id = (PHOTO as Record<string, string>)[idOrKey] ?? idOrKey;
  const size = h ? `&w=${w}&h=${h}` : `&w=${w}`;
  return `https://images.unsplash.com/photo-${id}?auto=format&fit=crop&q=75${size}`;
}

/** Larguras em que a loja pede fotos (as de fornecedor são reduzidas em /m, ver src/app/m). */
export const WIDTHS = [160, 320, 480, 640, 800, 960, 1280, 1600] as const;

/** A mesma foto em outra largura: Unsplash pelo endereço, foto de fornecedor pelo /m. Outras ficam como estão. */
export function atWidth(url: string, w: number): string {
  if (url.startsWith("/m/")) return `${url.split("?")[0]}?w=${w}`;
  if (!url.startsWith("https://images.unsplash.com/")) return url;
  const u = new URL(url);
  const [ow, oh] = [Number(u.searchParams.get("w")), Number(u.searchParams.get("h"))];
  u.searchParams.set("w", String(w));
  // foto grande aguenta mais compressão sem a diferença aparecer
  if (w >= 640) u.searchParams.set("q", "38");
  if (ow && oh) u.searchParams.set("h", String(Math.round((oh * w) / ow)));
  return u.toString();
}

/** src + srcSet + sizes: o navegador baixa só o tamanho que a tela precisa. */
export function fit(url: string, sizes: string, max = 1600): { src: string; srcSet?: string; sizes?: string } {
  if (!url.startsWith("/m/") && !url.startsWith("https://images.unsplash.com/")) return { src: url };
  const list = WIDTHS.filter((w) => w <= max);
  return { srcSet: list.map((w) => `${atWidth(url, w)} ${w}w`).join(", "), sizes, src: atWidth(url, Math.min(960, max)) };
}

/** Foto para o PDF: JPEG no tamanho certo entra comprimido como está; outro formato é regravado e pesa dezenas de vezes mais. */
export function paperPhoto(url: string, w: number, h: number): string {
  if (!url.startsWith("https://images.unsplash.com/")) return url;
  return `${url.split("?")[0]}?fm=jpg&fit=crop&q=70&w=${w}&h=${h}`;
}

/** Foto padrão por categoria (quando o fornecedor não manda imagem). */
export const CATEGORY_PHOTO: Record<string, PhotoKey> = {
  TICKETS: "colosseum",
  LODGING: "tropicalResort",
  HOUSES: "villaPool",
  INSURANCE: "planeWing",
  CHIP: "phone",
  CAR_RENTAL: "floridaPalms",
  REMOTE_GUIDE: "travelerCity",
  CRUISE: "infinityPool",
  TRANSFER: "airportLounge",
  ITINERARY: "friends",
  FLIGHT: "planeWing",
};

const DESTINATION_GALLERY: Record<string, [PhotoKey, PhotoKey]> = {
  Roma: ["vatican", "romeRiver"],
  Florença: ["florence", "vernazza"],
  Milão: ["milanDuomo", "venice"],
  Orlando: ["floridaPalms", "fireworks"],
  "Nova York": ["timesSquare", "nycSkyline"],
  Paris: ["eiffel", "paris"],
  Lisboa: ["lisbon", "travelerCity"],
};

const CATEGORY_GALLERY: Record<string, [PhotoKey, PhotoKey]> = {
  TICKETS: ["friends", "fireworks"],
  LODGING: ["hotelRoomModern", "infinityPool"],
  HOUSES: ["housePool", "friends"],
  INSURANCE: ["airportBoard", "planeTakeoff"],
  CHIP: ["phones", "travelerCity"],
};

/** Duas fotos de apoio para a galeria do detalhe (destino > categoria). */
export function galleryFor(category: string, destination?: string | null): [string, string] {
  const keys = (destination && DESTINATION_GALLERY[destination]) || CATEGORY_GALLERY[category] || ["friends", "planeWing"];
  return [photo(keys[0], 900), photo(keys[1], 900)];
}

/** Fotos de viagem do fundo dos painéis (uma por dia, sempre a mesma no mesmo dia). */
// escolhidas pelo resultado desfocado: cores leves (mar, piscina, céu), nada de tom forte
const BACKDROPS: PhotoKey[] = ["tropicalResort", "venice", "paris", "infinityPool", "palmPool", "villaPool", "eiffel", "florence", "whiteHouse", "housePool", "floridaPalms", "lisbon"];

export function dailyBackdrop(date = new Date()): string {
  const day = Math.floor(date.getTime() / 86_400_000);
  return photo(BACKDROPS[day % BACKDROPS.length], 640, 400);
}
