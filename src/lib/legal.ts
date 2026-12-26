/**
 * Textos legais de cada loja (Termos de uso, Privacidade/LGPD e Cancelamento e reembolso), montados com
 * os dados da agência e da empresa da plataforma. São um ponto de partida sólido e em linguagem simples:
 * a agência e a Subrinho devem revisar com o jurídico antes de usar em produção (README).
 */
export type LegalStore = {
  name: string;
  legalName?: string | null;
  document?: string | null;
  address?: string | null;
  cadastur?: string | null;
  email?: string | null;
  phone?: string | null;
  whatsapp?: string | null;
  policyNotes?: string | null;
  hasTracking?: boolean;
  /** Compra enviada pelo servidor para a Meta (API de conversões). */
  hasServerConversions?: boolean;
};

export type LegalCompany = { legalName: string; document: string; address: string; privacyEmail: string };

export type LegalSection = { title: string; paragraphs: string[]; list?: string[]; /** âncora para link direto (ex.: #exclusao) */ id?: string };
export type LegalDoc = { title: string; intro: string; sections: LegalSection[]; /** quando difere de LEGAL_UPDATED_AT */ updatedAt?: string };

export const LEGAL_UPDATED_AT = "05/11/2026";

const agencyId = (s: LegalStore) =>
  [s.legalName && s.legalName !== s.name ? `${s.name} (${s.legalName})` : s.name, s.document ? `CNPJ ${s.document}` : null, s.cadastur ? `Cadastur ${s.cadastur}` : null]
    .filter(Boolean)
    .join(", ");

const contactLine = (s: LegalStore) =>
  [s.email && `e-mail ${s.email}`, s.whatsapp && `WhatsApp ${s.whatsapp}`, !s.whatsapp && s.phone && `telefone ${s.phone}`].filter(Boolean).join(", ") || "os canais de atendimento informados na loja";

const platform = (c: LegalCompany) => (c.legalName ? `${c.legalName}${c.document ? ` (CNPJ ${c.document})` : ""}` : "a plataforma de tecnologia e pagamentos contratada pela agência");

export function termsOfUse(s: LegalStore, c: LegalCompany): LegalDoc {
  return {
    title: "Termos de uso",
    intro: `Estes termos valem para quem navega e compra nesta loja. Ao finalizar uma compra, você concorda com eles e com a Política de privacidade e a Política de cancelamento e reembolso.`,
    sections: [
      {
        title: "1. Quem vende",
        paragraphs: [
          `Esta loja é da agência de viagens ${agencyId(s)}${s.address ? `, com endereço em ${s.address}` : ""}, responsável pelo atendimento e pela venda dos serviços.`,
          `A tecnologia da loja e o processamento dos pagamentos são feitos por ${platform(c)}, que repassa à agência e aos fornecedores os valores de cada reserva.`,
        ],
      },
      {
        title: "2. Os serviços",
        paragraphs: [
          "Hospedagens, casas de temporada, ingressos, experiências, chips de internet e demais serviços são prestados por fornecedores parceiros (hotéis, administradoras, operadoras e parques). A agência faz a intermediação da compra, como prevê a Lei Geral do Turismo (Lei 11.771/2008).",
          "Fotos, descrições, comodidades e regras de cada serviço vêm dos fornecedores. Sempre que possível, confira os detalhes antes de comprar e fale com a agência em caso de dúvida.",
        ],
      },
      {
        title: "3. Preços e pagamento",
        paragraphs: [
          "Os preços são mostrados em reais (R$). Serviços cobrados pelos fornecedores em moeda estrangeira são convertidos pela cotação do dia, e o valor em reais fica fixo no momento do pagamento.",
          "Preço e disponibilidade só ficam garantidos quando o pagamento é confirmado. Até lá, podem mudar, e o sistema confere tudo de novo antes de cobrar.",
          "O pagamento pode ser feito no Pix ou no cartão (parcelado conforme as condições mostradas no checkout). A loja não guarda os dados completos do cartão: eles são processados pelo meio de pagamento.",
        ],
      },
      {
        title: "4. Reserva e voucher",
        paragraphs: [
          "Depois do pagamento, cada item é confirmado com o fornecedor. O voucher (ou o QR Code do eSIM) fica disponível na página do pedido e é enviado por e-mail assim que fica pronto.",
          "Se, depois do pagamento, um fornecedor não puder confirmar a reserva, a agência oferece uma alternativa equivalente ou devolve o valor pago por aquele item.",
        ],
      },
      {
        title: "5. Responsabilidades do viajante",
        paragraphs: ["Para a viagem dar certo, cabe a quem compra:"],
        list: [
          "informar os nomes dos viajantes exatamente como nos documentos;",
          "manter em dia passaporte, vistos, vacinas e autorizações de viagem de menores, conforme o destino;",
          "respeitar horários de check-in, check-out, embarque e as regras de cada fornecedor;",
          "manter os dados de contato atualizados para receber os vouchers e avisos.",
        ],
      },
      { title: "6. Cancelamento e alterações", paragraphs: ["As regras estão na Política de cancelamento e reembolso, e a regra de cada item aparece antes do pagamento."] },
      {
        title: "7. Conta na loja",
        paragraphs: ["A conta é pessoal. Guarde a sua senha e avise a agência se notar algum acesso que não foi seu. Você pode criar uma nova senha a qualquer momento em “Esqueci minha senha”."],
      },
      { title: "8. Atendimento", paragraphs: [`Fale com a ${s.name} por ${contactLine(s)}. Tenha em mãos o número do pedido.`] },
      { title: "9. Lei aplicável", paragraphs: ["Estes termos seguem a legislação brasileira, incluindo o Código de Defesa do Consumidor (Lei 8.078/1990)."] },
    ],
  };
}

