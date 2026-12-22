import type { Metadata } from "next";
import { listContacts, type ContactFilter } from "@/server/whatsapp/admin";
import { bootstrap } from "@/server/whatsapp/queries";
import { pageContext } from "../_lib/context";
import { Contacts } from "./contacts";

export const metadata: Metadata = { title: "Contatos" };

const PAGE = 50;

export default async function WhatsappContactsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const ctx = await pageContext();
  const sp = await searchParams;
  const one = (k: string) => (Array.isArray(sp[k]) ? sp[k][0] : sp[k]) || undefined;
  const page = Math.max(1, Number(one("p")) || 1);
  const status = (["all", "optedOut", "blocked", "noStage"].includes(one("status") ?? "") ? one("status") : "all") as ContactFilter["status"];
  const filter: ContactFilter = { q: one("q"), tagId: one("tag"), stageId: one("stage"), status, offset: (page - 1) * PAGE, limit: PAGE };
  const [list, boot] = await Promise.all([listContacts(ctx.affiliateId, filter), bootstrap(ctx)]);
  return (
    <Contacts
      rows={list.rows}
      total={list.total}
      page={page}
      pageSize={PAGE}
      filter={{ q: filter.q ?? "", tag: filter.tagId ?? "", stage: filter.stageId ?? "", status: status ?? "all" }}
      boot={boot}
    />
  );
}
