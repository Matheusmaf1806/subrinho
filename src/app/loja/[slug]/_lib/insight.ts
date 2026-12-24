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
import { clientView } from "./client-view";

/**
 * O ADMIN da agência que está vendo a própria loja: `via` diz por onde ele entrou. O topo da loja SEMPRE
 * mostra a faixa da agência quando isto existe: comissão na tela sem aviso de quem está logado parece vazamento.
 */
export type AgencyView = { name: string; via: "loja" | "painel"; asClient: boolean };

export const agencyView = cache(async (storeId: string): Promise<AgencyView | null> => {
  const [viewer, panel, asClient] = await Promise.all([storeViewer(storeId), currentAffiliateUser(), clientView()]);
  if (viewer?.kind === "AFFILIATE" && viewer.canAdmin) return { name: viewer.user.name, via: "loja", asClient };
  if (panel && panel.affiliate.id === storeId && panel.user.role === "ADMIN") return { name: panel.user.name, via: "painel", asClient };
  return null;
});

export const storeInsight = cache(async (storeId: string): Promise<Reveal> => {
  const agency = await agencyView(storeId);
  return { commission: !!agency && !agency.asClient };
});
