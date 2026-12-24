/** Regras puras da escolha do plano de eSIM (página do chip). */

export type ChipPlan = {
  ref: string;
  optionId: string;
  dataMb: number;
  days: number;
  daily: boolean;
  network: string;
  tethering: boolean;
  topup: boolean;
  operators: string[];
  throttle: string | null;
  coverage: string;
  /** Posição em `countries` (muitos planos repetem a mesma lista de países). */
  countries: number;
  price: number;
  installments: number;
  installment: number;
  commission: { amount: number; pct: number } | null;
};

/** Uso típico de mapas, redes sociais e mensagens. */
const GB_PER_DAY = 0.7;

export const gb = (mb: number) => (mb >= 1024 ? `${(mb / 1024).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} GB` : `${mb} MB`);

export const dayOptions = (plans: Pick<ChipPlan, "days">[]) => [...new Set(plans.map((p) => p.days))].sort((a, b) => a - b);

/** Menor validade que cobre a viagem; se nenhuma cobre, a maior. Sem viagem informada, mira 10 dias. */
export function bestDays(plans: Pick<ChipPlan, "days">[], trip: number): number {
  const all = dayOptions(plans);
  return all.find((d) => d >= (trip || 10)) ?? all.at(-1) ?? 0;
}

/** Na validade escolhida, a menor franquia que dá ~0,7 GB por dia de viagem; se nenhuma dá, a maior. */
export function bestPlan<T extends Pick<ChipPlan, "days" | "dataMb" | "daily">>(plans: T[], days: number, trip = 0): T | null {
  const pool = plans.filter((p) => p.days === days).sort((a, b) => a.dataMb - b.dataMb);
  const use = trip > 0 ? Math.min(trip, days) : days;
  return pool.find((p) => (p.daily ? p.dataMb : p.dataMb / use) >= GB_PER_DAY * 1024) ?? pool.at(-1) ?? null;
}

/** O que dá para fazer com a franquia, pela média por dia. */
export function usage(mbPerDay: number): string {
  if (mbPerDay < 300) return "Mapas e mensagens";
  if (mbPerDay < 1000) return "Mapas, mensagens e redes sociais";
  if (mbPerDay < 2500) return "Redes sociais e vídeos à vontade";
  return "Vídeo, chamadas e trabalho";
}
