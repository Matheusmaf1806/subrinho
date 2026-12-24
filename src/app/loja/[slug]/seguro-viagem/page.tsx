import type { Metadata } from "next";
import { ShieldCheck } from "lucide-react";
import { photo } from "@/lib/images";
import { getSettings } from "@/server/settings";
import { breadcrumbLd, pageMeta } from "../_lib/seo";
import { insuranceFaq } from "../_lib/faqs";
import { pixOn } from "../_lib/pay";
import { Faq } from "../_components/faq";
import { JsonLd } from "../_components/json-ld";
import { db } from "@/server/db";
import { productRef } from "@/server/suppliers/refs";
import { searchCatalog } from "@/server/catalog";
import { INSURANCE_REGIONS } from "@/server/suppliers/mock/single-page";
import { date } from "@/lib/format";
import { daysBetween } from "@/lib/tz";
import { categoryAvailable } from "../_lib/categories";
import { ComingSoon } from "../_components/coming-soon";
import { getStore, getStorePricing, storeBase } from "../_lib/store";
import { storeInsight } from "../_lib/insight";
import { InsuranceSearch } from "../_components/search-forms";
import { parseSearch, supplierParams } from "../_components/search-params";
import { ListingHeader, NoResults } from "../_components/listing";
import { AddToCartForm } from "../_components/add-to-cart";
import { PriceTag } from "../_components/price-tag";
import { addToCartAction } from "../actions";

export async function generateMetadata({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<Record<string, string>> }): Promise<Metadata> {
  const store = await getStore((await params).slug);
  const asked = Object.keys(await searchParams).length > 0;
  return pageMeta(store, {
    path: "/seguro-viagem",
    title: "Seguro viagem: compare planos e contrate online",
    description: "Compare planos de seguro viagem por região e datas: valor da cobertura médica, bagagem e preço total em reais. Vários países da Europa podem pedir na entrada.",
    image: photo("planeTakeoff", 1200, 630),
    index: !asked && (await categoryAvailable("INSURANCE")),
  });
}

/** Página única: lista e detalha os planos na mesma página. */
export default async function InsurancePage({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<Record<string, string>> }) {
  const { slug } = await params;
  const store = await getStore(slug);
  const sb = await storeBase(store);
  // categoria sem fornecedor com API real: nada de catálogo de exemplo
  if (!(await categoryAvailable("INSURANCE"))) return <ComingSoon title="Seguro Viagem" base={(sb || "/")} />;
  const [ctx, settings] = await Promise.all([getStorePricing(store.id), getSettings(db)]);
  const reveal = await storeInsight(store.id);
  const { d, minDate } = parseSearch(await searchParams);
  const travelers = d.adultos + d.seniores || 1;
  const params2 = supplierParams({ ...d, adultos: d.adultos + d.seniores === 0 ? 1 : d.adultos }, "insurance");
  const results = await searchCatalog(db, ctx, "INSURANCE", params2, { reveal });
  const days = daysBetween(d.ida, d.volta) + 1;
  const add = addToCartAction.bind(null, slug);
  return (
    <main>
      <JsonLd graph={[breadcrumbLd(store, [{ name: "Seguro viagem", path: "/seguro-viagem" }])]} />
      <ListingHeader image="planeTakeoff" title="Viaje protegido." subtitle="Compare a cobertura e o preço total, e contrate em minutos. Vários países da Europa podem pedir o seguro na entrada.">
        <InsuranceSearch action={`${sb}/seguro-viagem`} d={d} regions={INSURANCE_REGIONS} minDate={minDate} />
      </ListingHeader>
      <div className="mx-auto max-w-[1100px] px-4 pb-8 pt-12 sm:px-8">
        <p className="mb-8 text-[15px] text-muted">
          {d.destino || "Europa"} · {date(d.ida)} a {date(d.volta)} · {days} dias · {travelers} viajante(s)
        </p>
        {results.length === 0 ? (
          <NoResults what="plano" />
        ) : (
          <div className="space-y-3">
            {results.map((p) => (
              <div key={productRef(p.supplierCode, p.productId)} className="grid gap-6 rounded-card bg-surface p-6 sm:grid-cols-[1.3fr_1fr_auto] sm:items-center sm:p-8">
                <div>
                  <ShieldCheck className="h-5 w-5 text-accent-ink" aria-hidden />
                  <h2 className="mt-3 text-[2rem] font-semibold leading-none tracking-[-0.04em]">{p.title}</h2>
                  <div className="mt-4 flex flex-wrap gap-1.5">
                    {p.tags.map((t) => (
                      <span key={t} className="rounded-full bg-white px-3 py-1.5 text-[13px] font-semibold">
                        {t}
                      </span>
                    ))}
                    <span className="rounded-full bg-white px-3 py-1.5 text-[13px] font-semibold">Assistência 24h em português</span>
                  </div>
                </div>
                <p className="text-[15px] leading-relaxed text-muted">{p.subtitle}</p>
                <div className="flex flex-col gap-3 sm:items-end">
                  <PriceTag pix={p.price.pix} installment={p.price.installment} plan={p.price.plan} size="sm" note={`${travelers} viajante(s) · ${days} dias`} align="right" commission={p.price.commission} />
                  <AddToCartForm
                    action={add}
                    label="Contratar"
                    buttonClassName="w-full sm:w-auto"
                    hidden={{ ref: productRef(p.supplierCode, p.productId), optionId: d.destino || "Europa", startDate: d.ida, endDate: d.volta, adults: params2.pax?.adults ?? 1, children: 0, seniors: d.seniores }}
                  />
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
      <Faq title="Antes de contratar." mark="contratar." items={insuranceFaq({ base: sb, max: settings.maxInstallments, pix: pixOn() })} />
    </main>
  );
}
