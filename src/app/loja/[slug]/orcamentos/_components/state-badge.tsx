import { Badge } from "@/components/ui";

const STATE = {
  DRAFT: { tone: "neutral", label: "Rascunho" },
  SENT: { tone: "info", label: "Enviado" },
  EXPIRED: { tone: "warning", label: "Vencido" },
  PAID: { tone: "success", label: "Pago" },
  ARCHIVED: { tone: "neutral", label: "Arquivado" },
} as const;

export function StateBadge({ state }: { state: keyof typeof STATE }) {
  return <Badge tone={STATE[state].tone}>{STATE[state].label}</Badge>;
}