export function privacyPolicy(s: LegalStore, c: LegalCompany): LegalDoc {
  const dpo = c.privacyEmail || s.email;
  return {
    title: "Política de privacidade",
    intro: `Como a ${s.name} trata os seus dados pessoais, de acordo com a Lei Geral de Proteção de Dados (LGPD, Lei 13.709/2018).`,
    sections: [
      {
        title: "1. Quem trata os seus dados",
        paragraphs: [
          `A controladora dos dados é a agência ${agencyId(s)}. ${platform(c).charAt(0).toUpperCase()}${platform(c).slice(1)} atua como operadora: hospeda a loja, processa os pagamentos e envia os e-mails em nome da agência.`,
        ],
      },
      {
        title: "2. Quais dados coletamos",
        paragraphs: ["Somente o necessário para vender e prestar os serviços:"],
        list: [
          "identificação e contato: nome, CPF, data de nascimento, e-mail e telefone;",
          "dados dos viajantes exigidos pelos fornecedores (nome, idade de crianças, documento quando o serviço pede);",
          "dados da compra e do pagamento (o cartão é processado pelo meio de pagamento, sem que a loja guarde o número completo);",
          "dados de navegação: endereço IP, navegador, páginas acessadas e cookies.",
        ],
      },
      {
        title: "3. Para que usamos e com qual base legal",
        paragraphs: [],
        list: [
          "fazer e acompanhar as reservas, enviar vouchers e prestar atendimento (execução de contrato);",
          "emitir notas fiscais e cumprir obrigações legais e regulatórias (obrigação legal);",
          "prevenir fraudes, proteger as contas e lembrar você de um carrinho não finalizado (legítimo interesse);",
          "medir audiência e anúncios com cookies de análise e marketing, só se você aceitar (consentimento).",
        ],
      },
      {
        title: "4. Com quem compartilhamos",
        paragraphs: ["Nunca vendemos os seus dados. Compartilhamos apenas o necessário com:"],
        list: [
          "os fornecedores de cada serviço comprado (hotel, administradora, operadora, parque), para emitir a reserva;",
          "o meio de pagamento (por exemplo, PayPal) e instituições financeiras, para processar a cobrança;",
          "provedores de tecnologia que operam a loja (hospedagem, banco de dados e envio de e-mails);",
          ...(s.hasTracking ? ["Meta (Facebook/Instagram) e Google, para medir anúncios e audiência, apenas com o seu consentimento;"] : []),
          ...(s.hasServerConversions
            ? ["Meta, quando uma compra é confirmada e você aceitou os cookies de marketing: valor da compra e dados de contato protegidos por criptografia irreversível (hash), para medir os anúncios;"]
            : []),
          "autoridades públicas, quando a lei exigir.",
        ],
      },
      {
        title: "5. Transferência internacional",
        paragraphs: ["Quando o serviço é no exterior (por exemplo, um hotel em outro país), os dados necessários para a reserva são enviados ao fornecedor desse país, para cumprir o contrato que você fez (art. 33 da LGPD)."],
      },
      {
        title: "6. Por quanto tempo guardamos",
        paragraphs: [
          "Os dados da conta ficam guardados enquanto ela existir. Os dados dos pedidos ficam guardados por pelo menos 5 anos, por obrigação fiscal e para a defesa em eventuais processos, mesmo que a conta seja excluída.",
        ],
      },
      {
        title: "7. Os seus direitos",
        paragraphs: [
          "Você pode pedir a confirmação e o acesso aos seus dados, a correção, a portabilidade, a exclusão e revogar o consentimento a qualquer momento.",
          `Em “Minha conta” você baixa uma cópia dos seus dados e pode excluir a conta. Para os demais pedidos, escreva para ${dpo ?? "a agência"}.`,
        ],
      },
      {
        title: "8. Cookies",
        paragraphs: [
          "Cookies essenciais mantêm o login e o carrinho funcionando e não podem ser desligados.",
          s.hasTracking
            ? "Cookies de análise e marketing (Meta Pixel e Google Analytics) só são usados se você aceitar no aviso de cookies. Você pode mudar a escolha em “Preferências de cookies”, no rodapé."
            : "Esta loja não usa cookies de análise ou de marketing.",
        ],
      },
      {
        title: "9. Segurança",
        paragraphs: ["A conexão com a loja é cifrada (HTTPS), as senhas são guardadas apenas como código irreversível e o acesso aos dados é restrito a quem precisa para o atendimento."],
      },
      { title: "10. Contato do encarregado", paragraphs: [`Dúvidas sobre privacidade: ${dpo ?? contactLine(s)}.`] },
    ],
  };
}

