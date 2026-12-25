import { plainCancel } from "@/lib/plain-cancel";
import { TrackEvent } from "../../_components/tracking";
import { JsonLd } from "../../_components/json-ld";
import { ProductBusy } from "../../_components/product-busy";
import { loadProduct, productMeta, productSummary } from "../../_lib/product";
import { breadcrumbLd, productLd } from "../../_lib/seo";
import { DateRange } from "@/components/date-picker";
import { notFound } from "next/navigation";
import { BadgeCheck, CalendarX2, Info } from "lucide-react";
import { productRef } from "@/server/suppliers/refs";
import { Input } from "@/components/ui";
import { brl, date } from "@/lib/format";
import { daysBetween } from "@/lib/tz";
import { getStore, storeBase } from "../../_lib/store";
import { supplierParams, toQuery } from "../../_components/search-params";
import { BookingPanel, ProductHero } from "../../_components/product-hero";
import { RelatedProducts } from "../../_components/related";
import { CompleteTrip } from "../../_components/complete-trip";
import { explicitFrom, quickContext } from "../../_lib/quick";
import { AddToCartForm } from "../../_components/add-to-cart";
import { PaxStepper } from "../../_components/pax-stepper";
import { PriceTag } from "../../_components/price-tag";
import { addToCartAction } from "../../actions";
import { pixOn, shown } from "../../_lib/pay";
import Form from "next/form";

// Consulta o conteúdo da casa e a cotação das datas na administradora; "Reservar" cota de novo.
export const maxDuration = 60;

type Props = { params: Promise<{ slug: string; ref: string }>; searchParams: Promise<Record<string, string>> };

export async function generateMetadata({ params, searchParams }: Props) {
  const { slug, ref } = await params;
  return productMeta(slug, ref, "houses", await searchParams);
}

