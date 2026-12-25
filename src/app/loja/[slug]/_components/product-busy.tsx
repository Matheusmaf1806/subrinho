"use client";

/** O produto existe, mas a consulta de preço falhou agora: tenta de novo sozinha uma vez e oferece o botão. */
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";

export function ProductBusy({ base, path, label }: { base: string; path: string; label: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [tried, setTried] = useState(false);
  useEffect(() => {
    if (tried) return;
    const t = setTimeout(() => {
      setTried(true);
      start(() => router.refresh());
    }, 6000);
    return () => clearTimeout(t);
  }, [tried, router]);
  return (
    <main className="grid min-h-[60vh] place-items-center px-6 py-16 text-center">
      <div role="status">
        <h1 className="display text-[clamp(2.4rem,5vw,4.25rem)] text-ink">Só um instante.</h1>
        <p className="mx-auto mt-4 max-w-md text-[16px] leading-relaxed text-muted">Muita gente consultando agora e o preço ainda não chegou. {tried ? "Tente de novo em alguns segundos." : "Vamos tentar de novo em segundos."}</p>
        <div className="mt-8 flex flex-wrap justify-center gap-3">
          <button type="button" disabled={pending} onClick={() => start(() => router.refresh())} className="inline-flex h-12 items-center rounded-full bg-accent px-7 text-[16px] font-semibold text-accent-fg disabled:opacity-60">
            {pending ? "Consultando…" : "Tentar de novo"}
          </button>
          <Link href={`${base}${path}`} className="inline-flex h-12 items-center rounded-full bg-surface px-7 text-[16px] font-semibold text-ink hover:bg-surface-2">
            Ver outras opções de {label}
          </Link>
        </div>
      </div>
    </main>
  );
}
