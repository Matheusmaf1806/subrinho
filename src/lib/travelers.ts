/** Quem viaja: quantas linhas o checkout pede e o que cada uma precisa ter (hotel e voo são mais exigentes). */
import type { PaxConfig } from "@/server/db/schema";

type Item = { category: string; pax: PaxConfig };
type Traveler = { name: string; type?: "ADULT" | "CHILD"; document?: string | null; birthDate?: string | null };

const kids = (p: PaxConfig) => p.children ?? 0;
/** Vendidos por pessoa: "3 viajantes" já conta as crianças que o hotel ou o voo listam à parte. */
const PER_PERSON = ["INSURANCE", "CHIP"];

/**
 * Adultos e crianças do carrinho. Hotel e voo listam as crianças separadas (com idade); nos demais
 * itens, só quem passa dessa conta entra como linha extra (a mesma criança não é pedida duas vezes).
 */
export function travelerPlan(items: Item[]) {
  const separate = items.filter((i) => i.category === "LODGING" || i.category === "FLIGHT");
  const source = [...separate].sort((a, b) => kids(b.pax) - kids(a.pax) || (b.pax.childrenAges?.length ?? 0) - (a.pax.childrenAges?.length ?? 0))[0];
  const children = source ? kids(source.pax) : 0;
  const adults = Math.max(1, ...items.map((i) => {
    const grown = (i.pax.adults ?? 0) + (i.pax.seniors ?? 0);
    return PER_PERSON.includes(i.category) ? grown + kids(i.pax) - children : grown + Math.max(0, kids(i.pax) - children);
  }));
  const flights = items.filter((i) => i.category === "FLIGHT");
  return {
    adults: Math.min(30, adults),
    childAges: Array.from({ length: children }, (_, i): number | null => source?.pax.childrenAges?.[i] ?? null),
    hotel: items.some((i) => i.category === "LODGING"),
    flight: flights.length ? { adults: Math.max(...flights.map((f) => f.pax.adults ?? 0)), children: Math.max(...flights.map((f) => kids(f.pax))) } : null,
  };
}

/** Voo: nome completo, documento e nascimento de cada passageiro (sem isso não dá para emitir). */
export function flightGuestsError(items: Item[], travelers: Traveler[], today: string): string | null {
  const { flight } = travelerPlan(items);
  if (!flight) return null;
  const adults = travelers.filter((t) => t.type !== "CHILD");
  const children = travelers.filter((t) => t.type === "CHILD");
  if (adults.length < flight.adults || children.length < flight.children) return "Informe os dados de todos os passageiros do voo";
  for (const t of [...adults.slice(0, flight.adults), ...children.slice(0, flight.children)]) {
    if (t.name.split(" ").filter(Boolean).length < 2) return `Informe nome e sobrenome de “${t.name}”, como no documento`;
    if (!t.document || t.document.replace(/[^A-Za-z0-9]/g, "").length < 5) return `Informe o CPF ou passaporte de ${t.name}`;
    if (!t.birthDate || !/^\d{4}-\d{2}-\d{2}$/.test(t.birthDate) || t.birthDate > today) return `Informe a data de nascimento de ${t.name}`;
  }
  return null;
}
