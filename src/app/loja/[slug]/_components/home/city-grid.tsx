/** Cidades em uma grade curta: cada foto abre o guia, que junta ingressos, hotéis e dicas do lugar. */
import Link from "next/link";
import { fit, photo } from "@/lib/images";
import { HOTEL_PLACES } from "@/lib/hotel-places";

const CITIES = ["orlando", "paris", "roma", "lisboa", "nova-york", "florenca"];

export function CityGrid({ base, className = "" }: { base: string; className?: string }) {
  return (
    <section aria-labelledby="cidades" className={`mx-auto max-w-[1440px] px-4 sm:px-8 ${className}`}>
      <div className="flex items-end justify-between gap-4">
        <h2 id="cidades" className="text-[clamp(1.85rem,3vw,2.6rem)] font-semibold leading-[1.02] tracking-[-0.035em] text-ink">
          Para onde vamos?
        </h2>
        <Link href={`${base}/destinos`} className="inline-flex min-h-11 shrink-0 items-center text-[16px] font-semibold text-ink underline decoration-accent decoration-2 underline-offset-[6px]">
          Ver todos
        </Link>
      </div>
      <ul className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 lg:grid-cols-6">
        {CITIES.flatMap((id) => HOTEL_PLACES.filter((p) => p.id === id)).map((p) => (
          <li key={p.id}>
            <Link href={`${base}/destinos/${p.id}`} className="group relative isolate flex aspect-[4/3] items-end overflow-hidden rounded-[0.35rem] bg-ink p-4 text-white lg:aspect-[4/5]">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img {...fit(photo(p.image, 640, 760), "(max-width: 639px) 48vw, (max-width: 1023px) 32vw, 230px", 640)} alt="" loading="lazy" className="absolute inset-0 -z-20 h-full w-full object-cover transition duration-700 group-hover:scale-[1.05]" />
              <span aria-hidden className="absolute inset-0 -z-10 bg-[linear-gradient(to_top,rgba(0,0,0,.78),rgba(0,0,0,.2)_55%,transparent)]" />
              <span className="serif text-[1.55rem] font-semibold leading-none tracking-[-0.03em]">
                {p.name}
                <span className="mt-1.5 block font-sans text-[14px] font-medium tracking-normal text-white/90">{p.country}</span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
