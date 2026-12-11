# Spec — Conectar uma IA (MCP)

Atualizado: 2026-12-10 · status: **em construção** · roadmap: novo item, antes da Fase 6

## Por quê
A pessoa quer conversar com uma IA (Claude, ChatGPT, Cursor…) sobre as próprias trilhas: criar uma trilha nova, editar, marcar progresso e pedir opinião sobre o plano. O app expõe um servidor MCP remoto que a IA usa em nome da pessoa.

Inspirado na integração do Life Shifter (Laravel, chave pessoal). Aqui a autenticação é OAuth pelo próprio Supabase, para funcionar no claude.ai, no Claude Desktop/mobile e no Claude Code, e para a RLS continuar decidindo tudo.

## Decisões (dono, 2026-12-10)
| | Decisão |
| --- | --- |
| M1 | Autenticação por **OAuth 2.1 do Supabase Auth** (servidor OAuth do projeto, registro dinâmico de cliente ligado). A pessoa aprova numa tela de consentimento do app. |
| M2 | O endpoint MCP chama o Supabase **com o token da pessoa**: a RLS e as RPCs existentes valem como no app. A secret key **não** é usada no MCP. |
| M3 | Ler e escrever; **nunca apagar**. A lista de ferramentas é fechada e um teste falha se aparecer ferramenta cujo nome apaga, remove ou arquiva. **Garantido no banco** (migration `20261210000400_ai_token_guard.sql`), não só no Node: ver "Token de IA no banco" abaixo. |
| M4 | Toda escrita fica num histórico que a pessoa vê em Configurações. |
| M5 | A pessoa vê e revoga os apps conectados em Configurações. |

## Pré-requisito no Supabase (dono, painel)
Authentication › OAuth Server: ligar; **Authorization path** `/oauth/consent`; **Dynamic client registration** ligado. O projeto já assina com ES256 (exigência do servidor OAuth). Conferir: `GET https://<ref>.supabase.co/.well-known/oauth-authorization-server/auth/v1` responde 200.

## Tela de consentimento `/oauth/consent` (e `/pt-BR/oauth/consent`)
- Lê `authorization_id` da query. Sem sessão → `/login` e volta para a mesma URL (com a query) depois do login e do onboarding.
- Mostra o nome do cliente (e o ícone/URL, se vier), o **host do `redirect_uri`** registrado (destacado como "o acesso vai para"), os escopos pedidos em linguagem simples, e o que a IA pode e não pode fazer, em texto que o banco garante: ler o que a pessoa vê (trilhas, marcos, evidências, amigos, trilhas compartilhadas); criar e editar trilhas, concluir e reabrir marcos; não apagar trilha nem marco concluído, não mudar perfil, amigos ou arquivos; reabrir um marco remove a evidência dele; editar a lista de uma trilha pode remover marcos abertos que ficarem de fora.
- Botões "Permitir" e "Recusar" → `supabase.auth.oauth.approveAuthorization` / `denyAuthorization`; a resposta traz a URL de volta para o cliente.
- `authorization_id` inválido ou expirado → mensagem de erro (i18n), sem quebrar a página.
- Só funciona no modo Supabase; no demo mostra aviso.

## Configurações › "Apps de IA conectados"
- Lista os grants (nome do cliente, data) com botão "Desconectar" (`revokeGrant`), com confirmação no app (nada de `confirm()` nativo).
- Como conectar: a URL `https://zerotohero.battoni.dev/mcp`, o passo a passo do claude.ai (Configurações › Conectores › Adicionar conector personalizado) e a linha `claude mcp add --transport http zerotohero https://zerotohero.battoni.dev/mcp`, com botão de copiar.
- Histórico: as últimas 30 escritas feitas por IA (quando, app, ferramenta, o que foi tocado pelo título).

