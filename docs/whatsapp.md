# WhatsApp no Subrinho

Cada agência conecta o próprio número do WhatsApp Business pela API oficial da Meta (Cloud API) e atende pelo painel em **Painel da agência → WhatsApp**. A equipe Subrinho vê só a saúde dos números e os volumes em **Painel Subrinho → WhatsApp**, nunca as conversas.

O token da Meta fica cifrado no banco (AES-256-GCM) e nunca vai para o navegador. Todo aviso da Meta é conferido pela assinatura `X-Hub-Signature-256` com o app secret da agência antes de ser lido.

## O que tem

- Caixa de entrada em tempo real: texto, foto, vídeo, áudio (gravar e ouvir), documento, figurinha, localização, contato, reações, resposta citando mensagem, status (enviada, entregue, lida, falhou). Toda mídia é baixada da Meta e guardada no Subrinho (os links da Meta expiram).
- Janela de 24 horas: fora dela só sai modelo aprovado; o compositor avisa e oferece os modelos.
- CRM: contatos, campos personalizados, etiquetas, funil, notas internas com menção, atribuição, equipes, abrir/encerrar/adiar, histórico, exportação CSV.
- Respostas rápidas (digite `/`), atalhos de teclado (aperte `?` na caixa de entrada), busca em tudo (⌘K).
- Automações e sequências (gatilho, esperas, condições, envio de texto/modelo/arquivo, etiqueta, etapa, campo, atribuição, nota, encerrar), com histórico de cada execução.
- Disparos com modelo aprovado, público por etiqueta/etapa, ritmo por minuto, agendamento e acompanhamento ao vivo (enviadas, entregues, lidas, responderam, falhas).
- Horário de atendimento, mensagem de boas-vindas e de ausência, distribuição automática, encerramento automático.
- Descadastro (SAIR / PARAR) e reinscrição (VOLTAR), limite de envios por minuto e respeito ao limite diário da Meta.
- Relatórios: volume por dia, primeira resposta, tempo até resolver, equipe, horários de pico, motivos de encerramento, funil.
- Papéis: gerente (tudo) e atendente (caixa de entrada, contatos e respostas rápidas).
- Agente de IA que responde sozinho com o que a agência escreveu (instruções e base de conhecimento) e passa para a equipe com um resumo quando o cliente quer fechar, reclama, pede uma pessoa ou a IA não sabe. Quem da equipe responde desliga a IA naquela conversa.
- Pesquisa de satisfação (CSAT) ao encerrar: nota de 1 a 5 numa lista, comentário opcional, resultado por atendente e no relatório.
- Ligações de voz pelo WhatsApp (Calling API): atender o cliente no navegador e ligar para quem autorizou.
- Coexistência: o mesmo número no app WhatsApp Business do celular e aqui, com contatos e histórico de 6 meses trazidos do app.
- Importar contatos de planilha CSV (com etiquetas, etapa e campos) e juntar contatos repetidos.
- App instalável (PWA) no celular e no computador, com notificações de mensagem nova, menção e ligação.

## Variáveis de ambiente

