"use client";

/** Os três jeitos de mostrar um hotel: cartão (grade), linha larga (lista) e linha curta (ao lado do mapa). */
import Link from "next/link";
import { BedDouble, Coins, MapPin, Navigation, Star } from "lucide-react";
import { cn } from "@/components/ui";
import type { HotelVM } from "@/lib/hotel-filters";
import { fit } from "@/lib/images";
import { kmBetween, kmLabel, type Landmark } from "@/lib/hotel-places";
import { QuickAdd, type QuickCtx } from "../../_components/quick-add";

export const money = (n: number, cents = true) => n.toLocaleString("pt-BR", { style: "currency", currency: "BRL", ...(cents ? {} : { maximumFractionDigits: 0 }) });

export type CardProps = { h: HotelVM; nights: number; pix: boolean; quick: QuickCtx; near: Landmark | null; /** primeira tela: a foto carrega antes */ eager?: boolean };

function Stars({ n }: { n: number | null }) {
  if (!n) return null;
  return (
    <span className="tracking-[0.04em] text-amber-700" role="img" aria-label={`${n} estrelas`}>
      {"★".repeat(Math.floor(n))}
      {n % 1 ? "½" : ""}
    </span>
  );
}

function Perks({ h }: { h: HotelVM }) {
  if (!h.breakfast && !h.refundable) return null;
  return (
    <span className="flex flex-wrap gap-1.5 text-[12px] font-semibold">
      {h.breakfast && <span className="rounded-full bg-surface px-2.5 py-1 text-ink/80">Café da manhã</span>}
      {h.refundable && <span className="rounded-full bg-emerald-50 px-2.5 py-1 text-emerald-800">Reembolsável</span>}
    </span>
  );
}

function Distance({ h, near }: { h: HotelVM; near: Landmark | null }) {
  if (!near || !h.geo) return null;
  return (
    <span className="inline-flex items-center gap-1 text-[13px] font-semibold text-accent-ink" title="Distância em linha reta">
      <Navigation className="h-3.5 w-3.5" aria-hidden /> {kmLabel(kmBetween(near, h.geo))} de {near.name}
    </span>
  );
}

function Commission({ h }: { h: HotelVM }) {
  if (!h.commission) return null;
  return (
    <span data-commission title="Só o ADMIN da agência vê a comissão" className="inline-flex w-fit items-center gap-1.5 rounded-full bg-emerald-600 px-3 py-1.5 text-[12px] font-semibold text-white tabular">
      <Coins className="h-3.5 w-3.5" aria-hidden /> Comissão {money(h.commission.amount)} · {h.commission.pct.toLocaleString("pt-BR", { maximumFractionDigits: 2 })}%
    </span>
  );
}

function Photo({ h, className, children, eager, sizes }: { h: HotelVM; className?: string; children?: React.ReactNode; eager?: boolean; sizes: string }) {
  return (
    <div className={cn("relative overflow-hidden bg-surface-2", className)}>
      {h.image ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img {...fit(h.image, sizes, 960)} alt="" loading={eager ? "eager" : "lazy"} fetchPriority={eager ? "high" : undefined} decoding="async" className="absolute inset-0 h-full w-full object-cover transition duration-700 group-hover:scale-[1.05]" />
      ) : (
        <span className="absolute inset-0 grid place-items-center text-muted">
          <BedDouble className="h-9 w-9 opacity-40" aria-hidden />
        </span>
      )}
      {h.rating ? (
        <span className="absolute right-3 top-3 inline-flex items-center gap-1 rounded-full bg-ink/80 px-2.5 py-1.5 text-xs font-semibold text-white backdrop-blur">
          <Star className="h-3 w-3 fill-current" aria-hidden /> {h.rating.toFixed(1)}
        </span>
      ) : null}
      {children}
    </div>
  );
}

const nightsText = (n: number) => `${n} noite${n > 1 ? "s" : ""}`;
const cover = "after:absolute after:inset-0 after:content-[''] focus-visible:outline-none focus-visible:after:rounded-3xl focus-visible:after:ring-2 focus-visible:after:ring-ink focus-visible:after:ring-offset-4";

