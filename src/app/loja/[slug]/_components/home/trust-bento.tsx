"use client";

/**
 * O que a loja promete, em três peças que a pessoa mexe: cartão de embarque com simulador de parcelas, uma
 * conversa de exemplo com a agência e a conferência antes de cobrar (com o carimbo caindo).
 */
import { useEffect, useRef, useState } from "react";
import { BadgeCheck, Check, FileText, Plane } from "lucide-react";
import { cn } from "@/components/ui";
import { photo } from "@/lib/images";
import { RubberStamp } from "../journal";

const brl = (n: number, cents = true) => n.toLocaleString("pt-BR", { style: "currency", currency: "BRL", ...(cents ? {} : { maximumFractionDigits: 0 }) });

/** Liga quando a peça chega na tela (uma vez só). */
function useSeen<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    if (!ref.current) return;
    const io = new IntersectionObserver(
      ([e]) => {
        if (e.isIntersecting) {
          setSeen(true);
          io.disconnect();
        }
      },
      { threshold: 0.4 },
    );
    io.observe(ref.current);
    return () => io.disconnect();
  }, []);
  return { ref, seen };
}

function BoardingPass({ max }: { max: number }) {
  const [total, setTotal] = useState(6000);
  const [n, setN] = useState(max);
  const card = useRef<HTMLDivElement>(null);
  const tilt = (e: React.PointerEvent) => {
    const el = card.current;
    if (!el || e.pointerType !== "mouse" || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const b = el.getBoundingClientRect();
    const [x, y] = [(e.clientX - b.left) / b.width, (e.clientY - b.top) / b.height];
    el.style.setProperty("--rx", `${(0.5 - y) * 5}deg`);
    el.style.setProperty("--ry", `${(x - 0.5) * 6}deg`);
    el.style.setProperty("--gx", `${x * 100}%`);
    el.style.setProperty("--gy", `${y * 100}%`);
  };
  const rest = () => ["--rx", "--ry"].forEach((k) => card.current?.style.setProperty(k, "0deg"));
  const each = total / n;
  return (
    <div className="h-full [perspective:1400px]" onPointerMove={tilt} onPointerLeave={rest}>
      <div ref={card} className="ticket relative flex h-full flex-col overflow-hidden rounded-[2rem] bg-ink text-white transition-transform duration-300 ease-out [transform:rotateX(var(--rx,0deg))_rotateY(var(--ry,0deg))]">
        <div aria-hidden className="pointer-events-none absolute inset-0 bg-[radial-gradient(520px_circle_at_var(--gx,82%)_var(--gy,10%),color-mix(in_oklab,var(--color-accent)_42%,transparent),transparent_70%)]" />
        <div className="grain pointer-events-none absolute inset-0 opacity-20 mix-blend-overlay" aria-hidden />
        <div className="relative flex flex-1 flex-col justify-between gap-10 p-7 sm:p-10">
          <div className="flex items-start justify-between gap-4">
            <h3 className="text-[clamp(1.6rem,2.6vw,2.25rem)] font-semibold leading-[1.02] tracking-[-0.04em]">
              A viagem cabe no mês.
            </h3>
            <Plane className="mt-1 h-6 w-6 shrink-0" aria-hidden />
          </div>
          <div aria-live="polite">
            <p className="flex items-baseline gap-3 whitespace-nowrap tabular">
              <span className="text-[clamp(1.6rem,3vw,2.6rem)] font-semibold tracking-[-0.04em] text-white/60">{n}x</span>
              <span className="text-[clamp(2.7rem,6.6vw,5.75rem)] font-semibold leading-[0.85] tracking-[-0.065em]">{brl(each)}</span>
            </p>
            <p className="mt-4 text-[16px] text-white/70">
              {n === 1 ? "À vista no cartão" : "Sem juros no cartão"}, em uma viagem de <strong className="font-semibold text-white tabular">{brl(total, false)}</strong>
            </p>
          </div>
          <div className="grid gap-5 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center sm:gap-8">
            <input
              type="range"
              aria-label="Valor da viagem"
              aria-valuetext={brl(total, false)}
              min={1000}
              max={30000}
              step={500}
              value={total}
              onChange={(e) => setTotal(Number(e.target.value))}
              className="pass-range w-full"
              style={{ "--at": `${((total - 1000) / 29000) * 100}%` } as React.CSSProperties}
            />
            <div className="flex gap-1.5" role="group" aria-label="Parcelas">
              {[...new Set([1, Math.max(2, Math.round(max / 3)), Math.max(2, Math.round(max / 2)), max])].map((k) => (
                <button key={k} type="button" aria-pressed={n === k} onClick={() => setN(k)} className={cn("h-11 min-w-12 rounded-full px-3 text-[14px] font-semibold transition", n === k ? "bg-white text-ink" : "bg-white/12 text-white hover:bg-white/22")}>
                  {k}x
                </button>
              ))}
            </div>
          </div>
        </div>
        <div className="relative flex h-[92px] items-center border-t-2 border-dashed border-white/20 px-7 sm:px-10">
          <div className="flex w-full items-center justify-between gap-4">
            <p className="text-[13px] leading-snug text-white/60">
              Simulação. Vale para todos os produtos, <br className="max-sm:hidden" />
              em até {max}x sem juros.
            </p>
            <div className="h-10 w-28 shrink-0 bg-[repeating-linear-gradient(90deg,rgba(255,255,255,0.85)_0_2px,transparent_2px_5px,rgba(255,255,255,0.85)_5px_6px,transparent_6px_9px)] opacity-80" aria-hidden />
          </div>
        </div>
      </div>
    </div>
  );
}

function Chat({ store }: { store: string }) {
  const { ref, seen } = useSeen<HTMLDivElement>();
  const msgs = [
    { me: true, text: "Oi! Queria ir para Orlando com as crianças em julho." },
    { me: false, text: "Que viagem boa! São quantas pessoas e quantos dias?" },
    { me: true, text: "Quatro pessoas, dez dias." },
    { me: false, text: "Perfeito. Montei tudo aqui, dá uma olhada:" },
  ];
  const at = (i: number) => ({ "--d": `${200 + i * 650}ms` }) as React.CSSProperties;
  return (
    <div ref={ref} data-on={seen || undefined} className="chat relative flex h-full min-h-[520px] flex-col overflow-hidden rounded-[2rem] bg-brand-50 p-5 sm:p-7">
      <div className="grid-paper pointer-events-none absolute inset-0" aria-hidden />
      <h3 className="relative px-1 text-[clamp(1.6rem,2.6vw,2.25rem)] font-semibold leading-[1.02] tracking-[-0.04em] text-ink">Gente de verdade do outro lado.</h3>
      <div className="relative mt-6 flex flex-1 flex-col rounded-[1.5rem] bg-white p-4 shadow-[0_30px_60px_-40px_rgba(10,10,20,.5)]">
        <div className="flex items-center gap-3 border-b border-line pb-3">
          <span aria-hidden className="grid h-9 w-9 place-items-center rounded-full bg-accent text-[14px] font-semibold text-accent-fg">{store.charAt(0).toUpperCase()}</span>
          <p className="min-w-0 leading-tight">
            <span className="block truncate text-[15px] font-semibold tracking-[-0.02em] text-ink">{store}</span>
            <span className="text-[12px] text-muted">Exemplo de conversa</span>
          </p>
        </div>
        <div className="flex flex-1 flex-col justify-center gap-2.5 pt-4">
          {msgs.map((m, i) => (
            <p key={i} style={at(i)} className={cn("chat-msg max-w-[84%] rounded-[1.15rem] px-3.5 py-2.5 text-[14px] leading-snug", m.me ? "self-end rounded-br-md bg-ink text-white" : "self-start rounded-bl-md bg-surface text-ink")}>
              {m.text}
            </p>
          ))}
          <div style={at(4)} className="chat-msg w-[84%] self-start overflow-hidden rounded-[1.15rem] rounded-bl-md bg-surface p-2">
            <div className="grid h-[118px] grid-cols-3 gap-1.5" aria-hidden>
              {(["villaPool", "castle2", "phoneTrevi"] as const).map((k) => (
                // eslint-disable-next-line @next/next/no-img-element
                <img key={k} src={photo(k, 260, 260)} alt="" loading="lazy" className="h-full w-full rounded-xl object-cover" />
              ))}
            </div>
            <p className="flex items-center gap-2.5 px-1.5 pb-1 pt-2.5 leading-tight">
              <FileText className="h-5 w-5 shrink-0 text-accent-ink" aria-hidden />
              <span>
                <span className="block text-[14px] font-semibold text-ink">Orçamento Orlando</span>
                <span className="text-[12px] text-muted">Casa, ingressos e chip em um link só</span>
              </span>
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}

function Checked({ pix }: { pix: boolean }) {
  const { ref, seen } = useSeen<HTMLDivElement>();
  const [again, setAgain] = useState(0);
  const steps = ["Preço conferido", "Disponibilidade conferida", pix ? "Aí sim, você paga no Pix ou no cartão" : "Aí sim, você paga"];
  return (
    <div ref={ref} data-on={seen || undefined} onMouseEnter={() => setAgain((x) => x + 1)} className="checked relative grid h-full overflow-hidden rounded-[2rem] bg-surface p-7 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center sm:gap-6 sm:p-10">
      <div className="grid-paper grid-paper-ink pointer-events-none absolute inset-0" aria-hidden />
      <div className="relative">
        <h3 className="text-[clamp(1.6rem,2.6vw,2.25rem)] font-semibold leading-[1.02] tracking-[-0.04em] text-ink">Primeiro a gente confere. Depois cobra.</h3>
        <ul className="mt-6 space-y-3">
          {steps.map((s, i) => (
            <li key={s} style={{ "--d": `${200 + i * 380}ms` } as React.CSSProperties} className="flex items-center gap-3 text-[16px] font-medium text-ink">
              <span aria-hidden className="check-pop grid h-7 w-7 shrink-0 place-items-center rounded-full bg-accent text-accent-fg">
                {i === 2 ? <BadgeCheck className="h-4 w-4" /> : <Check className="h-4 w-4" strokeWidth={3} />}
              </span>
              {s}
            </li>
          ))}
        </ul>
      </div>
      <div key={again} className="stamp-slam relative max-sm:mb-3 max-sm:mt-10 max-sm:justify-self-center" style={{ "--d": again ? "0ms" : "1450ms" } as React.CSSProperties}>
        <RubberStamp top="Preço e vaga" main="Conferido" bottom="antes de cobrar" className="scale-110 text-accent-ink opacity-90 mix-blend-multiply" />
      </div>
    </div>
  );
}

export function TrustBento({ store, max, pix }: { store: string; max: number; pix: boolean }) {
  return (
    <div className="grid gap-4 lg:grid-cols-12 lg:grid-rows-[auto_auto]">
      <div data-reveal className="lg:col-span-7">
        <BoardingPass max={max} />
      </div>
      <div data-reveal style={{ "--i": 1 } as React.CSSProperties} className="lg:col-span-5 lg:row-span-2">
        <Chat store={store} />
      </div>
      <div data-reveal style={{ "--i": 2 } as React.CSSProperties} className="lg:col-span-7">
        <Checked pix={pix} />
      </div>
    </div>
  );
}