| Variável | Para quê |
| --- | --- |
| `CRON_SECRET` | Protege `/api/cron/whatsapp`. Junto com `AUTH_SECRET` (se existir), também gera a chave que cifra os tokens das agências: **não troque depois de conectar números**, senão cada agência precisa colar as credenciais de novo. |
| `APP_URL` | Endereço público do Subrinho. Forma a URL do webhook que cada agência cola na Meta. |
| `WHATSAPP_GRAPH_BASE` | Opcional. Só para testes: aponta para o simulador local (`http://localhost:4545`). Em produção, deixe vazio. |
| `WHATSAPP_MEDIA_MAX_MB` | Opcional. Tamanho máximo de arquivo enviado pela equipe (padrão 100). A Meta tem limites próprios por tipo (foto 5 MB, vídeo e áudio 16 MB, documento 100 MB). |
| `ANTHROPIC_API_KEY` | Liga o agente de IA de verdade (veja abaixo). Sem ela, a aba *Agente de IA* avisa que falta configurar e nada é cobrado. |
| `WHATSAPP_AI_MODEL` | Opcional. Modelo da IA (padrão `claude-opus-5-6`). |
| `WHATSAPP_AI_BASE_URL` | Opcional. Só para testes: `http://localhost:4545` faz o simulador responder no lugar da Anthropic, sem chave e sem custo. |
| `WHATSAPP_AI_DEBOUNCE_MS` | Opcional. Quanto a IA espera o cliente terminar de digitar antes de responder (padrão 2500). |
| `WHATSAPP_VAPID_PUBLIC_KEY`, `WHATSAPP_VAPID_PRIVATE_KEY` | Chaves das notificações do app instalável. Gere uma vez com `npx tsx scripts/vapid-keys.ts`. Sem elas, o app funciona, só não avisa com o painel fechado. Trocar as chaves desliga as notificações de quem já tinha ligado. |
| `WHATSAPP_VAPID_SUBJECT` | Opcional. E-mail de contato para os serviços de notificação (`mailto:...`). |
| `META_LEADS_APP_ID`, `META_LEADS_APP_SECRET` | Opcionais. Ligam o botão **Entrar com o Facebook** nos formulários da Meta (veja abaixo): o id e a chave secreta do app que tem o Login do Facebook para Empresas. A chave fica só no servidor. Sem as duas, a tela continua pedindo o token colado. |
| `META_LEADS_LOGIN_CONFIG_ID` | Opcional. Id da *configuração* do Login do Facebook para Empresas. Com ele, a janela da Meta pede exatamente as permissões da configuração; sem ele, pede as permissões dos leads pela lista padrão. |
| `META_LOGIN_DIALOG_BASE` | Opcional. Só para testes: `http://localhost:4545` troca a janela de login da Meta pela do simulador. Em produção, deixe vazio. |

As credenciais do WhatsApp não vão em variável de ambiente: cada agência cola as suas no painel. A única exceção é o app do botão Entrar com o Facebook, que é da plataforma.

## Agendador (plano Hobby da Vercel)

O plano Hobby não roda cron a cada minuto. As automações com espera, os disparos e os adiamentos andam em três momentos: logo depois de cada aviso da Meta, enquanto alguém está com o painel aberto e por um agendador externo. Configure um agendador gratuito (por exemplo cron-job.org ou um GitHub Action) para chamar a cada minuto:

```
GET https://SEU-DOMINIO/api/cron/whatsapp
Authorization: Bearer <CRON_SECRET>
```

Sem ele, uma sequência com "esperar 1 dia" só continua quando chega mensagem nova ou alguém abre o painel.

## Volume (muitos leads e disparos grandes)

Medido no simulador local com 6.500 contatos novos:

- **Leads chegando juntos:** 1.000 clientes escrevendo ao mesmo tempo entraram todos, e a mensagem de boas-vindas da automação saiu em até 10 s para cada um. Resposta a quem acabou de escrever sai na hora; o ritmo por minuto (Configurações) vale só para modelos, que são o que a agência inicia.
- **Rodízio:** a escolha do atendente é feita uma por vez por agência, então leads simultâneos se dividem por igual entre quem está disponível (200 leads com 2 atendentes: 103 e 97).
- **Ações em massa na caixa:** clique na foto da conversa (ou `X` na conversa aberta, ou Shift para um intervalo) e use a barra: atribuir, etiqueta, etapa, adiar, encerrar, marcar como lida, reabrir. "Marcar todas as N" vale para todas que batem com o filtro, não só as da tela; a tela manda em partes e mostra o andamento.
- **Disparo maior que o limite diário da Meta:** não é recusado. Sai o que cabe hoje e o resto continua sozinho conforme o limite libera; o resumo do disparo mostra em quantos dias vai, e o cartão do disparo mostra quando continua.
- **Planilha:** até 5.000 linhas por vez, gravadas em lotes (5.000 contatos em menos de 2 s no banco local).

## Captação (de onde vem cada lead)

Tela **WhatsApp > Captação** (só gerente):

