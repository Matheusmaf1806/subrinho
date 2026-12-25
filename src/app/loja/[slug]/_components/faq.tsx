/**
 * Dúvidas de uma página, com a mesma resposta nos dados estruturados (é o que buscadores e assistentes de
 * IA citam). Só entra resposta que o sistema cumpre. `link` leva à página que explica melhor.
 */
import Link from "next/link";
import { Plus } from "lucide-react";
import { cn } from "@/components/ui";
import { faqLd } from "../_lib/seo";
import { Marked } from "./journal";
import { JsonLd } from "./json-ld";

export type FaqItem = { q: string; a: string; link?: { href: string; label: string } };

export function Faq({ title, mark, sub, items, small = false, className = "mt-28" }: { title: string; mark?: string; sub?: string; items: FaqItem[]; /** Título e linhas menores (página inicial). */ small?: boolean; className?: string }) {
  return (
    <section className={`mx-auto grid max-w-[1440px] gap-x-16 gap-y-8 px-4 sm:px-8 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] ${className}`}>
      <JsonLd graph={[faqLd(items)]} />
      <div data-reveal className="self-start lg:sticky lg:top-[calc(var(--store-top,72px)+48px)]">
        <h2 className={cn("max-w-[12ch] text-balance font-semibold text-ink", small ? "text-[clamp(1.85rem,3vw,2.6rem)] leading-[1.02] tracking-[-0.035em]" : "text-[clamp(2.4rem,5.2vw,4.75rem)] leading-[0.96] tracking-[-0.045em]")}>
          <Marked text={title} mark={mark} />
        </h2>
        {sub && <p className="mt-4 max-w-sm text-[17px] leading-relaxed text-muted">{sub}</p>}
      </div>
      <div data-reveal style={{ "--i": 1 } as React.CSSProperties} className="border-t border-line">
        {items.map((x) => (
          <details key={x.q} name="duvidas" className="faq group border-b border-line">
            <summary className={cn("flex cursor-pointer list-none items-center justify-between gap-6 font-semibold tracking-[-0.025em] text-ink [&::-webkit-details-marker]:hidden", small ? "py-3.5 text-[1.1rem]" : "py-5 text-[clamp(1.1rem,1.7vw,1.4rem)] sm:py-6")}>
              {x.q}
              <span aria-hidden className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-surface transition duration-300 group-open:rotate-45 group-open:bg-accent group-open:text-accent-fg">
                <Plus className="h-5 w-5" />
              </span>
            </summary>
            <p className="max-w-2xl pb-6 text-[16px] leading-relaxed text-muted sm:pr-14">
              {x.a}
              {x.link && (
                <>
                  {" "}
                  <Link href={x.link.href} className="font-semibold text-ink underline decoration-ink/25 underline-offset-4 hover:decoration-ink">
                    {x.link.label}
                  </Link>
                </>
              )}
            </p>
          </details>
        ))}
      </div>
    </section>
  );
}
