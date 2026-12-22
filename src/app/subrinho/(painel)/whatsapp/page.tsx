import type { Metadata } from "next";
import { MessageCircle } from "lucide-react";
import { Badge, Card, CardBody, CardHeader, EmptyState, PageHeader, Stat, Table, Td, Th, THead, Tr } from "@/components/ui";
import { dateTime } from "@/lib/format";
import { requireSubrinhoUser } from "@/server/auth/session";
import { platformOverview } from "@/server/whatsapp/reports";

export const metadata: Metadata = { title: "WhatsApp das agências" };

const STATUS: Record<string, { label: string; tone: "success" | "warning" | "danger" | "neutral" }> = {
  CONNECTED: { label: "Conectado", tone: "success" },
  PENDING: { label: "Aguardando teste", tone: "warning" },
  ERROR: { label: "Com erro", tone: "danger" },
  DISABLED: { label: "Desligado", tone: "neutral" },
};
const QUALITY: Record<string, string> = { GREEN: "Alta", YELLOW: "Média", RED: "Baixa", UNKNOWN: "Sem dados" };
const LIMIT: Record<string, string> = { TIER_50: "50/dia", TIER_2K: "2 mil/dia", TIER_250: "250/dia", TIER_1K: "1 mil/dia", TIER_10K: "10 mil/dia", TIER_100K: "100 mil/dia", TIER_UNLIMITED: "Sem limite" };

/** Equipe Subrinho: só a saúde da conexão e os volumes de cada agência. As conversas ficam com a agência. */
export default async function WhatsappOverviewPage() {
  await requireSubrinhoUser();
  const rows = await platformOverview();
  const connected = rows.filter((r) => r.status === "CONNECTED").length;
  const problems = rows.filter((r) => r.status === "ERROR" || r.quality_rating === "RED" || r.failed_7d > 0).length;
  const sum = (k: "inbound_7d" | "outbound_7d") => rows.reduce((a, r) => a + r[k], 0);
  const n = (v: number) => v.toLocaleString("pt-BR");
  const stale = (d: Date | null) => !d || Date.now() - new Date(d).getTime() > 3 * 86_400_000;

  return (
    <>
      <PageHeader title="WhatsApp das agências" subtitle="Saúde dos números conectados e volume de mensagens. As conversas são de cada agência e não aparecem aqui." />
      <div className="mb-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Números conectados" value={`${connected} de ${rows.length}`} />
        <Stat label="Precisam de atenção" value={problems} tone={problems ? "brand" : "default"} />
        <Stat label="Mensagens recebidas (7 dias)" value={n(sum("inbound_7d"))} />
        <Stat label="Mensagens enviadas (7 dias)" value={n(sum("outbound_7d"))} />
      </div>
      <Card>
        <CardHeader title="Números" subtitle="Qualidade e limite diário vêm da Meta. Sem aviso da Meta há mais de 3 dias costuma indicar webhook parado." />
        {rows.length === 0 ? (
          <EmptyState icon={<MessageCircle className="h-10 w-10" aria-hidden />} title="Nenhuma agência conectou o WhatsApp ainda" />
        ) : (
          <Table>
            <THead>
              <tr>
                <Th>Agência</Th>
                <Th>Número</Th>
                <Th>Situação</Th>
                <Th>Qualidade</Th>
                <Th>Limite</Th>
                <Th className="text-right">Recebidas</Th>
                <Th className="text-right">Enviadas</Th>
                <Th className="text-right">Falhas</Th>
                <Th className="text-right">Abertas</Th>
                <Th>Último aviso da Meta</Th>
              </tr>
            </THead>
            <tbody>
              {rows.map((r) => {
                const st = STATUS[r.status] ?? { label: r.status, tone: "neutral" as const };
                return (
                  <Tr key={r.account_id}>
                    <Td className="font-semibold">
                      {r.affiliate_name}
                      <span className="block text-xs font-normal text-muted">{n(r.contacts)} contatos</span>
                    </Td>
                    <Td className="whitespace-nowrap">
                      {r.display_phone ?? "-"}
                      {r.verified_name && <span className="block text-xs text-muted">{r.verified_name}</span>}
                    </Td>
                    <Td>
                      <Badge tone={st.tone}>{st.label}</Badge>
                      {r.status_detail && r.status !== "CONNECTED" && <span className="mt-1 block max-w-[16rem] text-xs text-muted">{r.status_detail}</span>}
                    </Td>
                    <Td>{r.quality_rating ? <Badge tone={r.quality_rating === "RED" ? "danger" : r.quality_rating === "YELLOW" ? "warning" : "neutral"}>{QUALITY[r.quality_rating] ?? r.quality_rating}</Badge> : "-"}</Td>
                    <Td className="whitespace-nowrap">{r.messaging_limit ? (LIMIT[r.messaging_limit] ?? r.messaging_limit) : "-"}</Td>
                    <Td className="text-right tabular">{n(r.inbound_7d)}</Td>
                    <Td className="text-right tabular">{n(r.outbound_7d)}</Td>
                    <Td className={r.failed_7d ? "text-right font-semibold text-red-600 tabular" : "text-right tabular"}>{n(r.failed_7d)}</Td>
                    <Td className="text-right tabular">{n(r.open_now)}</Td>
                    <Td className={stale(r.last_webhook_at) && r.status === "CONNECTED" ? "whitespace-nowrap text-red-600" : "whitespace-nowrap"}>{r.last_webhook_at ? dateTime(r.last_webhook_at) : "Nunca"}</Td>
                  </Tr>
                );
              })}
            </tbody>
          </Table>
        )}
        <CardBody className="border-t border-line text-xs text-muted">Números de 7 dias. Cada agência configura o próprio número em Painel da agência, WhatsApp, Configurações.</CardBody>
      </Card>
    </>
  );
}
