"use client";

/** Orçamento novo: cola a conversa do cliente e o formulário se preenche; o que faltar, a agência completa. */
import { Check } from "lucide-react";
import { useRef, useState, type ComponentProps } from "react";
import { buttonClass } from "@/components/ui";
import { formatDateBr } from "@/components/date-picker";
import { resolveAirport } from "@/lib/airports";
import { photo } from "@/lib/images";
import { parseTripText, type TripText } from "@/lib/trip-text";
import { maskPhone } from "./client-fields";
import { rememberOrigin } from "./flight-search";
import { PasteBox } from "./paste-box";
import { coverFor, QuoteForm, type QuoteFormValues } from "./quote-form";

const digits = (v: string) => v.replace(/\D/g, "").replace(/^55(?=\d{10,11}$)/, "");
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export function NewQuote({ values, ...form }: ComponentProps<typeof QuoteForm>) {
  const [v, setV] = useState(values);
  const [round, setRound] = useState(0);
  const [read, setRead] = useState<TripText | "nothing" | null>(null);
  const box = useRef<HTMLDivElement>(null);

  const fill = (text: string) => {
    if (!text.trim()) return setRead(null);
    const t = parseTripText(text, form.today);
    if (Object.keys(t).length === 1) return setRead("nothing");
    // o que a agência já digitou continua, a não ser que o texto diga outra coisa
    const el = box.current?.querySelector("form");
    const fd = el ? new FormData(el) : new FormData();
    const now = (k: keyof QuoteFormValues) => String(fd.get(k) ?? v[k] ?? "");
    const typedAges = String(fd.get("childrenAges") ?? "").split(",").filter((_, i) => i < Number(fd.get("children") ?? 0)).map((a) => (a === "" ? null : Number(a)));
    const phone = t.clientPhone ? digits(t.clientPhone) : "";
    const known = form.known?.find((k) => (phone && digits(k.phone) === phone) || (t.clientName && k.name.toLowerCase() === t.clientName.toLowerCase()));
    const ages = t.ages ?? typedAges;
    const destination = t.destination ?? now("destination");
    const next: QuoteFormValues = {
      ...v,
      title: now("title"),
      clientName: t.clientName ?? (known?.name || now("clientName")),
      clientPhone: t.clientPhone ? (maskPhone(t.clientPhone.startsWith("+") && !/^\+\s?55/.test(t.clientPhone) ? t.clientPhone : digits(t.clientPhone))) : known?.phone || now("clientPhone"),
      clientEmail: t.clientEmail ?? (known?.email || now("clientEmail")),
      destination,
      startDate: t.startDate ?? now("startDate"),
      // ida nova sem volta: a volta antiga não vale mais
      endDate: t.endDate ?? (t.startDate ? "" : now("endDate")),
      pax: { adults: t.adults ?? Number(fd.get("adults") ?? v.pax.adults), children: ages.length, childrenAges: ages as number[] },
      coverUrl: t.destination ? photo(coverFor(t.destination), 1800) : now("coverUrl"),
      validUntil: now("validUntil"),
      showItemPrices: el ? fd.get("showItemPrices") === "on" : v.showItemPrices,
    };
    if (t.origin) rememberOrigin(resolveAirport(t.origin));
    setV(next);
    setRound((n) => n + 1);
    setRead({ ...t, clientName: next.clientName || undefined, clientPhone: next.clientPhone || undefined });
  };

  const r = read && read !== "nothing" ? read : null;
  const kids = r?.ages?.filter((a) => a !== null) ?? [];
  const got = r
    ? [
        r.clientName,
        r.clientPhone,
        r.clientEmail,
        r.destination,
        r.startDate && (r.endDate ? `${formatDateBr(r.startDate, { weekday: false })} a ${formatDateBr(r.endDate, { weekday: false })}` : `ida em ${formatDateBr(r.startDate, { weekday: false })}`),
        r.adults !== undefined && plural(r.adults, "adulto", "adultos"),
        r.ages?.length && `${plural(r.ages.length, "criança", "crianças")}${kids.length ? ` (${kids.map((a) => (a === 0 ? "bebê" : `${a} ${a === 1 ? "ano" : "anos"}`)).join(", ")})` : ""}`,
        r.origin && `sai de ${r.origin}`,
      ].filter((x): x is string => !!x)
    : [];
  const missing = r
    ? [!v.clientName && "o nome", !v.clientPhone && "o WhatsApp", !v.destination && "o destino", !v.startDate ? "as datas" : !v.endDate && "a volta", r.adults === undefined && `quantos adultos (deixei ${v.pax.adults})`, v.pax.childrenAges?.some((a) => a === null) && "a idade das crianças"].filter((x): x is string => !!x)
    : [];

  // WhatsApp em branco não impede: a conversa muitas vezes já está aberta no celular
  const ready = !!r && missing.every((m) => m === "o WhatsApp");

  return (
    <>
      <div className="mb-10">
        <PasteBox title="Cole a conversa com o cliente" hint="O pedido do WhatsApp ou do e-mail, do jeito que veio. Os campos se preenchem sozinhos." label="Conversa do cliente" placeholder="Ex.: Oi! Queria ir pra Orlando de 10 a 20 de julho, eu, meu marido e 2 filhos de 5 e 8 anos" onText={fill}>
          {read === "nothing" && <p className="mt-3 text-[14px] text-muted">Não achei destino, datas nem pessoas neste texto. Preencha abaixo.</p>}
          {r && (
            <div className="mt-4">
              <ul aria-label="Preenchido" className="flex flex-wrap gap-1.5">
                {got.map((g) => (
                  <li key={g} className="inline-flex max-w-full items-center gap-1.5 rounded-full bg-white px-3 py-1.5 text-[13px] font-semibold text-ink">
                    <Check className="h-3.5 w-3.5 shrink-0 text-accent-ink" /> <span className="truncate">{g}</span>
                  </li>
                ))}
              </ul>
              <p className="mt-3 text-[14px] text-muted">
                {missing.length ? (
                  <>
                    <strong className="font-semibold text-ink">Falta:</strong> {missing.join(", ")}.
                  </>
                ) : (
                  "Tudo preenchido. Confira e continue, ou ajuste abaixo."
                )}
                {!!r.others.length && ` O cliente também citou ${r.others.join(", ")}.`}
              </p>
              {ready && (
                <button type="button" onClick={() => box.current?.querySelector("form")?.requestSubmit()} className={buttonClass("accent", "lg", "mt-4 w-full sm:w-auto")}>
                  {form.submitLabel}
                </button>
              )}
            </div>
          )}
        </PasteBox>
      </div>
      <div ref={box}>
        <QuoteForm key={round} {...form} values={v} autoFocus={round === 0} />
      </div>
    </>
  );
}
