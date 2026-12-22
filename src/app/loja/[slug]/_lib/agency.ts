/** Páginas da loja que são só da agência (orçamentos). */
import "server-only";
import { redirect } from "next/navigation";
import { getStore, storePath, viewerFor } from "./store";

/** Sessão da agência desta loja; sem ela, vai para o login (cliente logado volta para a loja). */
export async function requireAgency(slug: string, path: string) {
  const store = await getStore(slug);
  const viewer = await viewerFor(store);
  if (viewer?.kind === "AFFILIATE") return { store, viewer };
  if (viewer) redirect(await storePath(store));
  redirect(await storePath(store, `/entrar?modo=agencia&next=${encodeURIComponent(await storePath(store, path))}`));
}
