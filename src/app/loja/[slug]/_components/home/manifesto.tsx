/** Um respiro da marca entre as fileiras de produtos: foto de borda a borda e uma frase. */
import { fit, photo } from "@/lib/images";

export function Manifesto({ className = "" }: { className?: string }) {
  return (
    <section className={`relative isolate flex min-h-[400px] items-end overflow-hidden bg-ink text-white sm:min-h-[460px] sm:items-center lg:min-h-[520px] ${className}`}>
      <picture>
        <source media="(max-width: 639px)" srcSet={fit(photo("vernazza", 800, 860), "100vw", 960).srcSet} sizes="100vw" />
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img {...fit(photo("vernazza", 1600, 640), "100vw")} alt="" loading="lazy" className="absolute inset-0 -z-20 h-full w-full object-cover" />
      </picture>
      <div aria-hidden className="absolute inset-0 -z-10 bg-[linear-gradient(to_right,rgba(0,0,0,.72),rgba(0,0,0,.35)_55%,transparent)] max-sm:bg-[linear-gradient(to_top,rgba(0,0,0,.85),rgba(0,0,0,.35)_65%,transparent)]" />
      <div className="mx-auto w-full max-w-[1440px] px-4 py-10 sm:px-8">
        <p data-reveal className="display max-w-[15ch] text-balance text-[clamp(2.6rem,5.6vw,5.5rem)] !leading-[0.98]">
          Daqui a dez anos, é dessa viagem que vocês vão lembrar.
        </p>
      </div>
    </section>
  );
}
