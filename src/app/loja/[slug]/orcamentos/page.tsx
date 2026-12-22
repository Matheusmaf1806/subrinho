/** Orçamentos da agência (só para quem está logado como agência nesta loja). */
import Link from "next/link";
import { Copy, Eye, MessageCircle, Plus } from "lucide-react";
import { ButtonLink, cn, EmptyState } from "@/components/ui";
import { CopyButton } from "@/components/ui-client";
import { brl, date, dateTime } from "@/lib/format";
import { callName } from "@/lib/quote";
import { addDays, todayLocal } from "@/lib/tz";
import { whatsappLink } from "@/server/cart/reminders";
import { db } from "@/server/db";
import { countQuotes, knownClients, listQuotes, quoteState, type QuoteFilter } from "@/server/quotes/service";
import { requireAgency } from "../_lib/agency";
import { storeBase, storeUrl } from "../_lib/store";
import { duplicateQuoteAction } from "./actions";
import { DuplicateButton } from "./_components/duplicate-button";
import { StateBadge } from "./_components/state-badge";

export const metadata = { title: "Orçamentos", robots: { index: false } };

const TABS: { key: string; label: string; filter: QuoteFilter }[] = [
  { key: "", label: "Em aberto", filter: "OPEN" },
  { key: "retomar", label: "Abriram e não pagaram", filter: "WARM" },
  { key: "pagos", label: "Pagos", filter: "PAID" },
  { key: "arquivados", label: "Arquivados", filter: "ARCHIVED" },
];
const PAGE = 50;
const act = "inline-flex h-10 items-center gap-2 whitespace-nowrap rounded-full bg-surface px-4 text-[13px] font-semibold text-ink transition hover:bg-surface-2";

