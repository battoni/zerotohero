# Spec — Cursos

Atualizado: 2026-12-11 · status: **construída, falta aplicar a migration no Supabase hospedado** (decisões K1–K3 do dono, K4–K18 da construção; ver "Checklist no Supabase hospedado")

Um **curso** agrupa várias trilhas da própria pessoa, em ordem, com um progresso só para todas. As decisões do dono (K1–K3) não se reabrem; as outras foram tomadas na construção, cada uma com o porquê.

## O que muda para a pessoa
1. **"Minhas trilhas" ganha abas em pílula: Trilhas | Cursos.** A aba fica na URL (`/tracks?tab=courses`), então voltar do curso cai na mesma aba. "Trilhas" mantém tudo o que havia (montagens "Em andamento com IA", as trilhas, "Compartilhadas comigo"); os convites de colaboração continuam acima das abas.
2. **Botão "Novo curso"** ao lado de "Nova trilha", e um cartão tracejado "Novo curso" na aba Cursos.
3. **Criar ou editar um curso** (`/courses/new`, `/courses/<id>/edit`): nome, emoji, cor, objetivo/descrição, visibilidade e um seletor das minhas trilhas, com busca, seleção múltipla e ordem (subir, descer, tirar).
4. **Página do curso**: capa com progresso combinado, "Continuar" para a trilha do próximo marco, e as trilhas em ordem como cartões ("Trilha 1", "Trilha 2"…) com progresso, próximo marco e "Continuar"/"Começar".
5. **Link e prévia**: curso público vive em `/u/<handle>/c/<slug>`, com cartão de prévia próprio (`/og/course/<id>.png`), como as trilhas.

## Decisões do dono (2026-12-11)
| | Decisão |
| --- | --- |
| K1 | Só trilhas **da própria pessoa** entram num curso (nem as compartilhadas comigo, nem as de outras pessoas). Para usar a de outra pessoa, copiar como modelo antes. |
| K2 | Mesma visibilidade das trilhas: Só eu / Amigos / Público, com página e prévia de link. Quem vê o curso vê **só as trilhas que já pode ver**: num curso público com uma trilha privada, o curso aparece sem ela, sem vazar o título, e ela fica fora da conta do progresso. |
| K3 | Trilhas em ordem; o curso mostra o progresso combinado de todos os marcos das trilhas (visíveis) e o próximo marco da primeira trilha não concluída. |

## Decisões de construção
| | Decisão | Por quê |
| --- | --- | --- |
| K4 | Uma trilha pode estar em **vários cursos**. | Ex.: "Python" serve a "Virar dev backend" e a "Ciência de dados". Chave `(course_id, track_id)`. |
| K5 | **Apagar um curso nunca apaga trilhas**; só some o curso (e a ordem dele). | O curso é um agrupamento; o trabalho está nas trilhas. |
| K6 | **Apagar uma trilha tira ela de todos os cursos** (`on delete cascade` em `course_tracks`). Arquivar não tira: para o dono ela continua no curso; para os outros some (K2). | Sem linha órfã e sem mexer no fluxo de apagar trilha. |
| K7 | Teto de **30 trilhas por curso** e **50 cursos por conta**, no banco (trigger com trava da linha do curso / trava por pessoa) e no app. O formulário pede **pelo menos uma** trilha (o banco aceita curso vazio, que é o que sobra quando a última trilha é apagada). | 30 cobre qualquer formação real; 50 segue o teto das montagens. |
| K8 | **Endereço bonito só para curso público**: `/u/<handle>/c/<slug>`, com as regras da `20261210000600` (slug do título, sufixo `-2` só entre os públicos do dono, `edit` reservado, histórico só do slug exposto, handle antigo continua valendo). Título sem nada aproveitável vira `curso` (não `trilha`). Privado e só amigos ficam em `/courses/<id>`. `resolve_course` responde para público e, fora isso, só para o dono. | Mesmo motivo do U5: o slug põe o título no link. O segmento `c/` separa os slugs de curso dos de trilha, sem colisão entre os dois. |
| K9 | **IA conectada só lê**: `list_my_courses` e `get_course` no MCP. Nenhuma escrita: policies restritivas com `ai_write_allowed()` nas duas tabelas e `save_course` recusa token com `client_id` (`42501`). **Nenhuma função nova chama `set_config`** (o teste que fixa as quatro não mudou). | Criar/ordenar curso pela IA não foi pedido; ler basta para a IA planejar a partir dos cursos. Abrir escrita exigiria outra RPC na lista fixada. |
| K10 | **Uma escrita atômica**: RPC `save_course(p_course, payload)`, `security invoker` (RLS vale), cria ou atualiza e substitui as trilhas na ordem dada. Sem `set_config`. | Curso e ordem nunca ficam pela metade; a validação do K1 e dos tetos fica em triggers, valendo também para escrita direta pela API. |
| K11 | **Quem vê qual trilha**: a policy de leitura de `course_tracks` pergunta à própria RLS de `courses` e de `tracks` (subconsulta): o dono vê tudo; os outros só a trilha visível para eles e não arquivada. Uma trilha escondida **não é nem linha** para os outros: não há id, título nem contagem. Colaborador aceito de uma trilha privada a vê no curso (ele já pode abrir a trilha). | A regra é uma só, a das trilhas, sem cópia que possa divergir. |
| K12 | O progresso combinado é calculado na leitura (`courseProgress` em `shared/utils/course.ts`) sobre `track_progress`, só com as trilhas que a pessoa vê; trilha sem marcos não conta como concluída nem como próxima. | Nada a manter em sincronia no banco. |
| K13 | **Coluna por coluna**: a API grava só `title`, `goal`, `emoji`, `color` e `visibility` de `courses`; dono, slug e datas são do banco. `course_tracks` não tem `update` (ordem muda por `save_course`). | Ninguém escreve slug, dono nem posição solta. |
| K14 | **Leitura anônima** de curso público: policies `to anon` em `courses` (público) e `course_tracks` (curso público e trilha pública não arquivada), mais a leitura do perfil de quem tem curso público (mesmas colunas da leitura pública de perfil). Rotas `GET /api/public/courses/<id>` e `/api/public/courses/<handle>/<slug>`. O cartão de prévia conta só as trilhas públicas. | O mesmo modelo de `spec-previews`, sem secret key. |
| K15 | **Demo**: um curso público do Alex, "Become a developer", com "Python foundations" (só amigos) e depois "My first portfolio" (público). `DEMO_STATE_VERSION` 7: o estado salvo de antes é refeito do seed, para o curso aparecer. | Mostra K2 (a trilha só de amigos) e a ordem. |
| K16 | **Aviso para o dono**: no formulário e na página, quando o curso é visto por outras pessoas e tem trilha que nem todas veem, uma faixa diz que elas veem o curso sem essas trilhas e com o progresso só do que veem. | O dono entende por que o curso dele parece diferente para os outros, sem nada vazar para eles. |
| K17 | **Não mexe na tela da trilha** (os chips "Em cursos: …" eram opcionais e ficaram de fora), nem no perfil público. | Outra frente vai mexer na tela da trilha; e o curso é compartilhado pelo próprio link. |
| K18 | Busca do seletor ignora maiúsculas e acentos e exige todas as palavras no título ou no objetivo. | Achar "inglês" digitando "ingles". |

