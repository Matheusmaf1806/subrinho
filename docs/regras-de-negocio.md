# Regras de negócio — Subrinho

Este documento descreve **como o sistema calcula e decide** cada coisa. Cada regra aponta para o arquivo
onde ela está implementada e para o teste que a garante.

## 1. Formação de preço (todo item, toda categoria)

> `src/server/pricing/engine.ts` · testes: `tests/pricing.test.ts`

1. **Identificar a moeda** que vem da API do fornecedor (BRL, USD ou EUR). A moeda vem em cada cotação
   (`Quote.currency`), não é fixa por fornecedor — ex.: a RateHawk pode cotar em BRL.
2. **Custo na moeda** = Σ (preço unitário × quantidade) — ex.: adulto × 5 + criança × 2.
3. **Custo R$** = custo na moeda × câmbio (Dólar/Euro “Poolvo”, dinâmico). Em BRL não há câmbio.
4. **NET Subrinho** = Custo R$ / (1 − margem Subrinho)
5. **NET Afiliado** = NET Subrinho / (1 − margem do afiliado) → **preço no Pix**
6. **PARCELADO** = NET Afiliado / (1 − taxa do parcelado) → **10x sem juros** no cartão

Exemplo da especificação (USD):

| Etapa | Conta | Resultado |
|---|---|---|
| Custo dólar | US$ 100,00 × 5 | US$ 500,00 |
| Custo R$ | 500 × 4,93 | R$ 2.465,00 |
| NET Subrinho | 2.465,00 / (1 − 4,5%) | R$ 2.581,15 |
| NET Afiliado (Pix) | 2.581,15 / (1 − 3,7%) | R$ 2.680,32 |
| Parcelado | 2.680,32 / (1 − 9,68%) | R$ 2.967,58 |

- Cada etapa é arredondada para centavos (meio para cima). O que aparece na tela é exatamente o que é somado e gravado.
- Margens e taxa nunca podem ser < 0% nem ≥ 100%.
- O parcelado é o mesmo valor total de 1x a 10x (sem juros). Parcela = total / n; a 1ª absorve os centavos.
- Câmbio: o preço usa sempre a **cotação mais recente** gravada (`fx_rates`). O pedido **congela** a cotação usada (`orders.fx_snapshot` e `order_items.fx_rate`).

## 2. Margens

> `src/server/pricing/margins.ts`, `src/server/admin/margins.ts` · testes: `tests/margins.test.ts`

Duas camadas, cada uma com suas regras: **Subrinho** e **Afiliado**. A regra mais específica vence:

`PRODUCT_OPTION` (ex.: “Coliseu + Vaticano”) > `PRODUCT` (ex.: “Coliseu”) > `SUPPLIER` > `CATEGORY` > `DEFAULT`

- O afiliado configura: margem padrão, por categoria e, para ingressos, **por tipo de ingresso**
  (ex.: Coliseu 1 dia = 10%, Coliseu + Vaticano = 12%).
- Sem regra cadastrada, vale o fallback das Configurações (`fallbackAffiliateMarginPct`).
- Margem máxima do afiliado: `maxAffiliateMarginPct` (Configurações).

### Alteração de margem no checkout (modo ADMIN)

> `setAffiliateMarginOverride` em `src/server/cart/service.ts` · modal em `src/app/loja/[slug]/_components/item-modals.tsx`

- O modal **só aparece** se o usuário estiver logado na loja **como usuário da agência** com **modo ADMIN ligado**
  (somente usuários com papel ADMIN conseguem ligar o modo ADMIN).
- Altera a margem **do afiliado** de **um item**, **somente naquele carrinho** (`cart_items.affiliate_margin_override_pct`).
- Nunca menor que 0%. O pedido grava a origem da margem (`affiliate_margin_source = OVERRIDE`).

## 3. Cupons de desconto

> `src/server/coupons/engine.ts`, `src/server/admin/coupons.ts` · testes: `tests/coupons.test.ts`

- **Camadas:** cupom da **Subrinho** desconta da margem Subrinho; cupom do **Afiliado** desconta da margem do
  afiliado. Cada um só mexe na sua margem e **nenhuma margem fica abaixo de 0%** (o desconto é limitado à margem
  disponível — o carrinho avisa “desconto limitado”). Um carrinho pode ter 1 cupom de cada camada.
