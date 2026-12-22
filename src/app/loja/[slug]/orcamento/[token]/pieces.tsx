"use client";

/** Peças da página do orçamento: cartão de embarque, hospedagem, passeio, régua da viagem e dia a dia. */
import { BedDouble, CarFront, Check, ChevronLeft, ChevronRight, Images, MessageCircle, Plane, ShieldCheck, Smartphone, Ticket, type LucideIcon } from "lucide-react";
import { Suspense, use, useRef, useState, type ReactNode } from "react";
import { AirlineLogos } from "@/components/airline-logo";
import { formatDateBr } from "@/components/date-picker";
import { buttonClass, cn } from "@/components/ui";
import { formatClock } from "@/lib/clock";
import { airlineCodes } from "@/lib/flight-price";
import { brl } from "@/lib/format";
import { airportCity, airportCode, choiceGroup, legLabel, type FlightSegment } from "@/lib/quote";
import { nightsOf, type Ribbon } from "@/lib/quote-view";
import type { ProductStory } from "@/server/catalog";
import { topAmenities } from "../../_components/hotel/amenity-icon";
import type { QuoteItemVM } from "../../_components/quote-vm";

export type Story = Promise<ProductStory | null>;

export const CHAPTER_ICON: Record<string, LucideIcon> = { FLIGHT: Plane, LODGING: BedDouble, TICKETS: Ticket, CAR_RENTAL: CarFront, INSURANCE: ShieldCheck, CHIP: Smartphone };
export const iconOf = (c: QuoteItemVM["category"]) => CHAPTER_ICON[choiceGroup(c)] ?? Ticket;

/** O que cada peça precisa saber sobre a escolha do cliente. */
export type Choice = {
  on: boolean;
  /** Diferença para o que está escolhido, em centavos (só em "escolha uma"). */
  delta: number | null;
  showPrice: boolean;
  canChoose: boolean;
  onToggle: () => void;
  askUrl: string | null;
};

const short = (iso: string | null) => formatDateBr(iso, { year: false });

// ───────── Escolher ─────────

/** "R$ 1.219,76 a mais", contra o que está escolhido. */
export const deltaText = (delta: number | null) => (delta === null ? null : delta === 0 ? "Mesmo preço" : `${brl(Math.abs(delta) / 100)} ${delta > 0 ? "a mais" : "a menos"}`);

export function ChooseBar({ it, c, dark }: { it: QuoteItemVM; c: Choice; dark?: boolean }) {
  const soft = dark ? "text-white/65" : "text-muted";
  const choosable = it.selection !== "INCLUDED";
  if (!choosable && !c.showPrice && !c.askUrl) return null;
  const label = it.selection === "OPTIONAL" ? (c.on ? "Na sua viagem" : "Opcional") : it.selection === "ALTERNATIVE" ? (c.on ? "Sua escolha" : "Outra opção") : "Incluído";
  const diff = it.selection === "ALTERNATIVE" && !c.on && c.delta !== null ? (c.delta === 0 ? "mesmo preço" : `${brl(Math.abs(c.delta) / 100)} ${c.delta > 0 ? "a mais" : "a menos"}`) : null;
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
      <div className="min-w-0">
        <p className={cn("text-[14px]", soft)}>{label}</p>
        {(c.showPrice || choosable) && (
          <p className="text-[20px] font-semibold leading-tight tracking-[-0.035em] tabular">
            {it.selection === "OPTIONAL" && !c.on && "+ "}
            {diff ?? brl(it.pix)}
          </p>
        )}
        {diff && <p className={cn("text-[13px] tabular", soft)}>{brl(it.pix)} no total</p>}
      </div>
      <div className="flex grow items-center justify-end gap-1">
        {c.askUrl && (
          <a href={c.askUrl} target="_blank" rel="noreferrer" aria-label={`Perguntar sobre ${it.title}`} className={cn("inline-flex h-11 items-center gap-2 rounded-full px-3 text-[14px] font-semibold", dark ? "text-white/80 hover:bg-white/10" : "text-ink/70 hover:bg-ink/5")}>
            <MessageCircle className="h-4 w-4" /> Perguntar
          </a>
        )}
        {choosable && (
          <button
            type="button"
            aria-pressed={c.on}
            aria-label={`${it.selection === "OPTIONAL" ? (c.on ? "Tirar da viagem" : "Quero incluir") : c.on ? "Escolhido" : "Escolher"}: ${it.title}`}
            disabled={!c.canChoose || (it.selection === "ALTERNATIVE" && c.on)}
            onClick={c.onToggle}
            className={buttonClass(c.on ? "primary" : "accent", "md", cn("!h-11", c.on && "!bg-ink !text-white disabled:!opacity-100"))}
          >
            {c.on ? (
              <>
                <Check className="pop h-4 w-4" /> {it.selection === "OPTIONAL" ? "Incluído" : "Escolhido"}
              </>
            ) : it.selection === "OPTIONAL" ? (
              "Quero incluir"
            ) : (
              "Escolher"
            )}
          </button>
        )}
      </div>
    </div>
  );
}

