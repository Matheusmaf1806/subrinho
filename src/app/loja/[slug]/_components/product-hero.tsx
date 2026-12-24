import Link from "next/link";
import { ImageOff, MapPin, ShieldCheck, Star } from "lucide-react";
import { cn } from "@/components/ui";
import type { PricedDetail } from "@/server/catalog";
import { FactsBar, Highlights } from "./product-facts";
import { HotelGallery } from "./hotel/hotel-gallery";
import { CATEGORY_PHOTO, galleryFor, photo } from "@/lib/images";
import { LANG_NAME, LANG_TAG, textLang } from "@/lib/text-lang";
import { productSummary } from "../_lib/product";

/** Todas as fotos da página (o clique abre a galeria em tela cheia): as reais do fornecedor (nunca misturadas com fotos ilustrativas). */
function photosOf(p: PricedDetail): string[] {
  // Fornecedor real (galeria informada): somente as fotos dele — inventar foto de hotel/casa engana o cliente.
  if (p.gallery) return [...new Set([...p.gallery, ...(p.imageUrl ? [p.imageUrl] : [])])];
  // Catálogo simulado: foto do produto + fotos ilustrativas do destino.
  const [stockA, stockB] = galleryFor(p.category, p.destination);
  return [p.imageUrl ?? photo(CATEGORY_PHOTO[p.category] ?? "colosseum", 1600), stockA, stockB];
}

