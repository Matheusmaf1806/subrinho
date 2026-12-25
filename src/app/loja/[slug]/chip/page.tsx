import Link from "next/link";
import { Globe2 } from "lucide-react";
import { db } from "@/server/db";
import { brl } from "@/lib/format";
import { productRef } from "@/server/suppliers/refs";
import { searchCatalog, type PricedSummary } from "@/server/catalog";
import type { PricingContext } from "@/server/pricing/cart-pricing";
import { paymentProvider } from "@/server/payments/provider";
import { adaptersFor } from "@/server/suppliers/registry";
import { failureCode } from "@/server/suppliers/failure-code";
import { pageMeta, breadcrumbLd } from "../_lib/seo";
import { JsonLd } from "../_components/json-ld";
import { chipFaq } from "../_lib/faqs";
import { getSettings } from "@/server/settings";
import { categoryAvailable } from "../_lib/categories";
import { ComingSoon } from "../_components/coming-soon";
import { getStore, getStorePricing, storeBase } from "../_lib/store";
import { storeInsight } from "../_lib/insight";
import { ChipSearch } from "../_components/search-forms";
import { parseSearch, supplierParams, toQuery } from "../_components/search-params";
import { addToCartAction } from "../actions";
import { ChipHero } from "./_components/chip-hero";
import { DestinationTiles } from "./_components/destination-tiles";
import { GoodToKnow } from "./_components/good-to-know";
import { InstallSteps } from "./_components/install-steps";
import { PlanPicker } from "./_components/plan-picker";
import { MORE, placeFor, POPULAR } from "./_lib/places";
import type { ChipPlan } from "./_lib/plans";

export async function generateMetadata({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<Record<string, string>> }) {
  const store = await getStore((await params).slug);
  const asked = (await searchParams).destino?.trim().slice(0, 60);
  const known = asked ? (/^europa$/i.test(asked) ? "Europa" : placeFor(asked)?.name) : null;
  return known
    ? pageMeta(store, { path: `/chip?destino=${encodeURIComponent(known)}`, title: `Chip de internet: ${known} (eSIM)`, description: `Planos de eSIM para ${known}: compare por dias e GB, receba o QR Code depois do pagamento e pouse conectado.` })
    : pageMeta(store, { path: "/chip", title: "Chip internacional: eSIM com internet no exterior", description: "eSIM com internet no exterior: escolha o destino, receba o QR Code logo depois do pagamento e pouse conectado, sem trocar o chip do Brasil.", index: !asked });
}

/**
 * Menor preço de cada destino da vitrine, um por vez (sem rajada no fornecedor) e com teto de tempo: o que
 * não chegar em 12 s fica sem preço. Quem já está no cache responde na hora.
 */
function fromPrices(ctx: PricingContext, names: string[], pix: boolean): Record<string, Promise<string | null>> {
  const until = Date.now() + 12_000;
  const out: Record<string, Promise<string | null>> = {};
  let queue: Promise<unknown> = Promise.resolve();
  for (const name of names) {
    out[name] = queue.then(async () => {
      const left = until - Date.now();
      if (left <= 0) return null;
      const list = await Promise.race([
        searchCatalog(db, ctx, "CHIP", { destination: name }).catch(() => [] as PricedSummary[]),
        new Promise<PricedSummary[]>((r) => setTimeout(() => r([]), left)),
      ]);
      // a lista vem do menor para o maior preço
      return list[0] ? brl(pix ? list[0].price.pix : list[0].price.installment) : null;
    });
    queue = out[name];
  }
  return out;
}

/** Planos para o navegador: só o que a tela usa, com as listas de países sem repetição. */
function slim(list: PricedSummary[], pix: boolean): { plans: ChipPlan[]; countries: string[][] } {
  const countries: string[][] = [];
  const seen = new Map<string, number>();
  const plans = list.flatMap((p): ChipPlan[] => {
    const c = p.chip;
    if (!c) return [];
    const key = c.countries.join("|");
    if (!seen.has(key)) seen.set(key, countries.push(c.countries) - 1);
    return [
      {
        ref: productRef(p.supplierCode, p.productId),
        optionId: p.productId,
        dataMb: c.dataMb,
        days: c.days,
        daily: c.daily,
        network: c.network,
        tethering: c.tethering,
        topup: c.topup,
        operators: c.operators.slice(0, 3),
        throttle: c.throttle,
        coverage: c.coverage,
        countries: seen.get(key)!,
        price: Number(pix ? p.price.pix : p.price.installment),
        installments: p.price.plan.count,
        installment: Number(p.price.plan.installment),
        commission: p.price.commission ? { amount: Number(p.price.commission.amount), pct: Number(p.price.commission.pct) } : null,
      },
    ];
  });
  return { plans, countries };
}