- **Por categoria:** Ingressos, Hospedagem, Casas, Seguro, Chip (e as futuras). Vazio = todas.
- **Tipos:**
  - `PERCENT` — % sobre o preço Pix dos itens elegíveis;
  - `FIXED` — valor fixo em R$;
  - `CONDITIONAL` — R$ X a cada R$ Y em itens elegíveis (ex.: R$ 100 a cada R$ 10.000).
- Opcionais: compra mínima, desconto máximo, validade, limite de usos, restrição de loja (cupom Subrinho).
- O desconto total é distribuído entre os itens elegíveis proporcionalmente ao preço, respeitando o teto de
  margem de cada item (centavos exatos).
- Parcelado com cupom = (Pix com desconto) / (1 − taxa).

## 4. Carrinho

> `src/server/cart/service.ts`

- **Nunca expira.** Quem expira são os itens: quando a data do serviço chega (00h de Brasília da data do
  ingresso/check-in/início da viagem), o item é removido (`status = EXPIRED`), o usuário é avisado e os outros itens
  continuam. Chip sem data de início não expira.
- **Compartilhável:** `/loja/<slug>/carrinho/<token>`. Se o usuário estava logado ao criar, o carrinho fica vinculado
  a ele (quem gerou: cliente ou usuário da agência). Se não estava, “só cria”; se ele logar depois e continuar
  adicionando, o vínculo é registrado.
- **Acessos:** cada abertura do carrinho/checkout no navegador é registrada (`cart_views`) e contada
  (`carts.view_count`), com visitante anônimo, usuário, IP (hash) e navegador.
- **Quantidades:** adulto/criança/sênior/quartos/unidades podem ser alterados no carrinho e no checkout; o sistema
  consulta o fornecedor de novo para trazer o preço certo (ex.: +1 criança na Disney).
- Antes de cobrar, o checkout reconsulta preço/disponibilidade de todos os itens; se algo mudou, avisa e não cobra.

## 5. Pedido — o que é gravado

> `src/server/checkout/service.ts`

**Tudo**: conta (quem tem a conta) × pagador × viajantes; carrinho (criado em, quem gerou, acessos até o pedido);
para cada item a conta completa (custo na moeda, câmbio, custo R$, margens % e R$ com a regra aplicada, NETs,
descontos por camada, Pix, taxa, parcelado, valor cobrado, margens efetivas, receita Subrinho, comissão), cupons
(regra, base elegível, pedido × aplicado), câmbio, forma de pagamento, IP, navegador, eventos, reserva no fornecedor
e data de repasse.

### Quem vê o quê

| | Painel Subrinho | Painel do Afiliado | Cliente |
|---|---|---|---|
| Custo, câmbio, margem/NET Subrinho, fornecedor | ✅ | ❌ | ❌ |
| Valor pago, itens, quantidades | ✅ | ✅ | ✅ |
| Margem do afiliado (%) por item e comissão | ✅ | ✅ | ❌ |
| Cliente (conta) e pagador | ✅ | ✅ | ✅ (os próprios) |
| Data do repasse | ✅ | ✅ | ❌ |

A visão do afiliado é montada por **lista branca** de campos (`getOrderForAffiliate` em
`src/server/orders/queries.ts`) — o teste de integração garante que custo/câmbio/margem Subrinho não vazam.

## 6. Repasse ao afiliado

> `src/server/payouts/calendar.ts`, `src/server/payouts/service.ts` · testes: `tests/calendar.test.ts`

- Vendido (pago) entre os dias **1 e 15** → pago no **5º dia útil depois do dia 15**.
- Vendido do dia **16 em diante** → pago no **5º dia útil do mês seguinte**.
- A data da venda é a data do **pagamento**, no fuso de São Paulo.
- Dias úteis: segunda a sexta, exceto feriados nacionais (inclui Carnaval, Sexta-feira Santa, Corpus Christi e
  20 de novembro) e feriados extras cadastrados no Painel Subrinho.
- Exemplos: venda em 03/11/2026 → repasse 23/11/2026 (20/11 é feriado); venda em 20/11/2026 → 07/12/2026.
- Valor do repasse = Σ comissões (margem do afiliado − desconto do afiliado) dos pedidos pagos na quinzena, mais o custo
  dos itens de orçamento que a própria agência emite (seção 12).

