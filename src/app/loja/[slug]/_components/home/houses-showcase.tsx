/** Casas em Orlando na home: uma foto que dá o clima e três casas de verdade, com preço real por noite. Se a busca falhar, a seção some. */
import Link from "next/link";
import { brl } from "@/lib/format";
import { fit, photo } from "@/lib/images";
import { addDays } from "@/lib/tz";
import { db } from "@/server/db";
import { searchCatalog, type PricedSummary } from "@/server/catalog";
import { productRef } from "@/server/suppliers/refs";
import type { getStorePricing } from "../../_lib/store";
import { shown } from "../../_lib/pay";
import { parseSearch, supplierParams, toQuery } from "../search-params";

const NIGHTS = 7;

function House({ p, href }: { p: PricedSummary; href: string }) {
  const h = p.house;
  return (
    <article className="group relative flex items-center gap-5 border-t border-white/20 py-5 sm:gap-7 sm:py-6">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img {...fit(p.imageUrl!, "180px", 480)} alt="" loading="lazy" className="aspect-square w-24 shrink-0 rounded-[0.35rem] object-cover sm:w-36" />
      <div className="min-w-0 flex-1">
        <h3 className="serif line-clamp-2 text-[clamp(1.35rem,2vw,1.9rem)] font-semibold leading-[1.05] tracking-[-0.03em] decoration-1 underline-offset-4 group-hover:underline">
          <Link href={href} className="after:absolute after:inset-0 after:content-['']">
            {p.title}
          </Link>
        </h3>
        {h && (
          <p className="mt-1.5 text-[14px] text-white/80">
            {h.bedrooms} quartos, até {h.maxGuests} pessoas{h.privatePool ? ", piscina privativa" : ""}
          </p>
        )}
        <p className="mt-2 text-[1.15rem] font-semibold tracking-[-0.02em] tabular">
          {brl(shown(p.price).div(NIGHTS))} <span className="text-[14px] font-medium tracking-normal text-white/80">por noite, a casa inteira</span>
        </p>
      </div>
      <span aria-hidden className="text-[1.5rem] transition group-hover:translate-x-1.5 max-sm:hidden">→</span>
    </article>
  );
}

export async function HousesShowcase({ ctx, d, base }: { ctx: Awaited<ReturnType<typeof getStorePricing>>; d: ReturnType<typeof parseSearch>["d"]; base: string }) {
  const checkout = addDays(d.checkin, NIGHTS);
  const list = await searchCatalog(db, ctx, "HOUSES", supplierParams({ ...d, checkout, destino: "Orlando" }, "houses"), { onError: () => {} }).catch(() => [] as PricedSummary[]);
  // com foto e sem repetir a mesma imagem; piscina e mais quartos primeiro, sempre entre as mais em conta
  const seen = new Set<string>();
  const cheap = list.filter((p) => p.imageUrl && !seen.has(p.imageUrl) && seen.add(p.imageUrl)).sort((a, b) => a.price.pix.comparedTo(b.price.pix)).slice(0, 12);
  const pick = [...cheap].sort((a, b) => Number(b.house?.privatePool ?? 0) - Number(a.house?.privatePool ?? 0) || (b.house?.bedrooms ?? 0) - (a.house?.bedrooms ?? 0)).slice(0, 3);
  if (pick.length < 3) return null;
  const q = toQuery({ checkin: d.checkin, checkout, adultos: d.adultos, criancas: d.criancas });
  const href = (p: PricedSummary) => `${base}/${productRef(p.supplierCode, p.productId)}?${q}`;
  return (
    <section className="grid bg-ink text-white lg:grid-cols-2">
      <div className="relative min-h-[380px] overflow-hidden sm:min-h-[520px]">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img {...fit(photo("villaPool", 1100, 1300), "(max-width: 1023px) 100vw, 50vw", 1280)} alt="" loading="lazy" className="drift-img absolute inset-0 h-full w-full object-cover" />
        <p className="absolute bottom-3 left-4 text-[12px] text-white [text-shadow:0_1px_6px_rgb(0_0_0/.8)] sm:left-6">Foto ilustrativa</p>
      </div>
      <div className="px-4 py-14 sm:px-10 sm:py-20 xl:px-16">
        <h2 className="max-w-[14ch] text-balance text-[clamp(2.6rem,5vw,4.75rem)] font-semibold leading-[0.94] tracking-[-0.045em]">Em Orlando, a família inteira na mesma casa.</h2>
        <p className="mt-5 max-w-md text-[17px] leading-relaxed text-white/85">Café da manhã sem pressa, parque o dia todo e piscina quando a noite cai.</p>
        <div className="mt-10">
          {pick.map((p) => (
            <House key={p.productId} p={p} href={href(p)} />
          ))}
        </div>
        <Link href={base} className="mt-8 inline-flex h-13 items-center gap-2 rounded-full bg-white px-7 text-[16px] font-semibold text-ink transition hover:bg-white/90">
          Ver todas as casas
        </Link>
      </div>
    </section>
  );
}