export default async function QuotesPage({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ ver?: string; q?: string; pagina?: string }> }) {
  const { slug } = await params;
  const { store } = await requireAgency(slug, "/orcamentos");
  const base = await storeBase(store);
  const sp = await searchParams;
  const tab = TABS.find((t) => t.key === sp.ver) ?? TABS[0];
  const search = (typeof sp.q === "string" ? sp.q : "").trim().slice(0, 80);
  const asked = Math.max(1, Math.floor(Number(sp.pagina) || 1));
  const read = (n: number) => listQuotes(db, store.id, { filter: tab.filter, search, limit: PAGE, offset: (n - 1) * PAGE });
  const [counts, first, known] = await Promise.all([countQuotes(db, store.id, search), read(asked), knownClients(db, store.id)]);
  const total = counts[tab.filter];
  const pages = Math.max(1, Math.ceil(total / PAGE));
  // página que não existe mais (arquivou o último dela): mostra a última
  const page = Math.min(asked, pages);
  const rows = page === asked ? first : await read(page);
  const today = todayLocal();
  const list = await Promise.all(rows.map(async (r) => ({ ...r, state: quoteState(r.quote), url: await storeUrl(store, `/orcamento/${r.quote.token}`) })));
  const href = (o: { ver?: string; pagina?: number }) => {
    const qs = new URLSearchParams({ ...((o.ver ?? tab.key) ? { ver: o.ver ?? tab.key } : {}), ...(search ? { q: search } : {}), ...(o.pagina && o.pagina > 1 ? { pagina: String(o.pagina) } : {}) }).toString();
    return `${base}/orcamentos${qs ? `?${qs}` : ""}`;
  };
  const deadline = (v: string | null) => (v === today ? "Vence hoje" : v === addDays(today, 1) ? "Vence amanhã" : null);
  return (
    <main className="mx-auto max-w-[1200px] px-4 pt-10 sm:px-8 sm:pt-14">
      <div className="flex flex-wrap items-end justify-between gap-5">
        <h1 className="display text-[clamp(2.5rem,5vw,4.25rem)] text-ink">Orçamentos</h1>
        <ButtonLink href={`${base}/orcamentos/novo`} variant="accent" size="lg">
          <Plus className="h-5 w-5" /> Novo orçamento
        </ButtonLink>
      </div>
      {!known.length ? (
        <div className="mt-10">
          <EmptyState title="Monte a primeira viagem" description="Junte voo, hospedagem, experiências, seguro e carro numa página só. O cliente abre o link, escolhe e paga." action={<ButtonLink href={`${base}/orcamentos/novo`}>Criar orçamento</ButtonLink>} />
        </div>
      ) : (
        <>
          <div className="mt-10 flex flex-wrap items-center justify-between gap-3">
            <nav className="no-scrollbar flex max-w-full gap-1 overflow-x-auto rounded-full bg-surface p-1" aria-label="Filtrar orçamentos">
              {TABS.map((t) => (
                <Link key={t.key} href={href({ ver: t.key })} aria-current={t.key === tab.key ? "page" : undefined} className={cn("shrink-0 whitespace-nowrap rounded-full px-4 py-2 text-[14px] font-semibold", t.key === tab.key ? "bg-white text-ink shadow-sm" : "text-muted hover:text-ink")}>
                  {t.label} <span className="tabular opacity-60">{counts[t.filter]}</span>
                </Link>
              ))}
            </nav>
            <form className="w-full sm:w-72">
              {tab.key && <input type="hidden" name="ver" value={tab.key} />}
              <input key={search} type="search" name="q" defaultValue={search} placeholder="Cliente, destino, telefone ou nº" aria-label="Buscar orçamento" className="ui-input h-11 w-full rounded-full bg-surface px-5 text-[15px] outline-none focus:ring-2 focus:ring-ink" />
            </form>
          </div>
          <ul className="mt-4 divide-y divide-line border-y border-line">
            {list.map(({ quote, state, author, items, pix, url }) => {
              const first = callName(quote.clientName);
              const text =
                quote.viewCount > 0
                  ? `Oi, ${first}! Conseguiu ver o orçamento da viagem? Se quiser mudar alguma coisa, me fala que eu ajusto: ${url}`
                  : `Oi, ${first}! Seu orçamento está pronto: ${quote.title}.\nVeja os detalhes, escolha as opções e reserve por aqui: ${url}`;
              const due = state === "SENT" ? deadline(quote.validUntil) : null;
              return (
                <li key={quote.id} className="py-5">
                  <Link href={`${base}/orcamentos/${quote.id}`} className="group grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-6 gap-y-1">
                    <span className="min-w-0">
                      <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
                        <span className="max-w-full truncate text-[18px] font-semibold tracking-[-0.02em] group-hover:underline group-hover:underline-offset-4">{quote.clientName}</span>
                        <StateBadge state={state} />
                        {due && <span className="text-[13px] font-semibold text-amber-800">{due}</span>}
                      </span>
                      <span className="mt-0.5 block text-[14px] text-muted">
                        {[quote.title, quote.startDate ? date(quote.startDate) : null, `${items} ${items === 1 ? "item" : "itens"}`, author ? `por ${author.split(" ")[0]}` : null, `nº ${quote.number}`].filter(Boolean).join(" · ")}
                      </span>
                    </span>
                    <span className="text-right text-[18px] font-semibold tracking-[-0.02em] tabular">{brl(pix)}</span>
                  </Link>
                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    {state === "SENT" && (
                      <>
                        <a href={whatsappLink(quote.clientPhone, text)} target="_blank" rel="noreferrer" className={act}>
                          <MessageCircle className="h-4 w-4" /> WhatsApp
                        </a>
                        <CopyButton text={url} label="Copiar link" copiedLabel="Link copiado" className={act} />
                      </>
                    )}
                    <DuplicateButton action={duplicateQuoteAction.bind(null, slug, quote.id)} title={quote.title} startDate={quote.startDate} minDate={addDays(today, 1)} known={known} className={act}>
                      <Copy className="h-4 w-4" /> Duplicar
                    </DuplicateButton>
                    <span className="flex items-center gap-1.5 text-[13px] text-muted sm:ml-auto">
                      {quote.viewCount > 0 ? (
                        <>
                          <Eye className="h-4 w-4" /> {quote.viewCount === 1 ? "Aberto 1 vez" : `Aberto ${quote.viewCount} vezes`}, em {dateTime(quote.lastViewedAt)}
                        </>
                      ) : state === "SENT" ? (
                        "Ainda não abriu"
                      ) : null}
                    </span>
                  </div>
                </li>
              );
            })}
            {!list.length && (
              <li className="py-10 text-[15px] text-muted">
                {search ? (
                  <>
                    Nada encontrado para “{search}” aqui.{" "}
                    <Link href={`${base}/orcamentos${tab.key ? `?ver=${tab.key}` : ""}`} className="font-semibold text-ink underline underline-offset-4">
                      Limpar busca
                    </Link>
                  </>
                ) : tab.filter === "WARM" ? (
                  "Quando um cliente abrir o link e não pagar, ele aparece aqui para você chamar."
                ) : (
                  "Nenhum orçamento aqui."
                )}
              </li>
            )}
          </ul>
          {pages > 1 && (
            <nav className="mt-6 flex items-center justify-between gap-3 text-[14px]" aria-label="Páginas">
              {page > 1 ? <Link href={href({ pagina: page - 1 })} className={act}>← Mais novos</Link> : <span />}
              <span className="text-muted tabular">Página {page} de {pages}</span>
              {page < pages ? <Link href={href({ pagina: page + 1 })} className={act}>Mais antigos →</Link> : <span />}
            </nav>
          )}
        </>
      )}
    </main>
  );
}
