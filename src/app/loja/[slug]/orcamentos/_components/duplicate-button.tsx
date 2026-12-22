"use client";

/** Duplicar: pergunta só para quem é e quando viaja. O resto vem pronto. */
import { useState, type ReactNode } from "react";
import { ActionForm, SubmitButton, type ActionState } from "@/components/ui-client";
import type { KnownClient } from "@/server/quotes/service";
import { ClientFields } from "./client-fields";
import { DateField } from "./date-fields";
import { Dialog } from "./dialog";

export function DuplicateButton({ action, title, startDate, minDate, known, className, children, label }: { action: (prev: ActionState, fd: FormData) => Promise<ActionState>; title: string; startDate: string | null; minDate: string; known: KnownClient[]; className: string; children: ReactNode; label?: string }) {
  const [open, setOpen] = useState(false);
  const past = !!startDate && startDate < minDate;
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className={className} aria-label={label} title={label}>
        {children}
      </button>
      {open && (
        <Dialog title="Usar como modelo" eyebrow={title} onClose={() => setOpen(false)}>
          <p className="mb-5 text-[15px] leading-relaxed text-muted">Copia todos os itens para um orçamento novo. O original não muda.</p>
          <ActionForm action={action} className="grid gap-4 sm:grid-cols-2">
            <ClientFields known={known} autoFocus />
            {startDate && (
              <div className="sm:col-span-2">
                <DateField name="startDate" label="Ida" defaultValue={past ? undefined : startDate} min={minDate} />
                <p className="mt-2 text-[13px] text-muted">{past ? "A data do original já passou: escolha a nova ida. " : ""}Se mudar a ida, hotel, voo e passeios andam junto e os preços da loja são consultados de novo.</p>
              </div>
            )}
            <SubmitButton variant="accent" size="lg" className="sm:col-span-2" pendingText="Copiando…">
              Criar cópia
            </SubmitButton>
          </ActionForm>
        </Dialog>
      )}
    </>
  );
}
