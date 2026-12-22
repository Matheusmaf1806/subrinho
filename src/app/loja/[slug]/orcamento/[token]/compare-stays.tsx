"use client";

/** Hotéis lado a lado: os mesmos pontos na mesma linha, para decidir sem ir e voltar. */
import { Check, Star } from "lucide-react";
import { Suspense, use, type ReactNode } from "react";
import { buttonClass, cn } from "@/components/ui";
import { brl } from "@/lib/format";
import type { QuoteItemVM } from "../../_components/quote-vm";
import { Dialog } from "../../orcamentos/_components/dialog";
import { deltaText, feesOf, stayAmenities, type Choice, type Story } from "./pieces";

type Props = { items: QuoteItemVM[]; stories: Partial<Record<string, Story>>; choiceOf: (it: QuoteItemVM) => Choice; onPick: (it: QuoteItemVM) => void; onClose: () => void };

export function CompareStays({ items, stories, choiceOf, onPick, onClose }: Props) {
  const rows: [string, (it: QuoteItemVM) => ReactNode][] = [
    ["Categoria", (it) => it.details.stars ? <span className="flex gap-0.5" role="img" aria-label={`${it.details.stars} estrelas`}>{Array.from({ length: it.details.stars }, (_, i) => <Star key={i} className="h-4 w-4 fill-current" aria-hidden />)}</span> : null],
    ["Onde fica", (it) => it.location],
    ["Quarto", (it) => (it.details.rooms?.length ? it.details.rooms.join(", ") : it.details.room)],
    ["Refeições", (it) => it.details.board],
    ["Cancelamento", (it) => it.details.cancellation],
    ["O que tem", (it) => <FromStory story={stories[it.id]} show={(s) => <AmenityList list={stayAmenities(s, 8, it.details.board).map((a) => a.text)} />} />],
    ["Pago no hotel", (it) => <FromStory story={stories[it.id]} show={(s) => feesOf(s).join("; ") || null} />],
  ];
  return (
    <Dialog title="Compare os hotéis" onClose={onClose} wide>
      <div className="overflow-x-auto">
        <table className="w-full table-fixed border-separate border-spacing-x-4 text-left align-top text-[15px]" style={{ minWidth: `${8 + items.length * 15}rem` }}>
          <colgroup>
            <col className="w-28" />
            {items.map((i) => (
              <col key={i.id} />
            ))}
          </colgroup>
          <thead>
            <tr>
              <td />
              {items.map((it) => {
                const c = choiceOf(it);
                return (
                  <th key={it.id} scope="col" className="pb-5 align-top font-normal">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={it.imageUrl} alt="" className="aspect-[16/10] w-full rounded-[1.25rem] object-cover" />
                    <span className="mt-4 block text-[20px] font-semibold leading-tight tracking-[-0.03em]">{it.title}</span>
                    <span className="mt-2 block text-[17px] font-semibold tabular">{brl(it.pix)}</span>
                    <span className="block text-[14px] text-muted">{c.on ? "Sua escolha" : deltaText(c.delta)}</span>
                    <button type="button" disabled={c.on || !c.canChoose} onClick={() => onPick(it)} aria-label={`${c.on ? "Escolhido" : "Escolher"}: ${it.title}`} className={buttonClass(c.on ? "primary" : "accent", "md", cn("mt-3 w-full", c.on && "!bg-ink !text-white disabled:!opacity-100"))}>
                      {c.on ? <><Check className="h-4 w-4" /> Escolhido</> : "Escolher"}
                    </button>
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {/* ponto que nenhum hotel informou não ajuda a decidir */}
            {rows.filter(([, cell]) => items.some(cell)).map(([label, cell]) => (
              <tr key={label} className="[&>*]:border-t [&>*]:border-line [&>*]:py-3.5">
                <th scope="row" className="align-top font-normal text-muted">{label}</th>
                {items.map((it) => (
                  <td key={it.id} className="align-top font-medium leading-snug">{cell(it) || <span className="font-normal text-muted">Não informado</span>}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Dialog>
  );
}

function FromStory({ story, show }: { story?: Story; show: (s: Awaited<Story>) => ReactNode }) {
  const none = <span className="font-normal text-muted">Não informado</span>;
  if (!story) return none;
  return (
    <Suspense fallback={<span className="font-normal text-muted">Carregando…</span>}>
      <Loaded story={story} show={show} none={none} />
    </Suspense>
  );
}
const Loaded = ({ story, show, none }: { story: Story; show: (s: Awaited<Story>) => ReactNode; none: ReactNode }) => show(use(story)) || none;

const AmenityList = ({ list }: { list: string[] }) =>
  list.length ? (
    <ul className="space-y-1.5">
      {list.map((t) => (
        <li key={t}>{t}</li>
      ))}
    </ul>
  ) : (
    <span className="font-normal text-muted">Não informado</span>
  );
