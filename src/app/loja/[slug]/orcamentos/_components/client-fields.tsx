"use client";

/** Nome, WhatsApp e e-mail do cliente. Quem já teve orçamento aparece na lista e preenche o resto sozinho. */
import { useId, useState } from "react";
import { Input } from "@/components/ui";
import type { KnownClient } from "@/server/quotes/service";

const lab = "mb-2 block text-[13px] font-medium text-muted";

/** "11988887777" → "(11) 98888-7777"; número de fora (com +) fica como foi digitado. */
export function maskPhone(v: string): string {
  if (v.trim().startsWith("+")) return v;
  let d = v.replace(/\D/g, "");
  if (d.length > 11 && d.startsWith("55")) d = d.slice(2);
  if (d.length > 11) return v;
  if (d.length <= 2) return d;
  const cut = d.length > 10 ? 7 : 6;
  return `(${d.slice(0, 2)}) ${d.slice(2, cut)}${d.length > cut ? `-${d.slice(cut)}` : ""}`;
}

export function ClientFields({ name = "", phone = "", email = "", known, autoFocus }: { name?: string; phone?: string; email?: string; known: KnownClient[]; autoFocus?: boolean }) {
  const [v, setV] = useState({ name, phone: maskPhone(phone), email });
  const id = useId();
  const onName = (next: string) => {
    const hit = known.find((k) => k.name.toLowerCase() === next.trim().toLowerCase());
    setV((c) => (hit ? { name: next, phone: c.phone || maskPhone(hit.phone), email: c.email || hit.email } : { ...c, name: next }));
  };
  return (
    <>
      <label className="block sm:col-span-2">
        <span className={lab}>Nome do cliente</span>
        <Input name="clientName" value={v.name} onChange={(e) => onName(e.target.value)} list={id} required minLength={2} maxLength={120} autoComplete="off" autoFocus={autoFocus} />
        <datalist id={id}>
          {known.map((k) => (
            <option key={k.name} value={k.name}>
              {maskPhone(k.phone)}
            </option>
          ))}
        </datalist>
      </label>
      <label className="block">
        <span className={lab}>WhatsApp (com DDD)</span>
        <Input name="clientPhone" value={v.phone} onChange={(e) => setV({ ...v, phone: maskPhone(e.target.value) })} placeholder="(11) 98888-7777" inputMode="tel" maxLength={30} autoComplete="off" />
      </label>
      <label className="block">
        <span className={lab}>E-mail (opcional)</span>
        <Input name="clientEmail" type="email" value={v.email} onChange={(e) => setV({ ...v, email: e.target.value })} maxLength={160} autoComplete="off" />
      </label>
    </>
  );
}