### Fechamento de quinzena

- No **dia 16** fecha 1–15; no **dia 1** fecha 16–fim do mês anterior (`/api/cron/fortnight-close`, agendado em
  `vercel.json`; também há o botão no Painel Subrinho e `npm run fortnight:close`).
- Gera o relatório completo (totais, por afiliado, por categoria, por fornecedor; CSV item a item com todas as
  margens) e agenda o repasse de cada afiliado. É idempotente.
- Depois de pagar, a Subrinho marca o repasse como pago e **anexa os comprovantes** (PDF/imagem), que o afiliado
  baixa no Financeiro.

## 7. Hotéis com API real (GGT | Best Buy e Hotelbeds)

- **Ocupação:** 1 a 5 quartos, ao menos 1 adulto por quarto, até 8 hóspedes por quarto. Criança = 0 a 17 anos e a
  **idade de cada criança é obrigatória** (muda o preço). Os hóspedes são distribuídos nos quartos sempre da mesma
  forma na busca, na cotação e na reserva (adultos o mais igual possível; crianças em rodízio).
- **Preço:** o custo é o total da estadia devolvido pelo fornecedor (na moeda dele) e entra na mesma conta de todo
  item (câmbio → margem Subrinho → margem afiliado → parcelado). Ao reservar e no checkout o fornecedor é consultado
  de novo; se o preço mudou, o carrinho é atualizado e o cliente revisa antes de pagar.
- **Taxas pagas no hotel** (resort fee, city tax…) não fazem parte do preço: aparecem como aviso no quarto, no
  carrinho e na tarifa.
- **Cancelamento:** mostrado como “Cancelamento grátis até DD/MM” (dia anterior ao início da multa informada pelo
  fornecedor) ou “Não reembolsável”.
- **Hóspedes no checkout:** nome e sobrenome de todos os adultos e crianças da hospedagem (adultos com tratamento
  Sr./Sra.). Os nomes vão para a reserva sem acentos.
- **Emissão da reserva:** só depois do pagamento. Padrão: a equipe Subrinho emite no Painel (item “Aguardando
  emissão”). O sistema nunca reserva duas vezes (procura pela referência `SUB<pedido>-<item>` antes) e não reserva se o
  fornecedor pedir mais que o custo vendido — nesses casos o item fica “Falha na emissão” com o motivo, para a equipe
  resolver. Com pagamento simulado nunca há emissão automática.
- **Vitrine:** numa categoria com fornecedor real, os fornecedores simulados saem da vitrine (o cliente nunca vê um
  hotel fictício ao lado de um real).
- **Preço mínimo de venda (Hotelbeds):** quando a tarifa traz `sellingRate` com `hotelMandatory=true`, esse valor
  é o piso de venda. O motor calcula o preço normal; se ficar abaixo do piso, **só a margem Subrinho sobe** — o mínimo
  necessário para o Pix alcançar o piso (`subrinhoPctForFloor` em `src/server/pricing/engine.ts`). A margem do
  afiliado (inclusive a alterada no checkout) e os cupons nunca levam o preço abaixo do piso: o desconto é limitado
  à folga até ele. O pedido grava o piso usado (`details.priceFloor`). Testes: `tests/price-floor.test.ts`.
- **Hotelbeds — fluxo certificado:** 1 disponibilidade por estadia (página do hotel e cotação reaproveitam a busca);
  *CheckRate* somente da tarifa `RECHECK`, uma por chamada; comentários da tarifa exibidos antes do pagamento;
  `sourceMarket=BR`; tarifas de pagamento no hotel e de pacote ficam fora. Erro 500 na reserva = tarifa não está mais
  disponível → a equipe usa “Tentar de novo”, que refaz o fluxo do começo e só reserva se o custo não passar do vendido.
- **Pedido especial:** campo opcional no checkout (ex.: “chegada após 22h”), gravado em `orders.special_requests`,
  enviado ao hotel junto com a reserva e mostrado no pedido, no voucher e no Painel Subrinho — sempre como
  “sujeito à disponibilidade”.
