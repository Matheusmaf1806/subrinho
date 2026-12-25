"use client";

import { DateInput } from "@/components/date-picker";
import { useState } from "react";
import { ActionForm, SubmitButton, type ActionState } from "@/components/ui-client";
import { cn, Input } from "@/components/ui";

const lab = "mb-2 block text-[14px] font-medium text-muted";
type A = (prev: ActionState, fd: FormData) => Promise<ActionState>;

export function CustomerAuth({ login, register, agency, next, initial = "login", forgotHref }: { login: A; register: A; agency?: A; next: string; initial?: "login" | "register" | "agency"; forgotHref?: string }) {
  const [tab, setTab] = useState(initial);
  const tabs = [
    { k: "login" as const, l: "Já tenho conta" },
    { k: "register" as const, l: "Criar conta" },
  ];
  return (
    <div>
      <div role="group" aria-label="Como entrar" className="no-scrollbar mb-6 flex gap-1 overflow-x-auto rounded-full bg-surface p-1">
        {tabs.map((t) => (
          <button key={t.k} type="button" aria-pressed={tab === t.k} onClick={() => setTab(t.k)} className={cn("h-10 flex-1 whitespace-nowrap rounded-full px-4 text-[15px] font-semibold transition max-sm:px-2.5 max-sm:text-[14px]", tab === t.k ? "bg-ink text-white" : "text-muted hover:text-ink")}>
            {t.l}
          </button>
        ))}
      </div>
      {tab === "login" && (
        <ActionForm action={login} className="space-y-3">
          <input type="hidden" name="next" value={next} />
          <label className="block">
            <span className={lab}>E-mail</span>
            <Input name="email" type="email" required autoComplete="email" />
          </label>
          <label className="block">
            <span className={lab}>Senha</span>
            <Input name="password" type="password" required autoComplete="current-password" />
          </label>
          <SubmitButton variant="accent" size="lg" className="w-full" pendingText="Entrando…">
            Entrar
          </SubmitButton>
          {forgotHref && (
            <p className="text-center text-[14px]">
              <a href={forgotHref} className="inline-flex min-h-9 items-center font-medium text-muted underline-offset-4 hover:text-ink hover:underline">
                Esqueci minha senha
              </a>
            </p>
          )}
        </ActionForm>
      )}
      {tab === "register" && (
        <ActionForm action={register} className="grid gap-3 sm:grid-cols-2">
          <input type="hidden" name="next" value={next} />
          <label className="block sm:col-span-2">
            <span className={lab}>Nome completo</span>
            <Input name="name" required autoComplete="name" />
          </label>
          <label className="block">
            <span className={lab}>E-mail</span>
            <Input name="email" type="email" required autoComplete="email" />
          </label>
          <label className="block">
            <span className={lab}>Celular</span>
            <Input name="phone" required inputMode="tel" autoComplete="tel" />
          </label>
          <label className="block">
            <span className={lab}>CPF</span>
            <Input name="document" required inputMode="numeric" placeholder="000.000.000-00" />
          </label>
          <label className="block">
            <span className={lab}>Data de nascimento (opcional)</span>
            <DateInput name="birthDate" birth placeholder="Escolha a data" />
          </label>
          <label className="block sm:col-span-2">
            <span className={lab}>Senha (mín. 8 caracteres)</span>
            <Input name="password" type="password" required minLength={8} autoComplete="new-password" />
          </label>
          <SubmitButton variant="accent" size="lg" className="w-full sm:col-span-2" pendingText="Criando conta…">
            Criar conta e continuar
          </SubmitButton>
        </ActionForm>
      )}
      {agency && tab !== "agency" && (
        <p className="mt-6 border-t border-line pt-4 text-center text-[14px] text-muted">
          <button type="button" onClick={() => setTab("agency")} className="inline-flex min-h-9 items-center underline-offset-4 hover:text-ink hover:underline">
            Trabalha na agência? Entre por aqui
          </button>
        </p>
      )}
      {tab === "agency" && agency && (
        <ActionForm action={agency} className="space-y-3">
          <input type="hidden" name="next" value={next} />
          <p className="text-[15px] text-muted">Acesso para a equipe da agência. Usuários ADMIN podem entrar em modo ADMIN para alterar margens no checkout.</p>
          <label className="block">
            <span className={lab}>E-mail da agência</span>
            <Input name="email" type="email" required />
          </label>
          <label className="block">
            <span className={lab}>Senha</span>
            <Input name="password" type="password" required />
          </label>
          <label className="block">
            <span className={lab}>Código do app autenticador (se a verificação em duas etapas estiver ligada)</span>
            <Input name="code" inputMode="numeric" autoComplete="one-time-code" maxLength={7} placeholder="000000" />
          </label>
          <label className="flex items-center gap-3 rounded-2xl bg-surface px-4 py-3.5 text-[16px] font-semibold text-ink">
            <input type="checkbox" name="adminMode" defaultChecked className="h-4 w-4 accent-brand" /> Entrar em modo ADMIN
          </label>
          <SubmitButton variant="dark" size="lg" className="w-full" pendingText="Entrando…">
            Entrar como agência
          </SubmitButton>
        </ActionForm>
      )}
    </div>
  );
}
