"use client";

import { useState } from "react";
import { cn, Input } from "@/components/ui";

const lab = "mb-2 block text-[13px] font-medium text-muted";

/** O viajante principal costuma ser quem compra: leva o nome e o CPF para lá se ainda estiverem vazios. */
function copyTo(from: HTMLInputElement, name: string) {
  const to = from.form?.querySelector<HTMLInputElement>(`input[name="${name}"]`);
  if (to && !to.value.trim()) to.value = from.value.trim();
}

/** Quem compra, sem precisar de conta: quatro campos. A senha é opcional e fica fechada. */
export function GuestFields() {
  const [withPassword, setWithPassword] = useState(false);
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <label className="block sm:col-span-2">
        <span className={lab}>Nome completo</span>
        <Input name="customerName" required minLength={3} autoComplete="name" onBlur={(e) => copyTo(e.currentTarget, "travelerName")} />
      </label>
      <label className="block sm:col-span-2">
        <span className={lab}>E-mail</span>
        <Input name="customerEmail" type="email" required autoComplete="email" />
      </label>
      <label className="block">
        <span className={lab}>Celular com DDD</span>
        <Input name="customerPhone" type="tel" required minLength={8} inputMode="tel" autoComplete="tel" placeholder="(11) 90000-0000" />
      </label>
      <label className="block">
        <span className={lab}>CPF</span>
        <Input name="customerDocument" required inputMode="numeric" placeholder="000.000.000-00" onBlur={(e) => copyTo(e.currentTarget, "travelerDocument")} />
      </label>
      <div className="sm:col-span-2">
        <label className="flex min-h-11 cursor-pointer items-center gap-3 text-[14px] text-ink">
          <input type="checkbox" checked={withPassword} onChange={(e) => setWithPassword(e.target.checked)} className="h-5 w-5 shrink-0 accent-brand" />
          Quero criar uma senha para acompanhar meus pedidos (opcional)
        </label>
        <label className={cn("mt-2 block", !withPassword && "hidden")}>
          <span className={lab}>Senha (mín. 8 caracteres)</span>
          <Input name="customerPassword" type="password" minLength={8} autoComplete="new-password" disabled={!withPassword} required={withPassword} />
        </label>
      </div>
    </div>
  );
}
