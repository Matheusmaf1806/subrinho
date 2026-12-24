/** Dúvidas antes de comprar. Só entra resposta que o sistema cumpre de verdade. */
import Link from "next/link";
import { Plus } from "lucide-react";
import { Marked } from "../journal";

export function HomeFaq({ base, store, max, pix, chip }: { base: string; store: string; max: number; pix: boolean; chip: boolean }) {
  const link = "font-semibold text-ink underline decoration-ink/25 underline-offset-4 hover:decoration-ink";
  const items: { q: string; a: React.ReactNode }[] = [
    { q: "Posso comprar tudo de uma vez?", a: "Pode. Os itens ficam no mesmo carrinho, mesmo com datas e cidades diferentes, e você paga uma vez só." },
    { q: "O preço pode mudar na hora de pagar?", a: "Antes de cobrar, a loja consulta de novo o preço e a disponibilidade. Se algo tiver mudado, você vê o novo valor e decide se continua." },
    { q: "Quais são as formas de pagamento?", a: `Cartão em até ${max}x sem juros${pix ? ", ou Pix, que tem o menor preço da loja" : ""}.` },
    { q: "Como recebo os vouchers?", a: "Eles aparecem na página do seu pedido, assim que cada reserva é confirmada. É só mostrar no celular." },
    {
      q: "Dá para cancelar?",
      a: (
        <>
          Depende do item. A regra de cada um aparece antes do pagamento, e o passo a passo está em{" "}
          <Link href={`${base}/cancelamento`} className={link}>
            cancelamento e reembolso
          </Link>
          .
        </>
      ),
    },
    ...(chip
      ? [
          {
            q: "O chip funciona no meu celular?",
            a: (
              <>
                Funciona em aparelhos com eSIM e desbloqueados de operadora: em geral, do iPhone XS, Galaxy S20 e Pixel 3 em diante. Veja os planos em{" "}
                <Link href={`${base}/chip`} className={link}>
                  chip internacional
                </Link>
                .
              </>
            ),
          },
        ]
      : []),
  ];
  return (
    <section className="mx-auto mt-28 grid max-w-[1440px] gap-x-16 gap-y-8 px-4 sm:px-8 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
      <div data-reveal className="self-start lg:sticky lg:top-[calc(var(--store-top,72px)+48px)]">
        <h2 className="text-[clamp(2rem,4vw,3.25rem)] font-semibold leading-[1.02] tracking-[-0.045em] text-ink">
          <Marked text="Antes de fazer as malas." mark="as malas." />
        </h2>
        <p className="mt-4 max-w-sm text-[17px] leading-relaxed text-muted">As dúvidas mais comuns de quem compra na {store}.</p>
      </div>
      <div data-reveal style={{ "--i": 1 } as React.CSSProperties} className="border-t border-line">
        {items.map((x) => (
          <details key={x.q} name="duvidas" className="faq group border-b border-line">
            <summary className="flex cursor-pointer list-none items-center justify-between gap-6 py-5 text-[clamp(1.1rem,1.7vw,1.4rem)] font-semibold tracking-[-0.025em] text-ink [&::-webkit-details-marker]:hidden sm:py-6">
              {x.q}
              <span aria-hidden className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-surface transition duration-300 group-open:rotate-45 group-open:bg-accent group-open:text-accent-fg">
                <Plus className="h-5 w-5" />
              </span>
            </summary>
            <p className="max-w-2xl pb-6 text-[16px] leading-relaxed text-muted sm:pr-14">{x.a}</p>
          </details>
        ))}
      </div>
    </section>
  );
}
