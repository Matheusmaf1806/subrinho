import type { Metadata } from "next";
import { pageContext } from "./_lib/context";
import { bootstrap } from "@/server/whatsapp/queries";
import { Inbox } from "./_components/inbox/inbox";

export const metadata: Metadata = { title: "Caixa de entrada" };

export default async function WhatsappInboxPage() {
  const ctx = await pageContext();
  const boot = await bootstrap(ctx);
  return <Inbox initial={boot} />;
}
