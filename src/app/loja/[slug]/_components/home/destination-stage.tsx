"use client";

/**
 * "Para onde vamos?": um palco grande que troca de cidade. Foto inteira, hora de verdade no destino, distância
 * saindo de São Paulo, o voo desenhado e as polaroides que trocam a cena. Passa sozinho só enquanto está na
 * tela e ninguém está mexendo; com "reduzir movimento" ligado, só troca no clique.
 */
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { ArrowUpRight, Clock, Plane } from "lucide-react";
import { cn } from "@/components/ui";
import { photo, type PhotoKey } from "@/lib/images";

export type StageCity = { name: string; country: string; image: PhotoKey; tz: string; km: number; links: { label: string; href: string }[] };

const EVERY = 7000;
const TILT = ["-rotate-3", "rotate-2", "-rotate-1", "rotate-3", "-rotate-2", "rotate-1"];

const clock = (tz: string) => new Intl.DateTimeFormat("pt-BR", { hour: "2-digit", minute: "2-digit", timeZone: tz }).format(new Date());
const daypart = (tz: string) => {
  const h = Number(new Intl.DateTimeFormat("en-US", { hour: "numeric", hourCycle: "h23", timeZone: tz }).format(new Date()));
  return h < 5 ? "da madrugada" : h < 12 ? "da manhã" : h < 18 ? "da tarde" : "da noite";
};

function Flight({ city }: { city: StageCity }) {
  const d = "M8 62 Q 130 -22 252 62";
  return (
    <div key={city.name} className="w-[260px]">
      <svg viewBox="0 0 260 72" className="w-full overflow-visible" aria-hidden>
        <path d={d} fill="none" stroke="rgba(255,255,255,.35)" strokeWidth="2" strokeDasharray="2 7" strokeLinecap="round" />
        <path d={d} fill="none" stroke="var(--color-accent)" strokeWidth="3" strokeLinecap="round" pathLength={1} className="stage-route" />
        <circle cx="8" cy="62" r="5" fill="#fff" />
        <circle cx="252" cy="62" r="5" fill="var(--color-accent)" stroke="#fff" strokeWidth="2" />
        <g className="stage-plane" style={{ offsetPath: `path("${d}")` }}>
          <circle r="13" fill="#fff" />
          <path d="M-6 -1.2 L1 -1.2 L-2 -7 L.4 -7 L5 -1.2 L8 -1.2 Q9.6 0 8 1.2 L5 1.2 L.4 7 L-2 7 L1 1.2 L-6 1.2 L-7.6 3.4 L-9 3.4 L-8.2 0 L-9 -3.4 L-7.6 -3.4 Z" fill="#0a0a0b" />
        </g>
      </svg>
      <p className="mt-2 flex justify-between text-[12px] font-semibold text-white/90">
        <span>São Paulo</span>
        <span className="tabular text-white">{Math.round(city.km / 10) * 10 >= 1000 ? (Math.round(city.km / 10) * 10).toLocaleString("pt-BR") : Math.round(city.km)} km</span>
        <span>{city.name}</span>
      </p>
    </div>
  );
}