export function GridCard({ h, nights, pix, quick, near, eager }: CardProps) {
  return (
    <article className="group relative flex h-full flex-col transition duration-300 ease-out hover:-translate-y-1.5 max-sm:flex-row max-sm:gap-4 max-sm:border-b max-sm:border-line max-sm:pb-6">
      <Photo h={h} eager={eager} sizes="(max-width: 639px) 128px, (max-width: 1023px) 50vw, 340px" className="aspect-[4/3] rounded-3xl max-sm:aspect-auto max-sm:min-h-40 max-sm:w-32 max-sm:shrink-0 max-sm:rounded-2xl shadow-[0_20px_40px_-32px_rgba(0,0,0,0.55)] transition-shadow duration-300 group-hover:shadow-[0_34px_60px_-30px_rgba(0,0,0,0.55)]" />
      <div className="flex min-w-0 flex-1 flex-col px-1 pt-4 max-sm:p-0">
        <p className="text-[12px] font-semibold">
          <Stars n={h.stars} />
        </p>
        <h3 className="mt-0.5 text-[17px] font-semibold leading-snug tracking-[-0.02em] text-ink">
          <Link href={h.href} className={cover}>
            {h.title}
          </Link>
        </h3>
        <p className="mt-1 flex items-center gap-1 text-[13px] text-muted">
          <MapPin className="h-3.5 w-3.5 shrink-0" aria-hidden /> <span className="truncate">{h.area ?? h.destination}</span>
        </p>
        <div className="mt-1.5 empty:hidden">
          <Distance h={h} near={near} />
        </div>
        <div className="mt-2.5 empty:hidden">
          <Perks h={h} />
        </div>
        <p className="mt-3 text-xl font-semibold tracking-[-0.03em] tabular">
          {money(h.night, false)} <span className="text-[13px] font-medium tracking-normal text-muted">por noite</span>
        </p>
        <p className="text-xs text-muted tabular">
          {money(h.total)} {pix ? "no Pix" : "no total"} · {nightsText(nights)}
        </p>
        <p className="text-xs text-muted tabular">
          {pix ? "ou " : ""}
          {h.plan.count}x de {money(h.plan.value)} sem juros
        </p>
        <div className="mt-2 empty:hidden">
          <Commission h={h} />
        </div>
        <div className="relative z-10 mt-auto grid grid-cols-2 gap-2 pt-4 max-sm:grid-cols-1 max-sm:pt-3">
          <QuickAdd ctx={quick} productRef={h.ref} category="LODGING" title={h.title} destination={h.destination} href={h.href} />
          <Link href={h.href} aria-label={`Ver quartos: ${h.title}`} className="inline-flex h-10 items-center justify-center rounded-full bg-surface px-4 text-[13px] font-semibold text-ink transition hover:bg-surface-2 max-sm:hidden">
            Ver quartos
          </Link>
        </div>
      </div>
    </article>
  );
}

