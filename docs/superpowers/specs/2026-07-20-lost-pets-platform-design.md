# Lost Pets Platform — Design

## Visão geral

Plataforma para pessoas postarem e buscarem anúncios de pets perdidos, encontrados e para doação. Acesso restrito a usuários autenticados. Suporta cães, gatos e aves. Posts carregam localização aproximada (estado/cidade/bairro, nunca endereço exato), permitem busca por raio de distância, e viabilizam contato entre solicitante e dono do post via chat dentro do próprio app. O sistema mantém histórico de auditoria e um fluxo de moderação (denúncias, remoção reversível, gestão de contas).

Construído sobre a base já existente no repositório: aplicação web, servidor de API, banco relacional (Postgres) e um provedor de identidade externo já integrado para autenticação de sessão (login, senha, tokens). Este documento não prescreve bibliotecas ou serviços de terceiros específicos além dos já presentes no projeto — apenas capacidades necessárias (ex: "serviço de geocoding reverso", "armazenamento de objetos compatível com S3"), deixando a escolha concreta de provedor para o plano de implementação.

## Arquitetura

**Monólito modular** no servidor de API: cada domínio de negócio é um módulo isolado (rotas + regras de negócio + acesso a dados próprios), com fronteiras claras entre módulos, todos rodando no mesmo processo/deploy. Módulos previstos:

- `users` — cadastro, perfil, contatos, papéis/status de conta
- `posts` — CRUD de posts, geolocalização, busca/filtro, ciclo de vida (status)
- `messaging` — conversas e mensagens por post, canal de tempo real
- `moderation` — denúncias, ações de moderador/admin sobre posts e contas
- `audit` — registro append-only de ações sensíveis, consulta interna

Componentes de infraestrutura adicionais em relação ao que já existe no repo:
- Armazenamento de objetos compatível com S3, para as fotos dos posts.
- Um canal de comunicação em tempo real (WebSocket) para o chat.
- Um serviço de geocoding reverso (converte coordenadas em estado/cidade/bairro).

## Papéis e permissões

| Papel | Permissões |
|---|---|
| Usuário comum | Criar/editar/marcar-resolvido os próprios posts; buscar e filtrar; solicitar contato e conversar; denunciar posts de terceiros; editar o próprio perfil e contatos |
| Moderador | Tudo do usuário comum + ocultar/remover posts de terceiros (soft); ver e resolver a fila de denúncias; suspender/banir contas de usuário |
| Admin | Tudo do moderador + promover/rebaixar moderadores; acesso à trilha de auditoria completa; configurações do sistema |

Todo novo cadastro nasce com papel `user`. Apenas admins podem alterar o papel de outro usuário (promover a moderador, rebaixar, etc.). O primeiro admin do sistema é provisionado fora do fluxo normal do app (ex.: script/seed de setup inicial), já que não existe um caminho de auto-promoção a admin dentro da aplicação. Toda ação de moderador/admin sobre posts ou contas gera entrada de auditoria.

## Modelo de dados

Entidades principais (nomes de campos são indicativos, não vinculantes a uma tecnologia de ORM específica):

**User**
- `id`, `externalAuthId` (referência à identidade no provedor de autenticação, único)
- `username` (único), `email` (único), `cpfHash` (hash do CPF, único — CPF nunca é armazenado em texto puro)
- `role`: `user` | `moderator` | `admin`
- `status`: `active` | `suspended` | `banned`
- `phone`, `whatsapp` (opcionais, privados por padrão — nunca expostos fora de uma conversa em que o próprio usuário optou por compartilhar)
- timestamps de criação/atualização

**Post**
- `id`, `authorId`
- `type`: `lost` | `found` | `donation`
- `species`: `dog` | `cat` | `bird`
- `title`, `description`, `size`, `color`, `sex`
- `status`: `active` | `resolved` | `expired` | `hidden` | `removed` (nunca deletado fisicamente — soft status apenas)
- `latitude`, `longitude` (coordenadas exatas capturadas automaticamente do dispositivo; uso interno para cálculo de distância, nunca exibidas publicamente)
- `state`, `city`, `neighborhood` (derivados via geocoding reverso a partir das coordenadas; é o que é exibido publicamente)
- `resolvedAt`, `expiresAt` (definido automaticamente na criação para posts `lost`/`found`; posts `donation` não expiram)
- timestamps

**PostPhoto**
- `id`, `postId`, `storageKey`, `order` — pelo menos uma foto é obrigatória por post

**Conversation**
- `id`, `postId`, `requesterId`, `ownerId` — única por combinação (post, solicitante, dono)

**Message**
- `id`, `conversationId`, `senderId`, `body`, `sharedContact` (booleano — indica se essa mensagem compartilhou telefone/whatsapp do remetente), `createdAt`

**Report** (denúncia)
- `id`, `postId`, `reporterId`, `reason`
- `status`: `pending` | `reviewed`
- `moderatorId`, `resolutionNote`

**AuditLog** (append-only, sem edição/remoção pela aplicação)
- `id`, `actorId`, `action` (ex.: `post.create`, `post.update`, `user.update`, `message.send`, `moderation.hide_post`, `moderation.ban_user`)
- `entityType`, `entityId`, `metadata` (dados relevantes da ação), `createdAt`

**Restrições de unicidade** (nível de banco): `email`, `username`, `cpfHash` — previne duplicidade mesmo sob requisições concorrentes.

