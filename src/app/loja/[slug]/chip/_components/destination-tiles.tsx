/** "Escolha o destino": países em foto com o menor preço real (chega depois, sem segurar a página). */
import Link from "next/link";
import { Suspense, type CSSProperties } from "react";
import { ArrowUpRight } from "lucide-react";
import { cn } from "@/components/ui";
import { fit, photo } from "@/lib/images";
import { MORE, placeFor, POPULAR } from "../_lib/places";

async function From({ price }: { price: Promise<string | null> }) {
  const p = await price;
  return p ? <span className="price-in block">a partir de {p}</span> : null;
}

export function DestinationTiles({ hrefOf, prices }: { hrefOf: (name: string) => string; prices: Record<string, Promise<string | null>> }) {
  const tiles = [{ name: "Europa", title: "Vários países, um chip só", big: true }, ...POPULAR.map((name) => ({ name, title: name, big: false }))];
  return (
    <>
      <ul className="grid auto-rows-[190px] grid-cols-2 gap-3 sm:auto-rows-[240px] sm:gap-4 lg:grid-cols-4">
        {tiles.map((t, i) => (
          <li key={t.name} data-reveal style={{ "--i": i % 4 } as CSSProperties} className={cn(t.big && "col-span-2")}>
            <Link href={hrefOf(t.name)} className="group relative isolate flex h-full flex-col justify-end overflow-hidden rounded-[1.75rem] bg-ink p-4 text-white sm:p-6">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img {...fit(photo(t.big ? "vernazza" : (placeFor(t.name)?.image ?? "planeWing"), t.big ? 1200 : 700), t.big ? "(max-width: 1023px) 100vw, 700px" : "(max-width: 1023px) 50vw, 345px", 1280)} alt="" loading="lazy" className="absolute inset-0 -z-10 h-full w-full object-cover transition duration-[1.4s] ease-out group-hover:scale-[1.07]" />
              <span aria-hidden className="absolute inset-0 -z-10 bg-[linear-gradient(to_top,rgba(0,0,0,.8),rgba(0,0,0,.35)_40%,rgba(0,0,0,.05)_75%)]" />
              <ArrowUpRight aria-hidden className="absolute right-4 top-4 h-6 w-6 opacity-80 transition duration-300 group-hover:-translate-y-1 group-hover:translate-x-1 sm:right-6 sm:top-6" />
              {t.big && <span className="mb-1 text-[15px] font-semibold text-white/85">Europa</span>}
              <span className={cn("font-semibold leading-[1.02] tracking-[-0.04em]", t.big ? "text-[clamp(1.7rem,3vw,2.6rem)]" : "text-[1.25rem] sm:text-[1.6rem]")}>{t.title}</span>
              <span className="mt-1.5 min-h-5 text-[13px] text-white/85 sm:text-[14px]">
                {t.name in prices && (
                  <Suspense fallback={<span className="block h-4 w-28 animate-pulse rounded bg-white/20" />}>
                    <From price={prices[t.name]} />
                  </Suspense>
                )}
              </span>
            </Link>
          </li>
        ))}
      </ul>
      <ul className="mt-5 flex flex-wrap gap-2" aria-label="Outros destinos">
        {MORE.map((n) => (
          <li key={n}>
            <Link href={hrefOf(n)} className="inline-flex h-11 items-center rounded-full bg-surface px-5 text-[15px] font-semibold text-ink transition hover:bg-ink hover:text-white">
              {n}
            </Link>
          </li>
        ))}
      </ul>
    </>
  );
}