- **Voucher:** disponível no pedido para cada hospedagem confirmada (imprimir/salvar PDF). Mostra hotel, endereço,
  telefone, datas, quarto, regime, localizadores (fornecedor, hotel e agência), hóspedes por quarto, observações da
  tarifa e, na Hotelbeds, o texto obrigatório *“Payable through …, acting as agent for the service operating company,
  details of which can be provided upon request. VAT: … Reference: …”*. Não mostra preço.
- **Cancelamento no fornecedor:** no Painel Subrinho (item do pedido). Antes de confirmar, o sistema simula a multa
  no fornecedor (Hotelbeds `cancellationFlag=SIMULATION`); o cancelamento é registrado na linha do tempo. O estorno ao
  cliente segue a política da tarifa e é tratado no gateway de pagamento.
- **Quarto esgotado na hora de reservar:** a mensagem orienta escolher outra opção e oferece “Atualizar opções”; o
  quarto esgotado sai da página do hotel sem nova busca no fornecedor.
- **Câmbio desatualizado:** com `FX_PROVIDER=manual`, a cotação precisa ser atualizada no Painel Subrinho. Se a
  mais recente tiver mais de 24 h, o Painel mostra um alerta na Visão geral e o `/api/health` avisa.

## 8. Casas de temporada (MAPRO)

> `src/server/suppliers/mapro/`, `src/server/suppliers/houses/common.ts` · testes: `tests/mapro.test.ts`

- **Preço:** o custo é o total que a administradora cobra pela estadia (aluguel + taxas como limpeza, manutenção,
  processamento + Sales Tax e Tourist Tax), em USD, e entra na mesma conta de todo item (câmbio → margens → parcelado).
  As linhas somam exatamente o total do fornecedor; se não somarem (desconto/arredondamento dele), vira uma linha só
  com o total dele. Serviços opcionais (ingressos, pet, early check-in) não entram.
- **Caução:** quando a administradora inclui caução na cotação, ela faz parte do custo e aparece como “Caução
  (reembolsável pela administradora)”, com aviso de que é devolvida após a vistoria de saída.
- **Capacidade:** adultos + crianças não podem passar da capacidade da casa (conferido na busca, na cotação e no
  carrinho). A API de reserva não recebe o número de hóspedes — vai o hóspede responsável (nome, e-mail, telefone).
- **Disponibilidade:** busca e página da casa usam a cotação por período; quando a casa não está disponível, o
  calendário diário mostra o motivo (data ocupada ou estadia mínima).
- **Cancelamento:** a API não informa a política. Vale `MAPRO_FREE_CANCEL_DAYS` (cancelamento grátis até N dias
  antes do check-in); sem a variável, a casa é vendida como “Não reembolsável”. O cancelamento pelo Painel Subrinho
  não tem simulação de multa.
- **Reserva:** só depois do pagamento, pela emissão controlada (como hotéis). Nunca duplica: antes de reservar procura
  uma reserva não cancelada do nosso canal para a mesma casa e datas. Não reserva se o total do momento passar do custo
  vendido. Se a criação não responder, procura a reserva antes de marcar falha.
- **Voucher:** endereço, condomínio, check-in/check-out com horários, localizador, hóspedes e os códigos de acesso
  (porta, portão, Wi-Fi) informados pela administradora.
- **Fotos:** só fotos reais do fornecedor; sem foto, a loja mostra um espaço neutro (nunca foto ilustrativa como se
  fosse a casa — vale também para hotéis).
- **Conta DEMO:** em produção (`VERCEL_ENV=production`) o token da conta DEMO da MAPRO é recusado.

### Master Vacation Home

> `src/server/suppliers/mvh/` · testes: `tests/mvh.test.ts` · API de parceiros v1 (api.mastervh.one)

- **Preço único:** todo preço (card da busca, página da casa, carrinho, checkout) vem da cotação real daquela casa
  para as datas (`/quotes`, `/quotes/bulk`). A estimativa da Master (`display_nightly_rate`) nunca é exibida nem
  cobrada. A busca e a página da casa leem a mesma cotação (tabela por período, 15 min; a cotação da Master não
  depende do número de hóspedes); a cotação do carrinho atualiza a tabela, então os três mostram o mesmo valor.
