# Spec — URLs bonitas para trilhas

Atualizado: 2026-12-10 · status: **construída (falta aplicar a migration no Supabase hospedado)**

## Por quê
O link de uma trilha hoje é `/tracks/<uuid>`. Para compartilhar no WhatsApp ou no Slack, o dono quer um endereço legível: `/u/<handle>/<slug-da-trilha>`.

## Decisões (dono, 2026-12-10)
| | Decisão |
| --- | --- |
| U1 | Formato `/u/<handle>/<slug>` (e `/pt-BR/u/<handle>/<slug>`). Estende o perfil, que já vive em `/u/<handle>`. |
| U2 | O slug acompanha o título. Ao renomear a trilha ou trocar o handle, **links antigos continuam funcionando**: o slug e o handle antigos levam ao endereço atual (a URL troca no navegador; ver Rotas). |
| U3 | `/tracks/<uuid>` continua funcionando e leva ao endereço bonito. |
| U5 | **Só trilhas públicas** ganham endereço bonito (dono, 2026-12-10): o slug põe o handle e o título no próprio link, e isso vazaria o título de trilha privada ou só amigos em conversas, prints e histórico. Privada e só amigos continuam com `/tracks/<uuid>`. O slug existe para todas (a trilha que vira pública ganha o endereço na hora), mas `resolve_track` só resolve trilha não pública para o próprio dono. |
| U4 | Visibilidade não muda: o endereço bonito de uma trilha privada ou só amigos responde para quem não pode vê-la exatamente como uma trilha inexistente (cartão genérico, `noindex`, login). Nem a troca de endereço revela que a trilha existe. |

## Slug
- Gerado do título: minúsculas, acentos removidos (á→a, ç→c, ã→a…), emoji e pontuação fora, espaços e separadores viram `-`, sem `-` repetido nem nas pontas, até 60 caracteres (cortado num `-` quando der). Título que vira vazio (só emoji) → `trilha`.
- Único **por dono**: colisão ganha sufixo `-2`, `-3`…
- Mesma regra em SQL (gerado no banco, por trigger em insert e em update do título) e em `shared/utils/slug.ts` (para o modo demo e para testes). Um teste confere que as duas dão o mesmo resultado numa lista de títulos (acentos, emoji, pontuação, tamanho).
- Palavras reservadas na segunda posição: `edit` (para não colidir com rotas futuras); vira `edit-2`.

## Banco (migration nova, nunca editar as aplicadas)
- `tracks.slug text not null`, `unique (owner_id, slug)`; backfill das trilhas existentes pela mesma regra, em ordem de `created_at`.
- `track_slugs_old (owner_id, slug, track_id, created_at)`: o slug anterior entra aqui quando muda. PK `(owner_id, slug)`; se o slug antigo for reusado por outra trilha do mesmo dono, a trilha atual vence e a linha antiga sai.
- `profile_handles_old (handle citext primary key, profile_id, created_at)`: o handle anterior entra quando muda; se alguém pegar esse handle depois, a linha sai (o dono atual vence).
- RLS ligada nas duas tabelas, sem leitura direta para `anon`/`authenticated`; a resolução é por função.
- `resolve_track(p_handle text, p_slug text) returns table (track_id uuid, handle text, slug text)`, `security definer`, `search_path ''`, executável por `anon` e `authenticated`: resolve handle atual ou antigo + slug atual ou antigo e devolve o id e o endereço **atual** — **só** se quem chama pode ver a trilha (dono; pública não arquivada; só amigos e amigo). Caso contrário, nenhuma linha.
- O guard de tokens de IA (`20261210000400`) continua valendo: o slug nasce por trigger, sem escrita direta nova.

