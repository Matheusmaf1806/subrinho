import Link from "next/link";
import { ArrowRight, CalendarClock } from "lucide-react";
import { cn } from "@/components/ui";
import { CountUp } from "@/components/count-up";
import { brl, date } from "@/lib/format";
import { daysBetween, todayLocal } from "@/lib/tz";
import type { UpcomingPayout } from "@/server/afiliado/payouts";
import { fortnightProgress } from "@/server/afiliado/insights";
import { fortnightLabel } from "../_lib/helpers";

function inDays(iso: string, today: string) {
  const n = daysBetween(today, iso);
  return n === 0 ? "hoje" : n === 1 ? "amanhã" : `em ${n} dias`;
}

/** Cartão do próximo repasse, na cor da agência: valor, data e andamento da quinzena. */
export function PayoutHero({ upcoming, toReceive, received, link, className }: { upcoming: UpcomingPayout[]; toReceive: string; received: string; link?: boolean; className?: string }) {
  const today = todayLocal();
  const next = upcoming.find((p) => Number(p.amount) > 0);
  const open = next?.status === "OPEN" && next.periodStart && next.periodEnd ? { start: next.periodStart, end: next.periodEnd } : null;
  const progress = open ? Math.round(fortnightProgress(open, today) * 100) : 100;
  return (
    <section aria-label="Próximo repasse" className={cn("ui-stat ui-stat-brand flex flex-col justify-between gap-6 rounded-3xl bg-brand p-6 text-brand-fg", className)}>
      <div>
        <p className="flex items-center justify-between text-[13px] font-medium opacity-80">
          Próximo repasse <CalendarClock className="h-4 w-4" aria-hidden />
        </p>
        <p className="mt-3 text-[2.25rem] font-semibold leading-none tracking-[-0.045em]">
          <CountUp text={brl(next?.amount ?? 0)} />
        </p>
        <p className="mt-2.5 text-sm opacity-90">{next?.date ? (next.date < today ? `Previsto para ${date(next.date)}, em processamento` : `Cai em ${date(next.date)}, ${inDays(next.date, today)}`) : next ? "Data a definir" : "Sua próxima venda paga aparece aqui."}</p>
      </div>
      <div>
        {next && (
          <>
            <div className="h-2 overflow-hidden rounded-full bg-brand-fg/25" role="img" aria-label={open ? `${progress}% da quinzena já passou` : "Quinzena fechada"}>
              <div className="chart-bar h-full rounded-full bg-brand-fg" style={{ width: `${progress}%` }} />
            </div>
            <p className="mt-2 text-xs opacity-80">
              {open ? `Quinzena de ${fortnightLabel(open.start, open.end)}: novas vendas ainda somam aqui` : "Quinzena fechada, repasse agendado"}
            </p>
          </>
        )}
        <dl className="mt-5 grid grid-cols-2 gap-3 border-t border-brand-fg/20 pt-4 text-sm">
          <div>
            <dt className="text-xs opacity-75">Total a receber</dt>
            <dd className="mt-0.5 font-semibold">{brl(toReceive)}</dd>
          </div>
          <div>
            <dt className="text-xs opacity-75">Já recebido</dt>
            <dd className="mt-0.5 font-semibold">{brl(received)}</dd>
          </div>
        </dl>
        {link && (
          <Link href="/afiliado/financeiro" className="mt-4 inline-flex items-center gap-1 text-sm font-semibold hover:underline">
            Ver financeiro <ArrowRight className="h-4 w-4" aria-hidden />
          </Link>
        )}
      </div>
    </section>
  );
}