export function ProductHero({ p, back, cta }: { p: PricedDetail; back: { href: string; label: string }; cta?: { href: string; label: string; note?: string; mobileOnly?: boolean } }) {
  const photos = photosOf(p);
  const paragraphs = p.description.split(/\n{2,}/).map((x) => x.trim()).filter(Boolean);
  const info = p.info.filter((i) => !/fornecedor/i.test(i.label));
  // etiquetas que só repetem a faixa de informações (duração, cancelamento) saem
  const facts = new Set(info.map((i) => i.value.trim().toLowerCase()));
  const tags = p.tags.filter((t) => !facts.has(t.trim().toLowerCase()) && !(/^cancel/i.test(t) && info.some((i) => /^cancel/i.test(i.label)))).slice(0, 5);
  // descrição em outro idioma: abre com um resumo em português e avisa antes do texto original
  const lang = textLang(p.description);
  const foreign = lang !== "pt";
  return (
    <div className="min-w-0 space-y-10">
      <div>
        <Link href={back.href} className="group inline-flex h-11 items-center gap-2 rounded-full bg-white px-4 text-[13px] font-semibold text-ink shadow-[0_1px_2px_rgba(0,0,0,0.06)] ring-1 ring-black/[0.06] transition hover:ring-ink/20">
          <span className="transition group-hover:-translate-x-0.5">←</span> {back.label}
        </Link>
        <div className="mt-8 flex flex-wrap items-center gap-x-4 gap-y-2 text-[14px] text-muted">
          <span className="inline-flex items-center gap-1.5">
            <MapPin className="h-4 w-4" /> {p.location}
          </span>
          {p.rating ? (
            <span className="inline-flex items-center gap-1 font-semibold text-ink">
              <Star className="h-4 w-4 fill-current" /> {p.rating.toFixed(1)}
            </span>
          ) : null}
        </div>
        <h1 data-enter className={cn("display mt-3 text-balance text-ink", p.title.length > 38 ? "text-[clamp(2rem,3.6vw,3.4rem)]" : "text-[clamp(2.4rem,5vw,4.5rem)]")}>
          {p.title}
        </h1>
        {(p.subtitle || p.category === "TICKETS") && (
          <p className="mt-4 max-w-2xl text-[17px] text-muted">{p.category === "TICKETS" && (!p.subtitle || foreign || textLang(p.subtitle) !== "pt") ? "Voucher no celular e preço em reais, sem conta de câmbio." : p.subtitle}</p>
        )}
        {cta && (
          <div className={`mt-6 flex flex-wrap items-center gap-x-4 gap-y-2 ${cta.mobileOnly ? "lg:hidden" : ""}`}>
            <a href={cta.href} className="inline-flex h-12 items-center gap-2 rounded-full bg-ink px-6 text-[15px] font-semibold text-white transition hover:bg-ink-2">
              {cta.label} <span aria-hidden>↓</span>
            </a>
            {cta.note && <span className="text-[15px] text-muted">{cta.note}</span>}
          </div>
        )}
      </div>

      {photos.length === 0 ? (
        <div className="grid h-[220px] place-items-center rounded-[2rem] bg-surface text-muted sm:h-[300px]">
          <div className="flex flex-col items-center gap-2 text-center">
            <ImageOff className="h-8 w-8" />
            <p className="text-[14px] font-semibold">Ainda não temos fotos deste local.</p>
          </div>
        </div>
      ) : (
        <HotelGallery photos={photos.map((url) => ({ url, tag: null }))} title={p.title} />
      )}

      <FactsBar items={info} />

      <div className={cn("grid gap-10", p.highlights.length > 0 && "xl:grid-cols-[1.35fr_1fr] xl:gap-14")}>
        <div>
          {foreign && (
            <>
              <p className="text-[19px] leading-relaxed text-ink">{productSummary(p)}</p>
              <p className="mb-3 mt-7 text-[14px] font-semibold text-muted">Descrição original, em {LANG_NAME[lang]}</p>
            </>
          )}
          <div className="space-y-4" lang={foreign ? LANG_TAG[lang] : undefined}>
            {paragraphs.slice(0, 3).map((t, i) => (
              <p key={i} className={i === 0 && !foreign ? "whitespace-pre-line text-[19px] leading-relaxed text-ink" : "whitespace-pre-line text-[16px] leading-relaxed text-ink/80"}>
                {t}
              </p>
            ))}
            {paragraphs.length > 3 && (
              <details className="group">
                <summary lang="pt-BR" className="inline-flex cursor-pointer list-none items-center gap-1.5 rounded-full bg-surface px-4 py-2 text-[14px] font-semibold text-ink hover:bg-surface-2">
                  <span className="group-open:hidden">Ver descrição completa</span>
                  <span className="hidden group-open:inline">Mostrar menos</span>
                </summary>
                <div className="mt-4 space-y-3">
                  {paragraphs.slice(3).map((t, i) => (
                    <p key={i} className="whitespace-pre-line text-[15px] leading-relaxed text-ink/80">
                      {t}
                    </p>
                  ))}
                </div>
              </details>
            )}
          </div>
          {tags.length > 0 && (
            <ul className="mt-6 flex flex-wrap gap-2">
              {tags.map((t) => (
                <li key={t} className="rounded-full bg-surface px-3.5 py-2 text-[13px] font-semibold text-ink">
                  {t}
                </li>
              ))}
            </ul>
          )}
        </div>
        <Highlights items={p.highlights} />
      </div>
    </div>
  );
}

/** Painel de reserva fixo à direita. */
export function BookingPanel({ title, children, id }: { title: string; children: React.ReactNode; id?: string }) {
  return (
    <aside id={id} className="scroll-mt-[calc(var(--store-top,72px)+24px)] lg:sticky lg:top-[calc(var(--store-top,72px)+24px)] lg:self-start">
      <div data-enter style={{ "--d": "160ms" } as React.CSSProperties} className="relative overflow-hidden rounded-[2rem] bg-white p-6 ring-1 ring-inset ring-black/[0.07] shadow-[0_40px_100px_-50px_rgba(10,10,11,0.45)] sm:p-7">
        <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 h-1.5 bg-[repeating-linear-gradient(90deg,var(--color-accent)_0_18px,transparent_18px_26px)] opacity-80" />
        <p className="mb-3 inline-flex items-center gap-1.5 rounded-full bg-brand-50 px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.12em] text-accent-ink">
          <ShieldCheck className="h-3.5 w-3.5" aria-hidden /> Compra segura
        </p>
        <h2 className="mb-5 text-2xl font-semibold tracking-[-0.035em] text-ink">{title}</h2>
        {children}
      </div>
    </aside>
  );
}
