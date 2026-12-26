# Análise do app da Meta (arcanu_airland)

Para que outras agências consigam conectar página, formulários, Direct e comentários do Instagram, cada permissão
precisa de **acesso avançado**, que só sai depois da análise da Meta (App Review). Hoje todas estão no acesso
básico: funcionam só para quem tem função no app ou faz parte da empresa Airland.

App: arcanu_airland, ID 1623434192415285, empresa Airland (verificada). Modo: Live.

## 1. Antes de enviar

| Item | Situação |
| --- | --- |
| Ícone 1024×1024 | Feito (26/12/2026), a partir de `public/brand/subrinho-app-icon.svg` |
| Categoria | Feito: Business and pages |
| Política de privacidade | https://subrinho.vercel.app/privacidade |
| Instruções de exclusão | https://subrinho.vercel.app/privacidade#exclusao |
| Termos de uso | Trocar para https://subrinho.vercel.app/termos depois que o PR 23 entrar no ar (hoje aponta para o site da Airland) |
| Dados da empresa | Preencher razão social, CNPJ, endereço e e-mail de privacidade em Subrinho > Configurações (aparecem em /privacidade e /termos) |
| Plataforma | Em Configurações básicas > Add platform > Website, com Site URL https://subrinho.vercel.app |
| Domínios do app | Colocar `subrinho.vercel.app` em App domains |
| Sobras de outro projeto | Tirar `https://crm.poolvo.com/` de Valid OAuth Redirect URIs e de Allowed Domains for the JavaScript SDK (Facebook Login for Business > Settings) |
| Chamadas de API | `instagram_manage_messages` e `instagram_manage_comments` mostravam 0 chamadas em 26/12. O contador leva até 24 h; a Meta só deixa pedir depois que aparece |
| Data Use Checkup | Até 23/02/2027, senão a Meta desativa o app |
| Acesso para o revisor | Uma conta de teste no painel da agência (e-mail e senha) e instruções em inglês (seção 4) |

## 2. Quais permissões pedir

Pedir só o que o código usa. Permissão pedida sem uso é motivo comum de recusa.

| Permissão | Para quê no Subrinho |
| --- | --- |
| `pages_show_list` | Mostrar as páginas da pessoa depois de "Entrar com o Facebook" |
| `pages_manage_metadata` | Inscrever a página nos avisos (formulários e Direct) |
| `pages_read_engagement` | Ler nome e dados da página e os formulários dela |
| `leads_retrieval` | Ler as respostas dos formulários de cadastro (Lead Ads) |
| `pages_manage_ads` | Exigida pela Meta junto com `leads_retrieval` para ler os formulários dos anúncios da página |
| `instagram_basic` | Achar a conta do Instagram ligada à página, o @ e os posts e reels (para escolher em qual post vale a automação) |
| `instagram_manage_messages` | Receber e responder o Direct na caixa de entrada |
| `pages_messaging` | Exigida pela Meta para mandar mensagens do Instagram pela página |
| `instagram_manage_comments` | Receber o aviso de comentário, mandar a resposta privada no Direct e publicar a resposta pública |
| `business_management` | Listar em `me/accounts` as páginas que pertencem a um portfólio de empresa (sem ela, a lista pode vir vazia para essas páginas) |

**Fora do login:** `ads_management`. Só servia para mostrar o nome do anúncio e da campanha no lead; sem ela, a
origem usa o nome do formulário. Saiu de `FB_SCOPES` em `src/server/whatsapp/facebook-login.ts`.

WhatsApp: cada agência conecta o próprio número com o token do app dela. Se um dia as agências passarem a
conectar pelo app da Subrinho, `whatsapp_business_management` e `whatsapp_business_messaging` também vão
precisar de acesso avançado.

## 3. Justificativa e vídeo de cada permissão

A Meta pede, para cada permissão, um texto de como o app usa e um vídeo (screencast) mostrando o uso de ponta a
ponta. Os textos vão em inglês. Os vídeos podem ser um só, mostrando tudo em sequência, enviado em cada
permissão; o importante é que cada permissão apareça sendo usada de verdade.

Dicas para os vídeos:
- Gravar a tela inteira, em boa resolução, sem cortes no meio de cada fluxo.
- Mostrar a janela da Meta pedindo autorização, com as permissões aparecendo.
- O painel está em português: colocar legendas ou narrar em inglês o que está acontecendo.
- Usar dados de teste (uma página e um Instagram da própria Arcanu, e um segundo perfil para comentar e mandar
  mensagem).

### Vídeo A: conectar a página e receber um lead

Cobre `pages_show_list`, `pages_manage_metadata`, `pages_read_engagement`, `leads_retrieval`, `pages_manage_ads`,
`business_management`.

