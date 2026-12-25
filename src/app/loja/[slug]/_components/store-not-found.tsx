"use client";

import Link from "next/link";
import { useParams } from "next/navigation";

/** `ownHost`: loja aberta no endereço próprio (links sem o prefixo /loja/<slug>). */
export function StoreNotFound({ ownHost }: { ownHost: boolean }) {
  const { slug } = useParams<{ slug: string }>();
  return (
    <main className="grid min-h-[60vh] place-items-center px-6 text-center">
      <div>
        <p className="text-[16px] font-semibold text-brand-ink">Erro 404</p>
        <h1 className="display mt-4 text-[clamp(2.75rem,6vw,5rem)] text-ink">Página não encontrada.</h1>
        <p className="mt-4 text-muted">O endereço pode ter mudado ou o item não existe mais.</p>
        <Link href={ownHost ? "/" : `/loja/${slug}`} className="mt-8 inline-flex h-12 items-center rounded-full bg-brand px-6 text-[15px] font-semibold text-brand-fg hover:bg-brand-600">
          Voltar ao início
        </Link>
      </div>
    </main>
  );
}