## Endpoint MCP
- `POST /mcp` (rota de servidor do Nuxt), transporte **Streamable HTTP sem estado** (`@modelcontextprotocol/sdk`). `GET`/`DELETE` em `/mcp` → 405.
- `GET /.well-known/oauth-protected-resource` (RFC 9728): `resource` = `<site>/mcp`, `authorization_servers` = `["https://<ref>.supabase.co/auth/v1"]`.
- Sem `Authorization: Bearer` válido → 401 com `WWW-Authenticate: Bearer resource_metadata="<site>/.well-known/oauth-protected-resource"`.
- Validação do token: assinatura pela JWKS do projeto (`jose`, cache da JWKS), `iss` do projeto, `aud = authenticated`, `exp`; o `sub` é a pessoa. O Supabase não amarra o token a este recurso: não há RFC 8707 nem `aud` com a URL de `/mcp` (o `aud` de todo access token OAuth é `authenticated`, como o de uma sessão do app, conforme a doc de token security/OAuth flows). Qualquer token OAuth do projeto serve aqui, e um token emitido para este app serve em qualquer API do projeto: por isso a regra M3 mora no banco. Depois disso um cliente Supabase com o token no header `Authorization` faz todo o resto. O `client_id` do token vai para o histórico.
- Conta sem onboarding (sem `handle` escolhido) → erro de ferramenta pedindo para terminar o cadastro no app.
- Sem estado no servidor: cada request é independente (serverless na Vercel).

## Ferramentas (lista fechada)
Todas as entradas validadas (zod) com os mesmos limites do app (20 fases, 200 marcos, tamanhos de texto). Erros do banco viram mensagens claras. A trilha é identificada por `id`; as ferramentas de listagem devolvem o `id`.

| Ferramenta | Faz | Lê/escreve |
| --- | --- | --- |
| `list_my_trails` | Minhas trilhas: id, emoji, título, visibilidade, progresso, próximo marco, data alvo | ler |
| `get_trail` | Uma trilha visível para mim: fases, marcos (feito, data), progresso, texto do cartão (`share_text`), ritmo e previsão (`shared/utils/progress.ts`); nas minhas, as evidências de texto/link | ler |
| `get_trail_as_list` | A trilha no formato de lista do app (`toTrackList`), para a IA editar e devolver | ler |
| `explore_public_trails` | Busca trilhas públicas (mesma regra da tela Explorar) | ler |
| `get_my_week` | Marcos concluídos nos últimos 7 dias e trilhas paradas há mais de 14 dias, para a IA opinar | ler |
| `create_trail` | Cria a partir do formato de lista (parser de `shared/utils`), visibilidade padrão **privada**; `share_text` opcional (texto do cartão, spec-previews P5) | escrever |
| `update_trail` | Atualiza título, objetivo, texto do cartão (`share_text`, `""`/`null` limpa), emoji, cor, data alvo, visibilidade e/ou a lista inteira, pela RPC `update_track` (preserva marcos concluídos como o editor do app; marcos abertos que ficam fora da lista são removidos) | escrever, `destructiveHint` |
| `complete_milestone` | Conclui um marco, com nota ou link opcional (sem arquivo) | escrever |
| `reopen_milestone` | Reabre um marco (a evidência sai, como no app) | escrever, `destructiveHint` |
| `copy_public_trail` | Usa uma trilha pública como modelo (`copy_track`) | escrever |
| `create_course` | Cria um curso meu com trilhas minhas em ordem, privado por padrão, pela RPC `save_course` (spec-courses K24) | escrever |
| `update_course` | Muda título, objetivo, emoji, cor, visibilidade e/ou a lista inteira de trilhas de um curso meu; trilha que sai da lista só sai do curso (spec-courses K26). Nenhuma ferramenta apaga curso | escrever, `destructiveHint` |

Um **prompt** MCP `review_trail(trail_id)` que pede à IA uma opinião sobre o plano: ordem das fases, tamanho dos marcos, ritmo para a data alvo.

