import { db } from "@/server/db";
import { getCompanyInfo } from "@/server/settings";
import { privacyPolicy } from "@/lib/legal";
import { getStore, storeBase } from "../_lib/store";
import { pageMeta } from "../_lib/seo";
import { LegalPage } from "../_components/legal-page";
import { legalStore } from "../_lib/legal-store";

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }) {
  const store = await getStore((await params).slug);
  return pageMeta(store, { path: "/privacidade", title: "Política de privacidade", description: `Quais dados a ${store.name} usa na sua compra, para quê, com quem são compartilhados e como pedir a exclusão.` });
}

export default async function Page({ params }: { params: Promise<{ slug: string }> }) {
  const store = await getStore((await params).slug);
  const company = await getCompanyInfo(db);
  const legal = legalStore(store);
  return <LegalPage doc={privacyPolicy(legal, company)} base={await storeBase(store)} />;
}
