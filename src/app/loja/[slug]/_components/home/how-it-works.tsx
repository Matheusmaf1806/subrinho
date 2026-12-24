/**
 * Como a compra funciona, em quatro cenas: cada passo mostra o que a pessoa vai ver na loja (busca,
 * carrinho, pagamento, voucher) em vez de um ícone solto. Só ilustração: os textos dizem tudo.
 */
import type { CSSProperties, ReactNode } from "react";
import { BedDouble, Check, Search, Smartphone, Ticket } from "lucide-react";
import { photo, type PhotoKey } from "@/lib/images";
import { cn } from "@/components/ui";
import { FakeQr } from "../fake-qr";

const card = "rounded-2xl bg-white shadow-[0_1px_2px_rgba(10,10,20,.06),0_18px_36px_-22px_rgba(10,10,20,.35)]";

function Thumb({ k, className }: { k: PhotoKey; className?: string }) {
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={photo(k, 160, 160)} alt="" loading="lazy" className={cn("rounded-xl object-cover", className)} />;
}

function SearchScene() {
  return (
    <div className="w-full">
      <div className={cn(card, "flex h-13 items-center gap-3 px-4")}>
        <Search className="h-4 w-4 text-accent-ink" />
        <span className="text-[16px] font-semibold text-ink">
          Roma<span className="ml-0.5 inline-block h-4 w-[2px] translate-y-[3px] bg-accent" />
        </span>
      </div>
      <div className="mt-3 grid grid-cols-3 gap-2">
        {(["colosseum", "vatican", "romeRiver"] as const).map((k) => (
          <Thumb key={k} k={k} className="aspect-square w-full" />
        ))}
      </div>
    </div>
  );
}

function CartScene() {
  const rows = [
    { icon: Ticket, label: "Ingresso", k: "colosseum" },
    { icon: BedDouble, label: "Hotel", k: "hotelRoomWarm" },
    { icon: Smartphone, label: "Chip", k: "phone" },
  ] as const;
  return (
    <div className="w-full space-y-2">
      {rows.map((r, i) => (
        <div key={r.label} className={cn(card, "flex items-center gap-3 p-2 pr-3.5")} style={{ marginLeft: `${i * 10}px`, marginRight: `${(2 - i) * 10}px` }}>
          <Thumb k={r.k} className="h-10 w-10" />
          <span className="flex-1 text-[14px] font-semibold text-ink">{r.label}</span>
          <span className="grid h-6 w-6 place-items-center rounded-full bg-accent text-accent-fg">
            <Check className="h-3.5 w-3.5" strokeWidth={3} />
          </span>
        </div>
      ))}
    </div>
  );
}

function PayScene({ max, pix }: { max: number; pix: boolean }) {
  return (
    <div className="w-full">
      <div className={cn(card, "p-5")}>
        <p className="flex items-baseline gap-2 text-ink">
          <span className="text-[3.25rem] font-semibold leading-none tracking-[-0.06em]">{max}x</span>
          <span className="text-[15px] font-semibold">sem juros</span>
        </p>
        <div className="mt-4 flex gap-1">
          {Array.from({ length: max }, (_, i) => (
            <span key={i} className="h-2 flex-1 rounded-full bg-accent" style={{ opacity: 1 - (i / max) * 0.72 }} />
          ))}
        </div>
      </div>
      {pix && <p className={cn(card, "ml-auto mt-2 w-fit px-4 py-2 text-[13px] font-semibold text-ink")}>ou com desconto no Pix</p>}
    </div>
  );
}

function VoucherScene() {
  return (
    <div className={cn(card, "flex w-full items-stretch overflow-hidden")}>
      <div className="flex-1 p-4">
        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-800">
          <Check className="h-3 w-3" strokeWidth={3} /> Confirmado
        </span>
        <p className="mt-3 text-[17px] font-semibold leading-tight tracking-[-0.03em] text-ink">Coliseu, Roma</p>
        <p className="mt-1 text-[12px] text-muted">Voucher na sua conta</p>
      </div>
      <div className="grid place-items-center border-l-2 border-dashed border-line px-4 py-5">
        <FakeQr className="h-20 w-20" />
      </div>
    </div>
  );
}

export function HowItWorks({ max, pix }: { max: number; pix: boolean }) {
  const steps: { title: string; text: string; scene: ReactNode }[] = [
    { title: "Busque o destino", text: "Tudo com preço em reais, sem conta de câmbio.", scene: <SearchScene /> },
    { title: "Junte no carrinho", text: "Ingresso, hotel e chip na mesma compra, com o preço confirmado na hora.", scene: <CartScene /> },
    { title: "Pague do seu jeito", text: `Em até ${max}x sem juros no cartão${pix ? " ou com desconto no Pix" : ""}.`, scene: <PayScene max={max} pix={pix} /> },
    { title: "Receba e embarque", text: "O voucher chega na sua conta, pronto para mostrar no celular.", scene: <VoucherScene /> },
  ];
  return (
    <ol className="grid gap-x-5 gap-y-10 sm:grid-cols-2 lg:grid-cols-4">
      {steps.map((s, i) => (
        <li key={s.title} data-reveal style={{ "--i": i } as CSSProperties} className="group">
          <div aria-hidden className="flex h-[232px] items-center overflow-hidden rounded-[1.75rem] bg-surface px-6 transition-colors duration-500 group-hover:bg-brand-50">
            <div className="w-full transition duration-500 ease-out group-hover:-translate-y-1.5">{s.scene}</div>
          </div>
          {/* trilho: o número de cada passo ligado ao próximo */}
          <div className="mt-5 flex items-center gap-3" aria-hidden>
            <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-ink text-[15px] font-semibold text-white transition group-hover:bg-accent group-hover:text-accent-fg">{i + 1}</span>
            <span className={cn("h-px flex-1 bg-[repeating-linear-gradient(90deg,var(--color-ink)_0_5px,transparent_5px_11px)] opacity-25", i === steps.length - 1 && "invisible")} />
          </div>
          <h3 className="mt-4 text-[1.35rem] font-semibold leading-tight tracking-[-0.035em] text-ink">{s.title}</h3>
          <p className="mt-1.5 max-w-[19rem] text-[15px] leading-relaxed text-muted">{s.text}</p>
        </li>
      ))}
    </ol>
  );
}