- **Links e QR codes.** Cada link tem um endereço curto (`APP_URL/w/<código>`) e um QR code em PNG. Ele abre o WhatsApp da agência com uma mensagem pronta que termina em `(cód. XXXXX)`.
- **O que acontece quando o cliente manda.** O contato ganha a origem (o nome do link) e recebe a etiqueta e a etapa escolhidas. A etiqueta dispara as automações de "etiqueta adicionada". Se o cliente apagar o código, a mensagem ainda é reconhecida quando o resto do texto é igual.
- **Cliques.** Cada abertura do endereço curto conta um clique, e o card mostra cliques e leads. Um link pausado ou excluído mostra a página "Este link não está mais ativo".
- **Anúncios de clique para WhatsApp.** A Meta manda o `referral` junto com a mensagem, e o contato fica marcado com o título do anúncio, sem configurar nada.
- **Primeira origem vale.** Quem já tem origem não troca, mas a etiqueta do link é aplicada de novo quando ele volta por outro link.
- **Na conversa e no contato.** Aparece "Chegou pelo link X" ou "Chegou pelo anúncio Y" na conversa, e a origem também aparece no painel do contato.
- **Relatório.** O relatório "De onde vieram os leads" conta os contatos novos no período por link, por anúncio, os que chamaram direto e os cadastrados pela equipe.

## Formulários da Meta (Lead Ads) direto no CRM

Tela **WhatsApp > Captação > Formulários da Meta** (só gerente). Quem preenche o formulário de um anúncio no Instagram ou no Facebook vira contato com todas as respostas, sem Make, Zapier ou planilha.

**Como um lead entra.** Há dois caminhos, e um cobre o outro:

1. *Aviso na hora:* a Meta chama `APP_URL/api/whatsapp/leads/<chave>` a cada lead (assinatura conferida). O id é gravado antes de responder, e as respostas são buscadas em seguida.
2. *Conferência:* a cada 10 minutos o agendador pergunta à Meta se há lead que não chegou. Depois de uma queda ou de um token vencido, recupera o período inteiro (a Meta guarda por 90 dias). Depende do agendador estar ligado (veja acima).

O mesmo lead nunca entra duas vezes. Se a Meta falhar, ele fica na fila e tenta de novo por cerca de 7 dias.

**O que acontece no CRM.**

- Contato novo, ou o que já existe com o mesmo telefone (com ou sem o 9). Nome, e-mail e etapa de quem já está em negociação não são trocados.
- As respostas vão para os campos do contato: destino, viajantes e orçamento usam os campos padrão quando o valor serve; as outras perguntas ganham um campo próprio.
- Origem com o nome do anúncio, então "De onde vieram os leads" compara os criativos. Sem anúncio (ou sem `ads_management` no token), usa o nome do formulário.
- Com um número de WhatsApp conectado, a conversa abre no topo da caixa, como não lida, com as respostas numa nota interna. Sem número, o lead fica em Contatos.
- Dispara o gatilho de automação **Lead de formulário**. A primeira mensagem precisa ser um *modelo aprovado*: o cliente ainda não escreveu, e o WhatsApp não aceita texto livre.
- Lead sem telefone válido não vira contato, mas aparece em "Últimos leads" com o e-mail.

**Conectar com o botão (recomendado).** Com `META_LEADS_APP_ID` e `META_LEADS_APP_SECRET` no servidor, a tela mostra **Entrar com o Facebook**:

1. O gerente clica, entra na conta do Facebook que administra a página e aprova na janela da Meta (marcando a página dos anúncios).
2. Volta para a Captação já com a lista de páginas. Escolhe a página, etiqueta e etapa, e clica em **Conectar**. O resto é igual ao caminho do token: o Subrinho guarda o token da página (que não vence), liga o webhook e inscreve a página.

Por baixo: o botão vai a `/api/afiliado/whatsapp/facebook`, que manda para a janela da Meta com um `state` aleatório guardado num cookie cifrado e preso a quem clicou. A Meta volta em `/api/afiliado/whatsapp/facebook/retorno`, que confere o `state` e troca o código pelo token. Esse token fica cifrado num cookie `httpOnly` por até 15 minutos, só para escolher a página, e é apagado ao conectar. Nunca chega ao navegador em texto.

Para ligar, uma vez, no app da Meta (developers.facebook.com):

