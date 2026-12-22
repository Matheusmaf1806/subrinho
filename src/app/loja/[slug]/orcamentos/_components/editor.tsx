"use client";

/** Editor do orçamento: itens por categoria, escolhas do cliente, margem e envio. */
import { AlertTriangle, ArrowDown, ArrowUp, Check, Ellipsis, ExternalLink, MessageCircle, Pencil, Plus, RefreshCw, Trash2 } from "lucide-react";
import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { Alert, Badge, buttonClass, cn, Input, Select } from "@/components/ui";
import { CopyButton } from "@/components/ui-client";
import { formatDateBr } from "@/components/date-picker";
import { brl, dateTime } from "@/lib/format";
import { doubledChoices, landsAfterCheckin, QUOTE_CATEGORIES, QUOTE_CATEGORY_LABEL, type ManualItemInput, type QuoteCategory, type QuoteSelection } from "@/lib/quote";
import { categoryIcon } from "../../_components/category";
import { AirlineLogos } from "@/components/airline-logo";
import { airlineCodes, flightPriceRule, pctLabel } from "@/lib/flight-price";
import type { AgencyItemVM, SavedItem } from "../../_components/quote-vm";
import type { KnownClient } from "@/server/quotes/service";
import {
  makeAlternativesAction,
  moveQuoteItemAction,
  flightOffersAction,
  flightOptionsAction,
  previewPriceAction,
  publishQuoteAction,
  refreshPricesAction,
  removeQuoteItemAction,
  renewQuoteAction,
  saveManualItemAction,
  setQuoteMarginAction,
  setSelectionAction,
  updateQuoteAction,
  uploadQuoteImageAction,
  type CatalogKind,
} from "../actions";
import { CatalogPicker } from "./catalog-picker";
import { Dialog } from "./dialog";
import { emptyItem, ManualForm, type TripDefaults } from "./manual-form";
import { QuoteForm, type QuoteFormValues } from "./quote-form";

const ADD_TEXT: Record<QuoteCategory, string> = { FLIGHT: "Voo", LODGING: "Hospedagem", TICKETS: "Experiência", INSURANCE: "Seguro", CAR_RENTAL: "Carro" };
const KIND_LABEL: Record<CatalogKind, string> = { lodging: "Hotéis", houses: "Casas", tickets: "Ingressos e passeios", insurance: "Planos" };

const included = (n: number) => (n === 1 ? "1 incluído" : `${n} incluídos`);

export type EditorProps = {
  slug: string;
  id: string;
  number: number;
  state: "DRAFT" | "SENT" | "EXPIRED" | "PAID" | "ARCHIVED";
  form: QuoteFormValues;
  items: AgencyItemVM[];
  total: { pix: string; /** null = já pago */ plan: string | null; commission: string | null };
  /** Categorias com fornecedor ativo na loja e as cidades/regiões de cada uma. */
  catalog: { kind: CatalogKind; destinations: string[] }[];
  minDate: string;
  today: string;
  /** A plataforma tem a busca de voos (Google Flights) ligada. */
  flightSearch: boolean;
  publicUrl: string;
  whatsappUrl: string;
  known: KnownClient[];
  /** Itens que a agência já digitou em outros orçamentos. */
  saved: SavedItem[];
  lastConditions: string | null;
  /** Aviso de chegada (orçamento recém-copiado). */
  welcome: string | null;
};

type Open = { type: "trip" } | { type: "add"; category: QuoteCategory; mode: "manual" | CatalogKind; draft: ManualItemInput };

