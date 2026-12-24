import Link from "next/link";
import type { ReactNode } from "react";
import { SearchX } from "lucide-react";
import { cn, EmptyState } from "@/components/ui";
import { fit, photo, type PhotoKey } from "@/lib/images";

/** Título com a última palavra em marca-texto na cor da marca. */
function ListingTitle({ title }: { title: string }) {
  const words = title.trim().split(/\s+/);
  const last = words.pop() ?? "";
  return (
    <>
      {words.length > 0 && <>{words.join(" ")} </>}
      <span className="marker whitespace-nowrap">{last}</span>
    </>
  );
}

/** Enquadramento de fotos em que o assunto ficaria atrás do título (parâmetros de recorte do Unsplash). */
const FRAME: Partial<Record<PhotoKey, { wide: string; tall: string }>> = {
  infinityPool: { wide: "&crop=focalpoint&fp-x=.3&fp-y=.55&fp-z=1.55", tall: "&crop=focalpoint&fp-x=.45&fp-y=.8&fp-z=1.3" },
};

/** Onde a pessoa está, com o caminho de volta. */
export function Crumbs({ items, here }: { items: { href: string; label: string }[]; here: string }) {
  return (
    <nav aria-label="Você está em" className="mb-2 flex min-w-0 items-center gap-2 text-[14px] text-muted">
      {items.map((c) => (
        <span key={c.href} className="flex shrink-0 items-center gap-2">
          <Link href={c.href} className="inline-flex min-h-9 items-center underline-offset-4 hover:text-ink hover:underline">
            {c.label}
          </Link>
          <span aria-hidden>/</span>
        </span>
      ))}
      <span aria-current="page" className="truncate text-ink">
        {here}
      </span>
    </nav>
  );
}

/** Topo das listagens: foto de ponta a ponta com o título sobre ela e a busca encaixada na base. `compact` (com resultados) é só título e busca. */
export function ListingHeader({ title, subtitle, children, image, compact, crumb }: { title: string; subtitle?: string; children?: ReactNode; image?: PhotoKey; compact?: boolean; /** Só no topo curto: a categoria de onde a pessoa veio. */ crumb?: { href: string; label: string } }) {
  if (compact)
    return (
      <section className="relative isolate z-[35] overflow-x-clip">
        <div className="mx-auto max-w-[1440px] px-4 pb-4 pt-4 sm:px-8 sm:pt-6">
          {crumb && <Crumbs items={[crumb]} here={title} />}
          <h1 data-enter className="text-[clamp(2.4rem,5.4vw,4.75rem)] font-semibold leading-[0.95] tracking-[-0.045em] text-ink">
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
    <section data-cover="" className="relative z-[35]">
      <div className={cn("relative isolate flex flex-col justify-end overflow-hidden bg-ink text-white", children ? "min-h-[560px] pb-24 sm:min-h-[600px] sm:pb-28 lg:h-[min(82vh,800px)]" : "min-h-[520px] pb-9 sm:min-h-[560px] sm:pb-14 lg:h-[min(74vh,720px)]")}>
        {image && (
          <picture className="hero-photo absolute inset-0 -z-20">
            <source media="(max-width: 639px)" srcSet={fit(photo(image, 800, 940) + (FRAME[image]?.tall ?? ""), "100vw", 960).srcSet} sizes="100vw" />
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img {...fit(photo(image, 1600, 720) + (FRAME[image]?.wide ?? ""), "100vw")} alt="" loading="eager" fetchPriority="high" className="h-full w-full object-cover" />
          </picture>
        )}
        {/* sombra do lado do texto e na base: o resto da foto fica limpo */}
        <div aria-hidden className="absolute inset-0 -z-10 bg-[linear-gradient(to_bottom,rgba(0,0,0,.5),transparent_26%),linear-gradient(to_top,rgba(0,0,0,.78),rgba(0,0,0,.4)_45%,transparent_80%)] sm:bg-[linear-gradient(to_bottom,rgba(0,0,0,.45),transparent_24%),linear-gradient(to_right,rgba(0,0,0,.62),rgba(0,0,0,.34)_42%,transparent_72%),linear-gradient(to_top,rgba(0,0,0,.55),transparent_60%)]" />
        <div data-enter className="mx-auto w-full max-w-[1440px] px-4 pt-44 sm:px-8 lg:pt-28">
          <h1 className="display max-w-[13ch] text-balance text-[clamp(3.4rem,9vw,8.5rem)] !leading-[0.9]">{title}</h1>
          {subtitle && <p className="mt-5 max-w-[34rem] text-balance text-[16px] leading-relaxed text-white/90 sm:mt-8 sm:text-[19px]">{subtitle}</p>}
        </div>
      </div>
      {/* busca encaixada na base da foto (fora dela, para as sugestões e o calendário abrirem inteiros) */}
      {children && (
        <div className="relative z-10 mx-auto -mt-14 max-w-[1440px] px-3 pb-4 sm:-mt-[46px] sm:px-8" data-enter style={{ "--d": "140ms" } as React.CSSProperties}>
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
