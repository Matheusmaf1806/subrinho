/**
 * Elementos visuais da loja: marca-texto retangular, título de seção com etiqueta e carimbo de
 * borracha retangular. Tudo em `currentColor` / tokens da marca (cada agência com a sua cor).
 */
import Link from "next/link";
import { cn } from "@/components/ui";

/** Texto com o trecho `mark` em marca-texto retangular (cor da marca). */
export function Marked({ text, mark }: { text: string; mark?: string }) {
  if (!mark || !text.includes(mark)) return <>{text}</>;
  const [a, b] = [text.slice(0, text.indexOf(mark)), text.slice(text.indexOf(mark) + mark.length)];
  return (
    <>
      {a}
      <span className="marker">{mark}</span>
      {b}
    </>
  );
}

/** Carimbo de borracha retangular (borda dupla, texto em caixa alta). */
export function RubberStamp({ top, main, bottom, className }: { top?: string; main: string; bottom?: string; className?: string }) {
  return (
    <span className={cn("inline-flex flex-col items-center rounded-[6px] border-[3px] border-current px-4 py-2 text-center uppercase leading-none outline outline-[1.5px] outline-offset-[3px] outline-current", className)} aria-hidden>
      {top && <span className="text-[14px] font-bold tracking-[0.22em]">{top}</span>}
      <span className="my-1 text-[1.9rem] font-extrabold tracking-[0.06em]">{main}</span>
      {bottom && <span className="text-[14px] font-bold tracking-[0.22em]">{bottom}</span>}
    </span>
  );
}

/** Título de seção: frase grande (com destaque) + link "ver todos". */
export function SectionTitle({ title, mark, href, cta = "Ver todos", className }: { title: string; mark?: string; href?: string; cta?: string; className?: string }) {
  return (
    <div className={cn("mb-9 flex flex-wrap items-end justify-between gap-x-8 gap-y-4 sm:mb-12", className)} data-reveal>
      <h2 className="max-w-[18ch] text-balance text-[clamp(2.4rem,5.2vw,4.75rem)] font-semibold leading-[0.96] tracking-[-0.045em] text-ink">
        <Marked text={title} mark={mark} />
      </h2>
      {href && (
        <Link href={href} className="group inline-flex min-h-11 items-center gap-2 text-[16px] font-semibold text-ink underline decoration-accent decoration-2 underline-offset-[6px]">
          {cta} <span aria-hidden className="transition group-hover:translate-x-1">→</span>
        </Link>
      )}
    </div>
  );
}
