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

/** Máximo de adultos e de crianças no seletor do ingresso. */
const MAX_PAX = 20;
const scale = <L extends { quantity: number }>(lines: L[], q: number) => lines.map((l) => ({ ...l, quantity: l.quantity * q })).filter((l) => l.quantity > 0);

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
      let childLines: typeof o.lines | null = null;
      try {
        // o fornecedor já informa o custo infantil da opção; senão, cota 1 criança
        const lines = o.childLines !== undefined ? o.childLines : (await adapter.quote({ productId, optionId: o.optionId, date: d.data, pax: { adults: 0, children: 1 } })).lines;
        const child = lines?.length ? quoteDisplayPrice(ctx, { ...p, optionId: o.optionId }, o.currency, lines, null, { commission: reveal.commission }) : null;
        childPrice = child ? Number(shown(child).toString()) : null;
        childCommission = child?.commission ? Number(child.commission.amount.toString()) : null;
        childLines = child && lines?.length ? lines : null;
      } catch {
        childPrice = null;
      }
      // Total exato de cada combinação de pessoas: o carrinho arredonda o total, não o preço de cada
      // pessoa, então somar os preços unitários já arredondados pode dar 1 centavo de diferença.
      const totals: Record<string, number> = {};
      const commissions: Record<string, number> = {};
      if (o.price && o.lines.length) {
        for (let a = 0; a <= MAX_PAX; a++) {
          for (let c = 0; c <= (childLines ? MAX_PAX : 0); c++) {
            if (!a && !c) continue;
            const lines = [...scale(o.lines, a), ...(childLines ? scale(childLines, c) : [])];
            try {
              const t = quoteDisplayPrice(ctx, { ...p, optionId: o.optionId }, o.currency, lines, o.minSellPrice ?? null, { commission: reveal.commission });
              totals[`${a}-${c}`] = Number(shown(t).toString());
              if (t.commission) commissions[`${a}-${c}`] = Number(t.commission.amount.toString());
            } catch {
              /* sem o total exato, o componente soma os preços unitários */
            }
          }
        }
      }
      return {
        totals,
        ...(Object.keys(commissions).length ? { commissions } : {}),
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
            maxPax={MAX_PAX}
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
