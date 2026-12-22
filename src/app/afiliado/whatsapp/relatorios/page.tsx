import type { Metadata } from "next";
import { eq } from "drizzle-orm";
import { db } from "@/server/db";
import { waAccounts } from "@/server/db/whatsapp-schema";
import { whatsappReport } from "@/server/whatsapp/reports";
import { bootstrap } from "@/server/whatsapp/queries";
import { pageContext } from "../_lib/context";
import { Reports } from "./reports";

export const metadata: Metadata = { title: "Relatórios" };

const RANGES = [7, 30, 90] as const;

export default async function WhatsappReportsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const ctx = await pageContext({ admin: true });
  const sp = await searchParams;
  const days = RANGES.find((d) => String(d) === sp.d) ?? 30;
  const boot = await bootstrap(ctx);
  const accountId = boot.accounts.some((a) => a.id === sp.a) ? sp.a! : null;
  const zones = await db.select({ id: waAccounts.id, tz: waAccounts.timezone }).from(waAccounts).where(eq(waAccounts.affiliateId, ctx.affiliateId));
  const tz = zones.find((z) => z.id === (accountId ?? boot.accounts[0]?.id))?.tz ?? "America/Sao_Paulo";
  const to = new Date();
  // a meia-noite do primeiro dia é calculada no fuso do número (o servidor roda em UTC)
  const from = new Date(to.getTime() - (days - 1) * 86_400_000);
  const report = await whatsappReport(ctx.affiliateId, { from, to, accountId, tz });
  return <Reports report={report} days={days} accountId={accountId} accounts={boot.accounts.map((a) => ({ id: a.id, label: a.label || a.displayPhone || "Número" }))} />;
}