## Banco (`20261211000200_courses.sql`)
- `courses (id, owner_id, title 1–80 sem espaço vazio, goal ≤ 280, emoji 1–8, color, visibility, slug, created_at, updated_at)`; `course_tracks (course_id, track_id, position, created_at)`, PK `(course_id, track_id)`, as duas FKs com `on delete cascade`; `course_slugs_old (owner_id, slug, course_id)` sem policy.
- Triggers: `courses_slug` (slug e histórico), `courses_count` (50), `course_tracks_check` (K1 e 30), `courses_touch`.
- Funções: `course_slug_base`, `course_slug_for` (interna), `resolve_course(handle, slug)` (definer, anon e authenticated), `save_course(p_course, payload)` (invoker, só authenticated).
- RLS: leitura por visibilidade (dono, público, amigos) e por trilha visível (K11); escrita só do dono; restritivas de IA em insert/update/delete das duas tabelas.

## Telas
- `app/pages/tracks/index.vue`: abas (`role="tablist"`, setas/Home/End), "Novo curso", grade de `CourseCard`.
- `app/components/course/Form.vue`: identidade à esquerda, seletor à direita (ordem com ↑ ↓ ×, busca, caixas de seleção, teto de 30 com aviso).
- `app/components/course/Screen.vue`: página do curso para quem entrou e para o visitante (dados do servidor, SSR, tags de prévia, `noindex` e login quando não é público; endereço antigo responde 200 e o navegador troca a URL).
- Rotas: `/courses/new`, `/courses/[id]`, `/courses/[id]/edit`, `/u/[handle]/c/[slug]`; o middleware deixa o visitante chegar em `/courses/<id>` e `/u/<handle>/c/<slug>`.
- i18n: grupo `course.*`, `home.tabs.*`, `home.newCourse*`, `meta.courseByline`, `meta.courseImageAlt`, nas duas línguas.

## Testes
- Banco (`tests/db/courses.test.ts`, 21): visibilidade para dono, amigo, estranho e anônimo; trilha privada em curso público nunca contada nem nomeada; perfil do dono de curso público legível sem colunas de conta; escrita só do dono; anônimo não escreve; colunas do banco; K1; ordem, duplicata e título; K4/K5/K6; tetos 30 e 50; token de IA lê e não escreve (RPC, insert, update, delete); as 6 restritivas pelo texto; as quatro com `set_config`; slugs, sufixo, `curso`, `edit-2`, `resolve_course` por papel, histórico de slug e de handle. Paridade do `course_slug_base` em `tests/db/slug-parity.test.ts`.
- Unitários: `tests/unit/course.test.ts` (helpers, prévia, demo: seed, K1, K2, K5–K8), `tests/unit/mcp-courses.test.ts`, cartão em `og-card.test.ts`, lista fechada do MCP.
- E2E (demo): `e2e/courses.spec.ts` (abas e teclado, curso do seed e endereço bonito, criar com busca/seleção/ordem, editar, apagar sem perder trilhas, visitante, curso inexistente).

## Checklist no Supabase hospedado
1. Aplicar `supabase/migrations/20261211000200_courses.sql` (SQL Editor ou `supabase db push`) **antes** do deploy do código: a aba Cursos, a página e o MCP leem as tabelas novas. Sem `alter function … set`, sem extensão nova, sem `set_config`.
2. Conferir no SQL Editor: `select count(*) from pg_policies where tablename in ('courses','course_tracks') and permissive = 'RESTRICTIVE'` → 6.
3. Nenhuma variável de ambiente nova.
4. No ar: criar um curso público com uma trilha privada, abrir o link numa janela anônima (a trilha privada não aparece e não conta) e colar o link no WhatsApp para ver o cartão.
