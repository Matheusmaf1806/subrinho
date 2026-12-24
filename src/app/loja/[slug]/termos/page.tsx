import { db } from "@/server/db";
import { getCompanyInfo } from "@/server/settings";
import { termsOfUse } from "@/lib/legal";
import { getStore, storeBase } from "../_lib/store";
import { pageMeta } from "../_lib/seo";
import { LegalPage } from "../_components/legal-page";
import { legalStore } from "../_lib/legal-store";

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }) {
  const store = await getStore((await params).slug);
  return pageMeta(store, { path: "/termos", title: "Termos de uso", description: `Regras de compra, pagamento, reserva e responsabilidade nas compras de viagem feitas na loja da ${store.name}.` });
}

export default async function Page({ params }: { params: Promise<{ slug: string }> }) {
  const store = await getStore((await params).slug);
  const company = await getCompanyInfo(db);
  const legal = legalStore(store);
  return <LegalPage doc={termsOfUse(legal, company)} base={await storeBase(store)} />;
}
