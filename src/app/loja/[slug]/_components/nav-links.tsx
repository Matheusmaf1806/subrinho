"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/components/ui";

/** Categorias no topo, com a atual marcada. `phone`: a fileira do celular, com nomes curtos para caber inteira. */
export function NavLinks({ base, categories, phone }: { base: string; categories: { slug: string; short: string }[]; phone?: boolean }) {
  const path = usePathname();
  return categories.map((c) => {
    const href = `${base}/${c.slug}`;
    const here = path === href || path.startsWith(`${href}/`);
    return (
      <Link
        key={c.slug}
        href={href}
        aria-current={here ? "page" : undefined}
        className={cn("nav-link relative whitespace-nowrap font-medium", phone ? "inline-flex h-11 shrink-0 items-center text-[clamp(13px,4vw,16px)]" : "py-2 text-[16px]")}
      >
        {phone ? c.short.replace(" Viagem", "") : c.short}
      </Link>
    );
  });
}
