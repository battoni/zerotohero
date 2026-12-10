# Spec — Preview de link e páginas públicas

Atualizado: 2026-12-10 · status: **em construção** · roadmap: Fase 4.1 (antecipada)

## Por quê
Quem compartilha uma trilha no WhatsApp, Slack, Telegram, X ou LinkedIn vê hoje o mesmo cartão genérico, sem imagem, porque toda página exige login e o robô do preview chega sem sessão. A trilha pública precisa de um cartão bonito e de uma página que abre sem login.

## Decisões (dono, 2026-12-10)
| | Decisão |
| --- | --- |
| P1 | Trilha **pública** e perfil de quem tem trilha pública ganham cartão rico **e** página só de leitura, sem login. |
| P2 | Trilha **privada** ou **só amigos**, trilha arquivada e id inexistente recebem o cartão genérico do site. Nem o título vaza. A resposta é a mesma nos três casos (não revela se existe). |
| P3 | A segurança continua no banco: o acesso anônimo vem de policies `to anon`, não de server route com a secret key. |
| P4 | Evidências (notas, links, arquivos), aplausos, seguidores e feed **nunca** aparecem para anônimo. |

## Banco (migration `20261210000200_public_read.sql`)
- `tracks`: `select` para `anon` quando `visibility = 'public' and archived_at is null`.
- `phases` e `milestones`: `select` para `anon` quando a trilha dona passa na regra acima.
- `profiles`: `select` para `anon` só de quem é dono de ao menos uma trilha que passa na regra acima.
- Nada novo para `evidences`, `activities`, `kudos`, `track_follows`, `friendships`, storage.
- Testes em `tests/db/`: anônimo lê trilha pública com fases e marcos; não lê privada, só amigos, arquivada, evidência de trilha pública, nem perfil sem trilha pública; `insert`/`update`/`delete` anônimos falham em todas as tabelas.

## Rotas
- `/tracks/:id` e `/u/:handle` (e `/pt-BR/…`) passam a aceitar visitante sem sessão no `auth.global.ts`.
  - Sem sessão e a trilha/perfil não é público pela regra acima → mesmo comportamento de hoje: vai para `/login` (com volta para a página depois do login).
  - Com sessão, nada muda.
- **SSR com dados** só nessas duas rotas: o servidor busca a trilha ou o perfil com o cliente anônimo (publishable key, sem cookie de sessão) para montar as meta tags. As telas privadas continuam carregando no cliente.
- Modo demo: não há dado no servidor; as duas rotas usam o cartão genérico.

## Página só de leitura (visitante sem sessão)
- Trilha: capa (cor e emoji), título, objetivo, dono (avatar, nome, `@handle` com link), progresso (%, marcos feitos/total), fases e marcos com o estado feito/aberto e a data de conclusão. Sem botões de concluir, reabrir, editar, aplaudir, seguir; sem evidências.
- Chamada no topo: "Usar como modelo" (leva ao login e depois ao fluxo de modelo já existente com esta trilha) e "Entrar".
- Perfil: avatar, nome, `@handle` e só as trilhas públicas, cada uma com link.
- Textos novos em `i18n/locales/{en,pt-BR}.json`, grupo `public.*`. `data-testid` nos elementos testáveis.

## Meta tags
| Tag | Trilha pública | Perfil público | Genérico (resto do site) |
| --- | --- | --- | --- |
| `og:title` / `<title>` | `{emoji} {título}` | `{nome} (@handle)` | "Zero to Hero" + slogan (i18n) |
| `og:description` | objetivo, ou "{feitos} de {total} marcos · por @handle" (i18n), até 200 caracteres | "{n} trilhas públicas" (i18n) | descrição do site (i18n) |
| `og:image` | `/og/track/{id}.png` | `/og/user/{handle}.png` | `/og-default.png` |
| `og:url` / canonical | URL absoluta da página, no idioma | idem | idem |
| `og:type` | `article` | `profile` | `website` |
| `twitter:card` | `summary_large_image` em todos | | |

Também `og:image:width` 1200, `og:image:height` 630, `og:image:alt` (i18n) e `og:locale`.

## Imagem do cartão
- PNG 1200×630, abaixo de 300 KB (o WhatsApp ignora imagem grande).
- Trilha: fundo na cor da capa (tokens `cover-<cor>` de `main.css`), emoji grande, título (até 2 linhas, cortado com reticências), barra de progresso com o %, `@handle` e a marca "Zero to Hero". Figtree para texto e IBM Plex Mono para números, como no app.
- Perfil: avatar ou inicial, nome, `@handle`, número de trilhas públicas, a marca.
- Genérico: `public/og-default.png` estático, com a marca e o slogan.
- Trilha/perfil que não é público → a rota da imagem devolve o PNG genérico (status 200), nunca um cartão com dados.
- `Cache-Control: public, s-maxage=3600, stale-while-revalidate=86400`.
- Implementação livre (ex.: `nuxt-og-image`/satori), desde que rode na Vercel e não use a secret key.

## Pronto quando
- `curl -A "WhatsApp/2.0" https://zerotohero.battoni.dev/tracks/<id público>` devolve HTML com `og:title`, `og:description` e `og:image` da trilha; a imagem responde `image/png` 1200×630 < 300 KB.
- O mesmo para uma trilha privada devolve só as tags genéricas.
- Anônimo abre a trilha pública e o perfil público, sem botão de ação além de "Usar como modelo" e "Entrar".
- Gates verdes, testes de RLS anônima, E2E do modo demo continua verde.