1. Em *Login do Facebook para Empresas > Configurações*, adicione `APP_URL/api/afiliado/whatsapp/facebook/retorno` em **URIs de redirecionamento do OAuth válidos** (ex.: `https://subrinho.vercel.app/api/afiliado/whatsapp/facebook/retorno`).
2. Opcional: em *Configurações* do Login para Empresas, crie uma configuração do tipo token de usuário com as permissões dos leads e coloque o id dela em `META_LEADS_LOGIN_CONFIG_ID`.
3. Coloque o id do app e a chave secreta (Configurações do app > Básico) na Vercel e faça uma nova publicação.

Com acesso *Padrão* às permissões, o botão só funciona para quem tem função no app (administrador, desenvolvedor ou testador) e com as páginas dessas pessoas. Para outras agências usarem com as próprias contas, o app precisa de *Acesso Avançado* em `leads_retrieval`, `pages_show_list`, `pages_read_engagement`, `pages_manage_metadata` e `pages_manage_ads` (análise do app e verificação da empresa na Meta).

**Conectar com token colado.** Continua disponível em "Prefiro colar um token", e é o único caminho sem as variáveis acima:

1. Em business.facebook.com, Configurações > Usuários do sistema: atribua a página (acesso total) e o app a um usuário do sistema.
2. Gere um token desse app, com expiração *Nunca* e as permissões `leads_retrieval`, `pages_show_list`, `pages_read_engagement`, `pages_manage_metadata`, `pages_manage_ads` e, para o nome do anúncio, `ads_management` (com a conta de anúncios atribuída).
3. Na tela, cole o token e a chave secreta do mesmo app e escolha a página. O Subrinho liga o webhook do app e inscreve a página sozinho. Se o app já avisa outro sistema, ele mostra qual e só troca com confirmação.
4. Clique em **Lead de teste**. A Meta cria um lead falso que volta pelo caminho real.

Um app da Meta tem um só endereço de aviso para páginas; duas páginas (ou agências) no mesmo app funcionam, porque o Subrinho separa pelo id da página. O app precisa estar *Publicado* (modo Live) para a Meta avisar leads reais.

## Direct do Instagram na caixa de entrada

Na mesma tela de Captação, cada página conectada mostra o Instagram profissional ligado a ela e a chave **Direct do Instagram**. Ligada, o Instagram vira mais uma conta na caixa de entrada (aparece como "Instagram @conta"): a equipe recebe e responde o Direct por aqui, com IA, horário, boas-vindas, ausência e distribuição como num número.

**Como funciona.** A mensagem chega pelo mesmo endereço de aviso da página (`/api/whatsapp/leads/<chave>`, objeto `instagram` do app, assinatura conferida) e entra como conversa do contato `ig:<id>`, com nome e @ do perfil. A resposta sai pela página (`/{id da página}/messages`, com o token da página). Ao ligar, o Subrinho inscreve a página em `messages` e o app no objeto `instagram` (campos `messages`, `messaging_seen` e `message_reactions`); ao desligar ou desconectar a página, tira a inscrição de mensagens e mantém a de leads.

**Regras do Instagram.**

- Só dá para responder até 24 h depois da última mensagem do cliente. Não existe modelo aprovado para retomar: depois disso, só quando o cliente escrever de novo.
- Texto até 1.000 caracteres. Anexos: foto (PNG, JPG ou GIF, até 8 MB), vídeo e áudio (até 25 MB) e PDF. Legenda vai como texto logo depois do anexo. Localização, cartão de contato, figurinha e áudio gravado no navegador ficam só no WhatsApp.
- Reação da equipe é sempre o coração. Leitura do cliente marca as mensagens como lidas.
- Instagram não entra em disparos, modelos, links de captação, ligações nem coexistência, e lead de formulário sempre abre conversa pelo WhatsApp.
- O que a conta manda pelo app do Instagram não aparece aqui (o eco é ignorado).

**Permissões.** O botão **Entrar com o Facebook** já pede `instagram_basic`, `instagram_manage_messages` e `pages_messaging`. Página conectada antes disso precisa entrar com o Facebook de novo. Com acesso *Padrão*, o Direct só funciona com contas de quem tem função no app; para as outras agências, essas três permissões entram na mesma análise do app dos leads.

## Comentou no post, recebeu no Direct

