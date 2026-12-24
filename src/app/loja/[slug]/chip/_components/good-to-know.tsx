/** Dúvidas que travam a compra do chip: o número do Brasil, se o celular aceita e as perguntas comuns. */
import Link from "next/link";
import { ChevronDown, MessageCircle, Phone as PhoneIcon, Smartphone } from "lucide-react";

const FAQ = (cancelHref: string) => [
  { q: "Quando os dias começam a contar?", a: "Na primeira conexão no destino, e não na compra. Pode instalar dias antes, em casa, sem gastar nada do plano." },
  { q: "Posso usar em mais de um celular?", a: "Cada eSIM funciona em um aparelho. Para a família, aumente a quantidade de chips. Nos planos que compartilham internet, dá para ligar o roteador do celular e conectar os outros." },
  { q: "E se a internet acabar no meio da viagem?", a: "Compre outro plano aqui e instale por Wi-Fi. O QR Code novo chega logo depois do pagamento." },
  { q: "Vou passar por vários países. Preciso de um chip para cada um?", a: "Não. Busque a região, como Europa, e escolha um plano que cubra todos. A lista de países aparece em cada plano." },
  {
    q: "Posso cancelar?",
    a: (
      <>
        Depende da regra de cada plano. Veja a página de{" "}
        <Link href={cancelHref} className="font-semibold text-ink underline underline-offset-4">
          cancelamento e reembolso
        </Link>{" "}
        antes de comprar.
      </>
    ),
  },
];

export function GoodToKnow({ cancelHref }: { cancelHref: string }) {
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
              <dd className="mt-2 text-[15px] leading-relaxed opacity-90">Mapas, fotos e WhatsApp com o número de sempre, na rede de lá.</dd>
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

      <section className="mt-24 grid gap-8 lg:grid-cols-[1fr_1.6fr] lg:gap-16">
        <h2 className="text-[clamp(2rem,4vw,3.25rem)] font-semibold leading-[1.02] tracking-[-0.045em] text-ink">Perguntas de quem vai viajar</h2>
        <div className="divide-y divide-line border-y border-line">
          {FAQ(cancelHref).map((f) => (
            <details key={f.q} className="group">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-5 py-5 text-[18px] font-semibold tracking-[-0.02em] text-ink">
                {f.q}
                <ChevronDown className="h-5 w-5 shrink-0 text-muted transition group-open:rotate-180" aria-hidden />
              </summary>
              <p className="max-w-2xl pb-6 text-[16px] leading-relaxed text-ink/75">{f.a}</p>
            </details>
          ))}
        </div>
      </section>
    </>
  );
}
