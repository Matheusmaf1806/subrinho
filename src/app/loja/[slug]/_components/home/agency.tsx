/** A agência por trás da loja: quem atende, como a compra funciona (só o que o sistema cumpre) e o WhatsApp. */
import { BadgeCheck, CreditCard, MessageCircle, Smartphone } from "lucide-react";
import { fit, photo } from "@/lib/images";

export function Agency({ name, whatsapp, max, pix, className = "" }: { name: string; whatsapp: string | null; max: number; pix: boolean; className?: string }) {
  const steps = [
    { icon: BadgeCheck, title: "A gente confere antes", text: "Preço e disponibilidade são consultados de novo antes de cobrar." },
    { icon: CreditCard, title: `Você paga em até ${max}x`, text: pix ? "Sem juros no cartão, ou no Pix com o menor preço." : "Sem juros no cartão, em todos os produtos." },
    { icon: Smartphone, title: "Recebe no celular", text: "Ingressos e reservas ficam na página do seu pedido." },
  ];
  return (
    <section aria-labelledby="agencia" className={`mx-auto max-w-[1440px] px-4 sm:px-8 ${className}`}>
      <div className="grid overflow-hidden rounded-card bg-surface lg:grid-cols-2">
        <div className="relative isolate flex min-h-[320px] flex-col justify-end overflow-hidden bg-ink p-6 text-white sm:min-h-[400px] sm:p-10">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img {...fit(photo("planeWing", 1000, 800), "(max-width: 1023px) 100vw, 690px", 1280)} alt="" loading="lazy" className="absolute inset-0 -z-20 h-full w-full object-cover" />
          <div aria-hidden className="absolute inset-0 -z-10 bg-[linear-gradient(to_top,rgba(0,0,0,.86),rgba(0,0,0,.5)_55%,rgba(0,0,0,.1))]" />
          <h2 id="agencia" className="max-w-[13ch] text-balance text-[clamp(2.4rem,4.2vw,4rem)] font-semibold leading-[0.98] tracking-[-0.04em]">
            {whatsapp ? "Gente de verdade do outro lado." : "Viajar é bom. Comprar também devia ser."}
          </h2>
          <p className="mt-4 max-w-md text-[17px] leading-relaxed text-white/90">{whatsapp ? `Conte o destino e as datas. A ${name} monta a viagem com você, pelo WhatsApp.` : `Na ${name}, você sabe o que está comprando antes de pagar.`}</p>
        </div>
        <div className="flex flex-col justify-center gap-7 p-6 sm:p-10">
          <h3 className="sr-only">Como funciona a compra</h3>
          <ol className="space-y-6">
            {steps.map((s) => (
              <li key={s.title} className="flex gap-4">
                <span aria-hidden className="grid h-12 w-12 shrink-0 place-items-center rounded-full bg-accent text-accent-fg">
                  <s.icon className="h-6 w-6" />
                </span>
                <div>
                  <p className="text-[1.25rem] font-semibold leading-tight tracking-[-0.02em] text-ink">{s.title}</p>
                  <p className="mt-1 text-[16px] leading-snug text-muted">{s.text}</p>
                </div>
              </li>
            ))}
          </ol>
          {whatsapp && (
            <a href={`https://wa.me/${whatsapp.replace(/\D/g, "")}`} target="_blank" rel="noreferrer" className="inline-flex h-14 items-center justify-center gap-2.5 rounded-full bg-accent px-7 text-[17px] font-semibold text-accent-fg transition hover:brightness-110 sm:self-start">
              <MessageCircle className="h-5 w-5" aria-hidden /> Falar no WhatsApp
            </a>
          )}
        </div>
      </div>
    </section>
  );
}
