"use client";

import { MessageCircle } from "lucide-react";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { cn } from "@/components/ui";

/**
 * "Precisa de ajuda?" sempre à mão: abre o WhatsApp da agência. Some quando o rodapé aparece (ele já
 * tem o mesmo botão), no topo da página inicial (cobriria a busca) e nos orçamentos, que têm barra própria.
 */
export function HelpButton({ number, storeName, base }: { number: string; storeName: string; base: string }) {
  const path = usePathname();
  const home = path === (base || "/");
  const [show, setShow] = useState(false);
  useEffect(() => {
    const on = () => {
      const footer = document.querySelector("footer");
      setShow(!(home && window.scrollY < 240) && !(footer && footer.getBoundingClientRect().top < window.innerHeight - 40));
    };
    on();
    window.addEventListener("scroll", on, { passive: true });
    window.addEventListener("resize", on);
    return () => {
      window.removeEventListener("scroll", on);
      window.removeEventListener("resize", on);
    };
  }, [home, path]);
  if (/\/orcamentos?(\/|$)|\/voucher\//.test(path)) return null;
  return (
    <a
      href={`https://wa.me/${number}?text=${encodeURIComponent(`Olá! Estou na loja ${storeName} e preciso de ajuda.`)}`}
      target="_blank"
      rel="noopener noreferrer"
      inert={!show}
      className={cn(
        "help-button fixed left-4 z-30 inline-flex h-12 items-center gap-2 rounded-full bg-ink px-4 text-[15px] font-semibold text-white sm:px-5 shadow-[0_16px_40px_-14px_rgba(0,0,0,0.6)] ring-1 ring-white/20 transition duration-300 hover:bg-ink-2 sm:left-auto sm:right-8 print:hidden",
        !show && "pointer-events-none translate-y-3 opacity-0",
      )}
    >
      <MessageCircle className="h-5 w-5" aria-hidden />
      {/* no celular fica curto e à esquerda: os botões de comprar ficam à direita */}
      <span className="sm:hidden">Ajuda</span>
      <span className="max-sm:hidden">Precisa de ajuda?</span>
    </a>
  );
}
