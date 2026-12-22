/** Voucher dos itens digitados nos orçamentos (voo, hotel, experiência, seguro, carro). Sem preço nem anotação interna. */
import { formatClock } from "@/lib/clock";
import { date, orderNumber, paxSummary } from "@/lib/format";
import { airportCity, airportCode, legLabel, QUOTE_CATEGORY_LABEL } from "@/lib/quote";
import type { orderItems, orders } from "@/server/db/schema";
import { publicDetails } from "../../../../_components/quote-vm";
import { StoreMark } from "../../../../_components/store-mark";
import type { Store } from "../../../../_lib/store";
import { PrintButton } from "./print-button";
import { AirlineLogos } from "@/components/airline-logo";
import { airlineCodes } from "@/lib/flight-price";

const REF: Record<string, string> = { FLIGHT: "Localizador da companhia", INSURANCE: "Número da apólice" };
const FOOT: Record<string, string> = {
  FLIGHT: "Faça o check-in no site da companhia com o localizador e confira documentos e vistos exigidos no destino.",
  CAR_RENTAL: "Na retirada, o condutor apresenta este voucher, a habilitação e um cartão de crédito no próprio nome.",
  INSURANCE: "Leve este voucher na viagem. Em caso de atendimento, informe o número da apólice.",
};

export function ServiceVoucher({ order, item, store, sb, keyQs }: { order: typeof orders.$inferSelect; item: typeof orderItems.$inferSelect; store: Store; sb: string; keyQs: string }) {
  const d = publicDetails(item.details as Record<string, unknown>);
  const at = (day: string | null, time?: string) => (day ? `${date(day)}${time ? `, ${formatClock(time)}` : ""}` : null);
  const car = item.category === "CAR_RENTAL";
  const names = (order.travelers ?? []).map((t) => t.name).filter(Boolean).slice(0, Math.max(1, (item.pax.adults ?? 0) + (item.pax.children ?? 0)));
  const rows: [string, string | null | undefined][] = [
    ...(item.category === "FLIGHT"
      ? []
      : ([
          [car ? "Retirada" : item.category === "LODGING" ? "Check-in" : item.serviceEndDate ? "Início" : "Data", [at(item.serviceDate, d.startTime ?? d.checkinTime), d.pickup].filter(Boolean).join(" · ")],
          [car ? "Devolução" : item.category === "LODGING" ? "Check-out" : "Fim", item.serviceEndDate ? [at(item.serviceEndDate, d.endTime ?? d.checkoutTime), d.dropoff].filter(Boolean).join(" · ") : null],
          ["Local", car ? null : item.location],
          ["Quarto", d.room],
          ["Refeições", d.board],
          ["Modelo", d.carModel],
          ["Proteções", d.coverage],
          ["Despesas médicas", d.medical],
          ["Bagagem", d.luggage],
        ] as [string, string | null | undefined][])),
    ["Classe", d.cabin],
    ["Bagagem", d.baggage],
    ["Pessoas", paxSummary(item.pax)],
    ["Viajantes", names.join(", ") || order.customerData.name],
    ["Cancelamento", d.cancellation],
    ["Pedido", orderNumber(order.number)],
  ];
  return (
    <main className="mx-auto max-w-[820px] px-4 py-10 sm:px-8 print:max-w-none print:p-0">
      <div className="mb-6 flex items-center justify-between gap-3 print:hidden">
        <a href={`${sb}/pedido/${order.id}${keyQs}`} className="inline-flex h-9 items-center rounded-full bg-surface px-4 text-[13px] font-semibold text-ink hover:bg-surface-2">
          ← Voltar ao pedido
        </a>
        <PrintButton />
      </div>
      <article className="rounded-[2rem] bg-white p-6 ring-1 ring-inset ring-black/[0.08] sm:p-10 print:rounded-none print:p-0 print:ring-0">
        <header className="flex flex-wrap items-start justify-between gap-4 border-b border-line pb-6">
          <div className="flex items-center gap-3">
            <StoreMark store={store} />
            <div>
              <p className="text-[15px] font-semibold text-ink">{store.name}</p>
              <p className="text-[12px] text-muted">Voucher: {QUOTE_CATEGORY_LABEL[item.category]?.toLowerCase() ?? "serviço"}</p>
            </div>
          </div>
          <div className="text-right">
            <p className="text-[13px] text-muted">{REF[item.category] ?? "Localizador"}</p>
            <p className="font-mono text-xl font-semibold text-ink">{item.supplierBookingRef}</p>
          </div>
        </header>
        <h1 className="mt-6 text-[1.75rem] font-semibold leading-tight tracking-[-0.03em] text-ink">{item.title}</h1>
        {item.subtitle && <p className="mt-1 text-[15px] text-muted">{item.subtitle}</p>}
        {!!d.segments?.length && (
          <ul className="mt-6 divide-y divide-line border-y border-line">
            {d.segments.map((s, i) => (
              <li key={i} className="grid gap-1 py-4 text-[15px] sm:grid-cols-[1fr_1fr_1fr] sm:items-baseline">
                <span className="flex items-center gap-2 font-semibold">
                  <AirlineLogos codes={airlineCodes(s.flight)} names={[s.airline]} size={24} />
                  {legLabel(s.leg)}: {airportCode(s.from)} → {airportCode(s.to)}
                </span>
                <span>
                  {at(s.date, s.departs)}
                  {s.arrives ? `, chega ${s.arrivalDate && s.arrivalDate > s.date ? `${date(s.arrivalDate)} ` : ""}às ${formatClock(s.arrives)}` : ""}
                </span>
                <span className="text-muted sm:text-right">{[s.airline, s.flight, s.stops].filter(Boolean).join(" · ") || [airportCity(s.from), airportCity(s.to)].filter(Boolean).join(" → ")}</span>
              </li>
            ))}
          </ul>
        )}
        <dl className="mt-4">
          {rows
            .filter((r): r is [string, string] => !!r[1])
            .map(([k, v]) => (
              <div key={k} className="grid grid-cols-[150px_1fr] gap-3 border-b border-line py-2.5 text-[14px] last:border-0 print:py-1.5">
                <dt className="font-semibold text-muted">{k}</dt>
                <dd className="text-ink">{v}</dd>
              </div>
            ))}
        </dl>
        {d.description && <p className="mt-6 whitespace-pre-line text-[14px] leading-relaxed text-ink">{d.description}</p>}
        <footer className="mt-8 border-t border-line pt-5 text-[13px] text-muted">
          <p>{FOOT[item.category] ?? "Apresente este voucher e um documento com foto."}</p>
        </footer>
      </article>
    </main>
  );
}