Automações → *Nova automação* → gatilho **Comentou no Instagram** (ou a receita pronta *Comentou EU QUERO, recebeu no Direct*). Quem comenta num post ou reel da conta recebe na hora uma mensagem no Direct, o comentário pode ganhar uma resposta pública e o contato entra no CRM com a origem "Comentário" (o post aparece em *De onde vieram os leads*, em Captação).

**O que se escolhe.** A conta do Instagram; em qual post vale (qualquer post ou os escolhidos na grade dos últimos 30); qual comentário (tem a palavra, é exatamente, ou qualquer um; maiúsculas e acentos não importam); a mensagem do Direct (até 1.000 caracteres, com `{{primeiro_nome}}` e `{{agencia}}`); e até 5 respostas públicas, sorteadas para não parecer robô. Depois do Direct dá para pôr etapas de CRM (etiqueta, etapa do funil, campo, atendente, nota). Post escolhido vence "qualquer post", e palavra vence "qualquer comentário", quando mais de uma automação servir.

**Como funciona.** O aviso de comentário chega pelo mesmo endereço do Direct (objeto `instagram`, campo `comments`, assinatura conferida) e fica guardado em `wa_ig_comments` antes da resposta 200. Logo depois, o Subrinho manda a resposta privada (`POST /{id da página}/messages` com `recipient.comment_id`), cria ou acha o contato `ig:<id>`, registra na conversa a nota com o comentário e a mensagem enviada (a conversa fica fechada até a pessoa responder), deixa a resposta pública (`POST /{id do comentário}/replies`) e roda as etapas. Quando a pessoa responde no Direct, a conversa abre como qualquer outra. Se a Meta estiver fora do ar, o comentário fica na fila e o agendador tenta de novo (até 6 vezes). Se o servidor cair depois de mandar, a retomada só registra o que já saiu, sem mandar de novo nem repetir a resposta pública ou as etapas. Quem já conversava pelo Direct mantém o nome e a origem de quando chegou.

**Regras do Instagram.**

- Uma resposta privada por comentário, até 7 dias depois dele. Depois dela, só dá para mandar outra mensagem quando a pessoa responder: por isso a automação não aceita etapas de envio. Para continuar a conversa, use a IA ou uma automação de palavra-chave.
- A mesma pessoa comentando de novo no mesmo post não recebe outra mensagem, mesmo comentando duas vezes seguidas. Com *Uma mensagem por pessoa*, ela também não recebe em outros posts. Se o primeiro comentário não conseguir mandar, o seguinte da mesma pessoa volta para a fila.
- Comentários da própria conta (inclusive a resposta pública) são ignorados.

**Permissões.** Além das do Direct, o botão **Entrar com o Facebook** pede `instagram_manage_comments`. Página conectada antes disso precisa entrar com o Facebook de novo; o card do Instagram em Captação e o editor da automação avisam quando falta. Sem a permissão, o Direct continua funcionando e só os comentários ficam de fora. Com acesso *Padrão*, vale o mesmo do Direct: só contas de quem tem função no app até a análise da Meta.

## Ligando o número real de uma agência

Quem faz é a agência (ou alguém por ela), com acesso ao Gerenciador de Negócios da Meta.

1. **App na Meta.** Em developers.facebook.com, crie um app do tipo *Empresa* e adicione o produto **WhatsApp**. Ligue o app ao portfólio empresarial da agência.
2. **Número.** Em WhatsApp → Configuração da API, adicione e verifique o número da agência (ele não pode estar ativo no aplicativo WhatsApp comum ao mesmo tempo). Anote:
   - **ID do número de telefone** (phone_number_id)
   - **ID da conta do WhatsApp Business** (WABA ID)
3. **Token permanente.** Em Configurações do negócio → Usuários do sistema, crie um usuário do sistema *Administrador*, dê a ele acesso ao app e à conta do WhatsApp e gere um token com as permissões `whatsapp_business_messaging`, `whatsapp_business_management` e `business_management`, com expiração *Nunca*. A tela Conectar número tem o botão *Onde encontro?* em cada campo, com esse caminho e os links da Meta. (O token temporário da tela de teste vence em 24 horas.)
4. **App secret.** No app, Configurações do app → Básico → Chave secreta do app.
5. **No Subrinho.** Painel da agência → WhatsApp → Configurações → Números → *Conectar número*. Cole token, ID do número, WABA ID e app secret. O Subrinho testa na hora, traz os modelos aprovados e mostra:
   - a **URL do webhook** (`https://SEU-DOMINIO/api/whatsapp/webhook/<chave da agência>`)
   - o **token de verificação**