## Rotas
- `/u/[handle]/[slug]`: resolve com `resolve_track`. Trilha visível → mesma tela de hoje (a lógica de `tracks/[id]/index.vue` vira um componente compartilhado pelas duas rotas). Não visível ou inexistente → como hoje (200, cartão genérico, `noindex`, o navegador vai para o login com volta).
- `/u/[handle]` (perfil) continua igual; a página atual `u/[handle].vue` passa para `u/[handle]/index.vue`.
- **Endereço antigo** (`/tracks/<uuid>`, slug antigo ou handle antigo) de trilha visível: **sem redirect no servidor**. Responde 200 com as tags da trilha e `canonical`/`og:url` apontando para o endereço atual, e o navegador troca a URL com `navigateTo(..., { replace: true })` só no cliente. Motivo: o robô do WhatsApp não segue redirect (visto em produção, 2026-12-10), e links já compartilhados precisam continuar mostrando o cartão.
- `/tracks/[id]` não visível → como hoje.
- `/tracks/[id]/edit` e `/tracks/new` não mudam.
- Todos os links internos (cartões, feed, explorar, perfil, comemoração, MCP `trailUrl`, `og:url`/canonical/hreflang) passam a usar o endereço bonito. O `og:image` continua por id.
- Modo demo: o repositório demo gera slug com `shared/utils/slug.ts` e resolve do mesmo jeito.

## Testes
- Unitários: slugify (acentos, emoji, pontuação, corte, vazio, reservado), paridade com o SQL.
- Banco (PGlite): backfill, unicidade por dono e sufixos, histórico de slug e de handle, `resolve_track` para dono, amigo, anônimo e estranho em trilhas pública/amigos/privada/arquivada, inclusive por slug e handle antigos; nada vaza para quem não vê.
- E2E (demo): abrir uma trilha pelo endereço bonito; `/tracks/<id>` redireciona; renomear a trilha e o endereço antigo leva ao novo.

## Pronto quando
- Compartilhar `https://zerotohero.battoni.dev/u/<handle>/<slug>` de uma trilha pública mostra o cartão no WhatsApp.
- Renomear a trilha ou trocar o handle não quebra links já enviados.
- Gates verdes, E2E verde.

## Notas da implementação (2026-12-10)
Onde a construção completou ou se afastou do texto acima, e por quê:
- **Migration `20261210000600_pretty_urls.sql`.** `public.slugify(text)` (imutável) e `track_slug_for` (sufixo e reservado) são a regra em SQL; o trigger `tracks_slug` (`security definer`) roda em **todo** insert e update de `tracks`: se o título não mudou de slug, devolve o slug antigo, então um cliente não consegue gravar um slug direto (o valor que ele manda é ignorado). O trigger `profiles_handle_history` guarda o handle anterior. Nada novo chama `set_config`, e nenhuma extensão nova é usada.
- **Acentos sem `unaccent`.** Decomposição `normalize(..., NFD)` e remoção das marcas U+0300–U+036F, mais uma lista curta de letras que não se decompõem (ß→ss, æ→ae, œ→oe, ø→o, ł→l, đ/ð→d, þ→th, ı→i). Só letras ASCII viram minúsculas, para não depender da collation do banco. Letras de outros alfabetos (cirílico, japonês…) saem como pontuação; título só com elas vira `trilha`.
- **Corte em 60:** o sufixo de colisão (`-2`, `-3`…) vem depois do corte, então um slug com sufixo pode passar de 60.
- **Backfill** em ordem de `created_at` por dono, com `tracks_touch` desligado durante o backfill para não mexer em `updated_at` (as listas são ordenadas por ele).
- **`resolve_track`** segue U5: trilha pública e não arquivada para qualquer um; qualquer outra só para o dono (o link bonito antigo do dono abre e a URL troca para `/tracks/<uuid>`). Amigos e estranhos não recebem nada, nem por slug ou handle antigos. Compara handle como `text` (handles são minúsculos pela constraint), sem depender dos operadores do `citext` fora do `search_path`.
- **Leitura anônima** da trilha por endereço bonito: `GET /api/public/trails/<handle>/<slug>` chama `resolve_track` com o cliente anônimo e depois lê a trilha como antes.
- **Canonical, hreflang e `og:url`** do endereço antigo: a página declara o endereço atual (`useCanonicalPath`) e o `app.vue` reescreve as tags do `useLocaleHead` só para a rota em que a declaração foi feita.
- **Modo demo:** o estado guarda o histórico de slugs e handles (versão 3 do estado salvo no navegador; o antigo é refeito do seed).
- **Ordem do deploy:** a migration precisa estar aplicada **antes** do código novo. O código lê `tracks.slug` (página pública, feed, MCP) e, sem a coluna, toda trilha pública cai no cartão genérico.
