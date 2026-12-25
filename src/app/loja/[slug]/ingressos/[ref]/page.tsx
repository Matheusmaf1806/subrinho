import { TrackEvent } from "../../_components/tracking";
import { JsonLd } from "../../_components/json-ld";
import { ProductBusy } from "../../_components/product-busy";
import { loadProduct, productMeta, productSummary } from "../../_lib/product";
import { breadcrumbLd, productLd } from "../../_lib/seo";
import { notFound } from "next/navigation";
import { db } from "@/server/db";
import { productRef } from "@/server/suppliers/refs";
import { quoteDisplayPrice } from "@/server/pricing/cart-pricing";
import { getAdapter } from "@/server/suppliers/registry";
import { getStore, storeBase } from "../../_lib/store";
import { supplierParams, toQuery } from "../../_components/search-params";
import { BookingPanel, ProductHero } from "../../_components/product-hero";
import { TicketBooking } from "../../_components/ticket-booking";
import { RelatedProducts } from "../../_components/related";
import { CompleteTrip } from "../../_components/complete-trip";
import { explicitFrom, quickContext } from "../../_lib/quick";
import { addToCartAction } from "../../actions";
import { brl } from "@/lib/format";
import { pixOn, shown } from "../../_lib/pay";

// Consulta o produto e os horários da data no fornecedor.
export const maxDuration = 60;

type Props = { params: Promise<{ slug: string; ref: string }>; searchParams: Promise<Record<string, string>> };

export async function generateMetadata({ params, searchParams }: Props) {
  const { slug, ref } = await params;
  return productMeta(slug, ref, "tickets", await searchParams);
}

export default async function TicketDetail({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string; ref: string }>;
  searchParams: Promise<Record<string, string>>;
}) {
  const { slug, ref } = await params;
  const hit = await loadProduct(slug, ref, "tickets", await searchParams);
  if (!hit) notFound();
  if (hit === "busy") return <ProductBusy base={await storeBase(await getStore(slug))} path="/ingressos" label="ingressos" />;
  const { target, store, ctx, reveal, raw, d, minDate, p } = hit;
  const { supplierCode: supplier, productId } = target;
  const sb = await storeBase(store);
  const quick = await quickContext(store, d, minDate, explicitFrom(raw));

  const adapter = getAdapter(supplier);
  const childRule = p.paxRules.find((r) => r.type === "CHILD");
  const options = await Promise.all(
    p.options.map(async (o) => {
      let childPrice: number | null = null;
      let childCommission: number | null = null;
      try {
        // o fornecedor já informa o custo infantil da opção; senão, cota 1 criança
        const lines = o.childLines !== undefined ? o.childLines : (await adapter.quote({ productId, optionId: o.optionId, date: d.data, pax: { adults: 0, children: 1 } })).lines;
        const child = lines?.length ? quoteDisplayPrice(ctx, { ...p, optionId: o.optionId }, o.currency, lines, null, { commission: reveal.commission }) : null;
        childPrice = child ? Number(shown(child).toString()) : null;
        childCommission = child?.commission ? Number(child.commission.amount.toString()) : null;
      } catch {
        childPrice = null;
      }
      return {
        optionId: o.optionId,
        title: /^00:00\s*[–-]\s*23:5\d$/.test(o.title) ? "Dia inteiro, na hora que quiser" : o.title,
        description: o.description,
        adultPrice: o.price ? Number(shown(o.price).toString()) : 0,
        childPrice,
        available: o.available && !!o.price,
        // só para quem pode ver (o componente roda no navegador: sem permissão, nem vai na página)
        ...(o.price?.commission ? { adultCommission: Number(o.price.commission.amount.toString()), childCommission, commissionPct: Number(o.price.commission.pct.toString()) } : {}),
      };
    }),
  );

  return (
    <main className="mx-auto max-w-[1440px] px-4 py-8 sm:px-8">
      <JsonLd graph={[breadcrumbLd(store, [{ name: "Ingressos", path: "/ingressos" }, { name: p.title, path: `/ingressos/${ref}` }]), productLd(store, p, `/ingressos/${ref}`, productSummary(p))]} />
      <TrackEvent name="view_item" params={{ name: p.title, category: "Ingressos e Experiências", value: p.price ? Number(p.price.pix) : undefined }} />
      <div className="grid gap-10 lg:grid-cols-[1fr_440px] xl:gap-16">
      <ProductHero p={p} back={{ href: `${sb}/ingressos?${toQuery({ destino: d.destino, data: d.data, adultos: d.adultos, criancas: d.criancas })}`, label: "Voltar para ingressos" }} cta={{ href: "#reservar", mobileOnly: true, label: "Escolher data e comprar", note: p.price ? `a partir de ${brl(shown(p.price))}${pixOn() ? " no Pix" : ""} por adulto` : undefined }} />
      <BookingPanel title="Escolha seus ingressos" id="reservar">
          <TicketBooking
            action={addToCartAction.bind(null, slug)}
            productRef={productRef(supplier, productId)}
            destination={p.destination || d.destino}
            options={options}
            pix={pixOn()}
            childLabel={childRule?.label ?? "Criança"}
            defaultDate={d.data}
            minDate={minDate}
            defaultAdults={d.adultos}
            defaultChildren={d.criancas}
          />
      </BookingPanel>
      </div>
      <div className="mt-16">
        <RelatedProducts
          quick={quick}
          ctx={ctx}
          reveal={reveal}
          category="TICKETS"
          params={supplierParams({ ...d, destino: d.destino || p.destination }, "tickets")}
          current={{ supplierCode: supplier, productId, groupKey: p.groupKey, pix: p.price ? Number(p.price.pix.toString()) : null }}
          hrefBase={`${sb}/ingressos`}
          query={toQuery({ destino: d.destino || p.destination, data: d.data, adultos: d.adultos, criancas: d.criancas })}
          title={`Mais experiências em ${p.destination || "destino"}`}
          note="adulto"
        />
      </div>
      <div className="mt-16">
        <CompleteTrip base={sb} from="ticket" destination={p.destination || d.destino} d={d} minDate={minDate} ctx={ctx} reveal={reveal} quick={quick} />
      </div>
    </main>
  );
}
