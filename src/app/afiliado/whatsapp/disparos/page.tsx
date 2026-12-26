import type { Metadata } from "next";
import { listBroadcasts } from "@/server/whatsapp/admin";
import { bootstrap } from "@/server/whatsapp/queries";
import { pageContext } from "../_lib/context";
import { Broadcasts, type BroadcastRow } from "./broadcasts";

export const metadata: Metadata = { title: "Disparos" };

export default async function WhatsappBroadcastsPage() {
  const ctx = await pageContext({ admin: true });
  const [list, boot] = await Promise.all([listBroadcasts(ctx.affiliateId), bootstrap(ctx)]);
  const rows: BroadcastRow[] = list.map((b) => ({
    id: b.id,
    name: b.name,
    status: b.status,
    account: b.account,
    templateName: b.templateName,
    total: b.total,
    pending: b.pending,
    sent: b.sent,
    delivered: b.delivered,
    read: b.read,
    failed: b.failed,
    skipped: b.skipped,
    replied: b.replied,
    ratePerMinute: b.ratePerMinute,
    lastError: b.lastError,
    scheduledAt: b.scheduledAt?.toISOString() ?? null,
    startedAt: b.startedAt?.toISOString() ?? null,
    finishedAt: b.finishedAt?.toISOString() ?? null,
    createdAt: b.createdAt.toISOString(),
  }));
  // disparo usa modelo aprovado: só números do WhatsApp
  return <Broadcasts rows={rows} boot={{ ...boot, accounts: boot.accounts.filter((a) => a.channel === "WHATSAPP") }} />;
}