## Banco (migration `20261210000300_ai_activity.sql`)
- `ai_activity`: `id`, `user_id` (default `auth.uid()`), `client_id text`, `client_name text`, `tool text`, `track_id uuid null` (sem FK em cascata obrigatória; se a trilha sumir, fica o título), `target_title text`, `created_at`. RLS: a pessoa lê e insere só as próprias linhas; ninguém atualiza nem apaga por API. Índice `(user_id, created_at desc)`.
- Escrita do histórico na mesma request da ferramenta, depois da escrita principal dar certo.

## Token de IA no banco (M3)
Um access token OAuth é um JWT `authenticated` comum, com a claim `client_id` a mais. Com a chave publicável, o app conectado pode pular o `/mcp` e chamar PostgREST e Storage direto; a regra "nunca apagar" precisa valer lá. A migration `20261210000400_ai_token_guard.sql`:
- `public.ai_write_allowed()`: verdadeiro quando o token não tem `client_id` (sessão da própria pessoa) **ou** quando `zth.via_rpc = 'on'`.
- As RPCs de escrita das ferramentas (`create_track`, `update_track`, `complete_milestone`, `reopen_milestone` e, desde `20261211000400`, `save_course` dos cursos) ligam `zth.via_rpc` na primeira linha com `set_config(…, true)` e desligam antes de cada `return`. O Supabase hospedado recusa `alter function … set zth.via_rpc` (o papel `postgres` não pode fixar parâmetro de placeholder numa função; descoberto no deploy de 2026-12-10). Se a função falha, a transação inteira (uma request do PostgREST) é desfeita. Só essas cinco funções em `public` chamam `set_config` e o PostgREST não expõe outro schema com ela, então quem chama direto não liga a flag (um teste fixa a lista). `copy_track` é `security definer` e escreve como dona da tabela, sem passar pela RLS.
- Policies `as restrictive` de insert, update e delete com `ai_write_allowed()` em `tracks`, `phases`, `milestones`, `evidences`, `profiles`, `friendships`, `track_follows`, `kudos` e `activities` (e, desde `20261211000200`, `courses` e `course_tracks`, que a IA só escreve pela `save_course`). Leitura não muda. `ai_activity` fica de fora: o insert dela já exige o `client_id` do token.
- `storage.objects`, bucket `evidence`: insert, update e delete restritos a tokens sem `client_id`. Nenhuma RPC mexe em arquivo, então a flag não vale aqui.
- Trigger `milestones_guard_ai_delete`: um token com `client_id` nunca apaga marco concluído, nem por `update_track` (direto ou em cascata de fase). A ferramenta já recusava isso no Node; agora o banco recusa também quem chama a RPC direto.
- Os triggers `security definer` (atividades, contagem de trilha concluída, limites de tamanho) escrevem como dono da tabela e seguem funcionando nas RPCs chamadas com token de IA.
- Testes: `tests/db/ai-token-guard.test.ts`.

## Testes
- Unitários: cada ferramenta com um cliente Supabase falso (entrada inválida, sucesso, erro do banco); a lista de ferramentas é exatamente a da tabela e nenhum nome contém `delete`, `remove` ou `archive`; validação do token (sem token, assinatura errada, expirado, emissor errado).
- Banco (PGlite): RLS de `ai_activity`.
- Rota: `/mcp` sem token → 401 com `WWW-Authenticate`; `/.well-known/oauth-protected-resource` → JSON certo.
- i18n: chaves `consent.*` e `settings.ai.*` nas duas línguas.

## Pronto quando
- No claude.ai, adicionar o conector com a URL, aprovar no app e pedir "liste minhas trilhas" e "crie uma trilha privada de teste" funciona; a escrita aparece no histórico; "Desconectar" corta o acesso.
- `claude mcp add --transport http …` faz o mesmo no Claude Code.
- Gates verdes.