6. **Webhook na Meta.** No app, WhatsApp → Configuração → Webhook → Editar: cole a URL e o token de verificação e confirme. Depois, em *Campos do webhook*, assine pelo menos `messages` e `message_template_status_update` (opcional: `phone_number_quality_update`, `account_update`).
7. **Teste.** Mande uma mensagem do seu celular para o número. Ela aparece na caixa de entrada em segundos. Responda pelo painel e confira no celular.
8. **Pagamento.** Para conversar com clientes fora do número de teste, a conta do WhatsApp precisa de forma de pagamento cadastrada na Meta. Modelos de marketing e utilidade são cobrados pela Meta por mensagem entregue.

Se algo falhar, o card do número em Configurações mostra o erro da Meta em português, e o botão *Testar* refaz a conferência.

## Agente de IA

Gerente → Configurações → *Agente de IA*: nome que aparece para o cliente, quando a IA atende (sempre, fora do horário ou só conversas sem atendente), instruções, base de conhecimento (preços, roteiros, regras), limite de respostas por conversa e palavras que chamam a equipe na hora (padrão: atendente, humano, falar com alguém, falar com uma pessoa, consultor). O *Testar* da mesma aba conversa com a IA sem mandar nada para ninguém.

- Usa a API da Anthropic com o SDK oficial, modelo `claude-opus-5-6`, pensamento adaptativo e saída estruturada (responder ou passar para a equipe). O Claude Opus 5.6 exige a retenção de dados de 30 dias da Anthropic; se a conta da Anthropic estiver em retenção zero, use `WHATSAPP_AI_MODEL=claude-opus-5-5`.
- Está ligado o *fallback* do lado da Anthropic (`fallbacks: "default"`): se o modelo recusar um pedido por segurança, a própria Anthropic tenta outro modelo, sem código extra aqui.
- A chave fica só no servidor. Cada resposta da IA aparece na conversa com o nome escolhido e a etiqueta IA. Se a API falhar, a conversa vai para a equipe com um aviso, nunca fica sem resposta.

## Pesquisa de satisfação

Configurações → *Atendimento* → *Pesquisa de satisfação*. Ao encerrar uma conversa (pela equipe ou sozinha), o cliente recebe a pergunta com as notas de 5 a 1. Se a agência quiser, pede um comentário depois da nota. A resposta não reabre a conversa. Notas e comentários aparecem em Relatórios (média, % de satisfeitos, distribuição, por atendente). Só é enviada dentro da janela de 24 horas.

## Ligações de voz (Calling API)

Configurações → Números → *Ligações de voz pelo WhatsApp*. O Subrinho liga as chamadas na Meta (`POST /{phone_number_id}/settings`) e mostra, se quiser, o botão de ligar no WhatsApp do cliente.

- **Cliente liga:** toca para toda a equipe com o painel aberto (e no celular, com o app instalado e notificações ligadas). Quem atende primeiro fica com a ligação. O áudio vai direto do navegador ao WhatsApp (WebRTC); dá para silenciar e desligar. Ligação perdida deixa a conversa como "esperando resposta".
- **Agência liga:** só para quem autorizou. No chat, *Pedir permissão para ligar* manda o pedido oficial da Meta; a autorização vale 7 dias (ou para sempre, se o cliente escolher). A Meta permite 1 pedido por dia e 2 por semana por cliente.
- **Requisitos da Meta:** número com limite de pelo menos 2.000 conversas por dia (números de teste estão liberados), fora da coexistência, e assinar o campo `calls` no webhook do app. Ligações para o cliente são cobradas pela Meta por minuto.
- O navegador pede o microfone na primeira ligação. Sem microfone, o painel avisa e manda um tom de teste.

## Coexistência (app do celular e Subrinho no mesmo número)

Precisa que o número tenha entrado pelo **Cadastro Incorporado da Meta (Embedded Signup)** feito por um *provedor de tecnologia* (Tech Provider), escolhendo "conectar o app WhatsApp Business existente". O caminho manual deste guia não serve para isso.

