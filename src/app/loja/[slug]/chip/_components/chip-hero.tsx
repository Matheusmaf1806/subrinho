"use client";

/**
 * Abertura da página do chip: o globo voa do Brasil até o destino e o celular "acorda" conectado, com a
 * hora de verdade daquele lugar. Sem destino escolhido passa por seis lugares sozinho (dá para pausar e
 * escolher); com destino, fica nele.
 */
import Link from "next/link";
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { ArrowRight, MessageCircle, Pause, Play, Signal } from "lucide-react";
import { cn } from "@/components/ui";
import { fit, photo } from "@/lib/images";
import { PLACES, TOUR, type Place } from "../_lib/places";
import { Phone } from "./phone";
import { SignalGlobe } from "./signal-globe";

const EVERY = 5200;

/** Hora e data no fuso do lugar, atualizadas a cada 10 s (só no navegador: o servidor não sabe "agora"). */
function useClock(tz: string | undefined) {
  const [now, setNow] = useState<Date | null>(null);
  useEffect(() => {
    const tick = () => setNow(new Date());
    tick();
    const id = setInterval(tick, 10_000);
    return () => clearInterval(id);
  }, []);
  if (!now) return { time: "", date: "" };
  return {
    time: now.toLocaleTimeString("pt-BR", { timeZone: tz, hour: "2-digit", minute: "2-digit" }),
    date: now.toLocaleDateString("pt-BR", { timeZone: tz, weekday: "long", day: "numeric", month: "long" }),
  };
}

function LockScreen({ place, label, online }: { place: Place | null; label: string; online: boolean }) {
  const { time, date } = useClock(place?.tz);
  return (
    <Phone time={time} className="relative h-full">
      <div key={label} className="absolute inset-0">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img {...fit(photo(place?.image ?? "planeWing", 480, 990), "240px", 640)} alt="" fetchPriority="high" className="phone-photo absolute inset-0 h-full w-full object-cover" />
        <div className="absolute inset-0 bg-[linear-gradient(rgba(0,0,0,.45),rgba(0,0,0,.05)_40%,rgba(0,0,0,.35))]" />
        <div className="absolute inset-x-0 top-[13%] text-center [text-shadow:0_2px_14px_rgba(0,0,0,.4)]">
          <p className="text-[5.1cqw] font-medium first-letter:uppercase">{date}</p>
          <p className="mt-0.5 text-[26cqw] font-semibold leading-none tracking-[-0.05em] tabular">{time}</p>
        </div>
        <div className={cn("absolute inset-x-2.5 bottom-7 space-y-2", !online && "hidden")}>
          <Notice delay={1700} icon={<Signal className="h-4 w-4" />} tone="bg-accent text-accent-fg" title={place ? `Conectado em ${place.city}` : "Conectado"} text="Internet do eSIM ligada" />
          <Notice delay={2300} icon={<MessageCircle className="h-4 w-4" />} tone="bg-[#1fa855] text-white" title="Família" text="Chegou bem? Manda foto!" />
        </div>
      </div>
    </Phone>
  );
}

function Notice({ icon, tone, title, text, delay }: { icon: ReactNode; tone: string; title: string; text: string; delay: number }) {
  return (
    <div className="phone-notice flex items-center gap-[3.5cqw] rounded-[1.1rem] bg-white/85 p-[3.5cqw] text-[#0a0a0b] backdrop-blur-xl" style={{ "--d": `${delay}ms` } as CSSProperties}>
      <span className={cn("grid size-[13.5cqw] shrink-0 place-items-center rounded-[.65rem]", tone)}>{icon}</span>
      <span className="min-w-0 leading-tight">
        <span className="block truncate text-[5.1cqw] font-semibold">{title}</span>
        <span className="block truncate text-[4.7cqw] opacity-70">{text}</span>
      </span>
    </div>
  );
}

