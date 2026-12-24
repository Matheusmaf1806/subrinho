import { MessageCircle } from "lucide-react";
import { cn } from "@/components/ui";
import type { Store } from "../_lib/store";

/** "Ficou com dúvida?": abre a conversa com a agência no WhatsApp. Sem número cadastrado, não aparece. */
export function HelpLine({ store, text, className }: { store: Pick<Store, "whatsapp">; text: string; className?: string }) {
  const n = store.whatsapp?.replace(/\D/g, "");
  if (!n) return null;
  return (
    <a
      href={`https://wa.me/${n}?text=${encodeURIComponent(text)}`}
      target="_blank"
      rel="noopener noreferrer"
      className={cn("flex min-h-14 items-center gap-3 rounded-card bg-surface px-5 py-3.5 text-[15px] text-ink transition hover:bg-surface-2", className)}
    >
      <MessageCircle className="h-5 w-5 shrink-0 text-accent-ink" aria-hidden />
      <span>
        Ficou com dúvida? <strong className="font-semibold underline underline-offset-4">Fale com a gente no WhatsApp</strong>
      </span>
    </a>
  );
}