1. Em Configurações → Números, marque *Também uso este número no app WhatsApp Business*. As ligações de voz são desligadas (a Meta não permite as duas coisas).
2. Assine no webhook os campos `smb_message_echoes`, `smb_app_state_sync` e `history`.
3. Em até **24 horas** depois do cadastro, clique *Trazer contatos e histórico do app*. A Meta manda os contatos e até 6 meses de conversas em lotes; o progresso aparece no cartão. As conversas antigas entram encerradas, sem disparar automações.
4. Daí em diante, o que for mandado pelo celular aparece aqui como "App do WhatsApp".

## App instalável e notificações

O painel do WhatsApp é um PWA: no Chrome e no Edge do computador ou do Android, *Instalar o app* aparece no menu da conta (canto de baixo da barra lateral); no iPhone, Compartilhar → Adicionar à Tela de Início (iOS 16.4 ou mais novo para notificações). Com o app instalado e *Notificações* ligado, chegam avisos de mensagem nova (para o atendente da conversa ou, se não houver, para a equipe disponível), menção em nota e ligação, com o número de não lidas no ícone. Gere as chaves VAPID antes (tabela acima).

## Testando sem a Meta (simulador local)

O repositório traz um simulador da Graph API e um "celular" de clientes falsos para testar tudo sem mandar mensagem de verdade.

```bash
# 1. Simulador (porta 4545): API falsa + celular em http://localhost:4545
npx tsx scripts/meta-sim/server.ts

# 2. App apontando para o simulador (o mesmo CRON_SECRET nos dois passos seguintes)
WHATSAPP_GRAPH_BASE=http://localhost:4545 CRON_SECRET=dev-cron-secret APP_URL=http://localhost:3100 npx next dev -p 3100

# 3. Conecta o número simulado na agência de exemplo do seed
WHATSAPP_GRAPH_BASE=http://localhost:4545 CRON_SECRET=dev-cron-secret npx tsx scripts/meta-sim/setup.ts
```

Entre como `ana@viagensdaana.com.br` no painel da agência e abra WhatsApp. No celular simulado, escolha Maria, João ou Carla e mande texto, foto, áudio, PDF, localização, contato, resposta citando ou reação. Os modelos criados no painel são aprovados pelo simulador em alguns segundos.

Com `WHATSAPP_AI_BASE_URL=http://localhost:4545` no passo 2, o simulador também responde como a IA (sem chave). O celular simulado tem o botão 📞 para ligar para a agência e atende as ligações dela com áudio de verdade entre as duas abas; *Trazer contatos e histórico do app* traz dois contatos e conversas de exemplo.

Para os formulários, conecte em Captação com o token e a chave que o simulador mostra ao iniciar, e simule um preenchimento com `curl -X POST localhost:4545/sim/lead -d '{"name":"Bia","phone":"+5511955554444"}'` (`"notify":false` simula um aviso perdido). Para testar o botão **Entrar com o Facebook**, acrescente no passo 2 `META_LEADS_APP_ID=700000000000001 META_LEADS_APP_SECRET=abcdef0123456789abcdef0123456789 META_LOGIN_DIALOG_BASE=http://localhost:4545` (valores falsos do simulador): o botão abre uma janela de login simulada, com Continuar e Cancelar.

Para o Direct do Instagram, ligue a chave **Direct do Instagram** na página simulada e mande uma mensagem do "cliente" com `curl -X POST localhost:4545/sim/ig -d '{"text":"Oi, quero ir pra Orlando"}'` (também `"attachment":{"type":"image","url":"..."}`, `"reactTo":"<mid>"` ou `"readUpTo":"<mid>"`). O que a agência respondeu aparece em `localhost:4545/sim/ig/sent`.

Testes automáticos: `npx vitest run tests/whatsapp-leads.test.ts tests/whatsapp-instagram.test.ts tests/whatsapp-rules.test.ts tests/whatsapp-extras.test.ts tests/whatsapp-flow.test.ts tests/whatsapp-facebook-login.test.ts` (leads, instagram e flow precisam de `TEST_DATABASE_URL`).
