/** Casas em Orlando na home: uma casa grande e duas ao lado, com preço real por noite. Se a busca falhar, a seção some. */
import Link from "next/link";
import { Bath, BedDouble, Users, Waves } from "lucide-react";
import { cn } from "@/components/ui";
import { brl } from "@/lib/format";
import { fit } from "@/lib/images";
import { addDays } from "@/lib/tz";
import { db } from "@/server/db";
import { searchCatalog, type PricedSummary } from "@/server/catalog";
import { productRef } from "@/server/suppliers/refs";
import type { getStorePricing } from "../../_lib/store";
import { shown } from "../../_lib/pay";
import { SectionTitle } from "../journal";
import { parseSearch, supplierParams, toQuery } from "../search-params";

const NIGHTS = 7;

function House({ p, href, big }: { p: PricedSummary; href: string; big?: boolean }) {
  const h = p.house;
  return (
    <article className={cn("group relative isolate h-full min-h-[264px] overflow-hidden rounded-[2rem] bg-ink text-white", big && "min-h-[440px]")}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img {...fit(p.imageUrl!, big ? "(max-width: 1023px) 100vw, 820px" : "(max-width: 1023px) 100vw, 580px", 1280)} alt="" loading="lazy" className="absolute inset-0 -z-20 h-full w-full object-cover transition duration-[1.4s] ease-out group-hover:scale-[1.05]" />
      <div aria-hidden className="absolute inset-0 -z-10 bg-[linear-gradient(to_top,rgba(0,0,0,.88),rgba(0,0,0,.55)_52%,rgba(0,0,0,.08)_88%)]" />
      <div className="absolute inset-x-6 bottom-6 sm:inset-x-8 sm:bottom-7">
        <h3 className={cn("line-clamp-2 font-semibold leading-[1.05] tracking-[-0.04em]", big ? "max-w-xl text-[clamp(1.7rem,3vw,2.75rem)]" : "text-[1.4rem]")}>
          <Link href={href} className="after:absolute after:inset-0 after:content-['']">
            {p.title}
          </Link>
        </h3>
        {h && (
          <p className="mt-3 flex flex-wrap gap-x-4 gap-y-1.5 text-[14px] text-white/85">
            <span className="inline-flex items-center gap-1.5"><BedDouble className="h-4 w-4" aria-hidden /> {h.bedrooms} quartos</span>
            {big && <span className="inline-flex items-center gap-1.5"><Bath className="h-4 w-4" aria-hidden /> {h.bathrooms} banheiros</span>}
            <span className="inline-flex items-center gap-1.5"><Users className="h-4 w-4" aria-hidden /> até {h.maxGuests} pessoas</span>
            {h.privatePool && <span className="inline-flex items-center gap-1.5"><Waves className="h-4 w-4" aria-hidden /> piscina privativa</span>}
          </p>
        )}
        <p className={cn("mt-4 font-semibold tracking-[-0.03em] tabular", big ? "text-[1.6rem]" : "text-[1.2rem]")}>
          {brl(shown(p.price).div(NIGHTS))} <span className="text-[14px] font-medium tracking-normal text-white/75">por noite, a casa inteira</span>
        </p>
      </div>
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
    <section className="mx-auto mt-28 max-w-[1440px] px-4 sm:px-8">
      <SectionTitle title="Em Orlando, a família inteira na mesma casa." mark="na mesma casa." href={base} cta="Ver casas" />
      <div className="grid gap-4 lg:grid-cols-12 lg:grid-rows-2">
        <div data-reveal className="lg:col-span-7 lg:row-span-2">
          <House p={pick[0]} href={href(pick[0])} big />
        </div>
        {pick.slice(1).map((p, i) => (
          <div key={p.productId} data-reveal style={{ "--i": i + 1 } as React.CSSProperties} className="lg:col-span-5">
            <House p={p} href={href(p)} />
          </div>
        ))}
      </div>
    </section>
  );
}
