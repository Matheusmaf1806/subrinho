import Link from "next/link";
import { Star } from "lucide-react";
import type { PricedSummary } from "@/server/catalog";
import { cn } from "@/components/ui";
import { brl } from "@/lib/format";
import { productRef } from "@/server/suppliers/refs";
import { Cover } from "./cover";
import { CommissionTag } from "./reveal";
import { QuickAdd, type QuickCtx } from "./quick-add";
import { pixOn, shown } from "../_lib/pay";

function bathroomsLabel(n: number) {
  const whole = Math.floor(n);
  const txt = n - whole >= 0.5 ? `${whole}½` : String(whole);
  return `${txt} banheiro${n > 1 ? "s" : ""}`;
}

/**
 * Card da vitrine. Com `quick`, mostra "Adicionar" (pergunta datas/pessoas e adiciona sem sair da
 * página). O resto do card leva ao produto. `compact`: no celular, foto ao lado
 * do texto (três por tela em vez de uma). `eager`: está na primeira tela, a foto carrega antes.
 */
export function ProductCard({ p, href, note, nights, quick, compact = false, eager = false }: { p: PricedSummary; href: string; note?: string; nights?: number; quick?: QuickCtx; compact?: boolean; eager?: boolean }) {
  const quickable = !!quick && (p.category === "TICKETS" || p.category === "LODGING" || p.category === "HOUSES");
  const perNight = nights && nights > 1 ? Number(shown(p.price).div(nights).toFixed(0)) : null;
  const stars = p.stars ? `${"★".repeat(Math.floor(p.stars))}${p.stars % 1 ? "½" : ""}` : null;
  return (
    <div className={cn("group relative flex h-full flex-col ", compact && "max-sm:flex-row max-sm:gap-4 max-sm:border-b max-sm:border-line max-sm:pb-6")}>
      <Cover
        title={p.title}
        category={p.category}
        imageUrl={p.imageUrl}
        eager={eager}
        sizes={compact ? "(max-width: 639px) 128px, (max-width: 1023px) 50vw, (max-width: 1279px) 33vw, 340px" : undefined}
        rounded="rounded-[0.35rem]"
        className={cn(compact ? "aspect-[1/1]" : "aspect-[4/5]", compact && "max-sm:aspect-auto max-sm:min-h-36 max-sm:w-32 max-sm:shrink-0 max-sm:self-stretch")}
        overlay={
          p.rating ? (
            <span className="absolute right-3 top-3 inline-flex items-center gap-1 rounded-full bg-ink/80 px-2.5 py-1.5 text-xs font-semibold text-white backdrop-blur">
              <Star className="h-3 w-3 fill-current" /> {p.rating.toFixed(1)}
            </span>
          ) : null
        }
      />
      <div className={cn("flex min-w-0 flex-1 flex-col pt-4", compact && "max-sm:px-0 max-sm:pt-0")}>
        <h3 className={cn("serif text-[1.45rem] font-semibold leading-[1.08] tracking-[-0.03em] text-ink decoration-1 underline-offset-4 group-hover:underline", compact && "max-sm:line-clamp-3 max-sm:text-[1.2rem]")}>
          {/* o link cobre o card inteiro; os botões ficam por cima */}
          <Link href={href} className="after:absolute after:inset-0 after:content-[''] focus-visible:outline-none focus-visible:after:rounded-card focus-visible:after:ring-2 focus-visible:after:ring-ink focus-visible:after:ring-offset-4">
            {p.title}
          </Link>
        </h3>
        {(stars || p.perks) && (
          <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px] font-semibold">
            {stars && (
              <span role="img" className="text-amber-700" aria-label={`${p.stars} estrelas`}>
                {stars}
              </span>
            )}
            {p.perks?.breakfast && <span className="rounded-full bg-surface px-2 py-0.5 text-ink/80">Café da manhã</span>}
            {p.perks?.refundable && <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-emerald-800">Reembolsável</span>}
          </p>
        )}
        {p.house && (
          <p className="mt-1 text-[13px] font-medium text-ink/80">
            {p.house.bedrooms} quarto{p.house.bedrooms === 1 ? "" : "s"} · {bathroomsLabel(p.house.bathrooms)} · até {p.house.maxGuests} hóspedes
          </p>
        )}
        {p.house && p.tags.length > 0 && (
          <p className={cn("mt-1.5 flex flex-wrap gap-1 text-[12px] font-semibold", compact && "max-sm:hidden")}>
            {p.tags.slice(0, 3).map((t) => (
              <span key={t} className="rounded-full bg-surface px-2 py-0.5 text-ink/80">
                {t}
              </span>
            ))}
          </p>
        )}
        <p className="mt-1.5 text-[14px] text-muted">
          <span className="line-clamp-1">{p.area ?? p.location}</span>
        </p>
        {/* mt-auto: preço e botão sempre no rodapé, alinhados entre cards com títulos de tamanhos diferentes */}
        <div className={cn("mt-auto flex items-end justify-between gap-3 pt-4", compact && "max-sm:flex-col max-sm:items-stretch max-sm:pt-3")}>
          <div className="leading-tight">
            <p className="text-xs text-muted">{p.house ? "total da estadia" : "a partir de"}</p>
            <p className="text-[1.35rem] font-semibold tracking-[-0.03em] tabular">
              {brl(shown(p.price))} {pixOn() && <span className="text-[13px] font-semibold tracking-normal text-accent-ink">Pix</span>}
            </p>
            <p className="text-xs text-muted tabular">
              {pixOn() ? "ou " : ""}
              {p.price.plan.count}x {pixOn() ? "" : "de "}
              {brl(p.price.plan.installment)}
              {note ? ` · ${note}` : ""}
            </p>
            {perNight !== null && <p className="text-xs text-muted tabular">≈ {brl(perNight)} por noite</p>}
            <CommissionTag c={p.price.commission} className="mt-2" />
          </div>
          {quickable ? (
            <div className="relative z-10 shrink-0">
              <QuickAdd ctx={quick!} productRef={productRef(p.supplierCode, p.productId)} category={p.category as "TICKETS" | "LODGING" | "HOUSES"} title={p.title} destination={p.destination} href={href}  className="h-11 !bg-accent px-5 !text-accent-fg text-[14px] hover:brightness-110 max-sm:w-full" />
            </div>
          ) : (
            <span className="mb-0.5 grid h-10 w-10 shrink-0 place-items-center rounded-full bg-surface text-ink transition duration-300 group-hover:-rotate-45 group-hover:bg-accent group-hover:text-accent-fg" aria-hidden>
              →
            </span>
          )}
        </div>
      </div>
    </div>
  );
}
