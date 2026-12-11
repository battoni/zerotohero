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
- Único **por dono, entre as trilhas públicas não arquivadas**: colisão ganha sufixo `-2`, `-3`… Trilha privada, só amigos ou arquivada fica com o slug do título, que pode repetir, e não conta para a colisão (ver Notas: a regra evita que o sufixo revele trilha escondida).
- Mesma regra em SQL (gerado no banco, por trigger em insert e em update do título) e em `shared/utils/slug.ts` (para o modo demo e para testes). Um teste confere que as duas dão o mesmo resultado numa lista de títulos (acentos, emoji, pontuação, tamanho).
- Palavras reservadas na segunda posição: `edit` (para não colidir com rotas futuras); vira `edit-2`.

## Banco (migration nova, nunca editar as aplicadas)
- `tracks.slug text not null`, índice único parcial `(owner_id, slug) where visibility = 'public' and archived_at is null` (mais um índice comum em `(owner_id, slug)`); backfill das trilhas existentes pela mesma regra, em ordem de `created_at`.
- `track_slugs_old (owner_id, slug, track_id, created_at)`: o slug anterior entra aqui quando muda, **só se a trilha estava pública e não arquivada** (o slug estava exposto). PK `(owner_id, slug)`; se o slug antigo for reusado por outra trilha pública do mesmo dono, a trilha atual vence e a linha antiga sai.
- `profile_handles_old (handle citext primary key, profile_id, created_at)`: o handle anterior entra quando muda; se alguém pegar esse handle depois, a linha sai (o dono atual vence).
- RLS ligada nas duas tabelas, sem leitura direta para `anon`/`authenticated`; a resolução é por função.
- `resolve_track(p_handle text, p_slug text) returns table (track_id uuid, handle text, slug text)`, `security definer`, `search_path ''`, executável por `anon` e `authenticated`: resolve handle atual ou antigo + slug atual ou antigo e devolve o id e o endereço **atual** — **só** para trilha pública não arquivada, ou para o próprio dono (U5: amigos usam `/tracks/<uuid>`). Caso contrário, nenhuma linha.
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
- Banco (PGlite): backfill, unicidade por dono entre as públicas e sufixos (trilha escondida não empurra a pública para sufixo; arquivada não bloqueia), histórico de slug (só o exposto) e de handle, `resolve_track` para dono, amigo, anônimo e estranho em trilhas pública/amigos/privada/arquivada, inclusive por slug e handle antigos: resolve só pública não arquivada, e o resto só para o dono; nada vaza para quem não vê.
- E2E (demo): abrir uma trilha pelo endereço bonito; `/tracks/<id>` redireciona; renomear a trilha e o endereço antigo leva ao novo.

## Pronto quando
- Compartilhar `https://zerotohero.battoni.dev/u/<handle>/<slug>` de uma trilha pública mostra o cartão no WhatsApp.
- Renomear a trilha ou trocar o handle não quebra links já enviados.
- Gates verdes, E2E verde.