/**
 * Privacidade da própria plataforma (painéis, WhatsApp e a conexão com a Meta), em /privacidade.
 * É o endereço informado no app da Meta: precisa dizer o que vem do Login do Facebook e como pedir a exclusão.
 */
export function platformPrivacyPolicy(c: LegalCompany): LegalDoc {
  const who = c.legalName ? `${c.legalName}${c.document ? `, CNPJ ${c.document}` : ""}${c.address ? `, com endereço em ${c.address}` : ""}` : null;
  const contact = c.privacyEmail ? `o e-mail ${c.privacyEmail}` : "a agência que atende você ou o suporte da Subrinho pelo painel";
  return {
    title: "Política de privacidade da Subrinho",
    updatedAt: "26/12/2026",
    intro:
      "Como a plataforma Subrinho trata os dados pessoais de agências, de quem usa os painéis e das pessoas atendidas pelas agências, de acordo com a Lei Geral de Proteção de Dados (LGPD, Lei 13.709/2018). Cada loja tem a sua própria política, com os dados de quem compra nela.",
    sections: [
      {
        title: "1. Quem somos",
        paragraphs: [
          `A Subrinho${who ? ` (${who})` : ""} é uma plataforma de tecnologia para agências de viagens: lojas on-line, painel da agência e atendimento por WhatsApp.`,
          "Para os dados de clientes e contatos de uma agência, a agência é a controladora e a Subrinho atua como operadora, tratando os dados só para prestar o serviço contratado. Para os dados de cadastro de quem usa os painéis, a Subrinho é a controladora.",
        ],
      },
      {
        title: "2. Quais dados tratamos",
        paragraphs: [],
        list: [
          "cadastro de quem usa os painéis: nome, e-mail, telefone, senha (guardada só como código irreversível) e registros de acesso;",
          "dados da agência: razão social, CNPJ, endereço e dados bancários para os repasses;",
          "contatos e conversas do WhatsApp e do Direct do Instagram da agência: nome, telefone ou nome de usuário, mensagens, etiquetas e histórico de atendimento;",
          "dados que vêm da Meta quando a agência conecta o Facebook e o Instagram (veja o item 3).",
        ],
      },
      {
        title: "3. Login do Facebook, formulários de cadastro e Instagram (Meta)",
        paragraphs: [
          "Quando alguém da agência clica em “Entrar com o Facebook” no painel, a Meta pede autorização e, se a pessoa aceitar, a Subrinho recebe:",
        ],
        list: [
          "a lista das páginas do Facebook que a pessoa administra, com o nome e o identificador de cada uma;",
          "um código de acesso da página escolhida, guardado cifrado no nosso servidor e nunca enviado ao navegador;",
          "os formulários de cadastro (Lead Ads) dessa página e as respostas que as pessoas preenchem neles: nome, e-mail, telefone e as demais perguntas do formulário, com o nome do anúncio e da campanha que trouxe cada cadastro;",
          "a conta profissional do Instagram ligada à página: nome de usuário e identificador;",
          "se a agência ligar o Direct do Instagram: as mensagens que as pessoas mandam para a conta e as respostas da equipe, com o nome de usuário e o nome do perfil de quem escreveu;",
          "se a agência criar uma automação por comentário: os posts e reels da conta (legenda, link e miniatura, para a agência escolher em quais vale) e os comentários feitos neles (texto, nome de usuário e identificador de quem comentou).",
        ],
      },
      {
        title: "4. Para que usamos os dados da Meta",
        paragraphs: [
          "Somente para mostrar as páginas para a agência escolher, ligar a página escolhida, receber as respostas dos formulários, criar o contato no painel da agência e enviar as mensagens de WhatsApp que a própria agência configurou.",
          "No Instagram, para a equipe da agência ler e responder o Direct pelo painel e, quando a agência configurar, mandar uma mensagem no Direct para quem comentou num post (uma por comentário, como a Meta permite) e publicar no comentário a resposta escrita pela agência. A conversa só continua se a pessoa responder.",
          "O acesso do login fica guardado só durante a conexão (no máximo 15 minutos) e depois é descartado. Não vendemos esses dados, não usamos para anúncios e não os compartilhamos com outras agências.",
        ],
      },
      {
        title: "5. Com quem compartilhamos",
        paragraphs: ["Apenas o necessário para o serviço funcionar:"],
        list: [
          "Meta, para enviar e receber mensagens pelas APIs do WhatsApp e do Instagram, ler os formulários e responder os comentários da conta conectada;",
          "provedores de hospedagem, banco de dados e envio de e-mails que operam a plataforma;",
          "meios de pagamento e instituições financeiras, nas compras e nos repasses;",
          "autoridades públicas, quando a lei exigir.",
        ],
      },
      {
        title: "6. Por quanto tempo guardamos",
        paragraphs: [
          "Os dados ficam guardados enquanto a conta da agência existir. Ao desconectar uma página, o código de acesso é apagado na hora. Os contatos ficam no painel da agência até ela excluí-los. Comentários do Instagram que não viraram mensagem são apagados em 30 dias. Dados de pedidos e repasses ficam guardados por pelo menos 5 anos, por obrigação fiscal.",
        ],
      },
      {
        id: "exclusao",
        title: "7. Como pedir a exclusão dos dados",
        paragraphs: [
          "Agências: em WhatsApp > Captação, “Desconectar” desliga a página e apaga o código de acesso, e desligar o Direct do Instagram para de receber mensagens e comentários. Em Contatos, “Excluir contato” apaga o contato, as mensagens, as respostas de formulário e o texto dos comentários dele, sem volta.",
          "No Facebook, você também pode tirar o acesso do app a qualquer momento em Configurações e privacidade > Configurações > Integrações comerciais.",
          `Quem preencheu um formulário, mandou mensagem ou comentou no Instagram de uma agência pode pedir a exclusão para a própria agência${c.privacyEmail ? ` ou escrever para ${c.privacyEmail}` : " ou para o suporte da Subrinho"}. Respondemos em até 15 dias.`,
        ],
      },
      {
        title: "8. Os seus direitos",
        paragraphs: ["Você pode pedir a confirmação e o acesso aos seus dados, a correção, a portabilidade, a exclusão e revogar o consentimento a qualquer momento."],
      },
      {
        title: "9. Segurança",
        paragraphs: [
          "A conexão é cifrada (HTTPS), as senhas são guardadas só como código irreversível, os códigos de acesso da Meta ficam cifrados no banco, cada agência só vê os próprios dados e os avisos que chegam da Meta têm a assinatura conferida.",
        ],
      },
      { title: "10. Contato", paragraphs: [`Dúvidas sobre privacidade: ${contact}.`] },
    ],
  };
}