- **Custo:** o `total_amount` da Master, em USD (aluguel, limpeza, proteção contra danos, taxas de serviço e reserva,
  impostos). Entra inteiro na conta de todo item (§1). As linhas agrupam o detalhamento da Master e somam exatamente
  o total; a diferença entre total e detalhamento (margem configurada na chave) entra nas taxas de serviço; se não
  fechar, vira uma linha só com o total.
- **Disponibilidade:** a busca só traz casas livres no período inteiro e que respeitam a estadia mínima da data de
  chegada. Cotação `failed` = indisponível; na página, o calendário da casa mostra o motivo (data ocupada ou estadia
  mínima). Capacidade = `sleeps` (adultos + crianças).
- **Cotação assíncrona:** casa ainda `pending` fica fora da busca (entra na próxima). Na página aparece “ainda
  calculando, atualize em alguns segundos”; no carrinho, erro para tentar de novo.
- **Extras não incluídos:** aquecimento da piscina (diária informada pela Master) e caução aparecem como aviso.
- **Cancelamento:** a API não informa a política. Vale `MASTER_VACATION_HOME_FREE_CANCEL_DAYS`; sem ela,
  “Não reembolsável”. Cancelar pelo painel pede o cancelamento à Master (sem simulação de multa).
- **Reserva:** depois do pagamento real, pela API (fila da Master): nunca acima do custo vendido, com o nome e o
  e-mail do hóspede responsável e a nossa referência como `Idempotency-Key` (repetir não duplica; nova tentativa
  depois de falha usa outra chave). Ficou na fila → “aguardando confirmação”; “Atualizar status” grava o localizador
  definitivo. Chave sandbox não reserva em produção. Chave sem `write:bookings` →
  `MASTER_VACATION_HOME_MANUAL_ISSUE=1` (reserva manual: a equipe reserva com a Master e usa “Registrar reserva”).

## 9. Pagamento simulado (ambiente sem gateway)

> `isSimulatedPayment` em `src/server/bookings/service.ts`, `REAL_PAYMENT` em `src/server/payouts/service.ts`

- Sem gateway (sem credenciais do PayPal ou `PAYMENT_PROVIDER=mock`) a loja oferece o botão “Simular pagamento” e
  o cartão de teste. O pedido fica “Pago”, mas **não é dinheiro real** (`paymentData.simulated`): nenhuma reserva é
  emitida no fornecedor (o painel bloqueia e explica), o item não entra nos alertas de “reservas aguardando ação” e
  o pedido **não gera repasse** ao afiliado. Vale para o Pix simulado **e para o cartão de teste**.
- Pagamento real = captura conferida no PayPal ou confirmação manual pelo Painel Subrinho (Pix recebido na chave
  `PIX_KEY`, conferido no extrato).

### PayPal

> `src/server/payments/paypal.ts` · `src/server/payments/paypal-checkout.ts`

- O valor enviado ao PayPal é sempre o `amountCharged` do pedido (preço do cartão); o navegador nunca informa valor.
- “Pago” só quando a captura está `COMPLETED` **e** confere: pedido (`custom_id`), moeda BRL e valor ao centavo.
  Valor diferente → não paga e registra “Pagamento não confere com o pedido — verificar”.
- Captura pendente (análise do PayPal) → o pedido continua aguardando; confirma sozinho quando o PayPal liberar.
- Nunca captura pedido que não está “Aguardando pagamento” (cancelado ou substituído por outro do mesmo carrinho)
  nem de carrinho já pago em outro pedido — o PayPal anula a aprovação sozinho.
- Idempotente: captura com `PayPal-Request-Id` fixo por pedido do PayPal; pedido travado (`FOR UPDATE`) ao marcar
  pago; aba repetida, página do pedido e webhook juntos geram um único “Pagamento confirmado”.
- Webhook: o conteúdo do evento só aponta o pedido; o estado é relido da API do PayPal com as nossas credenciais.
- Pix com PayPal ligado: QR Code da chave `PIX_KEY`, confirmação manual no painel; sem `PIX_KEY`, Pix fora do checkout.
- Parcelas: o cliente escolhe no PayPal (até o limite da loja); o valor é o mesmo para qualquer número de parcelas.

## 10. Fornecedores invisíveis para cliente e agência

