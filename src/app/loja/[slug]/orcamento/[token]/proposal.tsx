"use client";

/**
 * Orçamento para o cliente: a viagem inteira num olhar, depois um capítulo por categoria (com as escolhas),
 * o dia a dia e o fechamento. O total acompanha cada escolha e fica sempre à vista.
 */
import { ArrowRight, CalendarPlus, Check, ChevronDown, MessageCircle, Printer, Share2, Ticket, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { Alert, buttonClass, cn } from "@/components/ui";
import { brl } from "@/lib/format";
import { resolveSelection } from "@/lib/quote";
import { CHAPTERS, chapterLine, storyDays, tripCalendar, tripRibbon, tripRoute } from "@/lib/quote-view";
import type { QuoteItemVM } from "../../_components/quote-vm";
import { payQuoteAction } from "./actions";
import { Chapter, CHAPTER_ICON, FlightItem, PlainItem, TicketItem, TripRibbon, type Choice, type Story } from "./pieces";
import { DayFilm } from "./day-film";
import { jumpTo, START } from "./jump";
import { Paper, readyPaper, type PaperInfo } from "./paper";
import { CabinWall } from "./plane-window";
import { PLANE, RouteGlobe } from "./route-globe";
import { StayStage } from "./stay-stage";
import { StorySheet } from "./story-sheet";
import { BottomBar, DAYS_ICON, END_ICON, NextStop, TopNav, TripMenu, useWhere, type Stop } from "./trip-nav";
import "./quote.css";

type Props = {
  slug: string;
  token: string;
  version: number;
  title: string;
  cover: string;
  destination: string | null;
  /** Primeiro nome, para falar com o cliente. */
  name: string;
  traveler: string;
  /** Total de pessoas (valor por pessoa). */
  people: number;
  items: QuoteItemVM[];
  /** Fotos e textos do catálogo, por item; chegam depois da página (nunca seguram a abertura). */
  stories: Partial<Record<string, Story>>;
  showItemPrices: boolean;
  maxInstallments: number;
  /** Só com o orçamento enviado e dentro da validade dá para pagar. */
  canPay: boolean;
  /** Já comprado: mostra o valor cobrado e leva para a conta. */
  paid: boolean;
  accountUrl: string;
  /** Texto no lugar do botão (rascunho visto pela agência, vencido, pago). */
  closedText: string | null;
  validText: string | null;
  /** "https://wa.me/55…?text=" (a mensagem entra no fim). */
  whatsapp: string | null;
  number: number;
  conditions: string | null;
  /** Marca, recado e endereço para a versão em papel. */
  paper: PaperInfo;
};

const isShort = (c: { key: string; items: unknown[] }) => !["FLIGHT", "LODGING", "TICKETS", "HOUSES"].includes(c.key) && c.items.length === 1;
const cents = (v: string) => Math.round(Number(v) * 100);
const total = (items: QuoteItemVM[], k: "pix" | "installment") => items.reduce((t, i) => t + cents(i[k]), 0);

export function Proposal(p: Props) {
  const [selected, setSelected] = useChoices(p.token, p.items, p.canPay);
  const [message, setMessage] = useState<{ tone: "warning" | "danger" | "success"; text: string } | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const chosen = useMemo(() => resolveSelection(p.items, selected), [p.items, selected]);
  const on = useMemo(() => new Set(chosen.map((i) => i.id)), [chosen]);
  const days = useMemo(() => storyDays(chosen), [chosen]);
  const ribbon = useMemo(() => tripRibbon(chosen), [chosen]);
  const route = useMemo(() => tripRoute(chosen, p.destination), [chosen, p.destination]);
  const photos = useMemo(() => new Map(chosen.filter((i) => !i.stockPhoto).map((i) => [i.id, i.imageUrl])), [chosen]);
  const chapters = CHAPTERS.map((c) => {
    const items = p.items.filter((i) => i.group === c.key);
    return { ...c, items, picked: items.filter((i) => on.has(i.id)) };
  }).filter((c) => c.items.length);
  // no computador, partes curtas (carro, seguro, chip) dividem a linha de duas em duas
  const rows: (typeof chapters)[] = [];
  for (const c of chapters) {
    const last = rows.at(-1);
    if (last?.length === 1 && isShort(last[0]) && isShort(c)) last.push(c);
    else rows.push([c]);
  }
  const pix = total(chosen, "pix");
  const parcel = Math.floor(total(chosen, "installment") / p.maxInstallments);

  // as partes da viagem, com o que está em cada uma agora: alimenta o topo, o menu do celular e o "a seguir"
  const stops: Stop[] = [
    ...chapters.map((c) => {
      const open = c.items.filter((i) => i.selection !== "INCLUDED").length;
      const line = c.picked.length > 1 ? chapterLine(c.key, c.picked) : c.picked[0]?.title;
      return {
        id: c.id,
        label: c.label,
        icon: CHAPTER_ICON[c.key] ?? Ticket,
        line: line ?? (open > 1 ? `${open} opcionais para conhecer` : "Opcional, fora do total"),
        price: p.showItemPrices && c.picked.length ? brl(total(c.picked, "pix") / 100) : null,
      };
    }),
    ...(days.length > 1 ? [{ id: "dia-a-dia", label: "Dia a dia", icon: DAYS_ICON, line: "O que acontece em cada dia", price: null }] : []),
    { id: "reservar", label: p.canPay ? "Reservar" : "Resumo", icon: END_ICON, line: p.paid ? "O que você comprou" : p.canPay ? "Resumo e total" : "O que está incluído", price: brl(pix / 100) },
  ];
  const { at, past } = useWhere(p.token, stops.map((s) => s.id));
  const [menu, setMenu] = useState(false);
  const after = (id: string) => stops[stops.findIndex((s) => s.id === id) + 1];
  // link que já chega com #parte: as cenas só têm a altura final depois de montar
  useEffect(() => {
    const id = location.hash.slice(1);
    if (id) requestAnimationFrame(() => document.getElementById(id)?.scrollIntoView({ behavior: "instant" }));
  }, []);

  const toggle = (it: QuoteItemVM) => {
    setMessage(null);
    setSelected((cur) => {
      if (it.selection === "OPTIONAL") return cur.includes(it.id) ? cur.filter((x) => x !== it.id) : [...cur, it.id];
      const mates = p.items.filter((x) => x.group === it.group && x.selection === "ALTERNATIVE").map((x) => x.id);
      return [...cur.filter((x) => !mates.includes(x)), it.id];
    });
  };
  const pay = () =>
    start(async () => {
      setMessage(null);
      try {
        const r = await payQuoteAction(p.slug, p.token, { selected: chosen.map((i) => i.id), expectedPix: (pix / 100).toFixed(2), version: p.version });
        if (r?.review) setMessage({ tone: "warning", text: r.review });
        else if (r?.error) setMessage({ tone: "danger", text: r.error });
      } catch (e) {
        // o redirecionamento do Next passa por aqui: deixa seguir
        if (e && typeof e === "object" && "digest" in e && String((e as { digest: unknown }).digest).startsWith("NEXT_REDIRECT")) throw e;
        setMessage({ tone: "danger", text: "Não conseguimos abrir o pagamento agora. Tente de novo em instantes." });
      }
    });
  const share = async () => {
    // sem a #parte: quem recebe começa pela abertura
    const url = window.location.origin + window.location.pathname;
    try {
      if (navigator.share) return await navigator.share({ title: p.title, url });
      await navigator.clipboard.writeText(url);
      setMessage({ tone: "success", text: "Link copiado. É só colar na conversa." });
    } catch (e) {
      // fechou a janela de compartilhar: não é erro
      if ((e as Error)?.name !== "AbortError") setMessage({ tone: "warning", text: "Não deu para copiar sozinho. Copie o endereço no topo do navegador." });
    }
  };
  const [printing, setPrinting] = useState(false);
  const print = async () => {
    setPrinting(true);
    await readyPaper();
    setPrinting(false);
    window.print();
  };
  const calendar = () => {
    const url = URL.createObjectURL(new Blob([tripCalendar(p.title, chosen, p.token)], { type: "text/calendar" }));
    Object.assign(document.createElement("a"), { href: url, download: "viagem.ics" }).click();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  };

  const choiceOf = (it: QuoteItemVM): Choice => {
    const rival = it.selection === "ALTERNATIVE" ? chosen.find((x) => x.group === it.group && x.selection === "ALTERNATIVE") : undefined;
    return {
      on: on.has(it.id),
      delta: rival && rival.id !== it.id ? cents(it.pix) - cents(rival.pix) : null,
      showPrice: p.showItemPrices || it.selection !== "INCLUDED",
      canChoose: p.canPay && !pending,
      onToggle: () => toggle(it),
      askUrl: p.whatsapp && !p.paid ? p.whatsapp + encodeURIComponent(`Oi! Sobre o orçamento "${p.title}" (nº ${p.number}), tenho uma dúvida: ${it.title}.`) : null,
    };
  };
  const talkUrl = p.whatsapp && p.whatsapp + encodeURIComponent([`Oi! Estou vendo o orçamento "${p.title}" (nº ${p.number}).`, ...(p.canPay ? ["", "Minha viagem até aqui:", ...chosen.map((i) => `• ${i.title}`), `Total no Pix: ${brl(pix / 100)}`] : []), "", "Quero falar sobre: "].join("\n"));
  const opened = p.items.find((i) => i.id === open);
  const openedStory = open ? p.stories[open] : undefined;

  const closing = p.paid ? `Boa viagem, ${p.name}` : p.people > 1 ? "Só faltam vocês" : "Só falta você";
  const parcels = `ou ${p.maxInstallments}x de ${brl(parcel / 100)} sem juros`;
  const perPerson = p.people > 1 ? `${brl(Math.round(pix / p.people) / 100)} por pessoa no Pix` : null;
  const daysLine = p.canPay && p.items.some((i) => i.selection !== "INCLUDED") ? "Montado com o que está na sua viagem agora." : null;

  return (
    <>
      {route && <RouteGlobe route={route} />}
      <div id={START} tabIndex={-1} className="scroll-mt-[var(--store-top,72px)] outline-none" />
      {chapters.length > 1 && (
        <section aria-label="Sua viagem" className="mx-auto max-w-[110rem] px-3 pt-3 sm:px-4 sm:pt-4">
          <ul className="flex flex-wrap gap-3 sm:gap-4 lg:h-[min(68svh,640px)] lg:flex-nowrap">
            {chapters.map((c) => (
              <CoverTile key={c.key} chapter={c} />
            ))}
          </ul>
          {ribbon && (
            <div className="mt-3 sm:mt-4">
              <TripRibbon ribbon={ribbon} onGo={jumpTo} />
            </div>
          )}
        </section>
      )}

      <TopNav onMenu={() => setMenu(true)} stops={stops.slice(0, -1)} at={at} past={past}>
        <button type="button" onClick={() => setMenu(true)} aria-haspopup="dialog" title="Ver o resumo da viagem" className="flex h-12 items-center gap-2 whitespace-nowrap rounded-2xl px-3 text-right leading-tight hover:bg-surface">
          <span aria-live="polite">
            <span className="block text-[13px] text-muted">{p.paid ? "Total pago" : "Total no Pix"}</span>
            <span key={pix} className="tick block text-[19px] font-semibold tracking-[-0.035em] tabular">{brl(pix / 100)}</span>
          </span>
          <ChevronDown className="h-4 w-4 text-muted" aria-hidden />
        </button>
        {p.canPay && (
          <button type="button" onClick={pay} disabled={pending || !chosen.length} className={buttonClass("accent", "md", "!h-12")}>
            {pending ? "Confirmando…" : <span>Reservar<span className="max-xl:hidden"> e pagar</span></span>}
          </button>
        )}
      </TopNav>

      {rows.map((row) => {
        const half = row.length > 1;
        const parts = row.map((c, k) => {
        const choice = c.items.some((i) => i.selection === "ALTERNATIVE");
        const optional = c.items.every((i) => i.selection === "OPTIONAL");
        const line = !p.canPay ? null : choice ? "Compare e escolha a que combina com você. O total muda na hora." : optional ? "Só entra no total se você quiser." : null;
        const n = c.items.length;
        return (
          <Chapter key={c.key} id={c.id} title={c.label} line={line} half={half} ownHead={c.key === "LODGING"}>
            {c.key === "FLIGHT" && (
              <div className="space-y-14">
                {c.items.map((it) => (
                  <FlightItem key={it.id} it={it} c={choiceOf(it)} traveler={p.traveler} />
                ))}
              </div>
            )}
            {c.key === "LODGING" && (
              <div className="space-y-10">
                {/* "escolha uma" divide a mesma cena; o resto (hotéis em sequência, opcionais) tem a sua */}
                {[c.items.filter((i) => i.selection === "ALTERNATIVE"), ...c.items.filter((i) => i.selection !== "ALTERNATIVE").map((i) => [i])]
                  .filter((g) => g.length)
                  .map((g, i) => (
                    <StayStage key={g[0].id} title={i ? undefined : c.label} items={g} stories={p.stories} choiceOf={choiceOf} onOpen={setOpen} />
                  ))}
              </div>
            )}
            {c.key === "TICKETS" && (
              <div className={cn("grid gap-4", n > 1 && "md:grid-cols-2", n > 2 && n !== 4 && "xl:grid-cols-3")}>
                {c.items.map((it) => (
                  <TicketItem key={it.id} it={it} c={choiceOf(it)} story={p.stories[it.id]} solo={n === 1} onOpen={() => setOpen(it.id)} />
                ))}
              </div>
            )}
            {!["FLIGHT", "LODGING", "TICKETS"].includes(c.key) && (
              <div className={cn("space-y-4", half && "lg:flex lg:grow lg:flex-col")}>
                {c.items.map((it) => (
                  <PlainItem key={it.id} it={it} c={choiceOf(it)} half={half} />
                ))}
              </div>
            )}
            <NextStop stop={after(c.id)} className={half && !k ? "lg:invisible" : undefined} />
          </Chapter>
        );
        });
        return half ? (
          <div key={row[0].key} className="mx-auto max-w-[110rem] lg:grid lg:grid-cols-2">
            {parts}
          </div>
        ) : (
          parts[0]
        );
      })}

      {days.length > 1 && (
        <section id="dia-a-dia" tabIndex={-1} aria-label="Dia a dia" className="outline-none scroll-mt-[calc(var(--store-top,72px)-2.75rem)] pt-20 sm:pt-28 lg:scroll-mt-[var(--store-top,72px)] motion-safe:lg:pt-0">
          <DayFilm days={days} photos={photos} line={daysLine} />
          {p.paid && (
            <p className="mx-auto max-w-[110rem] px-4 pt-6 sm:px-8">
              <button type="button" onClick={calendar} className={buttonClass("light", "lg")}>
                <CalendarPlus className="h-5 w-5" /> Colocar no meu calendário
              </button>
            </p>
          )}
        </section>
      )}

      <section id="reservar" tabIndex={-1} aria-label="Fechar a viagem" className="mx-auto mt-24 max-w-[110rem] scroll-mt-[calc(var(--store-top,72px)+1rem)] outline-none px-3 sm:mt-32 sm:px-4">
        <div className="grid overflow-hidden rounded-[2rem] bg-ink text-white sm:rounded-[2.5rem] lg:grid-cols-[1fr_1.1fr]">
          {/* a mesma janela da abertura, com a mesma paisagem: agora só falta embarcar */}
          <div className="closing-window relative isolate h-[26rem] overflow-hidden sm:h-[32rem] lg:h-auto lg:min-h-[52rem]" aria-hidden>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={p.cover} alt="" loading="lazy" className="absolute inset-0 -z-10 h-full w-full object-cover" />
            <CabinWall sides={false} closed={false} />
          </div>
          <div className="flex flex-col p-6 sm:p-12">
            <h2 className="display text-[clamp(2.75rem,6vw,5rem)]">{closing}</h2>
            <ul className="mt-8 space-y-3.5 text-[16px]">
              {chosen.map((i) => (
                <li key={i.id} className="flex gap-3">
                  <Check className="mt-0.5 h-5 w-5 shrink-0 text-white/60" aria-hidden />
                  <span className="min-w-0 flex-1">{i.title}</span>
                  {p.showItemPrices && <span className="shrink-0 text-white/70 tabular">{brl(i.pix)}</span>}
                </li>
              ))}
            </ul>
            <div className="mt-auto pt-12">
            <p className="text-[16px] text-white/70">{p.paid ? "Total pago" : "Total no Pix"}</p>
            <p key={pix} className="tick mt-1 text-[clamp(2.75rem,6vw,4.5rem)] font-semibold leading-none tracking-[-0.06em] tabular">{brl(pix / 100)}</p>
            {!p.paid && (
              <p className="mt-4 text-[16px] leading-relaxed text-white/75">
                {parcels}
                {perPerson && <span className="block">{perPerson}</span>}
              </p>
            )}
            <div className="mt-8 flex flex-col gap-2">
              {p.canPay ? (
                <button type="button" onClick={pay} disabled={pending || !chosen.length} className={buttonClass("accent", "lg", "w-full !h-16 text-[18px]")}>
                  {pending ? "Confirmando preços…" : "Reservar e pagar"} {!pending && <ArrowRight className="h-5 w-5" />}
                </button>
              ) : (
                p.closedText && <p className="rounded-2xl bg-white/10 px-5 py-4 text-[15px] font-medium">{p.closedText}</p>
              )}
              {p.paid && (
                <a href={p.accountUrl} className={buttonClass("accent", "lg", "w-full")}>
                  Ver meu pedido
                </a>
              )}
              {talkUrl && (
                <a href={talkUrl} target="_blank" rel="noreferrer" className={cn(buttonClass("light", "lg", "w-full"), "!bg-white/10 !text-white !ring-0 hover:!bg-white/20")}>
                  <MessageCircle className="h-5 w-5" /> Falar com a agência
                </a>
              )}
            </div>
            {p.validText && <p className="mt-5 text-[14px] leading-relaxed text-white/65">{p.validText}</p>}
            </div>
          </div>
        </div>
        <div className="flex flex-wrap justify-center gap-x-8 gap-y-1 pt-5">
          <button type="button" onClick={share} className="inline-flex h-11 items-center gap-2 text-[15px] font-semibold text-ink/70 hover:text-ink">
            <Share2 className="h-4 w-4" /> Mandar para quem vai junto
          </button>
          <button type="button" onClick={print} disabled={printing} className="inline-flex h-11 items-center gap-2 text-[15px] font-semibold text-ink/70 hover:text-ink">
            <Printer className="h-4 w-4" /> {printing ? "Preparando o PDF…" : "Imprimir ou salvar em PDF"}
          </button>
        </div>
        {p.conditions && (
          <div className="mx-auto max-w-[68ch] pt-12">
            <h2 className="text-[22px] font-semibold tracking-[-0.03em]">Condições</h2>
            <p className="mt-3 whitespace-pre-line text-[15px] leading-relaxed text-muted">{p.conditions}</p>
          </div>
        )}
      </section>

      {/* aviso sempre à vista: dá para pagar de qualquer ponto da página */}
      {message && (
        <div role="status" className="fixed inset-x-4 bottom-24 z-50 mx-auto max-w-lg lg:bottom-6">
          <Alert tone={message.tone} className="pr-12 shadow-xl">
            {message.text}
          </Alert>
          <button type="button" onClick={() => setMessage(null)} aria-label="Fechar aviso" className="absolute right-1.5 top-1.5 grid h-10 w-10 place-items-center rounded-full">
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      <BottomBar past={past} onMenu={() => setMenu(true)}>
        <span className="min-w-0 flex-1 text-right">
          <span className="block text-[13px] leading-tight text-muted">{p.paid ? "Total pago" : "Total no Pix"}</span>
          <span key={pix} className="tick block text-[18px] font-semibold leading-tight tracking-[-0.03em] tabular">{brl(pix / 100)}</span>
        </span>
        {p.canPay && (
          <button type="button" onClick={pay} disabled={pending || !chosen.length} className={buttonClass("accent", "md", "!h-12 shrink-0")}>
            {pending ? "Um instante…" : "Reservar"}
          </button>
        )}
        {p.paid && (
          <a href={p.accountUrl} className={buttonClass("accent", "md", "!h-12 shrink-0")}>
            Ver pedido
          </a>
        )}
      </BottomBar>
      {menu && (
        <TripMenu
          title={p.title}
          stops={stops}
          at={at}
          onClose={() => setMenu(false)}
          footer={
            talkUrl && (
              <a href={talkUrl} target="_blank" rel="noreferrer" className={buttonClass("light", "lg", "w-full")}>
                <MessageCircle className="h-5 w-5" /> Falar com a agência
              </a>
            )
          }
        />
      )}

      <Paper
        info={p.paper}
        title={p.title}
        cover={p.cover}
        name={p.name}
        chapters={chapters}
        stories={p.stories}
        days={days}
        ribbon={ribbon}
        showPrice={(it) => p.showItemPrices || it.selection !== "INCLUDED"}
        closing={{ heading: closing, label: p.paid ? "Total pago" : "Total no Pix", total: brl(pix / 100), parcels: p.paid ? null : parcels, perPerson: p.paid ? null : perPerson, note: p.validText ?? p.closedText, link: p.canPay ? "Reservar esta viagem" : "Abrir a viagem" }}
        conditions={p.conditions}
      />

      {opened && openedStory && <StorySheet it={opened} story={openedStory} c={choiceOf(opened)} onClose={() => setOpen(null)} />}
    </>
  );
}

/** Escolhas do cliente, lembradas no aparelho: ele volta amanhã e está tudo como deixou. */
function useChoices(token: string, items: QuoteItemVM[], active: boolean) {
  const key = `orcamento:${token}`;
  const [selected, setSelected] = useState<string[]>([]);
  const ready = useRef(false);
  useEffect(() => {
    if (!active) return;
    try {
      const saved: unknown = JSON.parse(localStorage.getItem(key) ?? "[]");
      const valid = Array.isArray(saved) ? items.filter((i) => i.selection !== "INCLUDED" && saved.includes(i.id)).map((i) => i.id) : [];
      // o servidor não conhece o aparelho: só dá para ler depois de montar
      if (valid.length) setSelected(valid);
    } catch {
      // navegação privada ou dado estragado: segue com as escolhas padrão
    }
    // só ao abrir: depois quem manda é o clique
  }, []);
  useEffect(() => {
    if (!active) return;
    // a primeira passada roda antes de a leitura valer: não apaga o que estava salvo
    if (!ready.current) {
      ready.current = true;
      return;
    }
    try {
      localStorage.setItem(key, JSON.stringify(selected));
    } catch {
      // sem espaço ou bloqueado: a escolha vale só nesta visita
    }
  }, [active, key, selected]);
  return [selected, setSelected] as const;
}

type ChapterVM = { key: string; id: string; label: string; items: QuoteItemVM[]; picked: QuoteItemVM[] };

/** Porta de entrada de cada categoria. No computador, a que recebe o mouse se abre e as outras encolhem. */
function CoverTile({ chapter: c }: { chapter: ChapterVM }) {
  const Icon = CHAPTER_ICON[c.key];
  const face = c.picked.find((i) => !i.stockPhoto) ?? c.items.find((i) => !i.stockPhoto);
  return (
    <li className="cover-tile group/tile min-w-[calc(50%-0.375rem)] flex-1 sm:min-w-[13rem] lg:min-w-0">
      <a
        href={`#${c.id}`}
        onClick={(e) => {
          e.preventDefault();
          jumpTo(c.id);
        }}
        className={cn("group relative isolate flex h-48 flex-col justify-between overflow-hidden rounded-[1.75rem] p-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink max-sm:group-[&:last-child:nth-child(odd)]/tile:h-32 sm:h-60 sm:p-6 lg:h-full lg:rounded-[2.25rem]", face || c.key !== "FLIGHT" ? "bg-ink text-white" : "bg-accent text-accent-fg")}
      >
        {!face && c.key === "FLIGHT" && (
          <svg viewBox="0 0 200 60" className="absolute inset-x-5 top-1/2 -translate-y-1/2 max-lg:hidden" aria-hidden>
            <path d="M6 40 Q100 -22 194 40" fill="none" stroke="currentColor" strokeOpacity=".55" strokeWidth="2.5" strokeDasharray="1 8" strokeLinecap="round" />
            <circle cx="6" cy="40" r="5" fill="currentColor" />
            <circle cx="194" cy="40" r="5" fill="currentColor" />
            <g className="fly">
              <path transform="translate(-16 -16) scale(1.34)" fill="currentColor" d={PLANE} />
            </g>
          </svg>
        )}
        {(face || c.key !== "FLIGHT") && (
          <>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={(face ?? c.items[0]).imageUrl} alt="" className="absolute left-1/2 top-0 -z-10 h-full w-full min-w-full -translate-x-1/2 object-cover transition-transform duration-1000 ease-out group-hover:scale-[1.04] motion-reduce:transition-none lg:w-[34rem] lg:max-w-none" />
            <span className="absolute inset-0 -z-10 bg-gradient-to-t from-black/85 via-black/20 to-black/25" aria-hidden />
          </>
        )}
        <Icon className="h-6 w-6 sm:h-8 sm:w-8" strokeWidth={1.6} aria-hidden />
        <span className="lg:w-[13rem]">
          <span className="block text-[22px] font-semibold leading-none tracking-[-0.045em] sm:text-[30px] lg:text-[34px]">{c.label}</span>
          <span className="mt-2 line-clamp-2 text-[14px] leading-snug opacity-85 sm:text-[16px]">{chapterLine(c.key, c.items)}</span>
        </span>
      </a>
    </li>
  );
}