/**
 * Termos de uso da plataforma (para as agências e quem usa os painéis). É o endereço de termos informado no app
 * da Meta. Ponto de partida em linguagem simples: revisar com o jurídico antes de usar em produção.
 */
export function platformTerms(c: LegalCompany): LegalDoc {
  const who = c.legalName ? `${c.legalName}${c.document ? `, CNPJ ${c.document}` : ""}${c.address ? `, com endereço em ${c.address}` : ""}` : null;
  const contact = c.privacyEmail ? `o e-mail ${c.privacyEmail}` : "o suporte da Subrinho pelo painel";
  return {
    title: "Termos de uso da Subrinho",
    updatedAt: "26/12/2026",
    intro:
      "Regras para usar a plataforma Subrinho: painel da agência, lojas on-line e atendimento por WhatsApp e Instagram. Ao criar a conta ou usar o painel, a agência e cada pessoa da equipe concordam com estes termos e com a Política de privacidade (subrinho.vercel.app/privacidade).",
    sections: [
      {
        title: "1. Quem somos e o que oferecemos",
        paragraphs: [
          `A Subrinho${who ? ` (${who})` : ""} oferece tecnologia para agências de viagens venderem e atenderem: loja on-line com pagamento, painel de pedidos e repasses, caixa de entrada de WhatsApp e Direct do Instagram, captação de cadastros dos formulários da Meta e automações de mensagens.`,
          "A Subrinho é a ferramenta. Quem vende, atende e responde pelos serviços de viagem é a agência.",
        ],
      },
      {
        title: "2. Conta e acesso",
        paragraphs: [
          "A agência informa dados verdadeiros no cadastro e mantém atualizados. Cada pessoa da equipe tem o próprio acesso, com senha pessoal, e a agência responde pelo que é feito com os acessos que ela criou.",
          "Se perceber uso indevido de uma conta, a agência deve avisar o suporte e trocar a senha na hora.",
        ],
      },
      {
        title: "3. Responsabilidades da agência",
        paragraphs: ["Ao usar a plataforma, a agência se compromete a:"],
        list: [
          "tratar os dados dos clientes e contatos de acordo com a LGPD, como controladora desses dados, com base legal para cada uso;",
          "mandar mensagens só para quem pediu ou aceitou ser contatado, respeitar quem pedir para não receber e não enviar spam, golpes ou conteúdo ilegal, enganoso ou ofensivo;",
          "cumprir as regras da Meta para Facebook, Instagram e WhatsApp, incluindo os Termos da Plataforma, as Políticas para Desenvolvedores, a Política Comercial do WhatsApp e as Diretrizes da Comunidade do Instagram;",
          "conectar só páginas, contas do Instagram e números de WhatsApp que ela administra ou tem autorização para usar;",
          "informar corretamente preços, condições, regras de cancelamento e reembolso dos serviços que vende.",
        ],
      },
      {
        title: "4. Conexão com a Meta (Facebook, Instagram e WhatsApp)",
        paragraphs: [
          "Quando a agência entra com o Facebook e escolhe uma página, autoriza a Subrinho a usar, em nome dela, só o que for preciso para cada recurso ligado: ler os cadastros dos formulários, receber e responder mensagens do Direct, mandar a resposta privada e a resposta pública configuradas para quem comentou num post e enviar mensagens de WhatsApp.",
          "As mensagens automáticas seguem exatamente o que a agência configurou. A agência pode desconectar a página, desligar o Direct ou desligar uma automação quando quiser, e também pode tirar o acesso do app nas configurações do Facebook.",
          "A Meta pode mudar, limitar ou suspender os seus recursos sem aviso. Nesses casos a Subrinho não garante o funcionamento do que depende da Meta.",
        ],
      },
      {
        title: "5. Pagamentos e repasses",
        paragraphs: [
          "Nas vendas pelas lojas, o pagamento é processado por um parceiro de pagamentos e os repasses à agência seguem as condições e os prazos mostrados no painel. Taxas e planos são os informados na contratação.",
        ],
      },
      {
        title: "6. Uso proibido",
        paragraphs: [
          "Não é permitido usar a plataforma para fraude, para coletar dados sem autorização, para tentar acessar dados de outra agência, para sobrecarregar ou atacar o sistema ou para revender o acesso sem acordo com a Subrinho.",
        ],
      },
      {
        title: "7. Disponibilidade e limites de responsabilidade",
        paragraphs: [
          "A Subrinho trabalha para manter a plataforma no ar e segura, mas pode haver paradas para manutenção ou falhas de serviços de terceiros (Meta, provedores de pagamento, hospedagem). A Subrinho não responde pelo conteúdo das mensagens que a agência manda, pelos serviços de viagem vendidos nem por decisões da Meta sobre as contas da agência.",
        ],
      },
      {
        title: "8. Suspensão e encerramento",
        paragraphs: [
          "A Subrinho pode suspender o acesso de quem descumprir estes termos ou as regras da Meta, ou quando houver risco para clientes, para outras agências ou para a plataforma. A agência pode encerrar a conta quando quiser.",
          "Ao encerrar, as conexões com a Meta são desligadas e os códigos de acesso apagados. Os demais dados seguem os prazos da Política de privacidade.",
        ],
      },
      {
        title: "9. Mudanças nestes termos",
        paragraphs: ["Quando estes termos mudarem, a data no topo da página muda e as mudanças importantes são avisadas no painel."],
      },
      {
        title: "10. Lei aplicável e contato",
        paragraphs: [`Valem as leis do Brasil. Dúvidas sobre estes termos: ${contact}.`],
      },
    ],
  };
}