1. Entrar no painel da agência e abrir WhatsApp > Captação.
2. Clicar em "Entrar com o Facebook". Mostrar a janela da Meta, escolher a página e aceitar as permissões.
3. De volta ao painel, mostrar a lista de páginas e escolher a página. Clicar em "Conectar".
4. Mostrar a página conectada com o aviso de formulários ligado ("Testar conexão" com tudo certo).
5. Abrir a Ferramenta de teste de anúncios de cadastro da Meta
   (https://developers.facebook.com/tools/lead-ads-testing), escolher a página e o formulário e enviar um lead de
   teste.
6. Voltar ao Subrinho, abrir Contatos e mostrar o contato novo com as respostas do formulário e a origem.

Texto (EN), adaptar por permissão:

> Subrinho is a CRM for travel agencies. An agency user clicks "Continue with Facebook" in the Subrinho panel
> (WhatsApp > Captação) and picks one of the Pages they manage. We use **pages_show_list** to list the Pages the
> user manages so they can choose which one to connect (with **business_management**, so that Pages owned by the
> agency's business portfolio are also listed), **pages_read_engagement** to read the Page name and its
> lead forms, and **pages_manage_metadata** to subscribe the Page to the leadgen webhook. When someone submits one
> of the Page's lead ad forms, we use **leads_retrieval** (together with **pages_manage_ads**, which Meta requires
> to read lead ads forms) to read the answers and create the contact in the agency's CRM, so the agency can reply
> quickly. Page access tokens are stored encrypted on our server and never sent to the browser. The agency can
> disconnect the Page at any time, which deletes the token.

### Vídeo B: Direct do Instagram na caixa de entrada

Cobre `instagram_basic`, `instagram_manage_messages`, `pages_messaging`.

1. Em Captação, na página conectada, mostrar o Instagram ligado (o @ aparece) e ligar o Direct do Instagram.
2. Com outro perfil do Instagram, no celular, mandar uma mensagem para a conta da agência.
3. No Subrinho, abrir a Caixa de entrada e mostrar a conversa nova, com o @ e o nome do perfil.
4. Responder pelo painel e mostrar a resposta chegando no celular.
5. Mandar uma foto pelo celular e mostrar que ela aparece no painel.

Texto (EN):

> Agencies receive and answer their Instagram Direct messages in Subrinho's shared inbox. We use
> **instagram_basic** to find the Instagram professional account linked to the connected Page and show its
> username, **instagram_manage_messages** to receive incoming Direct messages through webhooks and to send the
> replies the agency's team writes, and **pages_messaging**, which Meta requires to send Instagram messages through
> the linked Page. Replies are only sent by a human agent, or by an automation the agency configured, within the
> 24-hour messaging window. The agency can turn the Instagram inbox off at any time.

### Vídeo C: comentou no post, recebeu no Direct

Cobre `instagram_manage_comments` (e `instagram_basic`, para os posts).

1. Abrir WhatsApp > Automações e criar pela receita "Comentou EU QUERO, recebeu no Direct".
2. Mostrar a escolha do post (a lista de posts e reels vem do Instagram), a palavra-chave, a mensagem do Direct e
   as respostas públicas. Clicar em "Salvar e ligar".
3. Com outro perfil, no celular, comentar "EU QUERO" no post.
4. Mostrar no celular a mensagem privada chegando no Direct e a resposta pública no comentário.
5. No Subrinho, mostrar na automação o comentário com "Recebeu no Direct" e o contato criado com a origem (o post).

Texto (EN):

> Agencies can create an automation: when someone comments a keyword (for example "I WANT") on one of their
> Instagram posts or reels, the person receives one private reply in Direct with the details they asked for, and
> the comment gets a short public reply written by the agency. We use **instagram_manage_comments** to receive the
> comments webhook, to send exactly one private reply per comment (as Meta allows, within 7 days) and to publish the
> agency's public reply. We use **instagram_basic** to list the account's posts and reels so the agency can choose
> which ones the automation applies to. Comments are only stored while a comment automation is active, comments that
> did not trigger a message are deleted after 30 days, and the conversation only continues if the person replies.

## 4. Instruções para o revisor (EN)

Preencher com a conta de teste antes de enviar (não colocar senha neste arquivo):

> 1. Go to https://subrinho.vercel.app/afiliado/login and log in with the test account provided in the submission.
> 2. Open WhatsApp > Captação and click "Entrar com o Facebook" (Continue with Facebook). Choose a Page and accept
>    the permissions.
> 3. Pick the Page in the list and click "Conectar". The Page shows as connected.
> 4. Leads: send a test lead with https://developers.facebook.com/tools/lead-ads-testing. It appears in Contatos.
> 5. Instagram Direct: in Captação, turn on "Direct do Instagram" for the Page. Send a Direct message to the linked
>    Instagram account; it appears in "Caixa de entrada" (Inbox), where you can reply.
> 6. Comments: open Automações, create "Comentou EU QUERO, recebeu no Direct", choose a post and click
>    "Salvar e ligar". Comment "EU QUERO" on that post from another account: you receive a private reply in Direct
>    and a public reply on the comment.
> The panel is in Portuguese; the screencasts have English captions.

## 5. Depois da aprovação

- Conferir em App Review > Permissions and Features que cada permissão ficou em Advanced access.
- Pedir para uma agência de fora conectar e testar.
- Revalidar os textos se o uso mudar: a Meta revisa de novo no Data Use Checkup anual.

Fontes:
- https://developers.facebook.com/documentation/instagram-platform/app-review
- https://developers.facebook.com/docs/graph-api/overview/access-levels
- https://developers.facebook.com/docs/permissions
- https://developers.facebook.com/documentation/instagram-platform/private-replies
