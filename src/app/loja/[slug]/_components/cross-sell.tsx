"use client";

/**
 * "Complete sua viagem" no carrinho flutuante: 3 sugestões do mesmo destino e período do item mais
 * recente (hotel → experiências, experiência → hotéis), cada uma com o "Adicionar" já preenchido com
 * as datas e pessoas do carrinho. Os dados vêm de crossSellAction (ver _lib/cross-sell.ts).
 */
import { atWidth } from "@/lib/images";
import Link from "next/link";
import { ArrowRight, ChevronDown, MapPin } from "lucide-react";
import type { ActionState } from "@/components/ui-client";
import { addToCartAction, quickOptionsAction } from "../actions";
import type { CrossSell } from "../_lib/cross-sell";
import { QuickAdd, type QuickCtx } from "./quick-add";

const fmt = (v: string | number) => Number(v).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

export function CrossSellBlock({ slug, data, pixAvailable, onNavigate }: { slug: string; data: CrossSell; pixAvailable: boolean; onNavigate: () => void }) {
  const ctx: QuickCtx = {
    add: (prev: ActionState, fd: FormData) => addToCartAction(slug, prev, fd),
    options: (ref, input) => quickOptionsAction(slug, ref, input),
    defaults: data.defaults,
    minDate: data.minDate,
    pix: pixAvailable,
  };
  return (
    // fechado: quem só quer pagar não acha que precisa comprar mais alguma coisa
    <details className="group mt-3 rounded-card bg-surface">
      <summary className="flex min-h-14 cursor-pointer list-none items-center gap-3 rounded-card p-4 [&::-webkit-details-marker]:hidden">
        <span className="min-w-0 flex-1">
          <span className="block text-[16px] font-semibold leading-snug text-ink">{data.heading}</span>
          <span className="mt-0.5 block text-[14px] text-muted">Opcional. Toque para ver sugestões</span>
        </span>
        <ChevronDown className="h-5 w-5 shrink-0 text-ink transition group-open:rotate-180" aria-hidden />
      </summary>
      <div className="px-4 pb-4">
      <p className="text-[14px] text-muted">{data.lead}</p>
      <ul className="mt-3 space-y-2">
        {data.items.map((s) => (
          <li key={s.ref} className="flex gap-3 rounded-2xl bg-white p-2.5 shadow-[0_8px_24px_-18px_rgba(10,10,11,0.4)]">
            <Link href={s.href} onClick={onNavigate} className="h-[72px] w-[72px] shrink-0 overflow-hidden rounded-xl bg-surface-2" tabIndex={-1} aria-hidden>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              {s.imageUrl && <img src={atWidth(s.imageUrl, 320)} alt="" className="h-full w-full object-cover" loading="lazy" />}
            </Link>
            <div className="flex min-w-0 flex-1 flex-col">
              <Link href={s.href} onClick={onNavigate} className="line-clamp-2 text-[15px] font-semibold leading-snug text-ink hover:underline">
                {s.title}
              </Link>
              {(s.stars || s.place) && (
                <p className="mt-0.5 flex min-w-0 items-center gap-1.5 text-[14px] text-muted">
                  {s.stars ? <span role="img" aria-label={`${s.stars} estrelas`} className="shrink-0 text-amber-700">{"★".repeat(Math.floor(s.stars))}</span> : <MapPin className="h-3 w-3 shrink-0" aria-hidden />}
                  {s.place && <span className="truncate">{s.place}</span>}
                </p>
              )}
              <div className="mt-auto flex items-end justify-between gap-2 pt-1.5">
                <p className="min-w-0 leading-tight">
                  <span className="text-[14px] text-muted">a partir de </span>
                  <span className="text-[15px] font-semibold text-ink tabular">{fmt(pixAvailable ? s.pix : s.installment)}</span>
                  <span className="block text-[14px] text-muted">{s.per === "adult" ? "por adulto" : "total da estadia"}</span>
                  {s.commission && <span data-commission className="block text-[14px] font-semibold text-emerald-700 tabular">comissão {fmt(s.commission)}</span>}
                </p>
                <QuickAdd ctx={ctx} productRef={s.ref} category={s.category} title={s.title} destination={data.destination} href={s.href} size="sm" className="shrink-0" />
              </div>
            </div>
          </li>
        ))}
      </ul>
      <Link href={data.more.href} onClick={onNavigate} className="mt-3 inline-flex items-center gap-1 text-[14px] font-semibold text-ink underline decoration-ink/25 underline-offset-4 hover:decoration-ink">
        {data.more.label} <ArrowRight className="h-3.5 w-3.5" aria-hidden />
      </Link>
      {data.extras.length > 0 && (
        <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-line pt-3">
          <span className="text-[14px] text-muted">Não esqueça:</span>
          {data.extras.map((x) => (
            <Link key={x.href} href={x.href} onClick={onNavigate} className="rounded-full bg-white px-3 py-1.5 text-[14px] font-semibold text-ink transition hover:bg-surface-2">
              {x.label}
            </Link>
          ))}
        </div>
      )}
      </div>
    </details>
  );
}

export function CrossSellSkeleton() {
  return (
    <div className="mt-3 rounded-card bg-surface p-4" aria-busy="true" aria-label="Carregando sugestões">
      <span className="block h-4 w-40 animate-pulse rounded bg-surface-2" />
      <span className="mt-2 block h-3 w-52 animate-pulse rounded bg-surface-2" />
    </div>
  );
}