export function QuoteEditor(p: EditorProps) {
  const locked = p.state === "PAID" || p.state === "ARCHIVED";
  const [open, setOpen] = useState<Open | null>(null);
  const [notice, setNotice] = useState<{ tone: "success" | "danger" | "warning"; text: string } | null>(p.welcome ? { tone: "success", text: p.welcome } : null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const trip: TripDefaults = { startDate: p.form.startDate, endDate: p.form.endDate, destination: p.form.destination, pax: p.form.pax };
  const kindsOf = (c: QuoteCategory) =>
    p.catalog.filter((k) => (c === "LODGING" ? k.kind === "lodging" || k.kind === "houses" : c === "TICKETS" ? k.kind === "tickets" : c === "INSURANCE" ? k.kind === "insurance" : false));

  const act = (fn: () => Promise<{ error?: string; message?: string }>) =>
    start(async () => {
      setNotice(null);
      try {
        const r = await fn();
        if (r.error) setNotice({ tone: "danger", text: r.error });
        else if (r.message) setNotice({ tone: r.message.includes("Tudo certo") ? "success" : "warning", text: r.message });
      } catch {
        setNotice({ tone: "danger", text: "Não deu certo agora. Verifique a internet e tente de novo." });
      }
    });

  // um clique só: libera o link e já abre a conversa. A aba nasce no clique, senão o navegador bloqueia
  const publishAndSend = () => {
    const tab = window.open("", "_blank");
    act(async () => {
      try {
        const r = await publishQuoteAction(p.slug, p.id);
        if (r.error || !tab) tab?.close();
        else tab.location.href = p.whatsappUrl;
        return r;
      } catch (e) {
        tab?.close();
        throw e;
      }
    });
  };
  const legs = p.items.filter((i) => i.rawSelection === "INCLUDED").flatMap((i) => i.details.segments ?? []);
  const doubled = locked ? [] : doubledChoices(p.items.map((i) => ({ ...i, selection: i.rawSelection })));
  const [ignored, setIgnored] = useState<string[]>([]);
  const keyOf = (g: { items: { id: string }[] }) => g.items.map((i) => i.id).join();

  const [waiting, setWaiting] = useState(false);
  // incluídos nesta janela, e a vez do formulário (troca para limpar os campos)
  const [added, setAdded] = useState(0);
  const [turn, setTurn] = useState(0);
  const countOf = (c: QuoteCategory) => p.items.filter((i) => i.category === c || (c === "LODGING" && i.category === "HOUSES")).length;
  const openAdd = (category: QuoteCategory) => {
    setError(null);
    setWaiting(false);
    setAdded(0);
    setTurn((n) => n + 1);
    setOpen({ type: "add", category, mode: kindsOf(category)[0]?.kind ?? "manual", draft: emptyItem(category, trip) });
  };
  const next = open?.type === "add" ? QUOTE_CATEGORIES.find((c) => c !== open.category && !countOf(c)) : undefined;
  const askClose = () => {
    const base = open?.type === "add" ? (open.draft.id ? p.items.find((i) => i.id === open.draft.id)?.form : emptyItem(open.category, trip)) : null;
    if (open?.type === "add" && open.mode === "manual" && JSON.stringify(open.draft) !== JSON.stringify(base) && !window.confirm("Fechar sem salvar este item?")) return;
    close();
  };
  const close = () => {
    setOpen(null);
    setAdded(0);
    setWaiting(false);
    setError(null);
  };
  const saveManual = (another = false) =>
    start(async () => {
      if (open?.type !== "add") return;
      setError(null);
      try {
        const r = await saveManualItemAction(p.slug, p.id, open.draft);
        if (r.error) setError(r.error);
        else if (another) {
          setAdded((n) => n + 1);
          setTurn((n) => n + 1);
          setOpen({ ...open, draft: emptyItem(open.category, trip) });
        } else close();
      } catch {
        setError("Não conseguimos salvar agora. Tente de novo.");
      }
    });
  const upload = useCallback((fd: FormData) => uploadQuoteImageAction(p.slug, fd), [p.slug]);
  // no celular o resumo fica no fim da página: enquanto não aparece, uma barra fixa mostra total e ação
  const aside = useRef<HTMLElement>(null);
  const [asideVisible, setAsideVisible] = useState(false);
  useEffect(() => {
    const el = aside.current;
    if (!el) return;
    const io = new IntersectionObserver(([e]) => setAsideVisible(e.isIntersecting), { rootMargin: "0px 0px -80px 0px" });
    io.observe(el);
    return () => io.disconnect();
  }, []);
  const issues = p.items.filter((i) => i.issue);

  return (
    <div className="grid gap-10 lg:grid-cols-[minmax(0,1fr)_360px] lg:gap-14">
      <div className="min-w-0">
        {notice && (
          <Alert tone={notice.tone} className="mb-6">
            {notice.text}
          </Alert>
        )}

        {!locked && (
          <section aria-label="Incluir no orçamento">
            <h2 className="text-[22px] font-semibold tracking-[-0.03em]">O que entra na viagem?</h2>
            <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-5">
              {QUOTE_CATEGORIES.map((c) => {
                const Icon = categoryIcon(c);
                return (
                  <button
                    key={c}
                    type="button"
                    onClick={() => openAdd(c)}
                    className="relative flex items-center gap-3 rounded-[1.25rem] bg-surface p-4 text-left transition hover:bg-ink hover:text-white lg:max-xl:p-3 sm:flex-col sm:items-start sm:gap-6 last:max-sm:col-span-2"
                  >
                    <Icon className="h-6 w-6 shrink-0" />
                    <span className="text-[15px] font-semibold tracking-[-0.02em] lg:max-xl:text-[14px]">{ADD_TEXT[c]}</span>
                    {countOf(c) ? (
                      <span className="ml-auto inline-flex shrink-0 items-center gap-1 rounded-full bg-ink px-2 py-0.5 text-[12px] font-semibold text-white sm:absolute sm:right-3 sm:top-3">
                        <Check className="h-3 w-3" /> {countOf(c)}
                        <span className="sr-only">{countOf(c) === 1 ? "incluído" : "incluídos"}</span>
                      </span>
                    ) : (
                      <Plus className="absolute right-4 top-4 h-4 w-4 opacity-40 max-sm:hidden" />
                    )}
                  </button>
                );
              })}
            </div>
          </section>
        )}

        <section className={cn(!locked && "mt-12")} aria-label="Itens do orçamento">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-[22px] font-semibold tracking-[-0.03em]">Itens {p.items.length > 0 && <span className="text-muted">{p.items.length}</span>}</h2>
            {!locked && p.items.some((i) => !i.manual) && (
              <button type="button" disabled={pending} onClick={() => act(() => refreshPricesAction(p.slug, p.id))} className={buttonClass("secondary", "sm")}>
                <RefreshCw className={cn("h-4 w-4", pending && "animate-spin")} /> Atualizar preços
              </button>
            )}
          </div>
          {doubled
            .filter((g) => !ignored.includes(keyOf(g)))
            .map((g) => (
              <div key={g.group} role="status" className="mt-4 rounded-[1.5rem] bg-amber-50 px-5 py-4 text-amber-950">
                <p className="text-[15px] font-semibold">{g.group === "FLIGHT" ? `${g.items.length} voos no mesmo dia` : `${g.items.length} hospedagens nas mesmas datas`} estão somando no total.</p>
                <p className="mt-0.5 text-[14px]">São opções para o cliente escolher uma?</p>
                <div className="mt-3 flex flex-wrap gap-2">
                  <button type="button" disabled={pending} onClick={() => act(() => makeAlternativesAction(p.slug, p.id, g.items.map((i) => i.id)))} className={buttonClass("primary", "sm")}>
                    Sim, o cliente escolhe uma
                  </button>
                  <button type="button" onClick={() => setIgnored([...ignored, keyOf(g)])} className={buttonClass("ghost", "sm")}>
                    Não, {g.group === "FLIGHT" ? "são todos" : "são todas"} da viagem
                  </button>
                </div>
              </div>
            ))}
          {!p.items.length ? (
            <p className="mt-4 max-w-md text-[15px] leading-relaxed text-muted">Ainda não há nada aqui. Comece pelo voo ou pela hospedagem: o preço de venda é calculado sozinho, com as margens da sua loja.</p>
          ) : (
            <ul className={cn("mt-4 divide-y divide-line border-y border-line transition-opacity", pending && "opacity-60")}>
              {p.items.map((it, n) => (
                <ItemRow
                  key={it.id}
                  it={it}
                  outside={!!it.serviceDate && !!p.form.startDate && !!p.form.endDate && ((it.serviceEndDate ?? it.serviceDate) < p.form.startDate || it.serviceDate > p.form.endDate)}
                  lands={landsAfterCheckin(it, legs)}
                  first={n === 0}
                  last={n === p.items.length - 1}
                  locked={locked}
                  pending={pending}
                  onEdit={() => it.form && setOpen({ type: "add", category: it.form.category, mode: "manual", draft: it.form })}
                  onMove={(d) => act(() => moveQuoteItemAction(p.slug, p.id, it.id, d))}
                  onRemove={() => window.confirm(`Tirar “${it.title}” do orçamento?`) && act(() => removeQuoteItemAction(p.slug, p.id, it.id))}
                  onSelection={(s) => act(() => setSelectionAction(p.slug, p.id, it.id, s))}
                  onMargin={(v) => act(() => setQuoteMarginAction(p.slug, p.id, it.id, v))}
                />
              ))}
            </ul>
          )}
        </section>
      </div>

      <aside ref={aside} className="lg:sticky lg:top-32 lg:self-start">
        <div className="rounded-[1.75rem] bg-ink p-6 text-white">
          <p className="text-[13px] text-white/60">{p.total.plan ? "Total no Pix" : "Total pago"}</p>
          <p className="mt-1 text-[36px] font-semibold leading-none tracking-[-0.045em] tabular">{brl(p.total.pix)}</p>
          {p.total.plan && <p className="mt-2 text-[14px] text-white/70">ou {p.total.plan} sem juros</p>}
          {p.total.commission && <p className="mt-4 border-t border-white/15 pt-4 text-[14px] text-white/70">Sua comissão: <strong className="font-semibold text-white">{brl(p.total.commission)}</strong></p>}
          {p.state === "DRAFT" && (
            <div className="mt-6 space-y-2">
              <button type="button" disabled={pending || !p.items.length} onClick={publishAndSend} className={buttonClass("accent", "lg", "w-full !px-4")}>
                <MessageCircle className="h-5 w-5" /> {pending ? "Aguarde…" : "Liberar e mandar"}
              </button>
              <button type="button" disabled={pending || !p.items.length} onClick={() => act(() => publishQuoteAction(p.slug, p.id))} className={buttonClass("light", "md", "w-full")}>
                Só liberar o link
              </button>
            </div>
          )}
          {p.state === "EXPIRED" && (
            <button type="button" disabled={pending} onClick={() => act(() => renewQuoteAction(p.slug, p.id))} className={buttonClass("accent", "lg", "mt-6 w-full")}>
              <RefreshCw className={cn("h-5 w-5", pending && "animate-spin")} /> {pending ? "Conferindo preços…" : "Renovar por 5 dias"}
            </button>
          )}
          {p.state === "SENT" && (
            <div className="mt-6 space-y-2">
              <a href={p.whatsappUrl} target="_blank" rel="noreferrer" className={buttonClass("accent", "lg", "w-full")}>
                <MessageCircle className="h-5 w-5" /> Mandar no WhatsApp
              </a>
              <CopyButton text={p.publicUrl} label="Copiar link" copiedLabel="Link copiado" className={buttonClass("light", "md", "w-full")} />
            </div>
          )}
          <a href={p.publicUrl} target="_blank" rel="noreferrer" className="mt-4 flex items-center justify-center gap-2 py-1 text-[14px] font-semibold text-white/80 hover:text-white">
            <ExternalLink className="h-4 w-4" /> Ver como o cliente vê
          </a>
        </div>
        {p.state === "SENT" && <p className="mt-4 px-2 text-[13px] leading-relaxed text-muted">O link já está valendo. O que você mudar aqui aparece na hora para o cliente.</p>}
        {p.state === "EXPIRED" && <p className="mt-4 px-2 text-[13px] leading-relaxed text-muted">Este orçamento venceu: o cliente ainda abre o link, mas não consegue pagar. Renovar confere os preços e dá uma nova validade ao mesmo link.</p>}
        {p.state === "DRAFT" && <p className="mt-4 px-2 text-[13px] leading-relaxed text-muted">Rascunho: só a sua agência consegue abrir o link. “Liberar e mandar” abre o WhatsApp do cliente com a mensagem pronta.</p>}
        {!!issues.length && !locked && (
          <Alert tone="warning" className="mt-4">
            {issues.length === 1 ? "1 item precisa" : `${issues.length} itens precisam`} de atenção antes de o cliente conseguir pagar.
          </Alert>
        )}
        {!locked && (
          <button type="button" onClick={() => setOpen({ type: "trip" })} className={buttonClass("secondary", "md", "mt-4 w-full")}>
            <Pencil className="h-4 w-4" /> Editar cliente, viagem e textos
          </button>
        )}
      </aside>

      {(p.state === "DRAFT" || p.state === "SENT" || p.state === "EXPIRED") && !!p.items.length && !asideVisible && (
        <div className="fixed inset-x-0 bottom-0 z-30 flex items-center justify-between gap-3 border-t border-line bg-white/95 px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3 backdrop-blur sm:px-8 lg:hidden print:hidden">
          <span className="min-w-0">
            <span className="block text-[20px] font-semibold leading-tight tracking-[-0.03em] tabular">{brl(p.total.pix)}</span>
            <span className="block text-[12px] text-muted">{p.total.commission ? `sua comissão ${brl(p.total.commission)}` : "total no Pix"}</span>
          </span>
          {p.state === "DRAFT" ? (
            <button type="button" disabled={pending} onClick={publishAndSend} className={buttonClass("accent", "md", "!h-12")}>
              <MessageCircle className="h-5 w-5" /> {pending ? "Aguarde…" : "Liberar e mandar"}
            </button>
          ) : p.state === "EXPIRED" ? (
            <button type="button" disabled={pending} onClick={() => act(() => renewQuoteAction(p.slug, p.id))} className={buttonClass("accent", "md", "!h-12")}>
              {pending ? "Aguarde…" : "Renovar"}
            </button>
          ) : (
            <a href={p.whatsappUrl} target="_blank" rel="noreferrer" className={buttonClass("accent", "md", "!h-12")}>
              <MessageCircle className="h-5 w-5" /> Mandar
            </a>
          )}
        </div>
      )}

      {open?.type === "trip" && (
        <Dialog title="Cliente e viagem" eyebrow={`Orçamento ${p.number}`} onClose={close}>
          <QuoteForm action={updateQuoteAction.bind(null, p.slug, p.id)} upload={upload} values={p.form} known={p.known} minDate={p.minDate} today={p.today} lastConditions={p.lastConditions} submitLabel="Salvar" full onDone={close} />
        </Dialog>
      )}
      {open?.type === "add" && (
        <Dialog
          wide
          title={open.draft.id ? "Editar item" : `Incluir ${ADD_TEXT[open.category].toLowerCase()}`}
          eyebrow={QUOTE_CATEGORY_LABEL[open.category]}
          onClose={askClose}
          footer={
            open.mode === "manual" && !waiting ? (
              <div className="flex flex-wrap items-center gap-2">
                <button type="submit" form="quote-manual" disabled={pending} className={buttonClass("primary", "lg", "w-full sm:w-auto")}>
                  {pending ? "Salvando…" : open.draft.id ? "Salvar item" : "Incluir no orçamento"}
                </button>
                {!open.draft.id && (
                  <button type="button" disabled={pending} onClick={() => saveManual(true)} className={buttonClass("ghost", "lg", "w-full sm:w-auto")}>
                    Incluir e digitar outro
                  </button>
                )}
                {added > 0 && <span role="status" className="text-[14px] text-muted">{included(added)}</span>}
              </div>
            ) : open.mode !== "manual" && added > 0 ? (
              <div className="flex flex-wrap items-center gap-2">
                <span role="status" className="mr-auto inline-flex items-center gap-2 text-[15px] font-semibold max-sm:w-full">
                  <Check className="h-5 w-5 text-accent-ink" /> {included(added)}
                </span>
                {next && (
                  <button type="button" onClick={() => openAdd(next)} className={buttonClass("secondary", "md", "max-sm:flex-1")}>
                    Próximo: {ADD_TEXT[next].toLowerCase()}
                  </button>
                )}
                <button type="button" onClick={close} className={buttonClass("primary", "md", "max-sm:flex-1")}>
                  Pronto
                </button>
              </div>
            ) : undefined
          }
        >
          {!open.draft.id && kindsOf(open.category).length > 0 && (
            <div className="mb-6 flex flex-wrap gap-1 rounded-[1.25rem] bg-surface p-1" role="group" aria-label="De onde vem o item">
              {[...kindsOf(open.category).map((k) => ({ mode: k.kind as typeof open.mode, label: KIND_LABEL[k.kind] })), { mode: "manual" as const, label: "Fora da loja" }].map((m) => (
                <button key={m.mode} type="button" aria-pressed={open.mode === m.mode} onClick={() => (setOpen({ ...open, mode: m.mode }), setError(null))} className={cn("flex-1 whitespace-nowrap rounded-2xl px-4 py-2.5 text-[14px] font-semibold", open.mode === m.mode ? "bg-white text-ink shadow-sm" : "text-muted hover:text-ink")}>
                  {m.label}
                </button>
              ))}
            </div>
          )}
          {open.mode === "manual" && (
            <p className="mb-6 rounded-2xl bg-surface px-4 py-3 text-[14px] leading-relaxed text-muted">
              <strong className="font-semibold text-ink">Quem emite é a sua agência.</strong> O cliente paga tudo junto no link. O custo que você informar volta no seu repasse, com a sua comissão.
            </p>
          )}
          {open.mode === "manual" ? (
            <ManualForm key={turn} id="quote-manual" saved={p.saved.filter((s) => s.form.category === open.category)} value={open.draft} onChange={(draft) => setOpen({ ...open, draft })} onSubmit={() => saveManual()} error={error} minDate={p.minDate} upload={upload} preview={(i) => previewPriceAction(p.slug, i)} onWaiting={setWaiting}
              flights={p.flightSearch ? { options: (q, t) => flightOptionsAction(p.slug, q, t), offers: (q, t) => flightOffersAction(p.slug, q, t) } : undefined}
            />
          ) : (
            <CatalogPicker key={`${turn}-${open.mode}`} slug={p.slug} quoteId={p.id} kind={open.mode} trip={trip} minDate={p.minDate} destinations={p.catalog.find((k) => k.kind === open.mode)?.destinations ?? []} onAdded={() => setAdded((n) => n + 1)} />
          )}
        </Dialog>
      )}
    </div>
  );
}

function ItemRow({
  it,
  outside,
  lands,
  first,
  last,
  locked,
  pending,
  onEdit,
  onMove,
  onRemove,
  onSelection,
  onMargin,
}: {
  it: AgencyItemVM;
  /** Data fora do período da viagem (a viagem mudou e o item ficou). */
  outside: boolean;
  /** O voo só chega depois do check-in: dia da chegada. */
  lands: string | null;
  first: boolean;
  last: boolean;
  locked: boolean;
  pending: boolean;
  onEdit: () => void;
  onMove: (d: -1 | 1) => void;
  onRemove: () => void;
  onSelection: (s: QuoteSelection) => void;
  onMargin: (v: string | null) => void;
}) {
  const Icon = categoryIcon(it.category);
  const codes = [...new Set((it.form?.segments ?? []).flatMap((s) => airlineCodes(s.flight)))];
  const rule = it.category === "FLIGHT" ? flightPriceRule(it.form?.price.public) : null;
  const [margin, setMargin] = useState<string | null>(null);
  const [menu, setMenu] = useState(false);
  const icon = "grid h-9 w-9 place-items-center rounded-full text-muted transition hover:bg-surface hover:text-ink disabled:opacity-25";
  const dates = [it.serviceDate, it.serviceEndDate].filter(Boolean).map((d) => formatDateBr(d, { weekday: false })).join(" a ");
  return (
    <li className="py-5">
      <div className="flex gap-4">
        <span className="relative hidden h-20 w-24 shrink-0 overflow-hidden rounded-2xl bg-surface-2 sm:block">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={it.imageUrl} alt="" loading="lazy" className="absolute inset-0 h-full w-full object-cover" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-4">
            <div className="min-w-0">
              <p className="flex items-center gap-1.5 text-[13px] text-muted">
                {codes.length ? <AirlineLogos codes={codes} size={20} /> : <Icon className="h-4 w-4 shrink-0" />} {QUOTE_CATEGORY_LABEL[it.category] ?? ""}
              </p>
              <h3 className="mt-0.5 text-[17px] font-semibold leading-snug tracking-[-0.02em]">{it.title}</h3>
            </div>
            <div className="shrink-0 text-right">
              <p className="text-[17px] font-semibold tracking-[-0.02em] tabular">{brl(it.pix)}</p>
              {it.commission && <p className="text-[13px] text-muted">comissão {brl(it.commission)}</p>}
            </div>
          </div>
          <p className="mt-0.5 text-[14px] leading-relaxed text-muted">{[it.subtitle, dates, it.pax].filter(Boolean).join(" · ")}</p>
          <p className="mt-0.5 text-[13px] text-muted">{it.manual ? "Fora da loja: sua agência emite" : "Da loja: a Subrinho emite, preço travado"}</p>
          {rule && (
            <p className="mt-0.5 text-[13px] text-muted">
              Preço da companhia {brl(rule.public)} − {pctLabel(rule.pct)}
              {Number(it.pix) > Number(rule.target) ? `: o seu custo não deixa chegar a ${brl(rule.target)}` : ""}
            </p>
          )}
          {it.skipped && <p className="mt-2 text-[13px] font-medium text-muted">Ficou de fora: o cliente não comprou este item.</p>}
          {outside && !locked && (
            <p className="mt-2 flex items-start gap-2 text-[14px] font-medium text-amber-800">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" /> Fora das datas da viagem
            </p>
          )}
          {lands && !locked && (
            <p className="mt-2 flex items-start gap-2 text-[14px] font-medium text-amber-800">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" /> O voo chega em {formatDateBr(lands)}, depois do check-in
            </p>
          )}
          {it.issue && !locked && (
            <p className="mt-2 flex items-start gap-2 text-[14px] font-medium text-amber-800">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" /> {it.issue}
            </p>
          )}
          {it.priceValidUntil && <p className="mt-1 text-[13px] text-muted">Preço garantido até {dateTime(it.priceValidUntil)}</p>}
          {it.internalNote && <p className="mt-1 text-[13px] text-muted">Só a agência vê: {it.internalNote}</p>}
          {!locked && (
            <div className="mt-3 flex flex-wrap items-center gap-x-2 gap-y-2">
              <Select aria-label={`Como ${it.title} entra no orçamento`} value={it.rawSelection} disabled={pending} onChange={(e) => onSelection(e.target.value as QuoteSelection)} className="!h-9 !w-auto min-w-0 max-w-[9.75rem] flex-1 basis-28 !rounded-full !py-0 !text-[13px] font-semibold">
                <option value="INCLUDED">Incluído</option>
                <option value="OPTIONAL">Opcional</option>
                <option value="ALTERNATIVE">Uma das opções</option>
              </Select>
              {it.margin &&
                (margin === null ? (
                  <button
                    type="button"
                    onClick={() => setMargin(it.margin!.pct.replace(".", ","))}
                    title={it.margin.overridden ? `Alterada por você. O padrão é ${it.margin.defaultPct.replace(".", ",")}%` : "Mudar a sua comissão neste item"}
                    className={cn("h-9 whitespace-nowrap rounded-full px-3.5 text-[13px] font-semibold", it.margin.overridden ? "bg-ink text-white hover:bg-ink/85" : "bg-surface hover:bg-surface-2")}
                  >
                    Comissão {it.margin.pct.replace(".", ",")}%
                  </button>
                ) : (
                  <form
                    className="flex flex-wrap items-center gap-1.5"
                    onSubmit={(e) => {
                      e.preventDefault();
                      onMargin(margin);
                      setMargin(null);
                    }}
                  >
                    <Input aria-label="Sua comissão em %" autoFocus inputMode="decimal" value={margin} onChange={(e) => setMargin(e.target.value)} className="!h-9 !w-20 !rounded-full !text-[13px]" />
                    <button className={buttonClass("primary", "sm")}>Aplicar</button>
                    {it.margin.overridden && (
                      <button type="button" onClick={() => (onMargin(null), setMargin(null))} className={buttonClass("ghost", "sm")}>
                        Voltar a {it.margin.defaultPct.replace(".", ",")}%
                      </button>
                    )}
                    <button type="button" onClick={() => setMargin(null)} className={buttonClass("ghost", "sm")}>
                      Cancelar
                    </button>
                  </form>
                ))}
              {it.margin && margin !== null && !it.manual && <p className="w-full text-[13px] text-muted">O preço da Subrinho não muda: aqui você ajusta só a sua parte.</p>}
              <span className="ml-auto flex">
                {it.manual && (
                  <button type="button" onClick={onEdit} className={icon} aria-label={`Editar ${it.title}`} title="Editar">
                    <Pencil className="h-4 w-4" />
                  </button>
                )}
                <span className="relative" onBlur={(e) => !e.currentTarget.contains(e.relatedTarget) && setMenu(false)} onKeyDown={(e) => e.key === "Escape" && setMenu(false)}>
                  <button type="button" disabled={pending} aria-expanded={menu} onClick={() => setMenu(!menu)} className={icon} aria-label={`Mais opções de ${it.title}`} title="Mais opções">
                    <Ellipsis className="h-5 w-5" />
                  </button>
                  {menu && (
                    <span className="absolute right-0 top-full z-20 mt-1 flex w-52 flex-col rounded-[1.25rem] bg-white p-1.5 text-[14px] font-medium shadow-[0_16px_48px_rgb(10_10_20/0.18)] ring-1 ring-line [&>button]:flex [&>button]:h-11 [&>button]:items-center [&>button]:gap-3 [&>button]:rounded-2xl [&>button]:px-3.5 [&>button]:text-left">
                      {!first && (
                        <button type="button" onClick={() => (setMenu(false), onMove(-1))} className="hover:bg-surface">
                          <ArrowUp className="h-4 w-4 text-muted" /> Subir
                        </button>
                      )}
                      {!last && (
                        <button type="button" onClick={() => (setMenu(false), onMove(1))} className="hover:bg-surface">
                          <ArrowDown className="h-4 w-4 text-muted" /> Descer
                        </button>
                      )}
                      <button type="button" onClick={() => (setMenu(false), onRemove())} className="text-red-700 hover:bg-red-50">
                        <Trash2 className="h-4 w-4" /> Tirar do orçamento
                      </button>
                    </span>
                  )}
                </span>
              </span>
            </div>
          )}
          {locked && it.selection === "OPTIONAL" && <Badge className="mt-2">Opcional</Badge>}
        </div>
      </div>
    </li>
  );
}
