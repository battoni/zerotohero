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
| P5 | Ao criar ou editar a trilha, o dono escreve o **texto do cartão**: o que aparece embaixo do título no preview do link. Campo **separado** do objetivo. Vazio → o objetivo; sem objetivo → a linha de progresso de hoje (`meta.trackByline`). A linha do domínio embaixo dele é o próprio WhatsApp que põe. O editor mostra uma prévia ao vivo do cartão como o WhatsApp vai desenhar (área da imagem, emoji + título, o texto, o domínio do site), atualizando enquanto o dono digita. (2026-12-10) |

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
| `og:description` | texto do cartão (P5), senão objetivo, senão "{feitos} de {total} marcos · por @handle" (i18n), até 200 caracteres | "{n} trilhas públicas" (i18n) | descrição do site (i18n) |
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

## Notas da implementação (2026-12-10)
Onde a construção completou ou se afastou do texto acima, e por quê:
- **Colunas abertas ao `anon`.** Além das policies, a migration restringe por coluna: `profiles` só `id, handle, display_name, avatar_url` e `milestones` sem `time_spent_minutes`. Idioma, onboarding e tempo gasto não aparecem na página pública, então não precisam sair do banco.
- **Trilha/perfil não público → 200 com as tags genéricas e `noindex`; o navegador vai para `/login?next=…`.** Antes era um 302 no servidor, mas o robô do WhatsApp não segue redirect e mostrava só o domínio, sem cartão (visto em produção, 2026-12-10). Trilha privada, só amigos, arquivada e id inexistente continuam com a mesma resposta.
- **A volta depois do login** usa `?next=` no `/login`, guardado num cookie de 15 min (`zth_next`) para atravessar o OAuth; quem acabou de criar a conta passa pelo `/welcome` e só depois vai para a página. Só caminhos do próprio site.
- **Imagem por idioma.** O cartão do perfil tem texto ("3 trilhas públicas"), então a página em pt-BR pede `/og/user/{handle}.png?lang=pt-BR`. O genérico tem duas versões estáticas: `/og-default.png` (en) e `/og-default.pt-BR.png`. O cartão da trilha não tem texto traduzível e ignora `lang`.
- **`<title>`** continua com o sufixo " · Zero to Hero" do `titleTemplate` do app; `og:title` sai exatamente como na tabela.
- **`og:url`, canonical e `og:locale`** vêm do `useLocaleHead` do i18n (base `NUXT_PUBLIC_SITE_URL`), já existente.
- **Renderização:** satori + `@resvg/resvg-js` (binário nativo; a Vercel instala o de Linux pelo lockfile). Fontes Figtree e IBM Plex Mono em `server/assets/fonts` (OFL). Emoji são SVGs do Twemoji (15.1.0, CC-BY 4.0): os 12 que o editor oferece vêm empacotados em `server/assets/emoji` (buscar no jsDelivr custava ~0,5 s num cartão frio, e o WhatsApp desistia); os demais são buscados no jsDelivr na hora de desenhar, e se a busca falha o cartão sai sem o emoji. A tela de uma trilha pública pede o próprio cartão uma vez por aba (`app/utils/warm-preview.ts`), para ele já estar no cache da borda quando o link for colado. Avatar só de `lh3.googleusercontent.com` e `avatars.githubusercontent.com` (o `avatar_url` é editável pelo dono), com `content-length` declarado de até 1 MB e leitura do corpo limitada a 1 MB. Se o desenho falha, a rota manda o cartão genérico.
- **Política de privacidade** atualizada: trilha pública agora é visível para quem tem o link, mesmo sem conta.
- `npm run og:default` redesenha os PNGs genéricos.

## Texto do cartão (P5) — notas da implementação (2026-12-10)
- **Banco** (`20261210000700_share_text.sql`): `tracks.share_text text`, nulo ou de 1 a 200 caracteres (`tracks_share_text_length`). `create_track` e `update_track` foram recriadas a partir dos corpos de `20261210000400_ai_token_guard.sql`, só com as linhas do campo a mais: o `set_config('zth.via_rpc', …)` no começo e no fim, e todas as checagens, ficam iguais. As duas aplicam `btrim` e guardam vazio como nulo. Em `update_track`, **payload sem a chave `share_text` mantém o valor** (cliente antigo durante o deploy, ou quem não conhece o campo, não apaga); `null` ou texto em branco limpa.
- **`copy_track` copia o texto** junto com o objetivo: é um bom ponto de partida e a cópia nasce privada, então não aparece em lugar nenhum até o novo dono torná-la pública. O editor, ao usar modelo, também preenche o campo com o texto do modelo (senão o `update_track` logo depois da cópia o limparia).
- **Leitura anônima:** `tracks` não tem grant por coluna para `anon` (só `profiles` e `milestones` têm), então a policy "anon reads public ones" já cobre a coluna nova; nenhum grant a acrescentar. `server/utils/public-read.ts` passou a pedir `share_text`.
- **IA:** o token de app de IA altera o texto só pelo `update_track` (ou cria pelo `create_track`); `update` direto em `tracks.share_text` não afeta nenhuma linha (políticas restritivas da spec-mcp). Ferramentas MCP: `create_trail` e `update_trail` aceitam `share_text` (até 200, `""` ou `null` limpa no update, ausente mantém); `get_trail` devolve `share_text`.
- **Uma função só:** `trackDescription` em `app/utils/preview-meta.ts` decide texto do cartão → objetivo → progresso e corta em 200; as meta tags (`previewMeta`) e a prévia do editor (`TrackSharePreview`) chamam o mesmo `previewMeta`, então prévia e tag não divergem.
- **Prévia no editor** (`app/components/track/SharePreview.vue`): balão de conversa com o cartão; a área da imagem é um substituto desenhado com a capa (`cover-<cor>`), o emoji, o título e a barra de progresso, porque o PNG real (`/og/track/<id>.png`) só existe depois de salvar e não acompanharia a digitação. O domínio sai do `NUXT_PUBLIC_SITE_URL` (runtime config), nunca de host fixo. Trilha privada ou só amigos mostra um aviso: ao compartilhar, sai o cartão genérico (P2), e o texto só aparece quando a trilha for pública.
- O campo tem contador (`{n}/200`) e `maxlength` 200. Modo demo tem a mesma regra (corta espaços, vazio vira nulo, 201 é recusado, cópia leva o texto); o estado demo foi para a versão 4.

## Pronto quando
- `curl -A "WhatsApp/2.0" https://zerotohero.battoni.dev/tracks/<id público>` devolve HTML com `og:title`, `og:description` e `og:image` da trilha; a imagem responde `image/png` 1200×630 < 300 KB.
- O mesmo para uma trilha privada devolve só as tags genéricas.
- Anônimo abre a trilha pública e o perfil público, sem botão de ação além de "Usar como modelo" e "Entrar".
- Gates verdes, testes de RLS anônima, E2E do modo demo continua verde.
