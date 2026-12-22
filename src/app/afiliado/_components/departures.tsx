import Link from "next/link";
import { Plane } from "lucide-react";
import { Card, CardHeader, EmptyState } from "@/components/ui";
import type { affiliateDepartures } from "@/server/afiliado/insights";
import { firstName, monthShort } from "../_lib/helpers";

/** Próximas viagens dos clientes, em formato de cartão de embarque. */
export function Departures({ trips }: { trips: Awaited<ReturnType<typeof affiliateDepartures>> }) {
  return (
    <Card className="min-w-0">
      <CardHeader title="Próximos embarques" subtitle="Clientes com viagem chegando" />
      {trips.length === 0 ? (
        <EmptyState icon={<Plane aria-hidden />} title="Nenhuma viagem marcada" description="As próximas viagens pagas aparecem aqui." />
      ) : (
        <ul className="space-y-2.5 px-5 pb-5">
          {trips.map((t) => (
            <li key={t.orderId}>
              <Link href={`/afiliado/pedidos/${t.orderId}`} className="group flex overflow-hidden rounded-2xl bg-surface transition hover:-translate-y-0.5 hover:shadow-[0_14px_26px_-18px_rgba(20,20,40,0.5)]">
                <span className="grid w-16 shrink-0 place-content-center border-r-2 border-dashed border-white bg-brand py-3 text-center text-brand-fg">
                  <span className="text-xl font-semibold leading-none tracking-[-0.04em]">{t.day.slice(8)}</span>
                  <span className="mt-1 text-xs opacity-85">{monthShort(t.day)}</span>
                </span>
                <span className="min-w-0 flex-1 px-3.5 py-3">
                  <span className="block truncate text-sm font-semibold text-ink">{t.place ?? t.title}</span>
                  <span className="block truncate text-xs text-muted">
                    {firstName(t.customer)} · {t.place ? t.title : "ver pedido"}
                  </span>
                </span>
                <span className="shrink-0 self-center pr-3.5 text-right text-xs font-semibold text-ink">{t.inDays === 0 ? "hoje" : t.inDays === 1 ? "amanhã" : `em ${t.inDays} dias`}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
