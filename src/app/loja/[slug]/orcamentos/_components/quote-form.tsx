"use client";

/** Dados da viagem e do cliente: usado para criar o orçamento e para editar depois. */
import { Check, ChevronDown } from "lucide-react";
import { useState } from "react";
import { cn, Input, Textarea } from "@/components/ui";
import { AIRPORTS } from "@/lib/airports";
import { suggestMessage } from "@/lib/quote";
import type { KnownClient } from "@/server/quotes/service";
import { ActionForm, SubmitButton, type ActionState } from "@/components/ui-client";
import { PHOTO, photo, type PhotoKey } from "@/lib/images";
import type { PaxConfig } from "@/server/db/schema";
import { ChildAgesPicker } from "../../_components/guests-field";
import { PaxStepper } from "../../_components/pax-stepper";
import { ClientFields } from "./client-fields";
import { DateField, DateRangeField } from "./date-fields";
import { PhotoButton } from "./photo-field";

export type QuoteFormValues = {
  title: string;
  clientName: string;
  clientEmail: string;
  clientPhone: string;
  destination: string;
  startDate: string;
  endDate: string;
  pax: PaxConfig;
  coverUrl: string;
  message: string;
  conditions: string;
  validUntil: string;
  showItemPrices: boolean;
};

const COVERS: PhotoKey[] = ["castle", "floridaPalms", "nycSkyline", "eiffel", "colosseum", "venice", "lisbon", "vernazza", "infinityPool", "tropicalResort", "planeWing", "friends"];
const CITIES = [...new Set(AIRPORTS.map((a) => a.replace(/\s*\(.*$/, "")))];

/** Capa que combina com o destino digitado (a agência troca se quiser). */
const COVER_FOR: [RegExp, PhotoKey][] = [
  [/orlando|disney|kissimmee/, "castle"],
  [/miami|florida|fort lauderdale|tampa/, "floridaPalms"],
  [/nova york|new york|nova iorque|\bny\b|newark/, "nycSkyline"],
  [/paris|franca/, "eiffel"],
  [/roma\b|italia/, "colosseum"],
  [/veneza/, "venice"],
  [/lisboa|porto\b(?! (seguro|alegre|de))|portugal/, "lisbon"],
  [/amalfi|cinque terre|positano/, "vernazza"],
  [/cancun|punta cana|caribe|maldivas|aruba|curacao/, "infinityPool"],
  [/nordeste|maceio|natal|porto seguro|porto de galinhas|salvador|fortaleza|recife|joao pessoa|noronha|maragogi|jericoacoara|praia/, "tropicalResort"],
];
export const coverFor = (destination: string): PhotoKey => {
  const t = destination.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  return COVER_FOR.find(([re]) => re.test(t))?.[1] ?? "planeWing";
};

const lab = "mb-2 block text-[13px] font-medium text-muted";
const quick = "-mt-1 shrink-0 whitespace-nowrap rounded-full bg-surface px-3 py-1.5 text-[13px] font-semibold text-ink transition hover:bg-surface-2";

export function QuoteForm({
  action,
  upload,
  values: v,
  minDate,
  today,
  submitLabel,
  full = false,
  known = [],
  autoFocus = false,
  lastConditions,
  onDone,
}: {
  action: (prev: ActionState, fd: FormData) => Promise<ActionState>;
  upload: (fd: FormData) => Promise<{ url?: string; error?: string }>;
  values: QuoteFormValues;
  minDate: string;
  today: string;
  submitLabel: string;
  /** Mostra também título, mensagem e condições (edição). */
  full?: boolean;
  /** Clientes de orçamentos anteriores. */
  known?: KnownClient[];
  autoFocus?: boolean;
  /** Condições do orçamento anterior, para repetir com um clique. */
  lastConditions?: string | null;
  onDone?: () => void;
}) {
  const [message, setMessage] = useState(v.message);
  const [conditions, setConditions] = useState(v.conditions);
  const [ages, setAges] = useState<(number | null)[]>(v.pax.childrenAges ?? Array(v.pax.children).fill(null));
  const [cover, setCover] = useState(v.coverUrl);
  // no orçamento novo a capa acompanha o destino até a agência escolher uma
  const [autoCover, setAutoCover] = useState(!full);
  const pickCover = (url: string) => {
    setAutoCover(false);
    setCover(url);
  };
  const missing = ages.some((a) => a === null);
  const own = cover && !COVERS.some((k) => cover.includes(PHOTO[k]));
  const coverFields = (
    <fieldset>
      <legend className="mb-1 text-[17px] font-semibold tracking-[-0.02em] text-ink">Capa</legend>
      <p className="mb-4 text-[14px] text-muted">É a primeira coisa que o cliente vê ao abrir o link.</p>
      <input type="hidden" name="coverUrl" value={cover} />
      <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
        {COVERS.map((k) => {
          const url = photo(k, 1800);
          const on = cover.includes(PHOTO[k]);
          return (
            <button key={k} type="button" aria-pressed={on} aria-label={`Capa ${k}`} onClick={() => pickCover(url)} className={cn("relative aspect-[4/3] overflow-hidden rounded-2xl outline-offset-2 transition", on ? "outline outline-[3px] outline-ink" : "opacity-85 hover:opacity-100")}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={photo(k, 300, 225)} alt="" loading="lazy" className="absolute inset-0 h-full w-full object-cover" />
              {on && <Check className="absolute right-2 top-2 h-6 w-6 rounded-full bg-ink p-1 text-white" />}
            </button>
          );
        })}
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <PhotoButton upload={upload} onDone={pickCover} label="Usar foto minha" />
        {own && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={cover} alt="Foto enviada" className="h-14 w-20 rounded-xl object-cover outline outline-[3px] outline-offset-2 outline-ink" />
        )}
      </div>
    </fieldset>
  );
  const textFields = (
    <fieldset className="grid gap-4">
      <legend className="mb-4 text-[17px] font-semibold tracking-[-0.02em] text-ink">Textos</legend>
      <div>
        <div className="flex items-start justify-between gap-3">
          <label htmlFor="quote-message" className={lab}>Mensagem para o cliente</label>
          {!message.trim() && (
            <button type="button" className={quick} onClick={() => setMessage(suggestMessage({ clientName: v.clientName, destination: v.destination, startDate: v.startDate, endDate: v.endDate, people: v.pax.adults + v.pax.children }))}>
              Escrever por mim
            </button>
          )}
        </div>
        <Textarea id="quote-message" name="message" value={message} onChange={(e) => setMessage(e.target.value)} maxLength={2000} rows={4} placeholder="Ex.: Maria, montei esta viagem pensando nas crianças…" />
      </div>
      <div>
        <div className="flex items-start justify-between gap-3">
          <label htmlFor="quote-conditions" className={lab}>Condições (cancelamento, o que não está incluso)</label>
          {!conditions.trim() && lastConditions && (
            <button type="button" className={quick} onClick={() => setConditions(lastConditions)}>
              Usar as do último
            </button>
          )}
        </div>
        <Textarea id="quote-conditions" name="conditions" value={conditions} onChange={(e) => setConditions(e.target.value)} maxLength={4000} rows={4} />
      </div>
    </fieldset>
  );
  const validFields = (
    <fieldset className="grid gap-4 sm:grid-cols-2 sm:items-end">
      <legend className="mb-4 text-[17px] font-semibold tracking-[-0.02em] text-ink">Validade e preço</legend>
      <DateField name="validUntil" label="Cliente pode reservar até" defaultValue={v.validUntil} min={today} />
      <label className="flex min-h-12 cursor-pointer items-center gap-3 rounded-2xl bg-surface px-4 py-3 text-[14px] text-ink">
        <input type="checkbox" name="showItemPrices" defaultChecked={v.showItemPrices} className="h-5 w-5 accent-[var(--color-ink)]" />
        <span>Mostrar o preço de cada item na proposta. Desligado, só o total e o preço das opções que o cliente escolhe aparecem (no pagamento os valores vêm separados).</span>
      </label>
    </fieldset>
  );
  return (
    <ActionForm action={action} onSuccess={onDone} className="space-y-8">
      <fieldset className="grid gap-4 sm:grid-cols-2">
        <legend className="mb-4 text-[17px] font-semibold tracking-[-0.02em] text-ink">Cliente</legend>
        <ClientFields name={v.clientName} phone={v.clientPhone} email={v.clientEmail} known={known} autoFocus={autoFocus} />
      </fieldset>

      <fieldset className="grid gap-4 sm:grid-cols-2">
        <legend className="mb-4 text-[17px] font-semibold tracking-[-0.02em] text-ink">Viagem</legend>
        <label className="block">
          <span className={lab}>Destino</span>
          <Input name="destination" defaultValue={v.destination} onChange={(e) => autoCover && setCover(photo(coverFor(e.target.value), 1800))} list="quote-cities" placeholder="Ex.: Orlando" maxLength={80} autoComplete="off" required />
          <datalist id="quote-cities">
            {CITIES.map((c) => (
              <option key={c} value={c} />
            ))}
          </datalist>
        </label>
        <label className="block">
          <span className={lab}>Título (opcional)</span>
          <Input name="title" defaultValue={v.title} placeholder="Ex.: Férias da família em Orlando" maxLength={120} />
        </label>
        <DateRangeField className="sm:col-span-2" names={["startDate", "endDate"]} labels={["Ida", "Volta"]} defaultValues={[v.startDate || undefined, v.endDate || undefined]} min={minDate} unit="noite" />
        <div>
          <PaxStepper name="adults" label="Adultos" min={1} max={30} defaultValue={Math.max(1, v.pax.adults)} />
          <PaxStepper name="children" label="Crianças" hint="0 a 17 anos" max={12} defaultValue={v.pax.children} onChange={(n) => setAges((c) => (n > c.length ? [...c, ...Array(n - c.length).fill(null)] : c.slice(0, n)))} />
          <input type="hidden" name="childrenAges" value={ages.map((a) => a ?? "").join(",")} />
        </div>
        <div>
          <ChildAgesPicker ages={ages} onChange={setAges} />
          {missing && <p className="mt-2 text-[13px] text-muted">A idade muda o preço do hotel e do voo.</p>}
        </div>
      </fieldset>

      {full ? (
        <>
          {coverFields}
          {textFields}
          {validFields}
        </>
      ) : (
        <details className="group rounded-[1.5rem] ring-1 ring-line">
          <summary className="flex cursor-pointer list-none items-center gap-4 p-4 [&::-webkit-details-marker]:hidden">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={cover} alt="" className="h-14 w-20 shrink-0 rounded-xl object-cover" />
            <span className="min-w-0 flex-1">
              <span className="block text-[15px] font-semibold">Capa, validade e preço</span>
              <span className="block text-[13px] text-muted">Já preenchidos. Mude só se quiser.</span>
            </span>
            <ChevronDown className="h-5 w-5 shrink-0 text-muted transition group-open:rotate-180" />
          </summary>
          <div className="space-y-8 px-4 pb-5 pt-2">
            {coverFields}
            {validFields}
          </div>
        </details>
      )}

      <SubmitButton variant="accent" size="lg" className="w-full sm:w-auto" disabled={missing}>
        {submitLabel}
      </SubmitButton>
      {missing && <p className="mt-3 text-[13px] font-medium text-amber-800">Informe a idade de cada criança para continuar.</p>}
    </ActionForm>
  );
}