export default async function HouseDetail({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string; ref: string }>;
  searchParams: Promise<Record<string, string>>;
}) {
  const { slug, ref } = await params;
  const hit = await loadProduct(slug, ref, "houses", await searchParams);
  if (!hit) notFound();
  if (hit === "busy") return <ProductBusy base={await storeBase(await getStore(slug))} path="/casas" label="casas" />;
  const { target, store, ctx, reveal, raw, d, minDate, p } = hit;
  const { supplierCode: supplier, productId } = target;
  const sb = await storeBase(store);
  const quick = await quickContext(store, d, minDate, explicitFrom(raw));
  const o = p.options[0];
  const nights = daysBetween(d.checkin, d.checkout);
  const adultRule = p.paxRules.find((r) => r.type === "ADULT");
  const childRule = p.paxRules.find((r) => r.type === "CHILD");
  const self = `${sb}/casas/${ref}`;
  const cancel = o?.attributes?.find((a) => a.label === "Cancelamento");
  const capacity = adultRule?.max ?? 0;
  const guests = d.adultos + d.criancas;
  const tooMany = capacity > 0 && guests > capacity;
  const available = !!o?.available && !!o.price;
  const reason = !o?.available && !tooMany ? (o?.notes?.[0] ?? "A casa não está disponível para estas datas.") : null;

  return (
    <main className="mx-auto max-w-[1440px] px-4 py-8 sm:px-8">
      <JsonLd graph={[breadcrumbLd(store, [{ name: "Casas", path: "/casas" }, { name: p.title, path: `/casas/${ref}` }]), productLd(store, p, `/casas/${ref}`, productSummary(p))]} />
      <TrackEvent name="view_item" params={{ name: p.title, category: "Casas", value: p.price ? Number(p.price.pix) : undefined }} />
      <div className="grid gap-10 lg:grid-cols-[1fr_440px] xl:gap-16">
      <ProductHero
        p={p}
        back={{ href: `${sb}/casas?${toQuery({ destino: d.destino, checkin: d.checkin, checkout: d.checkout, adultos: d.adultos, criancas: d.criancas })}`, label: "Voltar para casas" }}
        cta={{
          href: "#reservar",
          mobileOnly: true, // no computador o painel de reserva já fica ao lado
          label: available ? "Ver preço e reservar" : "Ver disponibilidade",
          note: available && o.price ? `${brl(shown(o.price))}${pixOn() ? " no Pix" : ""} · ${nights} noite${nights > 1 ? "s" : ""} · taxas inclusas` : undefined,
        }}
      />
      <BookingPanel title="Reserve a casa" id="reservar">
        <div className="space-y-5">
          <Form action={self} className="grid grid-cols-2 gap-2">
            <DateRange names={["checkin", "checkout"]} labels={["Chegada", "Saída"]} defaultValues={[d.checkin, d.checkout]} min={minDate} variant="card" />
            <input type="hidden" name="adultos" value={d.adultos} />
            <input type="hidden" name="criancas" value={d.criancas} />
            {d.destino && <input type="hidden" name="destino" value={d.destino} />}
            <button className="col-span-2 h-10 rounded-full bg-surface text-[14px] font-semibold text-ink hover:bg-surface-2">Atualizar datas</button>
          </Form>

          {available && o.price ? (
            <PriceTag
              pix={o.price.pix}
              installment={o.price.installment}
              plan={o.price.plan}
              commission={o.price.commission}
              note={`${date(d.checkin)} a ${date(d.checkout)} · ${nights} noite${nights > 1 ? "s" : ""}${nights > 1 ? ` · ≈ ${brl(Number(shown(o.price).div(nights).toFixed(0)))}/noite` : ""} · taxas e impostos inclusos`}
            />
          ) : tooMany ? (
            <div className="flex gap-3 rounded-2xl bg-amber-50 px-4 py-3.5 text-[15px] text-amber-950">
              <Info className="mt-0.5 h-4 w-4 shrink-0" />
              <p>
                Esta casa acomoda até <strong>{capacity} hóspedes</strong> e a busca tem {guests}. Ajuste os hóspedes abaixo ou escolha uma casa maior.
              </p>
            </div>
          ) : (
            <div className="flex gap-3 rounded-2xl bg-amber-50 px-4 py-3.5 text-[15px] text-amber-950">
              <CalendarX2 className="mt-0.5 h-4 w-4 shrink-0" />
              <p>{reason}</p>
            </div>
          )}

          {available && (
            <div className="space-y-2">
              {cancel && (
                <span className={`inline-flex items-center gap-1 rounded-full px-3 py-1.5 text-[14px] font-semibold ${o.freeCancellationUntil ? "bg-emerald-100 text-emerald-800" : "bg-amber-100 text-amber-900"}`}>
                  {o.freeCancellationUntil && <BadgeCheck className="h-3.5 w-3.5" />}
                  {plainCancel(cancel.value)}
                </span>
              )}
              {o.notes && o.notes.length > 0 && (
                <ul className="space-y-1">
                  {o.notes.map((n) => (
                    <li key={n} className="flex items-start gap-1.5 text-[14px] text-ink/75">
                      <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted" /> {n}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}

          {o && (available || tooMany) && (
            <AddToCartForm action={addToCartAction.bind(null, slug)} label="Reservar casa" hidden={{ ref: productRef(supplier, productId), optionId: o.optionId, checkIn: d.checkin, checkOut: d.checkout, destino: p.destination || d.destino }}>
              <div className="rounded-2xl bg-surface px-4 py-1 [&_button]:bg-white">
                <PaxStepper name="adults" label="Adultos" min={1} max={adultRule?.max ?? 12} defaultValue={Math.min(Math.max(1, d.adultos), adultRule?.max ?? 12)} />
                <PaxStepper name="children" label="Crianças" hint={childRule?.hint} min={0} max={childRule?.max ?? 10} defaultValue={Math.min(d.criancas, childRule?.max ?? 10)} />
              </div>
              {capacity > 0 && <p className="mt-2 text-[14px] text-muted">Capacidade máxima: {capacity} hóspedes, contando adultos e crianças.</p>}
            </AddToCartForm>
          )}
          <p className="text-[14px] text-muted">Ao reservar, consultamos a administradora de novo para garantir disponibilidade e o valor final.</p>
        </div>
      </BookingPanel>
      </div>
      <div className="mt-16">
        <CompleteTrip base={sb} from="stay" destination={p.destination || d.destino} d={d} minDate={minDate} ctx={ctx} reveal={reveal} quick={quick} />
      </div>
      <div className="mt-16">
        <RelatedProducts
          quick={quick}
          ctx={ctx}
          reveal={reveal}
          category="HOUSES"
          params={supplierParams({ ...d, destino: d.destino || p.destination }, "houses")}
          current={{ supplierCode: supplier, productId, groupKey: p.groupKey, pix: o?.price ? Number(o.price.pix.toString()) : null }}
          hrefBase={`${sb}/casas`}
          query={toQuery({ destino: d.destino || p.destination, checkin: d.checkin, checkout: d.checkout, adultos: d.adultos, criancas: d.criancas })}
          title={`Outras casas em ${p.destination || "destino"}`}
          nights={nights}
        />
      </div>
    </main>
  );
}