export function ChipHero({ base, focus, title, subtitle, children }: { base: string; /** Destino buscado; sem ele, o passeio pelos lugares. */ focus?: { label: string; place: Place | null; /** Tem plano para lá: só então o celular aparece conectado. */ online: boolean }; title: string; subtitle: ReactNode; children: ReactNode }) {
  const [i, setI] = useState(0);
  const [playing, setPlaying] = useState(true);
  const root = useRef<HTMLElement>(null);
  const tour = !focus;
  const place = focus ? focus.place : TOUR[i];

  useEffect(() => {
    if (!tour || !playing || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const id = setInterval(() => {
      const r = root.current?.getBoundingClientRect();
      // fora da tela ou com a aba escondida, o passeio espera
      if (r && r.bottom > 0 && !document.hidden) setI((n) => (n + 1) % TOUR.length);
    }, EVERY);
    return () => clearInterval(id);
  }, [tour, playing]);

  return (
    <section ref={root} data-cover="" className="relative z-20">
      <div className={cn("relative isolate overflow-hidden bg-ink pt-[var(--store-top,var(--top0))] text-white", tour ? "lg:h-[clamp(620px,calc(100svh-40px),860px)]" : "lg:h-[470px]")}>
        {/* clarão na cor da agência atrás do globo */}
        <div aria-hidden className="absolute right-[8%] top-1/2 -z-20 h-[620px] w-[620px] -translate-y-1/2 rounded-full bg-accent opacity-25 blur-[120px]" />
        <div className="mx-auto grid h-full max-w-[1440px] lg:grid-cols-[1.02fr_1fr]">
          <div className={cn("relative z-10 flex flex-col justify-center px-4 pt-10 sm:px-8 lg:pb-24", tour ? "lg:pt-6" : "pb-4 lg:pt-4")}>
            <h1 className={cn("display [text-wrap:balance]", tour ? "text-[clamp(3.6rem,min(8.6vw,17svh),8.5rem)] !leading-[0.88]" : "text-[clamp(2.6rem,5vw,4.6rem)]")}>{title}</h1>
            <p className="mt-5 max-w-[30rem] text-[17px] leading-relaxed text-white/85 sm:text-[19px]">{subtitle}</p>
            {tour && place && (
              <>
                <Link href={`${base}?destino=${encodeURIComponent(place.name)}`} className="shine mt-7 inline-flex h-14 w-fit items-center gap-2.5 rounded-full bg-accent px-7 text-[16px] font-semibold text-accent-fg transition hover:brightness-110">
                  Planos para {place.name} <ArrowRight className="h-5 w-5" aria-hidden />
                </Link>
                <div className="mt-7 flex items-center gap-1.5 max-lg:hidden">
                  <button type="button" onClick={() => setPlaying((v) => !v)} aria-label={playing ? "Pausar o passeio" : "Continuar o passeio"} className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-white/10 transition hover:bg-white/20">
                    {playing ? <Pause className="h-4 w-4" aria-hidden /> : <Play className="h-4 w-4" aria-hidden />}
                  </button>
                  {TOUR.map((p, k) => (
                    <button
                      key={p.name}
                      type="button"
                      aria-pressed={k === i}
                      onClick={() => {
                        setI(k);
                        setPlaying(false);
                      }}
                      className={cn("h-9 whitespace-nowrap rounded-full px-3 text-[15px] font-semibold transition", k === i ? "bg-white text-ink" : "text-white/75 hover:text-white")}
                    >
                      {p.city}
                    </button>
                  ))}
                </div>
              </>
            )}
          </div>
          <div className={cn("relative", tour ? "h-[500px] sm:h-[540px] lg:h-full" : "h-[250px] lg:h-full")}>
            <SignalGlobe
              to={place}
              others={PLACES}
              className={cn("absolute left-1/2 top-1/2 -z-10 aspect-square lg:[mask-image:linear-gradient(to_right,transparent,#000_14%)] -translate-x-1/2 -translate-y-1/2", tour ? "w-[600px] max-lg:top-[56%] sm:w-[700px] lg:left-[54%] lg:w-[860px]" : "w-[440px] max-lg:top-[88%] lg:left-[54%] lg:w-[680px]")}
            />
            <div className={cn("absolute left-1/2 -translate-x-1/2 lg:left-auto lg:right-[13%] lg:translate-x-0", tour ? "top-8 h-[408px] sm:h-[430px] rotate-[4deg] lg:top-9 lg:h-[calc(100%-100px)]" : "top-6 h-[470px] rotate-[4deg] lg:top-9 lg:h-[520px]")}>
              <LockScreen place={place} label={focus?.label ?? place!.name} online={focus?.online ?? true} />
            </div>
          </div>
        </div>
      </div>
      <div className="relative z-10 mx-auto -mt-14 max-w-[1120px] px-3 sm:-mt-10 sm:px-8">{children}</div>
    </section>
  );
}