/** Os dados que importam em cada tipo de item (hospedagem tem os seus em StayFacts). */
export function itemFacts(it: QuoteItemVM): [string, string | undefined | null][] {
  const d = it.details;
  const place = (where?: string, time?: string) => [where, time && formatClock(time)].filter(Boolean).join(", ");
  if (it.group === "FLIGHT") return [["Bagagem", d.baggage], ["Classe", d.cabin], ["Passageiros", it.pax], ["Cancelamento", d.cancellation]];
  if (it.group === "TICKETS") return [["Horário", d.startTime && !it.subtitle?.includes(formatClock(d.startTime)) ? formatClock(d.startTime) : null], ["Ingressos", it.pax], ["Cancelamento", d.cancellation]];
  if (it.category === "CAR_RENTAL") return [["Retirada", place(d.pickup, d.startTime)], ["Devolução", place(d.dropoff, d.endTime)], ["Modelo", d.carModel], ["Proteções", d.coverage], ["Cancelamento", d.cancellation], ["Para", it.pax]];
  return [["Bagagem", d.luggage], ["Proteções", d.coverage], ["Cancelamento", d.cancellation], ["Viajantes", it.pax]];
}

export function Facts({ facts, className }: { facts: [string, string | undefined | null][]; className?: string }) {
  const list = facts.filter((f): f is [string, string] => !!f[1]);
  if (!list.length) return null;
  return (
    <dl className={cn("grid grid-cols-2 gap-x-5 gap-y-3 text-[15px]", className)}>
      {list.map(([k, v]) => (
        <div key={k} className={cn(v.length > 26 && "col-span-2")}>
          <dt className="text-[13px] opacity-60">{k}</dt>
          <dd className="font-medium leading-snug">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

// ───────── Voo ─────────

export function FlightItem({ it, c, traveler }: { it: QuoteItemVM; c: Choice; traveler: string }) {
  const d = it.details;
  const segments = d.segments ?? [];
  return (
    <article className={cn("", it.selection !== "INCLUDED" && !c.on && "")}>
      <div className={cn("grid gap-4", segments.length > 1 && "xl:grid-cols-2")}>
        {segments.map((s, i) => (
          <BoardingPass key={i} s={s} traveler={traveler} />
        ))}
        {!segments.length && <h3 className="text-[26px] font-semibold tracking-[-0.035em]">{it.title}</h3>}
      </div>
      <div className="mt-6 grid items-end gap-6 md:grid-cols-[1fr_auto] lg:mt-4 lg:items-center lg:rounded-[1.75rem] lg:bg-surface lg:px-7 lg:py-5">
        <div className="text-ink">
          <Facts facts={itemFacts(it)} className="sm:max-w-xl lg:flex lg:max-w-none lg:flex-wrap lg:gap-x-14" />
          {d.description && <p className="mt-4 max-w-[62ch] whitespace-pre-line text-[15px] leading-relaxed text-muted">{d.description}</p>}
        </div>
        <ChooseBar it={it} c={c} />
      </div>
    </article>
  );
}

function BoardingPass({ s, traveler }: { s: FlightSegment; traveler: string }) {
  const next = s.arrivalDate && s.arrivalDate > s.date ? short(s.arrivalDate) : null;
  const end = (place: string, right?: boolean) => (
    <div className={cn("min-w-0", right && "text-right")}>
      <p className="text-[clamp(2.5rem,11vw,4.5rem)] font-semibold leading-[0.85] tracking-[-0.06em]">{airportCode(place)}</p>
      <p className="mt-2 truncate text-[15px] text-white/65">{airportCity(place)}</p>
    </div>
  );
  return (
    <div className="relative overflow-hidden rounded-[1.75rem] bg-ink text-white">
      <div className="flex items-center justify-between gap-4 px-5 pt-5 sm:px-7 sm:pt-6">
        <p className="text-[17px] font-semibold tracking-[-0.02em]">{legLabel(s.leg)}</p>
        <p className="flex min-w-0 items-center gap-2.5 text-[14px] text-white/75">
          <span className="truncate">{[s.airline, s.flight].filter(Boolean).join(" ")}</span>
          <AirlineLogos codes={airlineCodes(s.flight)} names={[s.airline]} size={30} />
        </p>
      </div>
      <div className="grid grid-cols-[auto_minmax(3rem,1fr)_auto] items-start gap-3 px-5 pb-6 pt-7 sm:gap-5 sm:px-7">
        {end(s.from)}
        <div className="pt-1 text-center">
          <svg viewBox="0 0 200 46" className="w-full" aria-hidden>
            <path d="M6 40 Q100 -22 194 40" fill="none" stroke="currentColor" strokeOpacity=".35" strokeWidth="2" strokeDasharray="1 7" strokeLinecap="round" />
            <circle cx="6" cy="40" r="4" fill="currentColor" />
            <circle cx="194" cy="40" r="4" fill="var(--color-accent)" />
            <g className="fly">
              <path transform="translate(-9 -9) scale(.76)" fill="currentColor" d="M22 12c0-1-.9-1.7-2-1.7h-5.2L9.6 2H7.4l2.6 8.3H5L3.2 8H1.6l1.1 4-1.1 4h1.600L5 13.700h5L7.400 22h2.200l5.200-8.300H20c1.100 0 2-.7 2-1.700z" />
            </g>
          </svg>
          <p className="mt-1 text-[13px] leading-snug text-white/65">{s.stops || "Direto"}</p>
        </div>
        {end(s.to, true)}
      </div>
      {/* picote do bilhete */}
      <div className="relative border-t-2 border-dashed border-white/20" aria-hidden>
        <span className="absolute -left-3 -top-3 h-6 w-6 rounded-full bg-white" />
        <span className="absolute -right-3 -top-3 h-6 w-6 rounded-full bg-white" />
      </div>
      <dl className="grid grid-cols-3 gap-x-3 gap-y-4 px-5 py-5 text-[16px] font-semibold tabular sm:grid-cols-[1.3fr_1fr_1fr_1.3fr] sm:px-7">
        <Stub k="Data" v={short(s.date)} />
        <Stub k="Embarque" v={s.departs ? formatClock(s.departs) : "a definir"} />
        <Stub k="Chegada" v={s.arrives ? formatClock(s.arrives) : "a definir"} note={next} />
        <Stub k="Passageiro" v={traveler} className="max-sm:hidden" />
      </dl>
    </div>
  );
}

const Stub = ({ k, v, note, className }: { k: string; v: string; note?: string | null; className?: string }) => (
  <div className={className}>
    <dt className="truncate text-[13px] font-normal text-white/60">{k}</dt>
    <dd className="truncate">{v}</dd>
    {note && <dd className="text-[13px] font-normal text-white/60">{note}</dd>}
  </div>
);

// ───────── Fotos ─────────

/** Fotos que deslizam com o dedo; a capa aparece na hora e as outras entram quando o conteúdo chega. */
export function Photos({ it, story, onOpen, className, wide }: { it: QuoteItemVM; story?: Story; onOpen?: () => void; className?: string; /** Cena aberta no computador: o painel branco cobre a direita. */ wide?: boolean }) {
  const cover = <Slides photos={[it.imageUrl]} title={it.title} />;
  return (
    <div className={cn("overflow-hidden", wide ? "absolute inset-0 bg-ink" : "relative bg-surface-2", className)}>
      {story ? (
        <Suspense fallback={cover}>
          <StoryPhotos it={it} story={story} onOpen={onOpen} wide={wide} />
        </Suspense>
      ) : (
        cover
      )}
    </div>
  );
}

/** Capa e galeria, sem repetir: a capa costuma ser a primeira da galeria em outro tamanho (compara sem os parâmetros). */
export function storyPhotoUrls(it: QuoteItemVM, s: Awaited<Story>): string[] {
  const base = (u: string) => u.split("?")[0];
  const more = (s?.photos ?? []).map((p) => p.url).filter((u) => base(u) !== base(it.imageUrl));
  return [...new Set([...(it.stockPhoto && more.length ? [] : [it.imageUrl]), ...more])];
}

function StoryPhotos({ it, story, onOpen, wide }: { it: QuoteItemVM; story: Story; onOpen?: () => void; wide?: boolean }) {
  const all = storyPhotoUrls(it, use(story));
  return <Slides photos={all.slice(0, 12)} total={all.length} title={it.title} onOpen={onOpen} wide={wide} />;
}

function Slides({ photos, total = photos.length, title, onOpen, wide }: { photos: string[]; total?: number; title: string; onOpen?: () => void; wide?: boolean }) {
  const rail = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState(0);
  const go = (n: number) => rail.current?.scrollTo({ left: n * rail.current.clientWidth, behavior: "smooth" });
  return (
    <>
      <div ref={rail} onScroll={(e) => setAt(Math.round(e.currentTarget.scrollLeft / Math.max(1, e.currentTarget.clientWidth)))} className="no-scrollbar absolute inset-0 flex snap-x snap-mandatory overflow-x-auto">
        {photos.map((url, i) => (
          // eslint-disable-next-line @next/next/no-img-element
          <img key={url} src={url} alt={i ? "" : title} loading="lazy" className="h-full w-full shrink-0 snap-center object-cover" />
        ))}
      </div>
      {photos.length > 1 && (
        <div className="relative z-10 h-full w-full pointer-events-none [&>button]:pointer-events-auto">
          <Arrow side="left" off={at === 0} onClick={() => go(at - 1)} />
          <Arrow side="right" off={at >= photos.length - 1} onClick={() => go(at + 1)} wide={wide} />
          <button type="button" onClick={onOpen} className={cn("absolute bottom-3 inline-flex h-10 items-center gap-2 rounded-full bg-white/95 px-4 text-[14px] font-semibold text-ink tabular", wide ? "left-5 bottom-5 sm:left-9 lg:left-12" : "right-3")}>
            <Images className="h-4 w-4" /> {at + 1} de {total}
          </button>
        </div>
      )}
    </>
  );
}

function Arrow({ side, off, onClick, wide }: { side: "left" | "right"; off: boolean; onClick: () => void; wide?: boolean }) {
  const Icon = side === "left" ? ChevronLeft : ChevronRight;
  return (
    <button type="button" disabled={off} onClick={onClick} aria-label={side === "left" ? "Foto anterior" : "Próxima foto"} className={cn("absolute top-1/2 hidden h-11 w-11 -translate-y-1/2 place-items-center rounded-full bg-white/95 text-ink transition disabled:opacity-0 sm:grid", side === "left" ? "left-3" : wide ? "right-3 lg:right-[29.5rem]" : "right-3")}>
      <Icon className="h-5 w-5" />
    </button>
  );
}

// ───────── Hospedagem ─────────

export function StayFacts({ it }: { it: QuoteItemVM }) {
  const d = it.details;
  const nights = nightsOf(it);
  return (
    <>
      {!!nights && (
        <p className="mb-6 text-[clamp(2.2rem,4vw,3.25rem)] lg:mb-5 font-semibold leading-none tracking-[-0.055em]">
          {nights} {nights === 1 ? "noite" : "noites"}
        </p>
      )}
      <Facts
        facts={[
          ["Chegada", [short(it.serviceDate), d.checkinTime && /^\d/.test(d.checkinTime) && formatClock(d.checkinTime)].filter(Boolean).join(", ")],
          ["Saída", [short(it.serviceEndDate), d.checkoutTime && /^\d/.test(d.checkoutTime) && formatClock(d.checkoutTime)].filter(Boolean).join(", ")],
          ["Quarto", d.rooms?.length ? d.rooms.join(", ") : d.room],
          ["Refeições", d.board],
          ["Hóspedes", it.pax],
          ["Cancelamento", d.cancellation],
        ]}
      />
    </>
  );
}

/** Hotel que serve café não quer dizer café incluído: sem refeição na tarifa, o café sai da lista para não prometer. */
export const honestAmenities = (list: string[], board?: string) => (/caf[eé]|pens[aã]o|inclus|inclu[ií]d/i.test(board ?? "") ? list : list.filter((t) => !/caf[eé] da manh|breakfast|pequeno-almo/i.test(t)));

export const stayAmenities = (s: Awaited<Story>, max: number, board?: string) => topAmenities(honestAmenities([...(s?.amenities ?? []), ...(s?.highlights ?? [])], board), max);
/** Taxas cobradas no balcão do hotel, fora do total. */
export const feesOf = (s: Awaited<Story>) => s?.policies.filter((p) => /taxas? pagas? no hotel/i.test(p.title)).flatMap((p) => p.items) ?? [];

export function Amenities({ story, max, board }: { story: Story; max: number; board?: string }) {
  const s = use(story);
  const top = stayAmenities(s, max, board);
  // taxa cobrada no balcão muda a comparação entre hotéis: aparece antes da escolha, não só no detalhe
  const fees = feesOf(s);
  return (
    <>
      {top.length > 0 && (
        <ul className="mt-6 grid grid-cols-2 gap-x-4 gap-y-2.5 text-[15px]">
          {top.map(({ text, Icon }) => (
            <li key={text} className="flex items-start gap-2.5">
              <Icon className="mt-0.5 h-[18px] w-[18px] shrink-0 text-accent-ink" aria-hidden /> <span className="line-clamp-2 leading-snug">{text}</span>
            </li>
          ))}
        </ul>
      )}
      {fees.length > 0 && (
        <p className="mt-6 text-[14px] leading-snug text-muted">
          <span className="font-semibold text-ink">Pago direto no hotel, fora deste total: </span>
          {fees.join("; ")}
        </p>
      )}
    </>
  );
}

// ───────── Experiências ─────────

export function TicketItem({ it, c, story, solo, onOpen }: { it: QuoteItemVM; c: Choice; story?: Story; solo: boolean; onOpen: () => void }) {
  const d = it.details;
  const [, day, month] = short(it.serviceDate).match(/(\d+) (\S+)$/) ?? [];
  return (
    <article className={cn("relative flex h-full flex-col overflow-hidden rounded-[2rem] bg-surface outline outline-2 outline-transparent transition-[outline-color] duration-300", solo && "lg:grid lg:grid-cols-[1.35fr_1fr]", it.selection !== "INCLUDED" && (c.on ? "outline-ink" : ""))}>
      <div className="relative">
        <Photos it={it} story={story} onOpen={onOpen} className={cn("aspect-[4/3]", solo && "lg:aspect-auto lg:h-full lg:min-h-[460px]")} />
        {day && (
          <p className="absolute left-4 top-4 rounded-2xl bg-white px-4 py-2.5 text-center text-ink">
            <span className="block text-[34px] font-semibold leading-none tracking-[-0.05em] tabular">{day}</span>
            <span className="mt-0.5 block text-[14px]">{month}</span>
          </p>
        )}
      </div>
      <div className="flex flex-1 flex-col p-5 sm:p-7">
        <h3 className="text-[clamp(1.5rem,2.2vw,1.9rem)] font-semibold leading-[1.05] tracking-[-0.04em]">{it.title}</h3>
        {(it.subtitle || it.location) && <p className="mt-2 text-[15px] text-muted">{[it.subtitle, it.location].filter(Boolean).join(" · ")}</p>}
        {d.description && <p className="mt-4 line-clamp-4 whitespace-pre-line text-[15px] leading-relaxed text-muted">{d.description}</p>}
        <Facts className="mt-5" facts={itemFacts(it)} />
        <div className="mt-auto pt-6">
          {story && (
            <button type="button" onClick={onOpen} className="mb-5 text-[15px] font-semibold underline decoration-ink/25 underline-offset-4 hover:decoration-ink">
              Ver como é
            </button>
          )}
          <ChooseBar it={it} c={c} />
        </div>
      </div>
    </article>
  );
}

// ───────── Carro, seguro e o resto ─────────

export function PlainItem({ it, c, half }: { it: QuoteItemVM; c: Choice; /** Divide a linha com outra parte no computador. */ half?: boolean }) {
  const d = it.details;
  const Icon = iconOf(it.category);
  const when = [short(it.serviceDate), short(it.serviceEndDate)].filter(Boolean).join(" a ");
  return (
    <article className={cn("grid overflow-hidden rounded-[2rem] bg-surface outline outline-2 outline-transparent transition-[outline-color] duration-300", half ? "lg:flex lg:grow lg:flex-col" : "lg:grid-cols-[1fr_1.35fr]", it.selection !== "INCLUDED" && (c.on ? "outline-ink" : ""))}>
      {/* foto de banco é só clima: entra no computador, onde há espaço */}
      <Photos it={it} className={cn("plain-photo aspect-[16/10] lg:aspect-auto", half ? "lg:h-52 lg:shrink-0 xl:h-[clamp(13rem,27svh,20rem)]" : "lg:min-h-96", it.stockPhoto && "max-lg:hidden ")} />
      <div className={cn("grid gap-x-12 gap-y-7 p-5 sm:p-8 md:grid-cols-2", half && "lg:grow lg:max-xl:grid-cols-1")}>
        <div>
          <Icon className="h-8 w-8 text-accent-ink" strokeWidth={1.6} aria-hidden />
          <h3 className="mt-5 text-[clamp(1.7rem,2.6vw,2.25rem)] font-semibold leading-[1.02] tracking-[-0.045em]">{it.title}</h3>
          <p className="mt-2 text-[15px] text-muted">{when}</p>
          {d.medical && (
            <p className="mt-6">
              <span className="block text-[clamp(1.9rem,3.4vw,2.75rem)] font-semibold leading-none tracking-[-0.05em] tabular">{d.medical}</span>
              <span className="mt-2 block text-[15px] text-muted">para despesas médicas</span>
            </p>
          )}
          {d.description && <p className="mt-4 whitespace-pre-line text-[15px] leading-relaxed text-muted">{d.description}</p>}
        </div>
        <div className="flex flex-col justify-between gap-7">
          <Facts facts={itemFacts(it)} />
          <ChooseBar it={it} c={c} />
        </div>
      </div>
    </article>
  );
}

// ───────── Régua da viagem ─────────

export function TripRibbon({ ribbon, onGo }: { ribbon: Ribbon; /** Sem ação no papel. */ onGo?: (id: string) => void }) {
  const n = ribbon.days.length;
  const every = n <= 8 ? 1 : n <= 16 ? 2 : Math.ceil(n / 8);
  return (
    <div className="rounded-[2rem] bg-surface p-5 sm:p-8">
      <div className="lg:ml-40">
        <div className="grid" style={{ gridTemplateColumns: `repeat(${n}, minmax(0, 1fr))` }}>
          {ribbon.days.map((d, i) => {
            const [, wd, day, month] = short(d).match(/^(\S+), (\d+) (\S+)$/) ?? [];
            const show = i % every === 0;
            return (
              <p key={d} className="whitespace-nowrap text-[13px] leading-tight text-muted">
                {show && (
                  <>
                    <span className="max-sm:hidden">{wd}</span>
                    <span className="block text-[17px] font-semibold text-ink tabular">{day}</span>
                    {(i === 0 || day === "1") && <span>{month}</span>}
                  </>
                )}
              </p>
            );
          })}
        </div>
      </div>
      <div className="mt-4 space-y-3 lg:space-y-2">
        {ribbon.lanes.map((lane, row) => {
          const Icon = CHAPTER_ICON[lane.key] ?? Ticket;
          return (
            <div key={lane.key} className="lg:grid lg:grid-cols-[10rem_1fr] lg:items-center">
              <p className="mb-1.5 flex items-center gap-2 text-[14px] font-medium lg:mb-0">
                <Icon className="h-4 w-4 text-muted" aria-hidden /> {lane.label}
              </p>
              <div className="relative h-11 rounded-xl" style={{ backgroundImage: "linear-gradient(90deg, rgb(0 0 0 / .07) 1px, transparent 1px)", backgroundSize: `${100 / n}% 100%` }}>
                {lane.bars.map((b, i) => (
                  <button
                    key={`${b.id}-${i}`}
                    type="button"
                    onClick={() => onGo?.(lane.id)}
                    title={b.title}
                    style={{ left: `${b.left}%`, width: `${b.width}%`, "--d": `${row * 90 + i * 60}ms` } as React.CSSProperties}
                    className={cn("ribbon-bar absolute inset-y-0.5 overflow-hidden rounded-[0.65rem] text-left text-[14px] font-semibold transition hover:brightness-110", b.width >= 14 ? "px-1 sm:px-3.5" : "px-0", b.width >= 30 && "px-3", lane.key === "FLIGHT" ? "bg-accent text-accent-fg" : lane.key === "LODGING" ? "bg-ink text-white" : "bg-white text-ink ring-1 ring-inset ring-ink/15")}
                  >
                    <span className={cn("block truncate", b.width < 14 && "max-lg:sr-only", b.width < 30 && "max-sm:sr-only", b.width < 30 && b.width >= 6 && "lg:line-clamp-2 lg:whitespace-normal lg:px-2 lg:text-[13px] lg:leading-[1.15]", b.width < 6 && "sr-only")}>{b.title}</span>
                    {b.width < 30 && <Icon className={cn("mx-auto h-4 w-4", b.width >= 14 ? "sm:hidden" : b.width >= 6 && "lg:hidden")} aria-hidden />}
                  </button>
                ))}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function Chapter({ id, title, line, children, half, ownHead }: { id: string; title: string; line?: ReactNode; children: ReactNode; half?: boolean; /** No computador o conteúdo traz o próprio título. */ ownHead?: boolean }) {
  return (
    <section id={id} tabIndex={-1} aria-label={title} className={cn("outline-none mx-auto max-w-[110rem] scroll-mt-[calc(var(--store-top,72px)-2.75rem)] px-4 pt-20 sm:scroll-mt-[calc(var(--store-top,72px)-4rem)] sm:px-8 sm:pt-28", half && "lg:flex lg:w-full lg:flex-col lg:first:pr-2 lg:last:pl-2")}>
      <div className={cn("mb-8 flex flex-wrap items-end justify-between gap-x-10 gap-y-3 sm:mb-10 lg:mb-8", half && "lg:flex-nowrap", ownHead && "lg:hidden ", " ")}>
        <h2 className="chapter-title display text-[clamp(2.75rem,8vw,6rem)]">{title}</h2>
        {line && <p className="max-w-[36ch] pb-1 text-[17px] leading-snug text-muted">{line}</p>}
      </div>
      {children}
    </section>
  );
}
