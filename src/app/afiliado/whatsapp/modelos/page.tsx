import type { Metadata } from "next";
import { and, asc, eq } from "drizzle-orm";
import { db } from "@/server/db";
import { waAccounts, waTemplates } from "@/server/db/whatsapp-schema";
import { pageContext } from "../_lib/context";
import { Templates, type TemplatesData } from "./templates";

export const metadata: Metadata = { title: "Modelos de mensagem" };

export default async function WhatsappTemplatesPage() {
  const ctx = await pageContext({ admin: true });
  const [accounts, templates] = await Promise.all([
    db.select({ id: waAccounts.id, label: waAccounts.label, displayPhone: waAccounts.displayPhone, status: waAccounts.status }).from(waAccounts).where(and(eq(waAccounts.affiliateId, ctx.affiliateId), eq(waAccounts.channel, "WHATSAPP"))).orderBy(asc(waAccounts.createdAt)),
    db.select().from(waTemplates).where(eq(waTemplates.affiliateId, ctx.affiliateId)).orderBy(asc(waTemplates.name), asc(waTemplates.language)),
  ]);
  const data: TemplatesData = {
    accounts,
    templates: templates.map((t) => ({ id: t.id, accountId: t.accountId, name: t.name, language: t.language, category: t.category, status: t.status, rejectedReason: t.rejectedReason, components: t.components, syncedAt: t.syncedAt?.toISOString() ?? null })),
  };
  return <Templates data={data} />;
}
