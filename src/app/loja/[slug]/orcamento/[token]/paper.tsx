"use client";

/**
 * O orçamento em papel (imprimir ou salvar em PDF): folhas A4 próprias, só com o que está na viagem agora.
 * Na tela fica escondido; na impressão, só ele aparece (regras em quote.css).
 */
import { ArrowRight, Star } from "lucide-react";
import { Suspense, use, type ReactNode } from "react";
import { AirlineLogos } from "@/components/airline-logo";
import { formatDateBr } from "@/components/date-picker";
import { cn } from "@/components/ui";
import { formatClock } from "@/lib/clock";
import { airlineCodes } from "@/lib/flight-price";
import { brl } from "@/lib/format";
import { paperPhoto } from "@/lib/images";
import { airportCity, airportCode, legLabel, type FlightSegment } from "@/lib/quote";
import type { Ribbon, StoryDay } from "@/lib/quote-view";
import type { QuoteItemVM } from "../../_components/quote-vm";
import { Amenities, Facts, iconOf, itemFacts, storyPhotoUrls, StayFacts, TripRibbon, type Story } from "./pieces";

/** O que só o servidor sabe: marca da agência, recado e endereço público. */
export type PaperInfo = { mark: ReactNode; store: string; contact: string | null; by: string; message: string | null; signature: string; facts: [string, string][]; url: string };

type Props = {
  info: PaperInfo;
  title: string;
  cover: string;
  name: string;
  chapters: { key: string; label: string; picked: QuoteItemVM[] }[];
  stories: Partial<Record<string, Story>>;
  days: StoryDay[];
  ribbon: Ribbon | null;
  showPrice: (it: QuoteItemVM) => boolean;
  /** Fechamento: quadro do total, já com o texto certo para pago, vencido e em aberto. */
  closing: { heading: string; label: string; total: string; parcels: string | null; perPerson: string | null; note: string | null; link: string };
  conditions: string | null;
};

/** As fotos do papel só são baixadas na hora de imprimir: espera por elas (com limite) antes de abrir a janela. */
export async function readyPaper(waitMs = 8000) {
  const photos = [...document.querySelectorAll<HTMLImageElement>(".paper img")];
  const all = photos.map((img) => {
    img.loading = "eager";
    return img.decode().catch(() => {});
  });
  await Promise.race([Promise.all(all), new Promise((done) => setTimeout(done, waitMs))]);
}

const short = (iso: string | null | undefined) => formatDateBr(iso ?? null, { year: false });

