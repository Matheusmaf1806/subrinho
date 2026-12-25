/**
 * Informações rápidas do produto (duração, entrada, cancelamento, quartos…): uma faixa única logo abaixo
 * das fotos, antes da descrição. O texto do cancelamento é longo, então ele ganha a coluna mais larga.
 */
import { Bath, BedDouble, Building2, CalendarCheck, Check, Clock, DoorOpen, Info, LogIn, LogOut, MapPin, Moon, Ruler, Ticket, Users, type LucideIcon } from "lucide-react";
import { LANG_TAG, textLang } from "@/lib/text-lang";
import { plainCancel } from "@/lib/plain-cancel";
import { cn } from "@/components/ui";

const ICONS: [RegExp, LucideIcon][] = [
  [/^dura/i, Clock],
  [/^entrada/i, Ticket],
  [/^cancel/i, CalendarCheck],
  [/^quarto/i, BedDouble],
  [/^banheiro/i, Bath],
  [/^capacidade/i, Users],
  [/^(área|area)/i, Ruler],
  [/^condom/i, Building2],
  [/^endere/i, MapPin],
  [/^check-?in/i, LogIn],
  [/^check-?out/i, LogOut],
  [/^estadia/i, Moon],
  [/^tipo/i, DoorOpen],
];

/** "Cancelamento grátis até 21/01/2027; depois, com multa" → destaque + complemento. */
export function splitFact(value: string): [string, string | null] {
  const [head, ...rest] = value.split(/;\s*/);
  const tail = rest.join("; ").trim();
  return [head.trim(), tail ? tail.charAt(0).toUpperCase() + tail.slice(1) : null];
}

export function FactsBar({ items }: { items: { label: string; value: string }[] }) {
  if (!items.length) return null;
  const few = items.length <= 3;
  return (
    <dl className={cn("overflow-hidden rounded-card bg-surface", few ? "flex flex-col sm:flex-row" : "grid grid-cols-1 min-[420px]:grid-cols-2 sm:grid-cols-3")}>
      {items.map((i, k) => {
        const Icon = ICONS.find(([re]) => re.test(i.label))?.[1] ?? Info;
        const [head, tail] = splitFact(/^cancel/i.test(i.label) ? plainCancel(i.value) : i.value);
        const free = /^cancel/i.test(i.label) && /gr[áa]tis/i.test(head);
        return (
          <div key={i.label} className={cn("relative min-w-0 p-4 pl-[4.25rem] sm:p-5 sm:pl-[4.75rem]", few && "sm:flex-1", few && i.value.length > 32 && "sm:flex-[1.7]", few && k > 0 && "border-line max-sm:border-t sm:border-l")}>
            <dt className="text-[14px] text-muted">
              <span className={cn("absolute left-4 top-4 grid h-10 w-10 place-items-center rounded-xl bg-white sm:left-5 sm:top-5", free ? "text-success" : "text-accent-ink")} aria-hidden>
                <Icon className="h-5 w-5" />
              </span>
              {i.label}
            </dt>
            <dd className="mt-0.5 break-words text-[16px] font-semibold leading-snug text-ink">
              {head}
              {tail && <span className="mt-0.5 block text-[14px] font-normal text-muted">{tail}</span>}
            </dd>
          </div>
        );
      })}
    </dl>
  );
}

const FIRST = 6;

/** Destaques: os primeiros à vista, o resto sob demanda (alguns ingressos trazem dezenas). */
export function Highlights({ items }: { items: string[] }) {
  const all = [...new Set(items.map((h) => h.trim().replace(/(?<!\.)\.$/, "")).filter(Boolean))];
  // o que ainda não tem tradução vai para o fim da lista
  const list = [...all.filter((h) => textLang(h) === "pt"), ...all.filter((h) => textLang(h) !== "pt")];
  if (!list.length) return null;
  const row = (h: string) => (
    <li key={h} className="flex items-start gap-3 text-[16px] leading-snug text-ink">
      <Check className="mt-0.5 h-4 w-4 shrink-0 text-accent-ink" strokeWidth={3} aria-hidden /> <span lang={textLang(h) === "pt" ? undefined : LANG_TAG[textLang(h)]}>{h}</span>
    </li>
  );
  return (
    <section aria-label="Destaques">
      <h2 className="text-[1.6rem] font-semibold leading-none tracking-[-0.02em] text-ink">Destaques</h2>
      <ul className="mt-4 space-y-3">{list.slice(0, FIRST).map(row)}</ul>
      {list.length > FIRST && (
        <details className="group">
          <summary className="mt-3 inline-flex cursor-pointer list-none text-[15px] font-semibold text-ink underline decoration-ink/30 underline-offset-4 hover:decoration-ink group-open:hidden">Ver mais {list.length - FIRST}</summary>
          <ul className="mt-3 space-y-3">{list.slice(FIRST).map(row)}</ul>
        </details>
      )}
    </section>
  );
}
