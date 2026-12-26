import type { Metadata } from "next";
import { headers } from "next/headers";
import { listLinks, originReport } from "@/server/whatsapp/entry-links";
import { facebookLoginConfig } from "@/server/whatsapp/facebook-login";
import { leadsOverview } from "@/server/whatsapp/leads";
import { bootstrap } from "@/server/whatsapp/queries";
import { pageContext } from "../_lib/context";
import { Capture } from "./capture";

export const metadata: Metadata = { title: "Captação" };

const RANGES = [7, 30, 90] as const;

export default async function WhatsappCapturePage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const ctx = await pageContext({ admin: true });
  const sp = await searchParams;
  const days = RANGES.find((d) => String(d) === sp.d) ?? 30;
  const to = new Date();
  const from = new Date(to.getTime() - days * 86_400_000);
  // endereço público da plataforma (o link curto precisa abrir fora do painel)
  const h = await headers();
  const base = (process.env.APP_URL || `${h.get("x-forwarded-proto") ?? "http"}://${h.get("host")}`).replace(/\/+$/, "");
  const [links, report, boot, forms] = await Promise.all([listLinks(ctx.affiliateId), originReport(ctx.affiliateId, from, to), bootstrap(ctx), leadsOverview(ctx.affiliateId, base)]);
  return (
    <Capture
      forms={forms}
      facebookLogin={!!facebookLoginConfig()}
      base={base}
      days={days}
      report={report}
      links={links.map((l) => ({ id: l.id, name: l.name, code: l.code, message: l.message, text: l.text, accountId: l.accountId, tagId: l.tagId, stageId: l.stageId, clicks: l.clicks, active: l.active, leads: l.leads, leads30: l.leads30 }))}
      tags={boot.tags}
      stages={boot.stages}
      accounts={boot.accounts.filter((a) => a.channel === "WHATSAPP").map((a) => ({ id: a.id, label: a.label || a.displayPhone || "Número", hasPhone: !!a.displayPhone }))}
    />
  );
}