export function Paper({ info, title, cover, name, chapters, stories, days, ribbon, showPrice, closing, conditions }: Props) {
  const parts = chapters.filter((c) => c.picked.length);
  const chosen = parts.flatMap((c) => c.picked);
  const big = parts.filter((c) => ["FLIGHT", "LODGING", "TICKETS"].includes(c.key));
  const rest = parts.filter((c) => !big.includes(c));
  return (
    <div className="paper">
      <style>{"@media print{@page{size:A4;margin:0}}"}</style>
      <section className="paper-cover relative isolate flex flex-col justify-between overflow-hidden bg-ink p-[14mm] text-white">
        <Photo src={paperPhoto(cover, 1300, 1840)} className="absolute inset-0 -z-20 h-full w-full" />
        <span className="absolute inset-0 -z-10 bg-gradient-to-t from-black/85 via-black/20 to-black/10" aria-hidden />
        <p className="flex items-center gap-3 self-start rounded-[1.25rem] bg-white px-4 py-3 text-[17px] font-semibold tracking-[-0.03em] text-ink">{info.mark}</p>
        <div>
          <p className="text-[20px] font-medium">{name}, esta é a sua viagem</p>
          <p className="display mt-3 max-w-[11ch] text-[84px]">{title}</p>
          <dl className="mt-9 grid grid-cols-4 gap-x-5 border-t border-white/35 pt-5">
            {info.facts.map(([k, v]) => (
              <div key={k}>
                <dt className="text-[12px] text-white/75">{k}</dt>
                <dd className="mt-0.5 text-[16px] leading-tight font-semibold tracking-[-0.02em]">{v}</dd>
              </div>
            ))}
          </dl>
        </div>
      </section>

      {/* cabeçalho e rodapé vazios da tabela se repetem: é a margem de cada folha */}
      <table className="paper-sheets" role="presentation">
        <thead>
          <tr>
            <td />
          </tr>
        </thead>
        <tfoot>
          <tr>
            <td />
          </tr>
        </tfoot>
        <tbody>
          <tr>
            <td>
              {info.message && (
                <div className="paper-keep mb-11">
                  <p className="max-w-[40ch] whitespace-pre-line text-[25px] font-medium leading-[1.2] tracking-[-0.035em]">{info.message}</p>
                  <p className="mt-4 text-[14px] text-muted">{info.signature}</p>
                </div>
              )}

              {/* com voo, o calendário completa a primeira folha; sem voo ela é do hotel */}
              {ribbon && parts.length > 1 && parts[0].key === "FLIGHT" && (
                <div className="paper-keep mb-11">
                  <Heading>A viagem</Heading>
                  <TripRibbon ribbon={ribbon} />
                </div>
              )}

              {big.map((c) => (
                <section key={c.key} className="mb-11">
                  {c.key === "TICKETS" ? (
                    pairs(c.picked).map((row, i) => (
                      <div key={row[0].id} className="paper-keep mb-3.5">
                        {!i && <Heading>{c.label}</Heading>}
                        <div className="grid grid-cols-2 gap-3.5">
                          {row.map((it) => (
                            <TicketCard key={it.id} it={it} price={showPrice(it)} wide={row.length === 1} />
                          ))}
                        </div>
                      </div>
                    ))
                  ) : (
                    c.picked.map((it, i) => (
                      <div key={it.id} className={cn("paper-keep", i > 0 && "mt-8")}>
                        {!i && <Heading>{c.label}</Heading>}
                        {c.key === "FLIGHT" ? <Flight it={it} price={showPrice(it)} /> : <Stay it={it} story={stories[it.id]} price={showPrice(it)} />}
                      </div>
                    ))
                  )}
                </section>
              ))}

              {rest.length > 0 && (
                <section className="mb-11">
                  {pairs(rest.flatMap((c) => c.picked.map((it, i) => ({ it, label: i ? null : c.label })))).map((row) => (
                    <div key={row[0].it.id} className="paper-keep mb-3.5 grid grid-cols-2 items-end gap-3.5">
                      {row.map(({ it, label }) => (
                        <div key={it.id} className={cn("flex h-full flex-col justify-end", row.length === 1 && "col-span-2")}>
                          {label && <Heading>{label}</Heading>}
                          <PlainCard it={it} price={showPrice(it)} wide={row.length === 1} />
                        </div>
                      ))}
                    </div>
                  ))}
                </section>
              )}

              {days.length > 1 && (
                <section className="mb-11">
                  {days.map((d, i) => (
                    <div key={i} className="paper-keep">
                      {!i && <Heading>Dia a dia</Heading>}
                      <DayRow d={d} />
                    </div>
                  ))}
                </section>
              )}

              {/* fechamento e contato andam juntos: o contato nunca sobra sozinho numa folha */}
              <div className="paper-keep">
              <section className="rounded-[1.75rem] bg-ink p-8 text-white">
                <h2 className="display text-[44px]">{closing.heading}</h2>
                <ul className="mt-5 space-y-1.5 text-[14px]">
                  {chosen.map((it) => (
                    <li key={it.id} className="flex justify-between gap-6 border-t border-white/15 pt-1.5">
                      <span>{it.title}</span>
                      {showPrice(it) && <span className="shrink-0 tabular text-white/80">{brl(it.pix)}</span>}
                    </li>
                  ))}
                </ul>
                <div className="mt-6 flex items-end justify-between gap-8">
                  <div>
                    <p className="text-[14px] text-white/75">{closing.label}</p>
                    <p className="mt-1 text-[46px] font-semibold leading-none tracking-[-0.055em] tabular">{closing.total}</p>
                    {closing.parcels && <p className="mt-3 text-[14px] text-white/80">{closing.parcels}</p>}
                    {closing.perPerson && <p className="text-[14px] text-white/80">{closing.perPerson}</p>}
                  </div>
                  <a href={info.url} className="inline-flex h-14 shrink-0 items-center gap-2.5 rounded-full bg-accent px-7 text-[16px] font-semibold text-accent-fg">
                    {closing.link} <ArrowRight className="h-5 w-5" aria-hidden />
                  </a>
                </div>
                {closing.note && <p className="mt-5 text-[12px] text-white/70">{closing.note}</p>}
              </section>

              <div className="mt-6 grid grid-cols-2 gap-8 text-[12px] leading-relaxed text-muted">
                <div>
                  <p className="font-semibold text-ink">{info.store}</p>
                  <p>{info.by}</p>
                  {info.contact && <p>{info.contact}</p>}
                  <p className="[overflow-wrap:anywhere]">{info.url.replace(/^https?:\/\//, "")}</p>
                </div>
                {conditions && (
                  <div>
                    <p className="font-semibold text-ink">Condições</p>
                    <p className="whitespace-pre-line">{conditions}</p>
                  </div>
                )}
              </div>
              </div>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  );
}

const pairs = <T,>(list: T[]): T[][] => list.reduce<T[][]>((rows, x, i) => (i % 2 ? rows[rows.length - 1].push(x) : rows.push([x]), rows), []);

const Heading = ({ children }: { children: ReactNode }) => <h2 className="display mb-4 text-[38px]">{children}</h2>;

/** Só baixa ao imprimir (escondida, a foto "lazy" não é pedida pelo navegador). */
const Photo = ({ src, className }: { src: string; className?: string }) => (
  // eslint-disable-next-line @next/next/no-img-element
  <img src={src} alt="" loading="lazy" className={cn("object-cover", className)} />
);

const Price = ({ it, show }: { it: QuoteItemVM; show: boolean }) => (show ? <p className="text-[20px] font-semibold tracking-[-0.035em] tabular">{brl(it.pix)}</p> : null);

function Flight({ it, price }: { it: QuoteItemVM; price: boolean }) {
  const d = it.details;
  const segments = d.segments ?? [];
  return (
    <>
      {segments.length ? (
        <div className="grid grid-cols-2 gap-3.5">
          {segments.map((s, i) => (
            <Pass key={i} s={s} wide={segments.length === 1} />
          ))}
        </div>
      ) : (
        <h3 className="text-[24px] font-semibold tracking-[-0.035em]">{it.title}</h3>
      )}
      <div className="mt-4 flex items-end justify-between gap-8 px-1">
        <Facts facts={itemFacts(it)} className="!flex flex-wrap !gap-x-9 !text-[14px]" />
        <Price it={it} show={price} />
      </div>
      {d.description && <p className="mt-3 whitespace-pre-line px-1 text-[13px] leading-relaxed text-muted">{d.description}</p>}
    </>
  );
}

function Pass({ s, wide }: { s: FlightSegment; wide: boolean }) {
  const next = s.arrivalDate && s.arrivalDate > s.date ? short(s.arrivalDate) : null;
  const end = (place: string, k: string, time: string | null | undefined, note: string | null, right?: boolean) => (
    <div className={cn("min-w-0", right && "text-right")}>
      <p className="text-[42px] font-semibold leading-[0.9] tracking-[-0.06em]">{airportCode(place)}</p>
      <p className="mt-1 text-[13px] text-white/70">{airportCity(place)}</p>
      <p className="mt-4 text-[12px] text-white/70">{k}</p>
      <p className="text-[17px] font-semibold tabular">{time ? formatClock(time) : "a definir"}</p>
      {note && <p className="text-[12px] text-white/70">{note}</p>}
    </div>
  );
  return (
    <div className={cn("rounded-[1.5rem] bg-ink p-5 text-white", wide && "col-span-2")}>
      <div className="mb-5 flex items-center justify-between gap-3">
        <p className="text-[15px] font-semibold">
          {legLabel(s.leg)} <span className="font-normal text-white/75">{short(s.date)}</span>
        </p>
        <p className="flex items-center gap-2 text-[12px] text-white/75">
          {[s.airline, s.flight].filter(Boolean).join(" ")} <AirlineLogos codes={airlineCodes(s.flight)} names={[s.airline]} size={24} />
        </p>
      </div>
      <div className="grid grid-cols-[auto_1fr_auto] items-start gap-3">
        {end(s.from, "Embarque", s.departs, null)}
        <div className="pt-1 text-center text-[11px] leading-tight text-white/70">
          <svg viewBox="0 0 200 46" className="mb-1 w-full" aria-hidden>
            <path d="M6 40 Q100 -22 194 40" fill="none" stroke="currentColor" strokeWidth="2.5" strokeDasharray="1 8" strokeLinecap="round" />
            <circle cx="6" cy="40" r="5" fill="#fff" />
            <circle cx="194" cy="40" r="5" fill="var(--color-accent)" />
          </svg>
          {s.stops || "Direto"}
        </div>
        {end(s.to, "Chegada", s.arrives, next, true)}
      </div>
    </div>
  );
}

function Stay({ it, story, price }: { it: QuoteItemVM; story?: Story; price: boolean }) {
  const d = it.details;
  const alone = <Photo src={paperPhoto(it.imageUrl, 1200, 520)} className="h-[100mm] w-full rounded-[1.5rem]" />;
  return (
    <>
      {story ? (
        <Suspense fallback={alone}>
          <StayPhotos it={it} story={story} alone={alone} />
        </Suspense>
      ) : (
        !it.stockPhoto && alone
      )}
      <div className="mt-5 flex items-end justify-between gap-8">
        <div>
          {!!d.stars && (
            <p className="mb-1.5 flex gap-0.5 text-accent-ink" aria-label={`${d.stars} estrelas`}>
              {Array.from({ length: d.stars }, (_, i) => (
                <Star key={i} className="h-3.5 w-3.5 fill-current" aria-hidden />
              ))}
            </p>
          )}
          <h3 className="text-[30px] font-semibold leading-none tracking-[-0.045em]">{it.title}</h3>
          {it.location && <p className="mt-2 text-[14px] text-muted">{it.location}</p>}
        </div>
        <Price it={it} show={price} />
      </div>
      <div className="mt-5 grid grid-cols-2 gap-x-8 rounded-[1.5rem] bg-surface p-6 [&_li]:text-[13px]">
        <div className="text-[14px]">
          <StayFacts it={it} />
        </div>
        <div>
          {story && (
            <Suspense fallback={null}>
              <Amenities story={story} max={8} board={d.board} />
            </Suspense>
          )}
          {!story && d.description && <p className="whitespace-pre-line text-[13px] leading-relaxed text-muted">{d.description}</p>}
        </div>
      </div>
    </>
  );
}

function StayPhotos({ it, story, alone }: { it: QuoteItemVM; story: Story; alone: ReactNode }) {
  const all = storyPhotoUrls(it, use(story));
  if (all.length < 3) return alone;
  return (
    <div className="grid h-[112mm] grid-cols-[2fr_1fr] grid-rows-2 gap-2 overflow-hidden rounded-[1.5rem]">
      <Photo src={paperPhoto(all[0], 900, 640)} className="row-span-2 h-full min-h-0 w-full" />
      <Photo src={paperPhoto(all[1], 480, 340)} className="h-full min-h-0 w-full" />
      <Photo src={paperPhoto(all[2], 480, 340)} className="h-full min-h-0 w-full" />
    </div>
  );
}

function TicketCard({ it, price, wide }: { it: QuoteItemVM; price: boolean; wide: boolean }) {
  return (
    <article className={cn("flex overflow-hidden rounded-[1.5rem] bg-surface", wide ? "col-span-2" : "flex-col")}>
      <Photo src={paperPhoto(it.imageUrl, 720, 400)} className={cn(wide ? "w-1/2" : "h-[36mm] w-full")} />
      <div className="flex flex-1 flex-col p-5">
        <p className="text-[13px] text-muted">{[short(it.serviceDate), it.subtitle].filter(Boolean).join(" · ")}</p>
        <h3 className="mt-1 text-[21px] font-semibold leading-[1.05] tracking-[-0.04em]">{it.title}</h3>
        {it.location && <p className="mt-1 text-[13px] text-muted">{it.location}</p>}
        {it.details.description && <p className="mt-2.5 whitespace-pre-line text-[13px] leading-snug text-muted">{it.details.description}</p>}
        <Facts facts={itemFacts(it)} className="mt-3.5 !text-[13px]" />
        <div className="mt-auto pt-3.5">
          <Price it={it} show={price} />
        </div>
      </div>
    </article>
  );
}

function PlainCard({ it, price, wide }: { it: QuoteItemVM; price: boolean; wide: boolean }) {
  const d = it.details;
  const Icon = iconOf(it.category);
  return (
    <article className={cn("flex-1 rounded-[1.5rem] bg-surface p-5", wide ? "grid grid-cols-[1fr_1.4fr] gap-x-8" : "flex flex-col")}>
      <div>
      <Icon className="h-6 w-6 text-accent-ink" strokeWidth={1.6} aria-hidden />
      <h3 className="mt-3 text-[21px] font-semibold leading-[1.05] tracking-[-0.04em]">{it.title}</h3>
      <p className="mt-1 text-[13px] text-muted">{[short(it.serviceDate), short(it.serviceEndDate)].filter(Boolean).join(" a ")}</p>
      {d.medical && (
        <p className="mt-3 text-[13px] text-muted">
          <span className="block text-[24px] font-semibold leading-none tracking-[-0.04em] text-ink tabular">{d.medical}</span> para despesas médicas
        </p>
      )}
      {d.description && <p className="mt-2.5 whitespace-pre-line text-[13px] leading-snug text-muted">{d.description}</p>}
      </div>
      <div className="flex flex-1 flex-col">
        <Facts facts={itemFacts(it)} className={cn("!text-[13px]", wide ? "[&>div]:!col-span-1" : "mt-4")} />
        <div className={cn("mt-auto pt-4", wide && "text-right")}>
          <Price it={it} show={price} />
        </div>
      </div>
    </article>
  );
}

function DayRow({ d }: { d: StoryDay }) {
  const free = d.kind === "free";
  return (
    <div className="grid grid-cols-[34mm_1fr] gap-x-5 border-t border-line py-2.5">
      <p className="flex items-baseline gap-2.5">
        <span className="text-[26px] font-semibold leading-none tracking-[-0.05em] tabular">{d.n}</span>
        <span className="text-[13px] text-muted">{short(free ? d.from : d.date)}</span>
      </p>
      {free ? (
        <p className="pt-1 text-[14px]">
          <span className="font-semibold">{d.count === 1 ? "Dia livre" : `${d.count} dias livres`}</span>
          <span className="text-muted">{d.count > 1 && `, até ${short(d.to)}`}, para aproveitar no seu ritmo</span>
        </p>
      ) : (
        <ul className="space-y-1.5 pt-1 text-[14px] leading-snug">
          {d.events.map((e, i) => (
            <li key={i} className="grid grid-cols-[15mm_1fr]">
              <span className="font-semibold tabular">{e.time ? formatClock(e.time) : ""}</span>
              <span>
                <span className="font-semibold">{e.title}</span>
                {e.detail && <span className="block text-[13px] text-muted">{e.detail}</span>}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