export function ListRow({ h, nights, pix, quick, near, eager }: CardProps) {
  return (
    <article className="group relative grid gap-4 rounded-[1.75rem] bg-white p-3 ring-1 ring-inset ring-black/[0.07] transition duration-300 hover:shadow-[0_30px_60px_-40px_rgba(10,10,20,0.5)] hover:ring-black/[0.14] sm:grid-cols-[240px_minmax(0,1fr)] xl:grid-cols-[280px_minmax(0,1fr)_230px]">
      <Photo h={h} eager={eager} sizes="(max-width: 639px) 92vw, 280px" className="aspect-[16/10] rounded-[1.25rem] sm:aspect-auto sm:min-h-[196px]" />
      <div className="flex min-w-0 flex-col px-1 py-1 sm:py-2.5">
        <p className="text-[13px] font-semibold">
          <Stars n={h.stars} />
        </p>
        <h3 className="mt-1 text-[21px] font-semibold leading-[1.15] tracking-[-0.03em] text-ink">
          <Link href={h.href} className={cover}>
            {h.title}
          </Link>
        </h3>
        <p className="mt-1.5 flex items-center gap-1 text-[14px] text-muted">
          <MapPin className="h-4 w-4 shrink-0" aria-hidden /> <span className="truncate">{h.area ? `${h.area}, ${h.destination}` : h.destination}</span>
        </p>
        <div className="mt-1.5 empty:hidden">
          <Distance h={h} near={near} />
        </div>
        <div className="mt-auto pt-3 empty:hidden">
          <Perks h={h} />
        </div>
      </div>
      <div className="flex flex-col justify-between gap-3 border-line px-1 pb-1 max-xl:border-t max-xl:pt-3 sm:max-xl:col-span-2 sm:max-xl:flex-row sm:max-xl:items-end xl:border-l xl:py-2.5 xl:pl-5 xl:text-right">
        <div>
          <p className="text-[1.75rem] font-semibold leading-none tracking-[-0.04em] text-ink tabular">{money(h.night, false)}</p>
          <p className="mt-1 text-[13px] text-muted">por noite</p>
          <p className="mt-2 text-[13px] text-ink tabular">
            {money(h.total)} {pix ? "no Pix" : "no total"} · {nightsText(nights)}
          </p>
          <p className="text-[12px] text-muted tabular">
            {pix ? "ou " : ""}
            {h.plan.count}x de {money(h.plan.value)} sem juros
          </p>
          <div className="mt-2 empty:hidden xl:flex xl:justify-end">
            <Commission h={h} />
          </div>
        </div>
        <div className="relative z-10 flex gap-2 xl:justify-end">
          <QuickAdd ctx={quick} productRef={h.ref} category="LODGING" title={h.title} destination={h.destination} href={h.href} className="max-xl:flex-1" />
          <Link href={h.href} aria-label={`Ver quartos: ${h.title}`} className="inline-flex h-10 items-center justify-center whitespace-nowrap rounded-full bg-surface px-4 text-[13px] font-semibold text-ink transition hover:bg-surface-2 max-xl:flex-1">
            Ver quartos
          </Link>
        </div>
      </div>
    </article>
  );
}

/** Linha curta, usada na coluna ao lado do mapa e no cartão sobre o mapa. */
export function MapRow({ h, nights, pix, near, on }: Omit<CardProps, "quick"> & { on?: boolean }) {
  return (
    <article className={cn("group relative grid grid-cols-[112px_minmax(0,1fr)] gap-3.5 rounded-[1.4rem] p-2 transition sm:grid-cols-[132px_minmax(0,1fr)]", on ? "bg-white shadow-[0_18px_40px_-26px_rgba(10,10,20,0.6)] ring-2 ring-inset ring-ink" : "bg-white ring-1 ring-inset ring-black/[0.07] hover:ring-black/20")}>
      <Photo h={h} sizes="132px" className="min-h-[118px] rounded-[1rem]" />
      <div className="flex min-w-0 flex-col py-1 pr-2">
        <p className="text-[11px] font-semibold">
          <Stars n={h.stars} />
        </p>
        <h3 className="line-clamp-2 text-[15px] font-semibold leading-snug tracking-[-0.02em] text-ink">
          <Link href={h.href} className={cover}>
            {h.title}
          </Link>
        </h3>
        <div className="mt-0.5 truncate">{near && h.geo ? <Distance h={h} near={near} /> : <span className="text-[12px] text-muted">{h.area ?? h.destination}</span>}</div>
        <div className="mt-auto flex items-end justify-between gap-2 pt-1.5">
          <p className="leading-tight tabular">
            <span className="text-[17px] font-semibold tracking-[-0.03em] text-ink">{money(h.night, false)}</span> <span className="text-[12px] text-muted">por noite</span>
            <span className="block text-[12px] text-muted">
              {money(h.total, false)} {pix ? "no Pix" : "total"} · {nightsText(nights)}
            </span>
          </p>
          <span aria-hidden className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-surface text-ink transition group-hover:bg-accent group-hover:text-accent-fg">
            →
          </span>
        </div>
      </div>
    </article>
  );
}
