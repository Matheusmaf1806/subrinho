import type { Metadata } from "next";
import { listAutomations } from "@/server/whatsapp/admin";
import { bootstrap } from "@/server/whatsapp/queries";
import { pageContext } from "../_lib/context";
import { Automations, type AutomationRow } from "./automations";

export const metadata: Metadata = { title: "Automações" };

export default async function WhatsappAutomationsPage() {
  const ctx = await pageContext({ admin: true });
  const [list, boot] = await Promise.all([listAutomations(ctx.affiliateId), bootstrap(ctx)]);
  const rows: AutomationRow[] = list.map((a) => ({
    id: a.id,
    name: a.name,
    accountId: a.accountId,
    kind: a.kind as "FLOW" | "SEQUENCE",
    active: a.active,
    trigger: a.trigger,
    steps: a.steps,
    stopOnReply: a.stopOnReply,
    oncePerContact: a.oncePerContact,
    onlyBusinessHours: a.onlyBusinessHours,
    running: a.running,
    done: a.done,
    stopped: a.stopped,
    failed: a.failed,
    comments: a.comments,
    updatedAt: a.updatedAt.toISOString(),
  }));
  return <Automations rows={rows} boot={boot} />;
}