export function DestinationStage({ cities }: { cities: StageCity[] }) {
  const [i, setI] = useState(0);
  const [seen, setSeen] = useState<number[]>([0]);
  const [now, setNow] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [inView, setInView] = useState(false);
  const [chosen, setChosen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const city = cities[i];
  const auto = inView && !busy && !chosen;

  useEffect(() => {
    const tick = () => setNow(`${clock(city.tz)} ${daypart(city.tz)}`);
    tick();
    const t = setInterval(tick, 10_000);
    return () => clearInterval(t);
  }, [city.tz]);

  useEffect(() => {
    if (!root.current) return;
    const io = new IntersectionObserver(([e]) => setInView(e.isIntersecting), { threshold: 0.45 });
    io.observe(root.current);
    return () => io.disconnect();
  }, []);

  useEffect(() => {
    if (!auto || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const next = (i + 1) % cities.length;
    // a próxima foto já baixa antes da troca
    new Image().src = window.innerWidth <= 640 ? photo(cities[next].image, 800, 1250) : photo(cities[next].image, 1600, 980);
    const t = setTimeout(() => go(next), EVERY);
    return () => clearTimeout(t);
  }, [auto, i, cities]);

  function go(n: number) {
    setI(n);
    setSeen((s) => (s.includes(n) ? s : [...s, n]));
  }

  return (
    <div ref={root} onMouseEnter={() => setBusy(true)} onMouseLeave={() => setBusy(false)} onFocus={() => setBusy(true)} onBlur={() => setBusy(false)} className="relative">
      <div className="relative isolate flex min-h-[600px] flex-col justify-between overflow-hidden rounded-[2rem] bg-ink p-6 text-white sm:min-h-[min(700px,max(520px,calc(100svh-var(--store-top,72px)-28px)))] sm:rounded-[2.5rem] sm:p-10 lg:p-12">
        <div className="absolute inset-0 -z-20">
        {cities.map(
          (c, n) =>
            seen.includes(n) && (
              <picture key={c.name}>
                <source media="(max-width: 640px)" srcSet={photo(c.image, 800, 1250)} />
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={photo(c.image, 1600, 980)} alt="" loading="lazy" className={cn("absolute inset-0 h-full w-full object-cover transition-[opacity,scale] duration-[1.4s] ease-out", n === i ? "opacity-100 [scale:1.04]" : "opacity-0 [scale:1.14]")} />
              </picture>
            ),
        )}
        </div>
        <div aria-hidden className="absolute inset-0 -z-10 bg-[linear-gradient(to_top,rgba(0,0,0,.86)_0%,rgba(0,0,0,.42)_42%,rgba(0,0,0,.08)_70%,rgba(0,0,0,.5)_100%)]" />

        <div className="flex flex-wrap items-start justify-between gap-6">
          <h2 className="text-[clamp(1.5rem,2.4vw,2.1rem)] font-semibold tracking-[-0.035em]">Para onde vamos?</h2>
          <div className="max-sm:hidden">
            <Flight key={city.name} city={city} />
          </div>
        </div>

        <div className="lg:pr-[46%]">
          <p key={`t${i}`} className="stage-in flex h-6 items-center gap-2 text-[14px] font-semibold text-white/85">
            {now && (
              <>
                <Clock className="h-4 w-4" aria-hidden /> Agora são {now} por lá
              </>
            )}
          </p>
          <p key={`n${i}`} aria-live={chosen ? "polite" : "off"} className="stage-in mt-2 text-[clamp(3.4rem,10.5vw,9rem)] font-semibold leading-[0.84] tracking-[-0.065em] [--d:60ms]">
            {city.name}
          </p>
          <p key={`c${i}`} className="stage-in mt-4 flex items-center gap-2 whitespace-nowrap text-[14px] text-white/80 sm:text-[16px] [--d:120ms]">
            {city.country}
            <span className="inline-flex items-center gap-1.5 sm:hidden">
              · <Plane className="h-3.5 w-3.5" aria-hidden /> {Math.round(city.km).toLocaleString("pt-BR")} km de São Paulo
            </span>
          </p>
          <div key={`l${i}`} className="stage-in mt-6 flex flex-wrap gap-2 [--d:180ms]">
            {city.links.map((l, n) => (
              <Link key={l.label} href={l.href} className={cn("inline-flex h-12 items-center gap-2 rounded-full px-5 text-[15px] font-semibold transition active:scale-[0.97]", l.label === "Guia" && "max-sm:hidden", n === 0 ? "bg-accent text-accent-fg hover:brightness-110" : "bg-white/16 ring-1 ring-inset ring-white/30 backdrop-blur-md hover:bg-white hover:text-ink")}>
                {l.label} {n === 0 && <ArrowUpRight className="h-4 w-4" aria-hidden />}
              </Link>
            ))}
          </div>
          {/* espaço das polaroides no celular e no tablet */}
          <div className="h-[132px] lg:hidden" />
        </div>
      </div>

      <ul className="no-scrollbar absolute inset-x-0 bottom-0 flex items-end gap-3 overflow-x-auto rounded-b-[2rem] px-6 pb-6 pt-8 sm:px-10 lg:left-auto lg:right-8 lg:gap-0 lg:overflow-visible lg:px-0 lg:pb-10">
        {cities.map((c, n) => {
          const on = n === i;
          return (
            <li key={c.name} className={cn("shrink-0 transition-[translate,margin] duration-500 ease-out lg:-ml-6 lg:first:ml-0", on ? "z-10 -translate-y-3 lg:-translate-y-7" : "lg:hover:z-10 lg:hover:-translate-y-4")}>
              <button
                type="button"
                aria-pressed={on}
                aria-label={`${c.name}, ${c.country}`}
                onClick={() => {
                  setChosen(true);
                  go(n);
                }}
                className={cn("relative block w-[78px] rounded-[4px] bg-white p-1.5 pb-2 text-left shadow-[0_18px_34px_-14px_rgba(0,0,0,.75)] transition-[rotate,scale] duration-500 ease-out focus-visible:outline-3 focus-visible:outline-offset-3 focus-visible:outline-white lg:w-[122px] lg:p-2 lg:pb-3", on ? "rotate-0 lg:scale-110" : TILT[n % TILT.length])}
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={photo(c.image, 240, 280)} alt="" loading="lazy" className="aspect-[6/7] w-full object-cover" />
                <span className="mt-1.5 block truncate text-center text-[11px] font-semibold tracking-[-0.02em] text-ink lg:text-[14px]">{c.name}</span>
                {on && auto && <span key={i} aria-hidden className="stage-timer absolute inset-x-0 bottom-0 h-[3px] origin-left bg-accent" style={{ animationDuration: `${EVERY}ms` }} />}
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