## Notas da implementação (2026-12-10)
Onde a construção completou ou se afastou do texto acima, e por quê:
- **Migration `20261210000600_pretty_urls.sql`.** `public.slugify(text)` (imutável) e `track_slug_for` (sufixo e reservado) são a regra em SQL; o trigger `tracks_slug` (`security definer`) roda em **todo** insert e update de `tracks`: se nem o slug do título nem a exposição mudaram, devolve o slug antigo, então um cliente não consegue gravar um slug direto (o valor que ele manda é ignorado). O trigger `profiles_handle_history` guarda o handle anterior. Nada novo chama `set_config`, e nenhuma extensão nova é usada.
- **Acentos sem `unaccent`.** Decomposição `normalize(..., NFD)` e remoção das marcas U+0300–U+036F (escritas como escapes `\u0300-\u036f` no SQL e no TypeScript, para cópia e cola não corromperem a faixa), mais uma lista curta de letras que não se decompõem (ß→ss, æ→ae, œ→oe, ø→o, ł→l, đ/ð→d, þ→th, ı→i). Só letras ASCII viram minúsculas, para não depender da collation do banco. Letras de outros alfabetos (cirílico, japonês…) saem como pontuação; título só com elas vira `trilha`.
- **Colisão só entre trilhas expostas (pública e não arquivada).** O índice único é parcial e `track_slug_for` procura o sufixo só entre as trilhas expostas do dono. Trilha escondida fica com o slug do título, que pode repetir. Motivo: se as escondidas contassem, uma trilha pública nasceria `x-2` por causa de uma privada com o mesmo título, e o sufixo revelaria que ela existe (U4). O trigger recalcula o slug quando muda o slug do título **ou** a exposição (virar pública, arquivar, desarquivar); a trilha que vira pública pode ganhar sufixo nessa hora, contra as públicas apenas. `resolve_track` procura, nesta ordem: trilha exposta com o slug; histórico (se a trilha apontada estiver exposta ou for de quem chama); trilha escondida do próprio dono. A escondida de outra pessoa não casa nem esconde nada. O modo demo segue a mesma regra.
- **Histórico só do slug exposto.** `track_slugs_old` só recebe o slug antigo se a trilha estava pública e não arquivada. Um slug usado só enquanto a trilha era privada nunca foi link de ninguém; guardá-lo faria esse endereço passar a resolver quando a trilha virasse pública. Trilha escondida também não apaga linha do histórico (criar uma privada não quebra, e portanto não revela, um link antigo). O handle antigo entra sempre: handle é público no perfil.
- **Consequências aceitas.** Um handle antigo continua ligado ao novo até alguém pegá-lo (U2), então quem conhece os dois sabe que são a mesma pessoa. Duas criações simultâneas de trilhas públicas com o mesmo título podem bater no índice único (erro 23505) em vez de uma ganhar sufixo: raro, aceito; tentar de novo resolve.
- **Corte em 60:** o sufixo de colisão (`-2`, `-3`…) vem depois do corte, então um slug com sufixo pode passar de 60.
- **Backfill** em ordem de `created_at` por dono, com `tracks_touch` desligado durante o backfill para não mexer em `updated_at` (as listas são ordenadas por ele).
- **`resolve_track`** segue U5: trilha pública e não arquivada para qualquer um; qualquer outra só para o dono (o link bonito antigo do dono abre e a URL troca para `/tracks/<uuid>`). Amigos e estranhos não recebem nada, nem por slug ou handle antigos. Compara handle como `citext`, com o operador qualificado pelo schema da extensão (`operator(<schema>.=)`), para usar os índices únicos de `profiles.handle` e `profile_handles_old.handle`; a função continua com `search_path ''`. O schema do `citext` é lido de `pg_extension` na hora da migration, porque pode ser `public` ou `extensions` conforme a instalação.
- **Leitura anônima** da trilha por endereço bonito: `GET /api/public/trails/<handle>/<slug>` chama `resolve_track` com o cliente anônimo e depois lê a trilha como antes.
- **Canonical, hreflang e `og:url`** do endereço antigo: a página declara o endereço atual (`useCanonicalPath`) e o `app.vue` reescreve as tags do `useLocaleHead` só para a rota em que a declaração foi feita.
- **Modo demo:** o estado guarda o histórico de slugs e handles (versão 3 do estado salvo no navegador; o antigo é refeito do seed).
- **Ordem do deploy:** a migration precisa estar aplicada **antes** do código novo. O código lê `tracks.slug` (página pública, feed, MCP) e, sem a coluna, toda trilha pública cai no cartão genérico.
- **Cache do cartão genérico.** `/og/track/<id>.png` e `/og/user/<handle>.png` mandam o cartão genérico (trilha ou perfil escondido, inexistente, ou cartão que falhou) com `s-maxage=60`; o cartão de verdade fica com `s-maxage=3600`. Assim uma trilha que acabou de virar pública mostra o próprio cartão em até um minuto, e não em até uma hora.
