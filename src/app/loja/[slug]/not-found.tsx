import { storeHost } from "./_lib/store";
import { StoreNotFound } from "./_components/store-not-found";

/** 404 dentro da loja: mantém o topo, o rodapé e as cores da agência (sem a marca Subrinho). */
export default async function LojaNaoEncontrada() {
  return <StoreNotFound ownHost={!!(await storeHost())} />;
}