## Lacunas conhecidas
- Sem limite de taxa próprio (serverless sem estado); vale o limite do Supabase.
- Upload de arquivo como evidência fica fora.
- **Reabrir marco com arquivo:** a IA não pode reabrir um marco cuja evidência tem arquivo enviado (a ferramenta avisa e a RPC `reopen_milestone` recusa token com `client_id`, migration `20261210000500_ai_reopen_files.sql`). Sem isso a linha da evidência sairia e o arquivo ficaria órfão no Storage, porque o token da IA não apaga arquivo. A pessoa reabre pelo app, que remove o arquivo. `update_trail` não tem o mesmo caso: só marco concluído tem evidência, e a IA não pode remover marco concluído.
- **Token não amarrado ao recurso:** o Supabase emite `aud = authenticated` para todo cliente OAuth, sem RFC 8707. Um token de outro cliente OAuth do mesmo projeto é aceito pelo `/mcp`, e o token deste conector vale em toda a API do projeto; o banco é quem limita o que ele faz.
- Uma escrita feita pela IA aparece no histórico, mas o `client_name` é melhor esforço (lido de `/auth/v1/user/oauth/grants` com o token da IA); se não vier, Configurações usa o nome do app conectado ou "App de IA".

## Decisões da implementação (2026-12-10)
Pontos que a spec não fixava ou que ficaram mais estritos, e o porquê:
- **`update_trail` com lista:** os marcos são casados pelo título (sem diferenciar maiúsculas) com os existentes, então quem casa mantém id, conclusão e evidências; as fases também, pelo título. Diferente do "Colar lista" do editor (que recria tudo), a ferramenta **recusa** uma lista que deixe de fora um marco concluído: apagar progresso é coisa da pessoa, no app (M3). O `[x]`/`[ ]` de um marco que já existe não muda o estado; para isso há `complete_milestone`/`reopen_milestone`.
- **Validação do token:** além de JWKS, `iss` e `exp`, o token precisa ter `client_id` (um token de sessão do próprio app é recusado) e `role = authenticated`. Depois, uma chamada a `/auth/v1/user` com o token confirma que a sessão ainda existe: "Desconectar" (`revokeGrant`) encerra as sessões do app, e sem essa checagem o último access token ainda valeria até expirar (1 h).
- **RLS de `ai_activity`:** o insert exige `client_id = auth.jwt() ->> 'client_id'`, então só um token emitido para o próprio cliente OAuth grava, e nunca em nome de outro cliente. `tool` só aceita as cinco ferramentas de escrita.
- **Metadados do recurso:** servidos também em `/.well-known/oauth-protected-resource/mcp` (forma com sufixo da RFC 9728 §3.1), que alguns clientes MCP tentam primeiro. `<site>` vem de `NUXT_PUBLIC_SITE_URL`.
- **`explore_public_trails`:** segue a tela Explorar (públicas e as de amigos compartilhadas), com `query` e `sort` (`popular`, `recent`, `friends`).
- **`get_trail`:** devolve evidências de nota e link (e certificado por link) das minhas trilhas; arquivos nunca.
- **Volta ao consentimento:** o middleware guarda a URL completa de `/oauth/consent?authorization_id=…` num cookie curto (`zth_return_to`, 30 min, só caminho relativo do mesmo site) quando manda para `/login` ou `/welcome`; `afterSignIn` (via `/confirm`) e o fim do onboarding voltam para ela, já no idioma escolhido (perfil ou onboarding). Só a tela de consentimento usa isso. Esse cookie e o `zth_next` (`?next=` do `/login`) são um destino só: ler qualquer um apaga os dois, e um `/login?next=` novo apaga o `zth_return_to` antigo.
- **API do supabase-js:** a versão instalada (2.116) expõe `auth.oauth.getAuthorizationDetails`, `approveAuthorization`, `denyAuthorization`, `listGrants` e `revokeGrant({ clientId })`; a doc cita `getUserGrants`, que não existe nessa versão.
- **Nome da fase padrão** de uma lista sem `## ` vem do idioma do perfil ("General"/"Geral"), as mesmas palavras de `editor.defaultPhase` (um teste confere).
