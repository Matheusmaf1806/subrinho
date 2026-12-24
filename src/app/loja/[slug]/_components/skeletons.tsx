/** Telas de carregamento da loja: aparecem no instante do clique, com o desenho da página que vem. */
import type { ReactNode } from "react";

const bone = "skeleton rounded-full bg-surface-2";

function Paper() {
  return (
    <>
      <div aria-hidden className="pointer-events-none absolute inset-0 -z-10 bg-gradient-to-b from-brand-50 via-brand-50/60 to-white" />
      <div aria-hidden className="grid-paper pointer-events-none absolute inset-0 -z-10 [--fade-at:20%_10%]" />
    </>
  );
}

export function CardsSkeleton({ n = 8 }: { n?: number }) {
  return (
    <div className="grid gap-x-5 gap-y-12 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
      {Array.from({ length: n }, (_, i) => (
        <div key={i} className="space-y-3" style={{ "--i": i } as React.CSSProperties}>
          <div className="skeleton aspect-[4/3] rounded-3xl bg-surface-2" />
          <div className={`${bone} h-4 w-3/4`} />
          <div className={`${bone} h-3 w-1/2`} />
          <div className={`${bone} h-5 w-1/3`} />
        </div>
      ))}
    </div>
  );
}

export function ListingSkeleton({ eyebrow, title, text }: { eyebrow: string; title: string; text?: ReactNode }) {
  return (
    <main aria-busy="true" aria-live="polite">
      <section className="relative isolate overflow-x-clip">
        <Paper />
        <div className="mx-auto max-w-[1440px] px-4 pb-4 pt-6 sm:px-8 sm:pt-9">
          <p className="mb-4 inline-flex items-center gap-2 rounded-md bg-white px-2.5 py-1.5 text-[12px] font-semibold uppercase tracking-[0.14em] text-accent-ink ring-1 ring-inset ring-brand-100">
            <span className="h-2 w-2 animate-pulse bg-accent" aria-hidden /> {eyebrow}
          </p>
          <p className="text-[clamp(1.9rem,4vw,3.1rem)] font-semibold leading-[1.02] tracking-[-0.045em] text-ink">{title}</p>
          {text && <p className="mt-3 text-[15px] text-muted">{text}</p>}
          <div className="skeleton mt-6 h-[74px] rounded-[1.75rem] bg-white ring-1 ring-inset ring-black/[0.06]" />
        </div>
      </section>
      <div className="mx-auto max-w-[1440px] px-4 pb-8 pt-8 sm:px-8 sm:pt-12">
        <div className={`${bone} mb-8 h-4 w-72 max-w-full`} />
        <CardsSkeleton />
      </div>
    </main>
  );
}

export function DetailSkeleton({ text }: { text: string }) {
  return (
    <main aria-busy="true" aria-live="polite" className="mx-auto max-w-[1440px] px-4 py-8 sm:px-8">
      <div className="grid gap-10 lg:grid-cols-[1fr_440px] xl:gap-16">
        <div>
          <div className={`${bone} h-9 w-44`} />
          <div className={`${bone} mt-8 h-4 w-52`} />
          <div className="skeleton mt-4 h-16 w-4/5 rounded-2xl bg-surface-2" />
          <p className="mt-5 text-[15px] text-muted">{text}</p>
          <div className="mt-8 grid h-[300px] grid-cols-4 grid-rows-2 gap-2 overflow-hidden rounded-[2rem] sm:h-[480px]">
            <div className="skeleton col-span-2 row-span-2 bg-surface-2" />
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="skeleton bg-surface-2" />
            ))}
          </div>
        </div>
        <div className="skeleton h-[420px] rounded-[2rem] bg-surface" />
      </div>
    </main>
  );
}
