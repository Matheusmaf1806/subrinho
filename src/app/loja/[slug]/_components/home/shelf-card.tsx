/** Cartão das fileiras da página inicial: foto, nome, um dado que ajuda a escolher, preço e "Adicionar". */
import Link from "next/link";
import { brl } from "@/lib/format";
import type { PricedSummary } from "@/server/catalog";
import { productRef } from "@/server/suppliers/refs";
import { pixOn, shown } from "../../_lib/pay";
import { Cover } from "../cover";
import { QuickAdd, type QuickCtx } from "../quick-add";
import { CommissionTag } from "../reveal";

/** `nights`: o preço grande vira o da noite, com o total da estadia embaixo. */
export function ShelfCard({ p, href, quick, nights }: { p: PricedSummary; href: string; quick: QuickCtx; nights?: number }) {
  const total = shown(p.price);
  const plan = `${p.price.plan.count}x de ${brl(p.price.plan.installment)}`;
  const h = p.house;
  return (
    <article className="group relative flex h-full flex-col">
      <Cover title={p.title} category={p.category} imageUrl={p.imageUrl} sizes="(max-width: 1023px) 264px, 270px" rounded="rounded-[0.35rem]" className="h-[200px] shrink-0" />
      <h3 className="serif mt-3.5 line-clamp-2 min-h-[2.2em] text-[1.3rem] font-semibold leading-[1.1] tracking-[-0.025em] text-ink decoration-1 underline-offset-4 [overflow-wrap:anywhere] group-hover:underline">
        <Link href={href} className="after:absolute after:inset-0 after:content-[''] focus-visible:outline-none focus-visible:after:rounded-card focus-visible:after:ring-2 focus-visible:after:ring-inset focus-visible:after:ring-ink">
          {p.title}
        </Link>
      </h3>
      <p className="mt-1.5 line-clamp-1 text-[15px] text-muted">{h ? `${h.bedrooms} quartos, até ${h.maxGuests} pessoas` : p.category === "TICKETS" ? p.destination || p.location : (p.area ?? p.location)}</p>
      {p.category !== "TICKETS" && (
        <p className="mt-1 flex min-h-[26px] flex-wrap items-center gap-x-2 gap-y-1 text-[14px] font-semibold">
          {!!p.stars && (
            <span role="img" className="text-amber-700" aria-label={`${p.stars} estrelas`}>
              {"★".repeat(Math.floor(p.stars))}
              {p.stars % 1 ? "½" : ""}
            </span>
          )}
          {p.perks?.breakfast && <span className="rounded-full bg-surface px-2 py-0.5 text-ink/80">Café da manhã</span>}
          {h?.privatePool && <span className="rounded-full bg-surface px-2 py-0.5 text-ink/80">Piscina privativa</span>}
        </p>
      )}
      <div className="mt-auto pt-3">
        {!nights && <p className="text-[14px] text-muted">a partir de</p>}
        <p className="text-[1.4rem] font-semibold leading-tight tracking-[-0.03em] text-ink tabular">
          {brl(nights ? total.div(nights) : total)} <span className="text-[14px] font-medium tracking-normal text-muted">{nights ? "por noite" : "por adulto"}</span>
        </p>
        <p className="text-[14px] text-muted tabular">
          {nights ? `${brl(total)} por ${nights} noites` : `${pixOn() ? "no Pix ou " : ""}${plan} sem juros`}
        </p>
        <CommissionTag c={p.price.commission} className="mt-2" />
        <div className="relative z-10 mt-3">
          <QuickAdd ctx={quick} productRef={productRef(p.supplierCode, p.productId)} category={p.category as "TICKETS" | "LODGING" | "HOUSES"} title={p.title} destination={p.destination} href={href} className="w-full !bg-accent !text-accent-fg hover:brightness-110" />
        </div>
      </div>
    </article>
  );
}
