"use client";

/** Instalação em três passos, com o celular mostrando cada tela. A pessoa toca no passo e a tela muda. */
import { useEffect, useRef, useState } from "react";
import { Check, ChevronRight, QrCode, Radio, Smartphone } from "lucide-react";
import { cn } from "@/components/ui";
import { FakeQr } from "../../_components/fake-qr";
import { Phone } from "./phone";

const STEPS = [
  { icon: QrCode, title: "Receba o QR Code", text: "Ele aparece na página do pedido logo depois do pagamento. Um código para cada chip." },
  { icon: Smartphone, title: "Instale antes de viajar", text: "Com Wi-Fi, em Ajustes, Celular, Adicionar eSIM. No iPhone dá para instalar com um toque." },
  { icon: Radio, title: "Ligue quando pousar", text: "Ative o eSIM e os dados em roaming dele. A validade começa na primeira conexão lá." },
];

const row = "flex items-center justify-between gap-3 px-4 py-3 text-[13px]";
const Toggle = ({ on }: { on: boolean }) => (
  <span className={cn("flex h-6 w-10 rounded-full p-0.5", on ? "justify-end bg-success" : "bg-black/15")}>
    <span className="h-5 w-5 rounded-full bg-white shadow" />
  </span>
);

function Screen({ step }: { step: number }) {
  if (step === 0)
    return (
      <div className="flex h-full flex-col items-center px-5 pt-20 text-center">
        <p className="text-[19px] font-semibold tracking-[-0.03em]">Seu eSIM está pronto</p>
        <p className="mt-1 text-[13px] opacity-60">Aponte a câmera ou toque em instalar</p>
        <div className="relative mt-6 w-full overflow-hidden rounded-3xl bg-white p-5 shadow-sm">
          <FakeQr className="w-full" />
          <span className="scan-line absolute inset-x-3 top-3 h-1 rounded-full bg-accent shadow-[0_0_18px_4px_var(--color-accent)]" />
        </div>
        <span className="mt-6 flex h-11 w-full items-center justify-center rounded-full bg-[#0a0a0b] text-[14px] font-semibold text-white">Instalar neste celular</span>
      </div>
    );
  if (step === 1)
    return (
      <div className="px-4 pt-16">
        <p className="px-1 text-[22px] font-semibold tracking-[-0.03em]">Celular</p>
        <div className="mt-4 divide-y divide-black/5 rounded-2xl bg-white">
          <p className={row}>
            <span className="font-semibold">Brasil</span> <span className="opacity-50">Chip físico</span>
          </p>
          <p className={row}>
            <span className="font-semibold text-accent-ink">Adicionar eSIM</span> <ChevronRight className="h-4 w-4 opacity-40" />
          </p>
        </div>
        <div className="mt-4 rounded-2xl bg-white p-5 text-center">
          <span className="mx-auto grid h-12 w-12 place-items-center rounded-full bg-accent text-accent-fg">
            <Smartphone className="h-6 w-6" />
          </span>
          <p className="mt-3 text-[15px] font-semibold">Instalando eSIM</p>
          <span className="mt-4 block h-1.5 overflow-hidden rounded-full bg-black/10">
            <span className="install-bar block h-full rounded-full bg-accent" />
          </span>
          <p className="mt-3 text-[12px] opacity-60">Leva um ou dois minutos</p>
        </div>
      </div>
    );
  return (
    <div className="px-4 pt-16">
      <p className="px-1 text-[22px] font-semibold tracking-[-0.03em]">Celular</p>
      <p className="mt-5 px-1 text-[12px] font-semibold opacity-55">Viagem (eSIM)</p>
      <div className="mt-1.5 divide-y divide-black/5 rounded-2xl bg-white">
        <p className={row}>
          Dados celulares <Toggle on />
        </p>
        <p className={row}>
          Roaming de dados <Toggle on />
        </p>
      </div>
      <p className="mt-5 px-1 text-[12px] font-semibold opacity-55">Brasil (chip físico)</p>
      <div className="mt-1.5 rounded-2xl bg-white">
        <p className={row}>
          Roaming de dados <Toggle on={false} />
        </p>
      </div>
      <p className="mt-5 flex items-center gap-2.5 rounded-2xl bg-success/12 px-4 py-3.5 text-[13px] font-semibold text-success">
        <Check className="h-4 w-4" strokeWidth={3} /> Conectado
      </p>
    </div>
  );
}

export function InstallSteps() {
  const [step, setStep] = useState(0);
  const touched = useRef(false);
  const root = useRef<HTMLDivElement>(null);
  // mostra os três passos uma vez quando o bloco aparece; tocou, a pessoa manda
  useEffect(() => {
    const el = root.current;
    if (!el || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const timers: ReturnType<typeof setTimeout>[] = [];
    const io = new IntersectionObserver(
      ([e]) => {
        if (!e.isIntersecting) return;
        io.disconnect();
        [1, 2].forEach((s) => timers.push(setTimeout(() => !touched.current && setStep(s), s * 2600)));
      },
      { threshold: 0.6 },
    );
    io.observe(el);
    return () => {
      io.disconnect();
      timers.forEach(clearTimeout);
    };
  }, []);

  return (
    <div ref={root} className="grid items-center gap-10 overflow-hidden rounded-[2rem] bg-brand-50 px-6 pt-10 sm:rounded-[2.5rem] sm:px-12 lg:grid-cols-[1.15fr_1fr] lg:px-16 lg:pt-0">
      <div className="lg:py-16">
        <h2 className="text-[clamp(2rem,4vw,3.25rem)] font-semibold leading-[1.02] tracking-[-0.045em] text-ink">Instala no sofá. Usa quando pousar.</h2>
        <ol className="mt-8 space-y-2">
          {STEPS.map((s, i) => (
            <li key={s.title}>
              <button
                type="button"
                aria-pressed={i === step}
                onClick={() => {
                  touched.current = true;
                  setStep(i);
                }}
                className={cn("flex w-full items-start gap-4 rounded-[1.5rem] p-4 text-left transition duration-300 sm:p-5", i === step ? "bg-white shadow-[0_24px_44px_-32px_rgba(10,10,20,.45)]" : "hover:bg-white/50")}
              >
                <span className={cn("grid h-11 w-11 shrink-0 place-items-center rounded-2xl transition", i === step ? "bg-accent text-accent-fg" : "bg-white text-ink")} aria-hidden>
                  <s.icon className="h-5 w-5" />
                </span>
                <span>
                  <span className="block text-[18px] font-semibold tracking-[-0.03em] text-ink">
                    {i + 1}. {s.title}
                  </span>
                  <span className="mt-1 block max-w-md text-[15px] leading-relaxed text-ink/70">{s.text}</span>
                </span>
              </button>
            </li>
          ))}
        </ol>
      </div>
      <div className="relative mx-auto h-[430px] w-[270px] lg:h-[560px] lg:w-[300px] lg:self-end">
        <Phone light time="09:41" className="absolute inset-x-0 top-0 w-full lg:top-10">
          <div key={step} className="screen-in absolute inset-0">
            <Screen step={step} />
          </div>
        </Phone>
      </div>
    </div>
  );
}
