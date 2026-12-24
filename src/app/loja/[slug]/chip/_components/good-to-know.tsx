/** Dúvidas que travam a compra do chip: o número do Brasil, se o celular aceita e as perguntas comuns. */
import { Faq, type FaqItem } from "../../_components/faq";
import { MessageCircle, Phone as PhoneIcon, Smartphone } from "lucide-react";

export function GoodToKnow({ faq }: { faq: FaqItem[] }) {
  return (
    <>
      <section className="mt-24 grid gap-4 lg:grid-cols-[1.25fr_1fr]" aria-label="Antes de comprar">
        <div className="relative overflow-hidden rounded-[2rem] bg-ink p-7 text-white sm:p-10" data-reveal>
          <h2 className="max-w-md text-[clamp(1.9rem,3.4vw,2.75rem)] font-semibold leading-[1.04] tracking-[-0.045em]">Seu número e seu WhatsApp continuam os mesmos.</h2>
          <p className="mt-4 max-w-lg text-[16px] leading-relaxed text-white/75">O chip do Brasil fica no aparelho. O eSIM entra ao lado dele e cuida só da internet.</p>
          <dl className="mt-9 grid gap-3 sm:grid-cols-2" >
            <div className="rounded-[1.5rem] bg-white/10 p-5">
              <dt className="flex items-center gap-2.5 text-[15px] font-semibold">
                <PhoneIcon className="h-4 w-4" aria-hidden /> Chip do Brasil
              </dt>
              <dd className="mt-2 text-[15px] leading-relaxed text-white/75">Guarda o seu número. Deixe o roaming dele desligado para a operadora não cobrar.</dd>
            </div>
            <div className="rounded-[1.5rem] bg-accent p-5 text-accent-fg">
              <dt className="flex items-center gap-2.5 text-[15px] font-semibold">
                <MessageCircle className="h-4 w-4" aria-hidden /> eSIM da viagem
              </dt>
              <dd className="mt-2 text-[15px] leading-relaxed">Mapas, fotos e WhatsApp com o número de sempre, na rede de lá.</dd>
            </div>
          </dl>
        </div>
        <div className="flex flex-col rounded-[2rem] bg-surface p-7 sm:p-10" data-reveal>
          <h2 className="text-[clamp(1.6rem,2.6vw,2.1rem)] font-semibold leading-[1.08] tracking-[-0.04em] text-ink">Seu celular aceita eSIM? Descubra em 5 segundos.</h2>
          <p className="mt-6 rounded-[1.5rem] bg-white py-6 text-center text-[clamp(2.6rem,5vw,3.6rem)] font-semibold leading-none tracking-[0.02em] text-ink tabular">*#06#</p>
          <p className="mt-5 text-[15px] leading-relaxed text-ink/80">
            Digite como se fosse ligar. Apareceu um número <strong className="font-semibold text-ink">EID</strong>? Aceita.
          </p>
          <p className="mt-auto flex items-start gap-2.5 pt-5 text-[14px] leading-relaxed text-muted">
            <Smartphone className="mt-0.5 h-4 w-4 shrink-0" aria-hidden /> Em geral, do iPhone XS, Galaxy S20 e Pixel 3 em diante. O aparelho precisa estar desbloqueado de operadora.
          </p>
        </div>
      </section>

      <Faq title="Perguntas de quem vai viajar" mark="vai viajar" items={faq} className="mt-24 !px-0" />
    </>
  );
}
