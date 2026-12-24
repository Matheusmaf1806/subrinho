/**
 * O que a loja mostra a mais para quem está logado com permissão. Decidido só no servidor:
 * a comissão da agência, para o usuário ADMIN da PRÓPRIA agência (logado na loja ou no Painel do Afiliado).
 * Cliente, outra agência, AGENTE e visitante recebem { commission: false } e o dado nem entra na página.
 *
 * O fornecedor de cada oferta NUNCA aparece na loja, para ninguém: só no Painel Subrinho (pedidos,
 * margens e relatórios). Nem o super admin navegando na loja vê, para o nome não vazar em print ou tela.
 */
import "server-only";
import { cache } from "react";
import { currentAffiliateUser, storeViewer } from "@/server/auth/session";
import type { Reveal } from "@/server/catalog";

export const storeInsight = cache(async (storeId: string): Promise<Reveal> => {
  const [viewer, panel] = await Promise.all([storeViewer(storeId), currentAffiliateUser()]);
  const commission = (viewer?.kind === "AFFILIATE" && viewer.canAdmin) || (!!panel && panel.affiliate.id === storeId && panel.user.role === "ADMIN");
  return { commission };
});
