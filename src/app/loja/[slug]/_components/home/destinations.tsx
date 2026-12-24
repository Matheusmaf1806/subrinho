/**
 * Destinos em polaroides. No computador os seis cabem na linha (nada corta a sombra); em telas menores a
 * fila rola de ponta a ponta, com folga em cima e embaixo para a sombra terminar sozinha.
 */
import Link from "next/link";
import type { CSSProperties } from "react";
import { cn } from "@/components/ui";
import { photo, type PhotoKey } from "@/lib/images";

export type HomeDestination = { name: string; image: PhotoKey; country: string };

const TILT = ["-rotate-2", "rotate-[1.5deg]", "-rotate-1", "rotate-2", "-rotate-[1.5deg]", "rotate-1"];

export function DestinationPolaroids({ items, hrefOf }: { items: HomeDestination[]; hrefOf: (name: string) => string }) {
  return (
    <ul className="no-scrollbar mx-auto flex max-w-[1440px] snap-x scroll-px-4 gap-5 overflow-x-auto px-4 pb-16 pt-5 sm:scroll-px-8 sm:px-8 xl:grid xl:grid-cols-6 xl:gap-6 xl:overflow-visible">
      {items.map((x, i) => (
        <li key={x.name} data-reveal style={{ "--i": i } as CSSProperties} className="w-[220px] shrink-0 snap-start xl:w-auto">
          <Link
            href={hrefOf(x.name)}
            className={cn(
              "polaroid group block rounded-[4px] bg-white p-2.5 pb-4 transition duration-500 ease-out hover:-translate-y-2 hover:rotate-0",
              TILT[i % TILT.length],
            )}
          >
            <span className="relative block aspect-[4/5] overflow-hidden bg-surface">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={photo(x.image, 600, 750)} alt="" className="h-full w-full object-cover transition duration-700 group-hover:scale-105" loading="lazy" />
            </span>
            <span className="mt-3.5 flex items-end justify-between gap-2 px-1.5">
              <span className="min-w-0">
                <span className="block text-[1.35rem] font-semibold leading-none tracking-[-0.04em] text-ink">{x.name}</span>
                <span className="mt-1.5 block truncate text-[13px] text-muted">{x.country}</span>
              </span>
              <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-surface text-ink transition group-hover:bg-accent group-hover:text-accent-fg" aria-hidden>
                →
              </span>
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
