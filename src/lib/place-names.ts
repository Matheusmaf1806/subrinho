/** Cidades e países do catálogo (que chega em inglês ou no idioma local) com o nome usado no Brasil. */
const plain = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\s+/g, " ").trim();

const CITY: Record<string, string> = {
  rome: "Roma", "vatican city": "Vaticano", florence: "Florença", firenze: "Florença", venice: "Veneza", venezia: "Veneza", milan: "Milão", milano: "Milão", naples: "Nápoles", napoli: "Nápoles",
  london: "Londres", edinburgh: "Edimburgo", madrid: "Madri", seville: "Sevilha", sevilla: "Sevilha", valencia: "Valência", segovia: "Segóvia", malaga: "Málaga", cordoba: "Córdoba", palma: "Palma de Maiorca", "palma de mallorca": "Palma de Maiorca", "las palmas": "Las Palmas de Gran Canaria",
  lisbon: "Lisboa", oporto: "Porto", athens: "Atenas", athina: "Atenas", munich: "Munique", munchen: "Munique", berlin: "Berlim", vienna: "Viena", wien: "Viena", prague: "Praga", praha: "Praga", budapest: "Budapeste", warsaw: "Varsóvia", amsterdam: "Amsterdã", brussels: "Bruxelas", bruxelles: "Bruxelas", bruges: "Bruges",
  "dublin 1": "Dublin", "dublin 2": "Dublin", "new york": "Nova York", "new york city": "Nova York", "peck slip": "Nova York", philadelphia: "Filadélfia", "san francisco": "São Francisco",
  "mexico city": "Cidade do México", "ciudad de mexico": "Cidade do México", "heroica puebla de zaragoza": "Puebla", "santiago de queretaro": "Querétaro", cancun: "Cancún", "panama city": "Cidade do Panamá", panama: "Cidade do Panamá", samana: "Samaná",
  marrakesh: "Marrakech", "abu dhabi": "Abu Dhabi", "state of rio de janeiro": "Rio de Janeiro", "bogota": "Bogotá", "st julian's": "St. Julian's", istanbul: "Istambul", tokyo: "Tóquio", copenhagen: "Copenhague", stockholm: "Estocolmo", geneva: "Genebra", zurich: "Zurique", nice: "Nice",
};
const COUNTRY: Record<string, string> = {
  italy: "Itália", spain: "Espanha", france: "França", "united kingdom": "Reino Unido", england: "Inglaterra", scotland: "Escócia", ireland: "Irlanda", germany: "Alemanha", austria: "Áustria", hungary: "Hungria", czechia: "Tchéquia", "czech republic": "Tchéquia", poland: "Polônia", netherlands: "Holanda", belgium: "Bélgica", greece: "Grécia", morocco: "Marrocos", "united states": "Estados Unidos", "united states of america": "Estados Unidos", usa: "Estados Unidos", mexico: "México", panama: "Panamá", canada: "Canadá", brazil: "Brasil", colombia: "Colômbia", "dominican republic": "República Dominicana", "united arab emirates": "Emirados Árabes", switzerland: "Suíça", turkey: "Turquia", japan: "Japão", egypt: "Egito", croatia: "Croácia", "vatican city": "Vaticano",
};

export const cityPt = (s: string): string => CITY[plain(s)] ?? s;
export const countryPt = (s: string): string => COUNTRY[plain(s)] ?? s;
