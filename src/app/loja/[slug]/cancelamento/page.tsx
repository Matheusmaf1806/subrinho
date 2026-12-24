import { cancellationPolicy } from "@/lib/legal";
import { getStore, storeBase } from "../_lib/store";
import { pageMeta } from "../_lib/seo";
import { LegalPage } from "../_components/legal-page";
import { legalStore } from "../_lib/legal-store";

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }) {
  const store = await getStore((await params).slug);
  return pageMeta(store, { path: "/cancelamento", title: "Cancelamento e reembolso", description: `Como cancelar um ingresso, hotel, casa ou chip comprado na ${store.name}, os prazos do reembolso e onde pedir ajuda.` });
}

export default async function Page({ params }: { params: Promise<{ slug: string }> }) {
  const store = await getStore((await params).slug);
  const legal = legalStore(store);
  return <LegalPage doc={cancellationPolicy(legal)} base={await storeBase(store)} />;
}
