"use client";

/**
 * Abertura do orçamento: o cliente está no avião, a persiana sobe e o destino aparece. Rolando, ele
 * atravessa a janela. Quem pediu menos movimento (ou imprime) vê direto a foto com o título.
 */
import { ChevronDown } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { glideTo, jumpTo, START } from "./jump";
import { CabinWall } from "./plane-window";
import { lastSeen } from "./trip-nav";
import { useStageProgress } from "./use-stage";

type Props = { token: string; cover: string; name: string; by: string; title: string; facts: [string, string][]; paid: boolean };

const ramp = (v: number, a: number, b: number) => Math.min(1, Math.max(0, (v - a) / (b - a)));

export function Opening({ token, cover, name, by, title, facts, paid }: Props) {
  const root = useRef<HTMLElement>(null);
  const [closed, setClosed] = useState(false);
  // quem volta retoma de onde parou, sem repetir a abertura
  const [back, setBack] = useState<{ id: string; label: string } | null>(null);
  useEffect(() => {
    const id = lastSeen(token);
    const label = id && document.getElementById(id)?.getAttribute("aria-label");
    if (id && label) setBack({ id, label: id === "reservar" ? "Ir para o total" : `Continuar em ${label}` });
  }, [token]);
  useStageProgress(root, (p, el) => {
    // zoom em progressão geométrica: a velocidade parece constante, como andar até a janela
    const go = ramp(p, 0, 0.72);
    el.style.setProperty("--zoom", String(6 ** (go * go * (3 - 2 * go))));
    el.style.setProperty("--wall", String(1 - ramp(p, 0.56, 0.72)));
    el.style.setProperty("--say", String(1 - ramp(p, 0.02, 0.2)));
    el.style.setProperty("--title", String(ramp(p, 0.55, 0.8)));
    el.toggleAttribute("data-inside", p > 0.5);
  });
  // a paisagem se mexe um pouco com o mouse, como quem muda de posição na poltrona
  const look = (e: React.PointerEvent<HTMLElement>) => {
    if (e.pointerType !== "mouse") return;
    const b = e.currentTarget.getBoundingClientRect();
    e.currentTarget.style.setProperty("--lx", String((e.clientX - b.left) / b.width - 0.5));
    e.currentTarget.style.setProperty("--ly", String((e.clientY - b.top) / b.height - 0.5));
  };
  return (
    <section ref={root} data-opening aria-label="Abertura" className="opening relative">
      <div onPointerMove={look} className="opening-stage relative isolate overflow-hidden bg-ink text-white">
        <div className="opening-view absolute inset-0 -z-10">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={cover} alt="" fetchPriority="high" className="h-full w-full object-cover" />
        </div>
        <div className="opening-title absolute inset-0 flex flex-col justify-end">
          <div className="absolute inset-0 -z-10 bg-gradient-to-t from-black/85 via-black/25 to-black/20" aria-hidden />
          <div className="mx-auto w-full max-w-[110rem] px-5 pb-28 sm:px-12 sm:pb-16">
            <h1 className="display max-w-[12ch] text-[clamp(3.4rem,12vw,11rem)]">{title}</h1>
            <dl className="mt-7 flex flex-wrap gap-x-12 gap-y-4 sm:mt-10">
              {facts.map(([k, v]) => (
                <div key={k}>
                  <dt className="text-[14px] text-white/70">{k}</dt>
                  <dd className="text-[18px] font-semibold tracking-[-0.025em] sm:text-[24px]">{v}</dd>
                </div>
              ))}
            </dl>
          </div>
        </div>
        <div className="opening-cabin absolute inset-0">
          <div className="opening-wall absolute inset-0">
            <CabinWall closed={closed} />
          </div>
          <p className="opening-say cabin-text absolute inset-x-0 top-0 flex h-[25%] flex-col items-center justify-center px-5 text-center">
            <span className="display text-[clamp(2.1rem,4.6vw,4rem)]">{paid ? `${name}, a viagem é sua` : `${name}, olha lá fora`}</span>
          </p>
          <button type="button" onClick={() => setClosed((v) => !v)} aria-label={closed ? "Abrir a janela" : "Fechar a janela"} className="opening-pane absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-[45%] focus-visible:outline-2 focus-visible:outline-offset-[2.5rem] focus-visible:outline-ink" />
          <div className="opening-say cabin-text absolute inset-x-0 bottom-0 flex h-[25%] flex-col items-center justify-center gap-3 px-5 pb-[max(0px,env(safe-area-inset-bottom))] text-center">
            <p className="text-[16px] sm:text-[18px]">{by}</p>
            <div className="flex flex-wrap items-center justify-center gap-x-6">
            <button type="button" onClick={() => root.current && glideTo(root.current.getBoundingClientRect().bottom + window.scrollY - window.innerHeight, { time: 1600 })} className="inline-flex h-11 items-center gap-2 text-[16px] font-semibold">
              Entrar na viagem <ChevronDown className="cue h-5 w-5" />
            </button>
            <button type="button" onClick={() => jumpTo(back?.id ?? START)} className="inline-flex h-11 items-center text-[16px] underline decoration-current/30 underline-offset-[6px] hover:decoration-current">
              {back ? back.label : "Ver o que está incluído"}
            </button>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