> `src/server/suppliers/refs.ts`, `src/server/media.ts`, `src/lib/supplier-names.ts` · testes: `tests/privacy.test.ts`

- **Loja só com API real:** fora do modo de testes (`SUPPLIERS_MODE=mock`), a loja carrega apenas fornecedores com API
  real configurada e ativa. Categoria sem fornecedor real some do menu e da home e aparece em “Em breve”; a página
  dela mostra um aviso, nunca catálogo de exemplo.
- **Sem nome de fornecedor em lugar nenhum da loja nem do Painel do Afiliado:**
  - URLs e formulários usam referência neutra (`/hospedagem/h1-862326`, campo `ref`), nunca o código do fornecedor;
  - fotos de fornecedor são servidas pelo domínio da loja em endereço cifrado (`/m/<token>`);
  - frases de textos do fornecedor que citam o nome dele são removidas (observações, descrições, voucher);
  - o voucher não traz link do voucher do fornecedor, “reservado e pagável por” nem telefone do fornecedor;
  - a API pública de destinos não diz quais fornecedores atendem cada cidade;
  - `/api/health` só mostra fornecedores e câmbio para a equipe Subrinho logada (ou `Authorization: Bearer <CRON_SECRET>`).
- O nome fica apenas no banco e no Painel Subrinho (operação interna: emitir, cancelar, conferir custos).
- **Exceção contratual:** a Hotelbeds exige no voucher a frase “Payable through <empresa>, acting as agent…”. Ela só
  aparece em reservas da Hotelbeds e pode ser retirada se a Hotelbeds dispensar por escrito.

## 11. Ingressos (Tu Experienza)

> `src/server/suppliers/tue/` · testes: `tests/tue.test.ts`

- **Preço:** custo por tipo de ingresso (adulto, criança, sênior → adulto quando não há tarifa própria) da temporada
  da data, mais as variações do horário. Base de custo = preço de revenda ao distribuidor; sem ele, o preço de venda
  ao público (lado seguro) com `costBasis: "sales"` no item para a equipe conferir.
- **Horários:** produtos com disponibilidade mostram um horário por opção (com “últimas N vagas”); a troca de data
  recarrega os horários. A cotação confere de novo vagas e preço antes de ir ao carrinho e no checkout.
- **Limites:** mínimo/máximo por reserva e por tipo, data de início de vendas e fim do produto.
- **Emissão:** só depois do pagamento real. Bloqueio (`/reservations`) com o preço calculado pela Tue; se o preço do
  servidor passar do esperado, se faltar dado obrigatório ou se o custo subir acima do vendido, o bloqueio é desfeito e
  nada é comprado. Confirmação com a nossa referência; e-mails da Tue ao cliente desligados (o voucher é o nosso).
- **Política mostrada ao cliente:** montada em português a partir dos campos da política (o texto livre da Tue vem no
  idioma do fornecedor). “Cancelamento grátis até DD/MM” usa o maior prazo de multa da política + 1 dia de folga (fuso
  do local da visita); depois, “não reembolsável” ou “multa de até X%”. Regras contadas da data da compra → texto
  genérico, sem prazo grátis. Sem políticas: grátis até a véspera.
- **Cancelamento:** pelo Painel Subrinho, sem simulação de multa; a Tue fatura conforme a política do ingresso
  (mostrada ao cliente antes de pagar).
- **Login na Tue:** usuário e senha literais no Basic (sem codificar o “@” do e-mail); se recusado, no corpo da
  requisição. Login recusado pausa novas tentativas por 5 minutos; o “Testar conexão” diz se as credenciais são do
  ambiente de teste ou de produção.
- **Catálogo:** fica 6 h em cache (compartilhado no banco); depois disso, até 2 dias, a loja mostra o catálogo
  anterior na hora e baixa o novo em segundo plano. Preço e vagas sempre são reconfirmados no detalhe e na cotação.
- **Fora da loja por enquanto:** combos/pacotes, produtos com opção ou ponto de encontro obrigatórios.

## 12. Orçamentos (propostas da agência)

> `src/server/quotes/service.ts`, `src/server/quotes/paid.ts`, `src/lib/quote.ts`, `src/server/suppliers/manual/adapter.ts`