export function cancellationPolicy(s: LegalStore): LegalDoc {
  return {
    title: "Cancelamento e reembolso",
    intro: "Cada serviço tem as regras do seu fornecedor. A regra de cada item (cancelamento grátis até uma data, ou não reembolsável) aparece antes do pagamento, no carrinho e no checkout, e vale para aquele item.",
    sections: [
      {
        title: "1. Como pedir",
        paragraphs: [`Fale com a ${s.name} por ${contactLine(s)}, com o número do pedido e o item que quer cancelar ou alterar. O pedido vale a partir do momento em que a agência recebe a sua mensagem.`],
      },
      {
        title: "2. Desistência da compra",
        paragraphs: [
          "Compras feitas pela internet têm direito de desistência em até 7 dias da compra (art. 49 do Código de Defesa do Consumidor). A agência atende esses pedidos conforme a legislação aplicável aos serviços turísticos e às regras informadas na compra.",
        ],
      },
      {
        title: "3. Valores devolvidos",
        paragraphs: ["O reembolso segue a política do item:"],
        list: [
          "dentro do prazo de cancelamento grátis: devolução integral do item;",
          "fora do prazo ou tarifa não reembolsável: pode haver retenção parcial ou total, conforme a regra mostrada na compra;",
          "não comparecimento (no-show): não há reembolso.",
        ],
      },
      {
        title: "4. Prazo e forma do reembolso",
        paragraphs: [
          "O reembolso é feito pelo mesmo meio de pagamento: no Pix, por transferência para a conta de quem pagou; no cartão, por estorno, que aparece em até duas faturas, conforme o banco emissor.",
        ],
      },
      {
        title: "5. Alterações",
        paragraphs: ["Mudança de datas, nomes ou quantidades depende das regras de cada fornecedor e pode gerar diferença de tarifa ou multa. A agência informa os valores antes de confirmar."],
      },
      {
        title: "6. Chip internacional (eSIM)",
        paragraphs: ["Depois de instalado ou ativado no celular, o eSIM não pode ser cancelado. Antes da ativação, o cancelamento pode ser possível: fale com a agência."],
      },
      {
        title: "7. Cancelamento pelo fornecedor",
        paragraphs: ["Se o fornecedor cancelar ou não puder prestar o serviço, a agência oferece uma alternativa equivalente ou devolve integralmente o valor do item."],
      },
      ...(s.policyNotes?.trim() ? [{ title: `8. Observações da ${s.name}`, paragraphs: s.policyNotes.trim().split(/\n{2,}/) }] : []),
    ],
  };
}
