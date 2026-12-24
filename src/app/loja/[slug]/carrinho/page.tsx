import { redirect } from "next/navigation";
import { ShoppingCart } from "lucide-react";
import { ButtonLink, EmptyState } from "@/components/ui";
import { currentCartToken, getStore, storeBase } from "../_lib/store";

export const metadata = { title: "Carrinho", robots: { index: false, follow: false } };

export default async function CartRedirect({ params }: { params: Promise<{ slug: string }> }) {
  const store = await getStore((await params).slug);
  const sb = await storeBase(store);
  const token = await currentCartToken(store);
  if (token) redirect(`${sb}/carrinho/${token}`);
  return (
    <main className="mx-auto max-w-3xl px-4 py-16">
      <EmptyState
        heading="h1"
        icon={<ShoppingCart className="h-12 w-12" />}
        title="Seu carrinho está vazio"
        description="Escolha ingressos, hotéis, casas, seguro viagem ou chip: tudo vai para o mesmo carrinho."
        action={<ButtonLink href={(sb || "/")} variant="dark" size="lg">Começar a montar a viagem →</ButtonLink>}
      />
    </main>
  );
}