- **Quem usa:** a equipe da agência, logada na loja (`/loja/<slug>/orcamentos`). O cliente abre pelo link
  `/loja/<slug>/orcamento/<token>`, sem login e fora dos buscadores.
- **Categorias:** voo, hospedagem, experiências, seguro e aluguel de carro. Hospedagem, experiências e seguro podem vir
  do catálogo da loja (preço vivo) ou ser digitados; voo e carro são sempre digitados, porque não há fornecedor por API.
- **Voo pelo Google Flights** (`src/server/flights/google-flights.ts`, via SerpApi, chave `SERPAPI_API_KEY`): a agência
  busca origem, destino e datas, escolhe ida, volta e quem vende, e o formulário é preenchido com os trechos, a bagagem e
  o preço do site da companhia (com taxas, para todos os passageiros). É só consulta: a emissão continua com a agência.
  Sem a chave, a busca não aparece (com `SUPPLIERS_MODE=mock`, mostra voos de exemplo).
- **Voo pelo preço da companhia** (`src/lib/flight-price.ts`): com o preço do site preenchido (buscado ou digitado), o
  cliente paga, no Pix, esse preço menos **3% até R$ 5.000, 2,5% até R$ 10.000 e 2,2% acima de R$ 10.000**, contando o voo
  inteiro (todos os passageiros, ida e volta), com centavos arredondados para baixo. O custo que a agência digita é o
  que ela paga; a margem Subrinho continua valendo e a comissão da agência é o que sobra até o preço do cliente (gravada
  como margem do item). Se o custo não deixa chegar ao preço, a comissão fica em 0% e o preço passa da regra (a tela
  avisa). No cartão vale o parcelado de sempre sobre esse Pix. Sem o preço da companhia, vale a margem da loja.
- **Logos das companhias:** pelo código do voo (ex.: `LA 8180` → LATAM), o mesmo arquivo que o Google Flights usa; sem
  logo, aparece o código.
- **Preço de item da loja (emitido pela Subrinho):** é travado. O custo e a margem Subrinho vêm do catálogo; a agência só
  mexe na própria comissão (ADMIN da agência, com o modo ADMIN ligado, nunca abaixo de 0%).
- **Preço de item fora da loja (digitado, emitido pela agência):** a agência digita o custo e a Subrinho não aprova nada.
  A venda sai do mesmo motor da seção 1 (câmbio, margem Subrinho, margem da agência).
- **Cada item entra como:** já incluído, opcional (o cliente marca) ou uma das opções (o cliente escolhe uma; vem
  marcada a primeira). Hotel e casa disputam a mesma escolha.
- **Situações:** rascunho e arquivado só a agência abre; enviado dá para pagar; vencido abre, mas não paga; pago mostra
  só o que foi comprado, pelo valor cobrado no pedido.
- **Pagar:** o catálogo é consultado de novo. Se algum preço mudou, o cliente vê o novo total antes de seguir. O
  orçamento usa sempre o mesmo carrinho: clicar de novo troca os itens, sem duplicar. Quantidade de pessoas não muda no
  checkout. Cupom, Pix, cartão, repasse e e-mails seguem as regras de sempre.
- **Voo no checkout:** nome completo, documento e nascimento de cada passageiro são obrigatórios.
- **Emissão dos itens digitados:** depois do pagamento a **agência** recebe o aviso por e-mail e no painel (“Para você emitir”),
  compra com o fornecedor e registra o localizador em Pedidos; isso libera o voucher. Ela pode corrigir o localizador
  depois. A agência nunca registra reserva de item da Subrinho. Pagamento de teste não libera emissão.
- **Repasse dos itens digitados:** o dinheiro do pedido inteiro entra na Subrinho, então o custo do que a agência comprou
  volta no repasse dela, somado à comissão e mostrado separado (`orders.agency_cost_brl`, `payouts.agency_cost`), nas
  mesmas datas da seção 6. A nota fiscal da agência é só sobre a comissão. No Painel Subrinho, o repasse avisa quando
  ainda há item sem localizador.
- **Lista:** abas Em aberto, Abriram e não pagaram, Pagos e Arquivados, com a contagem real; busca por cliente, destino,
  telefone, e-mail ou número (sem ligar para acento); 50 por página. A própria agência abrindo o link não conta como visita.
