import Link from "next/link";
import { addDays, todayLocal } from "@/lib/tz";
import { photo } from "@/lib/images";
import { db } from "@/server/db";
import { defaultValidUntil, knownClients } from "@/server/quotes/service";
import { requireAgency } from "../../_lib/agency";
import { storeBase } from "../../_lib/store";
import { createQuoteAction, uploadQuoteImageAction } from "../actions";
import { NewQuote } from "../_components/new-quote";

export const metadata = { title: "Novo orçamento", robots: { index: false } };

export default async function NewQuotePage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const { store } = await requireAgency(slug, "/orcamentos/novo");
  const [base, known] = await Promise.all([storeBase(store), knownClients(db, store.id)]);
  const today = todayLocal();
  return (
    <main className="mx-auto max-w-[820px] px-4 pt-10 sm:px-8 sm:pt-14">
      <Link href={`${base}/orcamentos`} className="text-[14px] font-semibold text-muted hover:text-ink">
        ← Orçamentos
      </Link>
      <h1 className="display mt-4 text-[clamp(2.25rem,4.5vw,3.75rem)] text-ink">Novo orçamento</h1>
      <p className="mb-10 mt-3 text-[17px] text-muted">Primeiro o cliente e a viagem. Depois você inclui voo, hotel e o resto.</p>
      <NewQuote
        action={createQuoteAction.bind(null, slug)}
        upload={uploadQuoteImageAction.bind(null, slug)}
        minDate={addDays(today, 1)}
        today={today}
        known={known}
        submitLabel="Continuar para os itens"
        values={{ title: "", clientName: "", clientEmail: "", clientPhone: "", destination: "", startDate: "", endDate: "", pax: { adults: 2, children: 0 }, coverUrl: photo("planeWing", 1800), message: "", conditions: "", validUntil: defaultValidUntil(), showItemPrices: true }}
      />
    </main>
  );
}
