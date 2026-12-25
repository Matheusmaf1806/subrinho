import Link from "next/link";

/** Opção de ordenação ou filtro das listagens: um link (funciona sem JavaScript e dá para compartilhar). */
export function FilterChip({ href, active, children }: { href: string; active: boolean; children: React.ReactNode }) {
  return (
    <Link
      href={href}
      scroll={false}
      rel="nofollow"
      aria-current={active ? "true" : undefined}
      className={`inline-flex h-10 shrink-0 items-center gap-1.5 rounded-full px-4 text-[15px] font-semibold transition active:scale-[0.97] ${active ? "bg-ink text-white" : "bg-surface text-ink hover:bg-surface-2"}`}
    >
      {children}
    </Link>
  );
}