- **Duplicar:** pede o cliente e a nova data de ida. Os itens andam junto com a data, os preços do catálogo são consultados
  de novo, a validade recomeça e o contato do cliente anterior não é copiado.
- **Colar a conversa** (`src/lib/trip-text.ts`, tela Novo orçamento): lê o texto do cliente e preenche nome, contato, destino, datas,
  pessoas e idades. São regras fixas, sem IA: o texto não sai do navegador e não é gravado. Data sem ano vira a próxima
  ocorrência. O que não está claro fica vazio (com duas pessoas na conversa, o nome não é preenchido).
- **Colar o voo** (`src/lib/flight-text.ts`): aceita o texto do consolidador, do sistema de reservas (Amadeus, Sabre) e de e-mail.
  Conexão de menos de 24 horas vira parada do mesmo trecho. O preço nunca é lido do texto: a agência digita.
- **Usar de novo:** hotel, experiência, seguro e carro que a agência já digitou voltam com um clique, sem data, horário nem preço
  (só o hotel mantém a hora do check-in); o custo da última vez aparece para comparar. Vale só dentro da mesma agência.
- **Vencido:** “Renovar por 5 dias” estende a validade e confere os preços do catálogo.
- **Avisos para a agência (não impedem o envio):** dois hotéis ou dois voos incluídos ao mesmo tempo somando no total, item
  fora das datas da viagem e voo que chega depois do dia do check-in.
- **Página do cliente** (`src/app/loja/[slug]/orcamento/[token]`, contas em `src/lib/quote-view.ts`): capa, régua da viagem,
  um capítulo por categoria com atalhos grudados no topo, dia a dia com os dias livres e o fechamento. Nas opções aparece a
  diferença de preço para a escolhida. As escolhas ficam guardadas no aparelho do cliente. O menu da vitrine some nesta página.
- **Abertura da página do cliente:** o cliente vê o destino pela janela do avião, atravessa a janela ao rolar e acompanha a
  ida num globo. A rota sai dos trechos de ida do voo escolhido (conexão vira parada; distância em linha reta). Aeroporto
  fora de `src/lib/airports.ts`: o globo mostra só o destino; destino desconhecido: o globo não aparece. Quem pede menos
  movimento no aparelho, e o PDF, recebem a foto com o título direto.
- **Navegação da página do cliente:** as partes da viagem ficam sempre à mão (topo da loja no computador, "Menu" na barra de
  baixo no celular, com o que está em cada parte e o valor). O endereço ganha `#parte`: o "voltar" do navegador funciona e dá
  para mandar o link já numa parte; "Mandar para quem vai junto" manda sem ela, para começar pela abertura. A última parte
  vista fica só no aparelho do cliente e vira "Continuar em…" na próxima visita. Pagar só aparece depois da abertura.
- **No computador:** o orçamento usa até 1760 px; partes curtas (carro, seguro, chip) dividem a linha; "Comparar lado a lado"
  põe os hotéis de "escolha uma" numa tabela, e ponto que o fornecedor não informou aparece como "Não informado" (some se
  nenhum informou). O total no topo abre o resumo por parte. Foto de banco em carro e seguro é só ambientação.
- **PDF:** imprimir usa folhas A4 próprias (`paper.tsx`), só com o que está escolhido; opcional fora da viagem e hotel não
  escolhido não entram. O botão do fechamento abre o link do orçamento. As fotos só são baixadas na hora de imprimir.
- **Tela baixa (até 820 px de altura):** hotel, preço e escolha cabem sem rolar; partes que não cabem no topo viram um botão que abre o menu.
- **Prévia do link:** `opengraph-image.ts` põe a capa dentro da janela do avião (JPEG leve). Rascunho e arquivado não
  mostram a capa.
- **Fotos e textos do catálogo no orçamento** (`productStory`, em `src/server/catalog.ts`): valem 12 horas e chegam depois da
  página, que não espera o fornecedor (sem resposta em 9 s, o orçamento aparece sem o extra). Item digitado mostra só o que a
  agência preencheu. Taxa paga no hotel aparece no cartão, antes da escolha; café da manhã só é citado se estiver na tarifa.
- **Nunca vai para o cliente:** custo, margem, comissão, anotação interna e nome do fornecedor.