/** Página única: escolhe o destino, monta o plano de eSIM e adiciona ao carrinho. */
export default async function ChipPage({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<Record<string, string>> }) {
  const { slug } = await params;
  const store = await getStore(slug);
  const sb = await storeBase(store);
  // categoria sem fornecedor com API real: nada de catálogo de exemplo
  if (!(await categoryAvailable("CHIP"))) return <ComingSoon title="Chip" base={sb || "/"} />;
  const ctx = await getStorePricing(store.id);
  const reveal = await storeInsight(store.id);
  const pixAvailable = paymentProvider().pixAvailable;
  const raw = await searchParams;
  const { d } = parseSearch(raw);
  // falha na consulta ≠ destino sem cobertura: a mensagem para o cliente é outra
  let failed = false;
  const codes = new Set<string>();
  const fail = (e: unknown) => {
    failed = true;
    codes.add(failureCode(e));
  };
  const results = d.destino
    ? await searchCatalog(db, ctx, "CHIP", supplierParams(d, "chip"), { reveal, onError: (_, e) => fail(e) }).catch((e) => {
        console.error("[chip] busca:", e);
        fail(e);
        return [] as PricedSummary[];
      })
    : [];
  const destinations = [...new Set(adaptersFor("CHIP").flatMap((a) => a.destinations().map((x) => x.name)))];
  const base = `${sb}/chip`;
  const hrefOf = (name: string) => `${base}?${toQuery({ destino: name, dias: d.dias || undefined, qtd: d.qtd > 1 ? d.qtd : undefined })}`;
  const search = <ChipSearch action={base} d={d} destinations={destinations} />;

  const place = placeFor(d.destino, results[0]?.destination);
  // quem buscou "Roma" ou "itália" lê "Itália", mesmo quando o plano é regional (a cobertura aparece no cartão)
  const europe = /^europa$/i.test(d.destino.trim());
  const where = europe ? "Europa" : (placeFor(d.destino)?.name ?? d.destino);
  const { plans, countries } = slim(results, pixAvailable);

  return (
    <main className="pb-6">
      <JsonLd graph={[breadcrumbLd(store, [{ name: "Chip internacional", path: "/chip" }])]} />
      {!d.destino ? (
        <ChipHero base={base} title="Pousou, conectou." subtitle="Internet no celular desde o primeiro minuto da viagem, sem trocar o seu chip. Compre agora, instale em casa e chegue com o mapa aberto.">
          {search}
        </ChipHero>
      ) : (
        <ChipHero
          key={where}
          base={base}
          focus={{ label: where, place: plans.length ? place : null, online: plans.length > 0 }}
          title={plans.length ? `Internet pronta: ${where}` : where}
          subtitle={plans.length ? `${plans.length} planos, a partir de ${brl(Math.min(...plans.map((p) => p.price)))}. Já deixamos o melhor ${d.dias ? "para a sua viagem" : "custo-benefício"} escolhido.` : failed ? "A consulta dos planos falhou desta vez." : "Ainda sem planos para este destino. Tente outro país ou a região."}
        >
          {search}
        </ChipHero>
      )}

      <div className="mx-auto max-w-[1440px] px-4 sm:px-8">
        {!d.destino ? (
          <section className="mt-20">
            <h2 className="mb-8 text-[clamp(2rem,4vw,3.25rem)] font-semibold leading-[1.02] tracking-[-0.045em] text-ink">Para onde você vai?</h2>
            <DestinationTiles hrefOf={hrefOf} prices={fromPrices(ctx, ["Europa", ...POPULAR], pixAvailable)} />
          </section>
        ) : plans.length > 0 ? (
          <section className="mt-16" aria-label={`Planos de eSIM para ${where}`}>
            <PlanPicker key={`${where}:${d.dias}`} plans={plans} countries={countries} trip={d.dias} qty={d.qtd} startDaily={raw.tipo === "diario"} destination={where} image={place?.image ?? "planeWing"} pixAvailable={pixAvailable} add={addToCartAction.bind(null, slug)} />
          </section>
        ) : failed ? (
          <section className="mt-14 rounded-card bg-surface p-8 text-center sm:p-12" role="status">
            <Globe2 className="mx-auto h-10 w-10 text-muted" aria-hidden />
            <h2 className="mt-4 text-xl font-semibold text-ink">Não conseguimos consultar os planos agora</h2>
            <p className="mx-auto mt-1 max-w-md text-[16px] text-muted">Tente de novo em alguns minutos. Se precisar, fale com a agência pelo WhatsApp.</p>
            <Link href={hrefOf(d.destino)} className="mt-6 inline-flex h-11 items-center rounded-full bg-ink px-5 text-[15px] font-semibold text-white transition hover:bg-ink-2">
              Tentar de novo
            </Link>
            {codes.size > 0 && <p className="mt-4 text-[14px] text-muted">Código para o suporte: {[...codes].join(" ")}</p>}
          </section>
        ) : (
          <section className="mt-14 rounded-card bg-surface p-8 text-center sm:p-12">
            <Globe2 className="mx-auto h-10 w-10 text-muted" aria-hidden />
            <h2 className="mt-4 text-xl font-semibold text-ink">Ainda não temos internet para “{d.destino}”</h2>
            <p className="mx-auto mt-1 max-w-md text-[16px] text-muted">Tente o país da viagem (ex.: Itália) ou a região (ex.: Europa).</p>
            <div className="mt-6 flex flex-wrap justify-center gap-2">
              {["Europa", ...POPULAR, ...MORE.slice(0, 3)].map((n) => (
                <Link key={n} href={hrefOf(n)} className="inline-flex h-11 items-center rounded-full bg-white px-5 text-[15px] font-semibold text-ink transition hover:bg-surface-2">
                  {n}
                </Link>
              ))}
            </div>
          </section>
        )}

        <section className="mt-24" aria-label="Como instalar">
          <InstallSteps />
        </section>
        <GoodToKnow faq={chipFaq({ base: sb, max: (await getSettings(db)).maxInstallments, pix: pixAvailable })} />
      </div>
    </main>
  );
}
