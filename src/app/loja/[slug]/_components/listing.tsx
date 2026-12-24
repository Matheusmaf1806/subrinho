import type { ReactNode } from "react";
import { SearchX } from "lucide-react";
import { cn, EmptyState } from "@/components/ui";
import { fit, photo, type PhotoKey } from "@/lib/images";

/** Fundo de papel quadriculado na cor da agência, como no topo da página inicial. */
function Paper() {
  return (
    <>
      <div aria-hidden className="pointer-events-none absolute inset-0 -z-10 bg-gradient-to-b from-brand-50 via-brand-50/60 to-white" />
      <div aria-hidden className="grid-paper pointer-events-none absolute inset-0 -z-10 [--fade-at:20%_10%]" />
    </>
  );
}

/** Título com a última palavra em marca-texto na cor da marca. */
function ListingTitle({ title }: { title: string }) {
  const words = title.trim().split(/\s+/);
  const last = words.pop() ?? "";
  return (
    <>
      {words.length > 0 && <>{words.join(" ")} </>}
      <span className="marker whitespace-nowrap text-accent-ink">{last}</span>
    </>
  );
}

/** Enquadramento de fotos em que o assunto ficaria atrás do título (parâmetros de recorte do Unsplash). */
const FRAME: Partial<Record<PhotoKey, { wide: string; tall: string }>> = {
  infinityPool: { wide: "&crop=focalpoint&fp-x=.3&fp-y=.55&fp-z=1.55", tall: "&crop=focalpoint&fp-x=.45&fp-y=.8&fp-z=1.3" },
};

/** Topo das listagens: foto de ponta a ponta com o título sobre ela e a busca encaixada na base. `compact` (com resultados) é só título e busca. */
export function ListingHeader({ title, subtitle, children, image, eyebrow, compact }: { title: string; subtitle?: string; children?: ReactNode; image?: PhotoKey; eyebrow?: string; compact?: boolean }) {
  const chip = eyebrow && (
    <p className="mb-4 inline-flex items-center gap-2 rounded-md bg-white px-2.5 py-1.5 text-[12px] font-semibold uppercase tracking-[0.14em] text-accent-ink ring-1 ring-inset ring-brand-100">
      <span className="h-2 w-2 bg-accent" aria-hidden /> {eyebrow}
    </p>
  );
  if (compact)
    return (
      <section className="relative isolate z-[35] overflow-x-clip">
        <Paper />
        <div className="mx-auto max-w-[1440px] px-4 pb-4 pt-6 sm:px-8 sm:pt-9">
          {chip}
          <h1 data-enter className="text-[clamp(1.9rem,4vw,3.1rem)] font-semibold leading-[1.02] tracking-[-0.045em] text-ink">
            <ListingTitle title={title} />
          </h1>
          {children && (
            <div className="mt-6" data-enter style={{ "--d": "120ms" } as React.CSSProperties}>
              {children}
            </div>
          )}
        </div>
      </section>
    );
  return (
    <section className="relative z-[35] px-3 pt-3 sm:px-4">
      <div className={cn("relative isolate mx-auto flex max-w-[1440px] flex-col justify-end overflow-hidden rounded-[2rem] bg-ink text-white sm:rounded-[2.5rem]", children ? "min-h-[430px] pb-24 sm:min-h-[520px] sm:pb-28 lg:h-[min(68vh,640px)]" : "min-h-[380px] pb-9 sm:min-h-[460px] sm:pb-12 lg:h-[min(60vh,560px)]")}>
        {image && (
          <picture className="hero-photo absolute inset-0 -z-20">
            <source media="(max-width: 639px)" srcSet={fit(photo(image, 800, 940) + (FRAME[image]?.tall ?? ""), "calc(100vw - 24px)", 960).srcSet} sizes="calc(100vw - 24px)" />
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img {...fit(photo(image, 1600, 720) + (FRAME[image]?.wide ?? ""), "(max-width: 1439px) 100vw, 1440px")} alt="" loading="eager" fetchPriority="high" className="h-full w-full object-cover" />
          </picture>
        )}
        {/* sombra do lado do texto e na base: o resto da foto fica limpo */}
        <div aria-hidden className="absolute inset-0 -z-10 bg-[linear-gradient(to_top,rgba(0,0,0,.78),rgba(0,0,0,.45)_45%,transparent_85%)] sm:bg-[linear-gradient(to_right,rgba(0,0,0,.62),rgba(0,0,0,.34)_42%,transparent_72%),linear-gradient(to_top,rgba(0,0,0,.55),transparent_60%)]" />
        <div data-enter className="px-6 pt-24 sm:px-12 lg:px-16">
          <h1 className="display max-w-[13ch] text-balance text-[clamp(2.7rem,6.6vw,6rem)]">{title}</h1>
          {subtitle && <p className="mt-4 max-w-[34rem] text-balance text-[16px] leading-relaxed text-white/90 sm:mt-5 sm:text-[19px]">{subtitle}</p>}
        </div>
      </div>
      {/* busca encaixada na base da foto (fora dela, para as sugestões e o calendário abrirem inteiros) */}
      {children && (
        <div className="relative z-10 mx-auto -mt-14 max-w-[1320px] px-3 pb-4 sm:-mt-[46px] sm:px-4 lg:px-10" data-enter style={{ "--d": "140ms" } as React.CSSProperties}>
          {children}
        </div>
      )}
    </section>
  );
}

export function NoResults({ what }: { what: string }) {
  return <EmptyState icon={<SearchX className="h-10 w-10" />} title={`Nenhum ${what} encontrado`} description="Tente outro destino ou outras datas." />;
}

export function ResultsMeta({ children }: { children: ReactNode }) {
  return <p className="mb-6 text-[15px] text-muted">{children}</p>;
}