## Fluxos principais

### Cadastro e onboarding
Formulário único de cadastro coleta: email, senha, username, CPF, nome. O provedor de identidade externo cria a conta e a sessão (email/senha). No mesmo submit, o backend:
1. Valida unicidade de username, email e CPF (hash).
2. Hasheia o CPF.
3. Cria o registro `User` vinculado ao ID externo da sessão.

Sem esse cadastro completo no backend, o usuário não acessa nenhuma outra funcionalidade do app — toda rota exige sessão válida e `User` totalmente cadastrado.

### Criação de post
1. Usuário escolhe tipo (`lost`/`found`/`donation`) e espécie (`dog`/`cat`/`bird`).
2. Preenche campos estruturados: porte, cor, sexo, título, descrição.
3. Envia ao menos 1 foto (upload para armazenamento de objetos).
4. Localização é capturada automaticamente pelo navegador (API de geolocalização do dispositivo, mediante permissão do usuário) — não há campo para digitar coordenadas manualmente. Se a permissão for negada, a criação do post é bloqueada com mensagem explicativa (não há fallback manual).
5. Backend faz geocoding reverso das coordenadas para obter estado/cidade/bairro (o que fica público); coordenadas exatas ficam guardadas apenas para cálculo de distância.
6. `expiresAt` é definido automaticamente (período padrão configurável, ex.: 60 dias) para posts `lost`/`found`.

### Busca e filtro
Lista de posts com `status: active`, filtrável por tipo, espécie e raio de distância a partir da localização atual do usuário buscando. Cálculo de raio: filtro por bounding box (retângulo de lat/lng, aproveitando índice em banco) seguido de cálculo exato de distância via fórmula de Haversine, para evitar a complexidade operacional de uma extensão espacial dedicada nesta fase — migração para uma solução espacial mais robusta fica documentada como possível evolução futura caso o volume de dados exija. Posts `resolved`/`expired`/`hidden`/`removed` não aparecem na busca, mas permanecem no banco.

### Contato e chat
Ação "solicitar contato" em um post cria (ou reabre, se já existir) uma `Conversation` única para aquele par (solicitante, dono) vinculada àquele post especificamente, e abre o chat em tempo real. Dentro da conversa, qualquer uma das partes pode opcionalmente enviar uma mensagem que compartilha seu telefone/whatsapp cadastrado — nunca exposto fora daquela conversa ou sem ação explícita do dono do dado.

### Resolução de posts
O autor pode marcar seu post como `resolved` a qualquer momento (pet reencontrado/adotado). Post resolvido some da busca ativa mas permanece no histórico.

### Denúncias e moderação
1. Qualquer usuário pode denunciar um post ativo, informando um motivo — cria um `Report` com `status: pending`.
2. Se um post acumular denúncias de 3 ou mais usuários distintos, é automaticamente movido para `status: hidden`, saindo da busca até revisão.
3. Um moderador revisa a fila de denúncias e decide: reativar o post, removê-lo definitivamente (`status: removed`, soft) ou marcar a denúncia como infundada (`status: reviewed`).
4. Moderadores e admins podem suspender/banir contas (`status: suspended`/`banned`). Conta banida perde acesso ao app, mas seus posts e histórico permanecem intactos para auditoria. Apenas admins promovem/rebaixam moderadores.

### Auditoria
Toda criação/alteração de post, alteração de dados de usuário (perfil, contatos, papel, status de conta) e envio de mensagem gera uma entrada em `AuditLog`, incluindo ator, ação, entidade afetada e metadata relevante. É uma tabela append-only, sem exclusão nem edição pela aplicação — consultável internamente (query direta/painel administrativo simples) para investigar comportamento suspeito (ex.: criação anormal de posts em sequência, denúncias recorrentes contra a mesma conta, edições em massa). Não há sistema de alertas automático nesta fase — é um histórico para investigação manual sob demanda.

## Tratamento de erros e validação

- Cadastro com email/username/CPF já existentes retorna erro claro identificando o campo duplicado.
- Upload de foto valida tipo de arquivo e tamanho máximo antes de aceitar.
- Permissão de geolocalização negada bloqueia a criação do post (campo obrigatório, sem entrada manual).
- Ações de moderação/administração exigem o papel adequado; tentativa sem permissão retorna erro de acesso negado e não é executada.
- Toda ação de moderador/admin sobre post ou conta gera entrada de auditoria, mesmo em caso de erro de negócio subsequente (a tentativa em si já fica registrada quando bem-sucedida).

## Estratégia de testes

- **Unidade**: regras de negócio críticas — validação de unicidade (email/username/CPF), cálculo de distância/raio, transições válidas de status de post, permissões por papel.
- **Integração**: fluxos ponta-a-ponta principais — cadastro completo (identidade externa + dados locais); criar post → buscar por raio → solicitar contato → trocar mensagens; denúncia → auto-ocultação por volume → ação do moderador → auditoria correspondente.

## Fora de escopo (nesta fase)

- Sistema de alertas automáticos sobre a auditoria (é histórico consultável manualmente).
- Extensão espacial dedicada para busca geográfica (Haversine + bounding box é suficiente para o volume esperado inicialmente).
- Notificações push/email para novas mensagens ou atualizações de posts.
- Suporte a outras espécies além de cães, gatos e aves.
