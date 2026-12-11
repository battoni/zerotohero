# Spec — Marcos com conteúdo, "Montar com IA" e trilhas colaborativas

Atualizado: 2026-12-10 · status: features 1 e 2 **implementadas** (ver "Notas de implementação"); feature 3 **construída, falta aplicar a migration** (decisões D1–D4 do dono; C1–C20 da construção; ver "Notas de implementação (feature 3)")

## Por quê
Hoje um marco é uma linha de checklist: título, tag, data. O dono quer que cada marco carregue **informação de estudo** (notas, links, como praticar), que uma IA monte uma trilha detalhada sob medida para quem quer aprender algo, e que amigos possam colaborar numa trilha, com o dono aprovando.

São três features, nesta ordem, porque cada uma depende da anterior:
1. **Marcos com conteúdo** — notas e recursos (links) em cada marco, no app, no formato de lista e no MCP.
2. **Montar com IA** — um botão que gera um prompt pronto para colar em qualquer IA; a IA entrevista a pessoa, pesquisa e cria a trilha pelo MCP.
3. **Trilhas colaborativas** — o dono convida amigos; eles sugerem, o dono aceita, edita ou recusa; cada um acompanha o próprio progresso.

---

## 1. Marcos com conteúdo

**Implementado** (as divergências estão em "Notas de implementação", no fim):
- `milestones.notes text` (até ~4.000 caracteres), em Markdown simples (negrito, itálico, listas, links, código). Renderizado com sanitização; nada de HTML cru.
- Recursos (`milestones.resources`, jsonb; ver N1): `title`, `url` (só `https://`), `kind` (`article`, `video`, `course`, `book`, `repo`, `docs`, `certification`, `community`, `tool`), `cost` (`free`, `paid`, `freemium`), `position`. Até 10 por marco.
- `milestones.practice` (como praticar) e `milestones.done_when` (como saber que terminei), texto curto cada um (D2).
- Tela da trilha: o marco abre num painel com as notas e os recursos (ícone por tipo, selo grátis/pago). Editor: área de notas e lista de recursos por marco.
- Formato de lista: linhas indentadas sob o marco viram notas; `> [video, free] Título — https://…` vira recurso. Assim "Colar lista", `get_trail_as_list`, `create_trail` e `update_trail` carregam tudo sem ferramenta nova.
- RLS: mesma visibilidade da trilha; guard de token de IA vale igual (escrita só pelas RPCs).
- Preview e trilha pública mostram as notas e os recursos (é o conteúdo que torna a trilha útil como modelo).

## 2. Montar com IA

**Implementado** em `/tracks/new/ai` (detalhes e divergências em "Notas de implementação (feature 2)", no fim). A segunda volta (pesquisa e arquivos, "Sobre mim" privado no perfil, ditado pela Groq no lugar da Web Speech API de M5/M10, montagens salvas) está em `docs/spec-ai-builds.md`. O prompt abaixo foi o ponto de partida; a versão em uso está em `prompts/`.

- Botão **"Montar com IA"** em `/tracks/new` (e no vazio de "Minhas trilhas").
- A pessoa escreve (ou dita, com o microfone do navegador quando houver) **o que quer aprender** e, opcionalmente, algo sobre si.
- O app monta o prompt abaixo com essas respostas, o idioma da interface e o endereço do MCP, e mostra **Copiar** e atalhos "Abrir no Claude / ChatGPT" quando a IA aceitar texto pela URL.
- Se a IA da pessoa ainda não está conectada, a tela mostra como conectar (Configurações › Apps de IA conectados) e lembra que sem conexão a IA devolve a trilha no formato de lista para colar.
- O prompt fica versionado no repositório (`prompts/build-trail.<lang>.md`), em inglês e português, com variáveis `{{goal}}`, `{{about}}`, `{{language}}`, `{{mcp_url}}` e `{{site_url}}`, e as seções condicionais `{{#about}}…{{/about}}` (só com "sobre mim") e `{{^about}}…{{/about}}` (só sem ele).

### Prompt base (rascunho, em inglês; a versão pt-BR segue o mesmo texto)

```markdown
You are my learning-path designer and researcher. I use Zero to Hero (https://zerotohero.battoni.dev), an app where a study trail is split into phases and milestones, and each milestone can carry notes and links to resources. Your job is to build me the best possible trail to learn what I describe below, based on real research and on who I am.

## What I want to learn
{{goal}}

## About me (what I already said)
{{about}}

## How to work

### 1. Interview me first
Before researching, ask me what you need to tailor the trail. Ask in two or three short rounds, a few questions at a time, never a long form. Skip what I already answered above. Cover:
- My current level in this and in related areas, and what I have already tried.
- Why I want to learn it and what "done" looks like for me (a job, a project, an exam, a hobby).
- How many hours per week I can give, and whether I have a deadline.
- Budget: free only, some paid resources, or someone else pays (employer, school).
- How I learn best: video, reading, hands-on projects, structured courses, books, mentors.
- Languages I can study in.
- My setup (computer, OS, phone only, tools I already have).
- Whether a certificate matters to me, and which ones.
Then summarize what you understood in a few lines and ask me to confirm.

### 2. Research for real
If you can browse the web, do it; do not rely on memory alone. Look across several kinds of sources and cross-check them:
- Official documentation, guides and learning paths from the people who make the thing.
- Courses, free and paid (university MOOCs, well-reviewed platforms), with approximate price.
- YouTube channels and playlists that are current and well regarded.
- GitHub: curated "awesome" lists, exercise repositories, example projects.
- Books, newsletters, podcasts and communities (forums, Discord, Reddit) worth joining.
- Certifications: who issues them, cost, prerequisites, validity, and whether the market values them.
Prefer recent material (check dates and versions), open every link you plan to use, and never invent a URL. Mark each resource as free, paid or freemium. If you cannot browse, tell me, and use only well-known, stable links.

### 3. Design the trail
- Phases go from fundamentals to the level I want, each with a clear outcome.
- Every milestone is one concrete thing I will be able to do, not a vague topic. For each one write:
  - notes: what to learn and why it matters, in a few short paragraphs;
  - 1 to 3 resources (title, link, type, free or paid), the best ones, not the most;
  - how to practice: an exercise or a small project;
  - done when: a check I can do to know I have it;
  - an estimate in hours.
- Include real projects I can show, regular review of earlier material, the certification steps (if I want them) and when to join a community.
- Fit the total to my hours per week; if I have a deadline, give milestones target dates.
- Respect the app's limits: up to 20 phases and 200 milestones; trail title up to 80 characters, milestone titles up to 140, tags up to 24.

### 4. Show me before creating
Show the outline (phases, milestones, hours, dates) and the overall cost if I follow the paid options. Adjust it with me until I approve.

### 5. Create it in Zero to Hero
If you have the Zero to Hero tools (MCP), create the trail with `create_trail`, private unless I ask otherwise, with each milestone's notes and resources. Then give me the trail's link.
If you do not have the tools, tell me I can connect you at {{mcp_url}} (in Zero to Hero: Settings › Connected AI apps), or write the trail in the app's list format so I can paste it in "Paste a list".

### 6. Coach me
End with short, honest advice: how to pace myself, what to do when I get stuck, when to revisit the plan, and offer to review my progress later (you can read it with `get_my_week` and `get_trail`).

Talk to me in {{language}}. Be honest about trade-offs; no affiliate links; balance free and paid.
```

## 3. Trilhas colaborativas

**Status: construída, falta aplicar a migration** (2026-12-11). Decisões do dono: D3 e D4. Decisões de construção: C1–C20 abaixo, tomadas sem o dono (ele pediu para não parar); cada uma diz o porquê.

### O que é
- O dono liga a colaboração numa trilha e convida amigos. O amigo aceita ou recusa o convite.
- Colaborador **sugere** mudanças na estrutura: um marco novo (numa fase, com todo o conteúdo), uma mudança num marco (título, tag, notas, como praticar, pronto quando, links) ou uma fase nova. O dono aceita, edita antes de aceitar ou recusa (D3).
- Colaboração é também **estudar junto** (D4): cada colaborador acompanha o **próprio** progresso na trilha compartilhada (conclusão, evidência de texto/link, tempo gasto). A estrutura (fases, marcos, notas, links, praticar, pronto quando) é do dono e muda só pela edição dele ou por sugestão aceita. O progresso do dono continua onde sempre esteve (`milestones.completed_at` + `evidences`), intocado.
- Uma faixa "juntos" mostra, só para os membros, o percentual de cada um (dono + colaboradores aceitos).

### Decisões de construção
| | Decisão | Por quê |
| --- | --- | --- |
| C1 | Só **amigos** (`are_friends`) podem ser convidados. Convite `pending` → o amigo aceita (`accepted`) ou recusa (a linha some). O dono remove qualquer colaborador ou convite; o colaborador sai quando quiser. No máximo **20** pessoas por trilha (convites pendentes contam). | Pedido do dono; 20 cabe na faixa "juntos" e limita o custo das policies. |
| C2 | Colaborador aceito **lê a trilha qualquer que seja a visibilidade**, enquanto for colaborador (`can_view_track` passa a incluí-lo; `tracks` ganha uma policy de leitura para ele). Convidado pendente **não** lê a trilha: vê só o convite (título, emoji, cor, dono) pela RPC `my_collab_invites()`. | A trilha privada continua privada para quem não está nela; o convite precisa mostrar o que se está aceitando. |
| C3 | **Sem coluna "colaboração ligada"** em `tracks`: a colaboração está ligada enquanto a trilha tem algum convite ou colaborador. O interruptor da tela abre a seção; desligar com gente dentro pede confirmação e chama `end_collaboration`, que tira todos (com o progresso deles e as sugestões pendentes). | Uma coluna mexeria em `update_track`, nas RPCs de cópia e no guard de IA, e criaria um estado sem efeito ("ligada sem ninguém"). |
| C4 | Sugestão: `add_milestone` (fase alvo + título, tag, notas, praticar, pronto quando, links), `edit_milestone` (marco alvo + só as chaves que mudam; `null` limpa) e `add_phase` (título). Mensagem opcional até 500. Sem data: a data é do plano do dono. A forma do `payload` é garantida por um CHECK (`collab_payload_valid`) com os mesmos limites do marco (título 140, fase 60, tag 24, notas 4000, praticar/pronto quando 500, links por `milestone_resources_valid`). Marco novo entra no fim da fase; fase nova no fim da trilha. | Os mesmos limites do editor, no banco; sem campos que o dono não controlaria. |
| C5 | Estados `pending` → `accepted` ou `rejected`, com `decided_by` e `decided_at`. **Retirar** apaga a sugestão pendente (não há estado "retirada"). "Editar e aceitar" guarda a versão do colaborador em `payload` e a aplicada em `applied_payload`. | Histórico honesto: o dono vê o que foi pedido e o que entrou. |
| C6 | **Aceitar aplica na mesma transação**, dentro de `decide_suggestion`, com a semântica de `update_track`: `btrim`, vazio vira `null`, chave ausente mantém, os mesmos CHECKs e triggers (20 fases, 200 marcos, links válidos, `updated_at`, `sync_track_completed`). Não chama `update_track` em si: ela reescreve a trilha inteira a partir de um payload completo (título, datas, todos os marcos), e montar esse payload no servidor arriscaria apagar campos que a sugestão não toca. Alvo que sumiu (marco ou fase apagados; as FKs ficam `on delete set null`) → erro claro (`P0002`, "the milestone of this suggestion no longer exists"); a sugestão continua pendente para o dono recusar. | Atômico e revalidado na hora de aplicar, sem uma segunda regra de escrita. |
| C7 | Progresso do colaborador em `collab_progress` (uma linha por marco × pessoa): `completed_at`, `time_spent_minutes` (0–100000), evidência opcional `link` (http/https) ou `note`, mais "o que aprendi". **Sem arquivo**: nenhuma policy nova de storage. | D4 sem mexer no progresso do dono nem no bucket. |
| C8 | As linhas de `collab_progress` só são lidas pelo **próprio autor** (enquanto membro). A faixa "juntos" usa `track_members_progress()`, que devolve só contagens. A evidência do dono, essa sim, fica visível aos colaboradores (como já é para amigos numa trilha "amigos"), porque `can_view_track` os inclui. | Percentual é social; a nota de cada um é dele. |
| C9 | Sair ou ser removido apaga, daquela pessoa na trilha: o progresso, as sugestões **pendentes** e as atividades de conclusão (com os "boa!"). As sugestões já decididas ficam no histórico do dono. | Sem dado órfão de quem não está mais na trilha. |
| C10 | **Feed:** concluir um marco como colaborador grava `milestone_completed` com o colaborador como autor. Vê quem já via (amigos do autor que podem ver a trilha) e, por uma policy nova, todos os membros da trilha. "Boa!": quem vê o item pode dar (amigos do autor e, desde a revisão, os outros membros da trilha; N10). Reabrir um marco do **dono** passa a apagar só a atividade do dono (`milestone_activity` filtra pelo autor). | Custo baixo: o feed já monta esse item. |
| C11 | Desfazer a amizade não encerra a colaboração (o dono remove, se quiser). Aceitar um convite pendente exige que a amizade ainda exista. | Encerrar sozinho surpreenderia; aceitar sem amizade furaria C1. |
| C12 | O dono **não sugere** (edita direto no editor). O colaborador **não edita** a estrutura: `update_track`, `complete_milestone` e `reopen_milestone` continuam exigindo o dono. | D3. |
| C13 | **Apps de IA:** toda RPC nova recusa token com `client_id` (`42501`); as três tabelas novas não têm privilégio de escrita para `anon`/`authenticated` e ainda têm policies restritivas que negam token com `client_id`. Ler continua permitido. Nenhuma função nova chama `set_config` (o teste que fixa as quatro continua igual). O MCP não muda: a IA de um colaborador lê a trilha compartilhada (`get_trail`) e não escreve nada nela. | O modelo do spec-mcp (M3), sem flag nova. |
| C14 | Limites: 20 colaboradores; **50 sugestões pendentes por trilha**; mensagem 500; `completed_at` até agora + 1 dia; tempo 0–100000. | Mesmos números do resto do app; a fila não vira spam. |
| C15 | Link de trilha colaborativa **não pública** é `/tracks/<id>`; `resolve_track` continua só dono/pública (spec-pretty-urls U5). | O slug vazaria o título. |
| C16 | **Avisos no app**, sem e-mail: a pílula "Minhas trilhas" da navegação mostra um contador (convites pendentes para mim + sugestões pendentes nas minhas trilhas), por `collab_badges()`. | Pedido do dono. |
| C17 | Em "Minhas trilhas": cartões de convite (aceitar/recusar) no topo e a seção "Compartilhadas comigo", com o **meu** progresso. | É onde a pessoa procura as trilhas dela. |
| C18 | Colaborador vê as **próprias** sugestões (com status), não as dos outros; o dono vê todas as pendentes e as 10 últimas decididas. Colaborador vê só os membros aceitos; o dono vê também os convites pendentes. | Menos ruído e nada de expor convites. |
| C19 | `copy_track` não copia colaboradores, sugestões nem progresso de colaborador (só estrutura, como sempre). Colaborador pode usar a trilha como modelo (ele já a vê). | Comportamento existente. |
| C20 | **Modo demo:** "Ver a demo como" em Ajustes troca a pessoa (Alex, Ana, Lu…), para testar os dois lados. O seed traz uma trilha do Alex com a Ana colaborando (duas sugestões pendentes e progresso dela), o Alex colaborando na trilha da Lu (progresso e uma sugestão) e um convite do Rafa para o Alex. `DEMO_STATE_VERSION` 6. | O demo é de uma pessoa só; sem troca, metade da feature não aparece. |

### Banco (migration `20261210000900_collaboration.sql`)
**Tabelas** (RLS ligada; `anon` sem privilégio; `authenticated` só `select`; escrita só pelas RPCs):
- `track_collaborators (track_id → tracks cascade, user_id → profiles cascade, invited_by → profiles cascade, status collab_status ('pending'|'accepted'), created_at, responded_at)`, PK `(track_id, user_id)`; CHECK `user_id <> invited_by` e `responded_at` preenchido só quando `accepted`.
- `track_suggestions (id, track_id → tracks cascade, author_id → profiles cascade, kind, phase_id → phases set null, milestone_id → milestones set null, payload jsonb, message ≤ 500, status, applied_payload, decided_by → profiles set null, decided_at, created_at)`; CHECKs: `kind` e `status` em listas fechadas, `collab_payload_valid(kind, payload)` (e de `applied_payload`), `decided_at` nulo só quando `pending`.
- `collab_progress (milestone_id → milestones cascade, user_id → profiles cascade, track_id → tracks cascade, completed_at, time_spent_minutes 0–100000, evidence_kind 'link'|'note'|null, evidence_url http(s) ≤ 2048, evidence_body ≤ 4000, learned ≤ 4000, created_at)`, PK `(milestone_id, user_id)`; CHECK: `link` exige url, `note` exige texto, sem tipo não há url nem texto.

**Leitura por papel** (escrita: ninguém direto; tudo pelas RPCs abaixo):
| | trilha, fases, marcos, evidências do dono | `track_collaborators` | `track_suggestions` | `collab_progress` |
| --- | --- | --- | --- | --- |
| Dono | sim | todas as linhas da trilha | todas da trilha | não (só contagens, C8) |
| Colaborador aceito | sim, qualquer visibilidade | as aceitas da trilha + a própria | só as próprias | só as próprias |
| Convidado pendente | não (só o convite, por RPC) | a própria linha | não | não |
| Amigo do dono, sem convite | como hoje (visibilidade) | não | não | não |
| Estranho / anônimo | como hoje | não | não | não |
| Token de IA | lê como a pessoa | lê como a pessoa | lê como a pessoa | lê como a pessoa; **nunca escreve** em nenhuma |

**Funções** (todas `security definer`, `search_path ''`, `auth.uid()` obrigatório, token de IA recusado):
- `invite_collaborator(p_track, p_user)`: dono; amigo; até 20; repetir é inofensivo.
- `respond_collab_invite(p_track, p_accept)`: o convidado; aceitar exige a amizade.
- `remove_collaborator(p_track, p_user)`: dono remove qualquer um; a pessoa remove a si mesma (sair). Limpa conforme C9.
- `end_collaboration(p_track)`: dono; tira todos (C3, C9).
- `suggest_change(p_track, p_kind, p_phase, p_milestone, p_payload, p_message) → uuid`: colaborador aceito; alvo da mesma trilha; até 50 pendentes.
- `withdraw_suggestion(p_id)`: o autor, se pendente e ainda colaborador.
- `decide_suggestion(p_id, p_accept, p_payload default null) → uuid`: dono; aceita (com `p_payload` = editar e aceitar) ou recusa; aplica conforme C6 e devolve o id do marco ou fase criado/alterado.
- `complete_shared_milestone(p_milestone, p_completed_at, p_minutes, p_evidence) → boolean` e `reopen_shared_milestone(p_milestone)`: o próprio progresso do colaborador; `false` se já estava concluído; grava/apaga a atividade (C10).
- Leitura: `my_collab_invites()`, `track_members_progress(p_track)` (só membros), `collab_badges()`.
- Ajudantes: `is_track_collaborator(track)`, `are_track_members(track, user)` (só responde se quem pergunta é membro), `collab_payload_valid(kind, payload)` (imutável). `can_view_track` e `milestone_activity` recriadas a partir da definição mais nova.

### Telas
- **Trilha, dono:** cartão "Colaborar" no lado (interruptor, convidar amigos por um seletor, lista de membros com status, remover) e, quando há pendências, a fila "Sugestões" acima do caminho: cada sugestão com autor, mensagem e um diff campo a campo (antes/depois), com Aceitar / Editar e aceitar / Recusar.
- **Trilha, colaborador:** o caminho mostra o **meu** progresso; tocar o círculo conclui/reabre o meu; o painel do marco tem "Concluir com evidência" (link ou nota, tempo, sem arquivo; a comemoração de sempre) e "Sugerir mudança"; cada fase tem "Sugerir marco aqui"; o lado tem "Sugerir marco", "Sugerir fase", "Minhas sugestões" (status, retirar) e "Sair da trilha".
- **Membros:** a faixa "Juntos" com avatar e percentual de cada um.
- **Minhas trilhas:** convites (aceitar/recusar) e "Compartilhadas comigo". **Navegação:** contador na pílula "Minhas trilhas".
- Tudo em en e pt-BR, claro e escuro, a partir de 390px, com `data-testid`.

### Testes
- **Banco (PGlite, `tests/db/collaboration.test.ts`):** cada papel × cada tabela e RPC (leitura e escrita), o token de IA negado em cada tabela e RPC, limites (20, 50, payload), aceitar / editar e aceitar / recusar / retirar, aceitar revalida e é atômico, alvo apagado, removido perde acesso na hora, não amigo não é convidado, convidado pendente não lê a trilha, progresso isolado por pessoa, progresso do dono intocado, cascata ao apagar a trilha, `copy_track` sem colaboração, feed para membros, reabrir do dono não apaga atividade de colaborador.
- **Unitários:** regras puras (`shared/utils/collab.ts`: validação, normalização, diff), o repositório demo com as mesmas regras e o mapeamento do repositório Supabase.
- **E2E (demo):** dono convida; amigo aceita, sugere um marco e conclui um marco dele; dono vê a sugestão, edita e aceita; o marco aparece; a faixa mostra os dois.

### Deploy
Migration **antes** do código (o código novo chama as RPCs e lê as tabelas novas). O código antigo funciona com a migration aplicada (nada que ele usa mudou de forma).

---

## Decisões (dono, 2026-12-10)
| | Decisão |
| --- | --- |
| D1 | Ordem: **marcos com conteúdo → montar com IA → colaboração**, uma spec e um deploy por vez. |
| D2 | O marco tem **notas (Markdown), até 10 links (tipo, grátis/pago) e dois campos próprios: "Como praticar" e "Pronto quando"**, cada um com sua seção na tela. |
| D3 | Colaborador **sugere**; o dono aceita, edita antes de aceitar ou recusa. |
| D4 | Colaboração **inclui estudar junto**: cada colaborador acompanha o próprio progresso na trilha compartilhada (evidências e conclusões são de cada um). |

---

## Notas de implementação (feature 1, 2026-12-10)

Migration `supabase/migrations/20261210000800_milestone_content.sql`. Ordem de deploy: **migration primeiro, depois o código** (o código novo lê e grava colunas que só existem depois dela; o código antigo continua funcionando com a migration aplicada, porque `update_track` mantém o conteúdo quando a chave não vem).

- **N1 — Recursos numa coluna jsonb, não numa tabela `milestone_resources`.** A proposta falava em tabela. A coluna `milestones.resources jsonb not null default '[]'` anda junto com a linha do marco, então herda sem nada novo: a RLS de `milestones`, as policies restritivas do token de IA (escrita só pelas RPCs), o `grant select` por coluna para `anon` (leitura pública), a cópia em `copy_track` e o cascade. Uma tabela pediria outro conjunto de policies (dono, leitura, anon, IA), outro `grant`, outro laço em `create_track`/`update_track`/`copy_track` e mais um ponto para esquecer numa RPC futura. A forma fica garantida por um CHECK com `public.milestone_resources_valid(jsonb)` (imutável, sem `set_config`): array de até 10 objetos com exatamente `title` (1–120, não vazio), `url` (só `https://`, com host, sem espaço nem caractere de controle nem `@`, ≤ 2048), `kind` e `cost` das listas fechadas. A ordem é a do array (não há `position`).
- **N2 — Chave ausente mantém, presente define.** Em `update_track`, cada um dos quatro campos de um marco mantido só muda se a chave vier no payload (`null` ou vazio limpa), como `share_text`. Cliente antigo, ou quem não conhece os campos, nunca apaga conteúdo. `create_track` e marcos novos gravam o que vier (ausente = vazio). As RPCs fazem `btrim` de espaços e quebras de linha e gravam vazio como `null`.
- **N3 — MCP pelo formato de lista.** As ferramentas `create_trail` e `update_trail` não recebem marcos estruturados (só `list`), então o conteúdo entra pelo formato de lista (`docs/spec-mvp.md` §4), sem campo estruturado novo; `get_trail` devolve `notes`, `practice`, `done_when` e `resources` por marco e `get_trail_as_list` escreve tudo. Em `update_trail` com lista, um campo que a lista não traz para um marco mantido (casado pelo título) **fica como está**; a lista só substitui o que traz (os recursos de um marco são substituídos como um conjunto quando a lista traz pelo menos um). Assim uma IA que reescreve a lista resumida não apaga o conteúdo de ninguém (o mesmo espírito do "nunca apagar" do spec-mcp); limpar um campo é coisa da pessoa, no app.
- **N4 — Formato de lista: sublistas viram nota.** "Linhas indentadas sob o marco viram notas" quer dizer: linhas **mais** indentadas que a linha do marco. Itens na mesma indentação continuam sendo marcos irmãos, então listas antigas inteiras indentadas leem igual. O que muda numa lista antiga: um item mais indentado embaixo de um marco (sublista) e uma linha solta `practice:`/`done when:` logo abaixo de um marco agora são conteúdo dele. Sintaxe completa em `docs/spec-mvp.md` §4.
- **N5 — Markdown próprio, sem dependência.** `shared/utils/markdown.ts` transforma as notas numa árvore de tokens (parágrafos, quebras, `**negrito**`, `*itálico*`, `` `código` ``, blocos cercados, listas `-`/`1.` com um nível de aninhamento, `[texto](https://…)` e URLs soltas). `app/utils/markdown.ts` e `UiMarkdown` renderizam essa árvore com `h()`: todo texto entra como nó de texto, nada de `v-html`. Só links http(s), com `target="_blank"` e `rel="noopener noreferrer nofollow"`; o resto (HTML, `javascript:`, `data:`, caminhos relativos) aparece como texto.
- **N6 — Tela.** Cada marco abre um painel (o mesmo `UiSheet` da conclusão) com as seções Notas, Recursos (ícone por tipo, selo grátis/pago/freemium, abre em nova aba), Como praticar e Pronto quando; seção vazia não aparece. A linha do marco mostra pequenos indicadores quando há conteúdo. Na trilha pública (visitante sem login) e na de outra pessoa, o painel é só leitura. Para o dono, o painel tem "Concluir com evidência", que abre o fluxo de conclusão de sempre.
- **N7 — Preview.** O cartão de link (OG) não mudou: continua título, texto do cartão e progresso. As notas e os recursos aparecem na página pública, que é o que a visita abre.
- **N8 — Demo.** O estado guardado do modo demo mudou de forma (`DEMO_STATE_VERSION` 5); duas trilhas do seed (`luiza.vue-zero-to-senior`, `alex.first-portfolio`) têm notas, recursos e os dois campos.

## Notas de implementação (feature 2, 2026-12-10)

Sem migration nem dependência nova. Nada novo vai ao servidor do app.

- **M1 — Onde fica o prompt.** `prompts/build-trail.en.md` e `build-trail.pt-BR.md` (o pt-BR escrito em português, não traduzido ao pé da letra). Variáveis `{{goal}}`, `{{about}}`, `{{language}}`, `{{mcp_url}}` e `{{site_url}}`, mais seções condicionais `{{#about}}…{{/about}}` / `{{^about}}…{{/about}}`: sem "sobre mim", a seção diz que nada foi contado ainda e que a entrevista vai descobrir. Quem preenche é `shared/utils/build-trail-prompt.ts` (puro): uma passada para seções e uma para variáveis, então `{{…}}` digitado pela pessoa entra como texto e nunca é expandido. A página carrega os dois arquivos com `import.meta.glob(..., { query: '?raw' })`, como o seed do demo. Ficam em `prompts/` na raiz e não em `shared/` (2026-12-11): o Nuxt deixa os arquivos de `shared/` para o empacotador do servidor, que não entende `?raw`, e o build de produção quebrava.
- **M2 — Fiel ao que existe.** O prompt cita só ferramentas reais do MCP (`explore_public_trails`, `create_trail`, `get_trail_as_list`, `update_trail`, `get_my_week`, `get_trail`, `complete_milestone`) e explica que `create_trail` recebe tudo pelo campo `list` (notas, recursos, praticar e pronto quando vão na sintaxe da lista), com `visibility` e `share_text` opcionais; o objetivo vai na linha `> `. Traz a sintaxe completa do formato de lista com todos os limites de `LIMITS`, os tipos e custos reais e um exemplo. A estimativa de horas vai no começo das notas (não há campo próprio). No pt-BR, o caminho é "Ajustes › Apps de IA conectados", o nome real na interface (a spec dizia "Configurações").
- **M3 — Testes do prompt** (`tests/unit/build-trail-prompt.test.ts`): toda variável usada e substituída, nenhum `{{` sobrando, "sobre mim" vazio lido com naturalidade e sem linhas em branco triplas, só ferramentas que existem em `TOOL_NAMES` e as mesmas nas duas línguas, e o bloco de exemplo passa em `parseTrackList` sem erro (todo marco com tag, data, notas, recurso, praticar e pronto quando). Depois da revisão (M9), os testes leem frases exatas da seção de sintaxe: cada limite ao lado do nome do seu campo, a linha de tipos igual a `RESOURCE_KINDS`, a de custos igual a `RESOURCE_COSTS`, cores e visibilidades iguais às listas do parser, a regra das linhas de nota com todas as `FIELD_KEYWORDS` do parser; e todo nome de argumento citado fora da sintaxe (`list`, `visibility`, `share_text`) existe no `SHAPES` de uma ferramenta citada na mesma linha. Tirar ou mudar um deles quebra o teste.
- **M4 — Tela.** Rota `/tracks/new/ai` (para quem está logado; a regex de visitante do middleware não casa com dois segmentos, então nada mudou lá). `tracks/new.vue` virou `tracks/new/index.vue`. Entradas: um cartão em destaque acima de "Em branco / De um modelo / Colar uma lista" e um botão no vazio de "Minhas trilhas". `/tracks/new?start=paste` abre direto em "Colar uma lista" (link da dica de conexão). A tela tem as duas perguntas (≤ 500 e ≤ 1000), um botão de ditado, a prévia ao vivo (as palavras da pessoa destacadas; recolhida em altura fixa no celular, com "Ver o prompt inteiro"), Copiar, Abrir no Claude / ChatGPT e a dica de conexão. As respostas ficam em estado compartilhado, então trocar de língua não as perde.
- **M5 — Ditado.** Web Speech API (`SpeechRecognition`/`webkitSpeechRecognition`), botão escondido quando o navegador não tem; idioma = língua da interface (`en-US`/`pt-BR`); dita no último campo focado (o objetivo por padrão; focar o outro campo durante o ditado para o ditado, M10), com estados de microfone bloqueado, nada ouvido, sem rede e erro genérico. O app não envia nem guarda áudio nem texto (o que o serviço de voz do navegador faz é com o navegador), por isso a política de privacidade não mudou; a tela diz isso numa linha.
- **M6 — Links e o limite de URL.** `https://claude.ai/new?q=` e `https://chatgpt.com/?q=` com `encodeURIComponent`. Até `MAX_PREFILL_URL` = 14.000 caracteres de URL o prompt vai no link; acima disso o botão abre o site sem `q`, copia o prompt e mostra "cole na conversa". Medido em 2026-12-10: o prompt típico dá ~10,5 mil (en) e ~12 mil (pt-BR) caracteres de URL; com as duas respostas no máximo passa de 19 mil e cai no fallback. As bordas dos dois sites aceitaram URLs de até 40 mil caracteres (chatgpt.com 200; claude.ai responde 403 de desafio anti-robô a qualquer tamanho, nunca 414); o teto de 14 mil fica abaixo dos ~16 KB comuns em CDNs. Não verificado: se os apps de fato preenchem o campo com um texto desse tamanho logado.
- **M7 — Conexão.** Mesma fonte de Ajustes › Apps de IA conectados (`auth.oauth.listGrants()`). Com algum app: "Conectado: …, a IA cria a trilha direto". Sem app, com erro ou no modo demo: endereço do MCP com Copiar, link para Ajustes e o lembrete de que sem conexão a IA devolve uma lista para "Colar uma lista".
- **M8 — O que vai para onde.** Nada vai ao servidor do Zero to Hero. O prompt vai para a área de transferência (Copiar) ou na URL do Claude/ChatGPT (Abrir), sempre por ação da pessoa.

### Depois da revisão (2026-12-11)

Uma revisão de código achou os pontos abaixo; as decisões foram tomadas sem o dono (estava fora) e ficam registradas aqui.

- **M9 — Regra de aprovação depois de criada.** O prompt ganhou o passo 6 ("Depois de criada: pergunte antes de cada mudança"), e o treinador virou o passo 7: antes de qualquer `update_trail`, mostrar marcos novos, removidos e alterados (antes → depois) e esperar um "sim" explícito; mandar sempre a lista inteira (`get_trail_as_list` primeiro, editar, devolver no `list`), porque marco em aberto fora da lista é removido; só `complete_milestone` no que a pessoa disser que concluiu; nunca apagar nada. Também: a regra das linhas de nota cita todas as palavras-chave que o parser reconhece (`practice:`, `how to practice:`, `praticar:`, `como praticar:`, `done when:`, `pronto quando:`, em qualquer caixa), agora exportadas de `shared/utils/track-list.ts` como `FIELD_KEYWORDS`; sem navegação, a IA só liga a página inicial do site oficial ou uma página principal bem estável, nunca link profundo de memória, e marca cada uma com "(unverified)" / "(não verificado)" no título; e a trilha em si (títulos, notas, praticar, pronto quando) é escrita em `{{language}}`, não só a conversa.
- **M10 — Ditado refeito.** No Chrome do Android, com `continuous` + `interimResults`, os resultados chegam como finais cumulativos (e reenviados), e somar cada final duplicava o texto. Agora `app/utils/dictation.ts` recalcula o texto da sessão a partir da lista inteira de resultados a cada evento (final = finais da sessão, com um final que começa com tudo o que já veio substituindo em vez de somar; interim = o resto) e grava campo = texto de antes do ditado + o que foi dito. Funciona igual nos dois comportamentos. Decisão: focar o outro campo **para** o ditado, em vez de trocar o destino. É o mais previsível: o destaque (anel) e o campo que recebe o texto vêm da mesma fonte (`dictation.field`) e nunca discordam; um resultado que já estava a caminho ainda cai no campo de origem, que continua destacado até o ditado terminar. O interim aparece na tela mas não na região viva; a região viva (`role="status"`) anuncia só mudanças de estado (ouvindo, encerrado, erros), e a linha de privacidade ficou fixa fora dela. Não tratado: digitar no mesmo campo durante o ditado é sobrescrito pelo próximo resultado (o texto de base é o de quando o ditado começou).
- **M11 — Abrir também copia.** Os botões "Abrir no Claude / ChatGPT" sempre copiam o prompt, mesmo quando ele vai no link, e mostram "se o prompt não aparecer, cole: está na área de transferência", porque o app nativo ou uma tela de login pode perder o `?q=`. Acima do limite de URL a dica continua a de antes ("cole na conversa").
- **M12 — Acessibilidade.** A ordem no DOM é a do celular (perguntas → prévia → enviar → conexão), sem `order` do CSS; no desktop o grid põe a prévia na segunda coluna ocupando as três linhas da primeira (`grid-rows-[auto_auto_1fr]`, com a última linha absorvendo a sobra). O contêiner rolável da prévia tem `role="region"` com o seu `aria-label`.
- **M13 — Sair limpa as respostas.** `signOut` não recarrega a página (a navegação para `/` é no cliente), então o estado `ai-build-draft` sobrevivia e a próxima conta no mesmo navegador via o "sobre mim" anterior. `signOut` agora esvazia esse estado (`AI_BUILD_DRAFT` em `app/utils/ai-build.ts`).
- **M14 — Testes.** `tests/unit/dictation.test.ts` (reconhecedor falso: finais incrementais do desktop e cumulativos do Android dão o texto uma vez, foco no outro campo para o ditado, erros); `tests/unit/ai-build-page.test.ts` (a página montada no ambiente Nuxt com `useSession`/`useSupabaseClient` simulados: app conectado mostra os nomes, sem app/erro/demo mostra como conectar; ditado na página com o anel e o campo concordando, região viva sem interim); `tests/unit/sign-out.test.ts`. No e2e (`e2e/ai-build.spec.ts`), o estado vazio de "Minhas trilhas" é alcançado apagando as trilhas da conta demo pela interface e o botão `tracks-empty-ai` é clicado de verdade; "Copiado" é verificado por `data-copied`, não por texto traduzido; abrir copia e mostra a dica (`data-kind`); sair e entrar de novo deixa os campos vazios; e no celular a ordem do DOM bate com a da tela.

## Notas de implementação (feature 3, 2026-12-11)

Uma migration nova (`20261210000900_collaboration.sql`), nenhuma dependência nova, nenhuma rota de servidor nova. A secret key não aparece em nada novo.

- **N1 — Camadas.** Regras puras em `shared/utils/collab.ts` (normalizar, validar com os códigos de erro da tela, payload `doneWhen` ↔ `done_when`, `editPayload` com só os campos que mudaram, diff campo a campo, sobreposição do meu progresso na trilha). O contrato `DataRepository` ganhou 13 métodos (`collaboration`, `inviteCollaborator`, `removeCollaborator`, `endCollaboration`, `myInvites`, `respondInvite`, `listSharedTracks`, `suggestChange`, `withdrawSuggestion`, `decideSuggestion`, `completeSharedMilestone`, `reopenSharedMilestone`, `collabBadges`) e `TrackDetail.isCollaborator`. O Supabase chama as RPCs; o demo repete as mesmas regras em memória.
- **N2 — O meu progresso na trilha dos outros.** `getTrack`, para um colaborador aceito, troca `completedAt`, tempo e contagem de evidência de cada marco pelos dele (`collab_progress`) e mostra a evidência dele em "Últimas evidências" (id `cp-<marco>`). `myCompletionsSince` soma as conclusões compartilhadas, então "sua semana" conta tudo. O dono continua vendo só o próprio progresso no caminho; o dos outros aparece na faixa "Juntos".
- **N3 — Telas** (`app/components/collab/`): `Together` (faixa com anel e percentual por pessoa), `Queue` + `Diff` (fila do dono; edição mostra Agora | Sugerido lado a lado a partir de 640px, marco novo mostra só o sugerido; alvo apagado mostra o aviso e só "Recusar"), `SuggestSheet` (o mesmo formulário para sugerir e para "Editar e aceitar"; começa do marco como está e aplica o que a sugestão propõe), `OwnerPanel` (interruptor, seletor de amigos, membros com status, remover, encerrar com confirmação), `MemberPanel` (sugerir marco/fase, minhas sugestões com status e retirar, sair), `InviteCard`. `TrackScreen` decide por `isOwner` / `isCollaborator`; `CompleteSheet` ganhou `noFiles` (link, nota ou nada, C7). O contador da navegação vem de `useCollabBadges` (estado compartilhado, recarregado a cada navegação e depois de cada ação).
- **N4 — Demo.** `DEMO_STATE_VERSION` 6 re-semeia navegadores antigos. "Ver a demo como" (Ajustes) oferece Alex, Ana, Lu e Rafa (`DEMO_PERSONAS`); a pessoa escolhida fica no estado salvo. O seed é o de C20.
- **N5 — Landing.** Saiu a linha "Vem aí: trilhas feitas a várias mãos" (`landing.extras.soon/next`); o texto da seção social passou a descrever a colaboração.
- **N6 — Testes.** Banco: `tests/db/collaboration.test.ts` (35). Unitários: `tests/unit/collab.test.ts` (10: regras puras e mapeamento do Supabase) e `tests/unit/demo-collab.test.ts` (15: o demo com as regras das RPCs). E2E: `e2e/collab.spec.ts` (2: o fluxo completo dono → Lu → dono com "Editar e aceitar", e sair/encerrar). Três testes antigos foram ajustados ao seed novo: `journey` conta só os cartões de "Minhas trilhas" e aceita o contador na pílula; `milestone-content` lê a trilha da Lu como Ana (o Alex agora colabora nela).
- **N7 — Fica para depois.** O MCP não mostra sugestões pendentes nem o progresso de colaborador em `get_trail` (C13 diz só que a IA não escreve); a política de privacidade não cita colaboração (o que se compartilha é escolha de quem convida e de quem aceita, dentro do app); `docs/spec-mvp.md` §3 não lista as tabelas novas (a tabela de leitura por papel acima vale).

### Depois da revisão (2026-12-11)

Uma revisão de código e o QA no Chrome acharam os pontos abaixo; as decisões foram tomadas sem o dono e ficam registradas aqui. A migration ainda não tinha sido aplicada em lugar nenhum, então foi editada no lugar (nenhuma migration nova).

- **N8 — Payload guardado já aparado, com teto de tamanho.** `collab_payload_valid` media os tamanhos depois do `btrim`, mas o payload era guardado como veio: espaço em branco era armazenamento sem limite (50 pendentes enormes podiam derrubar a fila do dono). Agora `suggest_change` e o "editar e aceitar" de `decide_suggestion` passam o payload por `collab_payload_normalize` (texto aparado, texto opcional vazio vira `null`, título e url dos links aparados) **antes** de validar e guardar, e `collab_payload_valid` mede o texto guardado em si (sem `btrim`). Teto bruto: **64 KB** (`octet_length(payload::text)`), checado na entrada das duas RPCs e por CHECK nas duas colunas (`track_suggestions_payload_size`, `track_suggestions_applied_size`). Não 16 KB, como a revisão sugeria: o maior payload válido (notas de 4000 caracteres, que podem ter 4 bytes cada, e 10 links de 2048) passa de 16 KB e fica em ~45 KB.
- **N9 — Nada de quem saiu (C9), sem corrida.** Duas camadas. (1) `collab_progress` ganhou a FK composta `(track_id, user_id) → track_collaborators (track_id, user_id) on delete cascade`: progresso de não membro não existe, nem passando por fora das RPCs. (2) As sugestões **não** ganharam FK assim, porque a cascata apagaria também as já decididas, que C9 manda manter no histórico do dono; no lugar, trava: toda escrita de colaborador e toda remoção pegam primeiro a linha de `tracks` e depois a linha de `track_collaborators`, nessa ordem (`suggest_change`: tracks `for update` + membro `for share`; `complete_shared_milestone`/`reopen_shared_milestone`: tracks `for key share` + membro `for share`; `remove_collaborator`/`end_collaboration`: tracks `for update`, e `collab_drop_member` trava o membro `for update` antes de apagar). Assim uma conclusão ou sugestão concorrente ou entra antes da remoção (e é apagada por ela) ou espera e não acha mais o vínculo; a mesma ordem em todas evita deadlock. As atividades de conclusão do removido seguem indo embora em `collab_drop_member`. O PGlite tem uma conexão só, então os testes conferem a FK, que nada sobra depois da remoção e a ordem das travas no código das funções; a corrida em si não é exercitada.
- **N10 — Feed e "boa!" entre membros.** Um colaborador que conclui um marco aparece no feed dos outros membros mesmo sem amizade (policy de C10), mas o "boa!" seguia a regra de amigos e o botão dava erro para esses membros. Decisão: `can_view_activity` (que decide quem vê e quem dá "boa!") passa a incluir os membros da trilha. Quem não é membro nem amigo continua sem ver e sem dar. O demo repete a regra.
- **N11 — Seguir uma trilha privada como colaborador.** A policy de seguir usa `can_view_track`, que inclui o colaborador, então ele pode seguir a trilha privada (a tela não mostra o botão, mas a API deixa). Decisão: manter a policy e limpar na saída: `collab_drop_member` apaga o follow dele naquela trilha (e a atividade `track_followed`) **quando a visibilidade não deixa mais ele ver** (privada, ou "amigos" sem amizade com o dono). Numa trilha pública ou de amigos que ele continua vendo, o follow fica, porque seguir não dependia de ser colaborador.
- **N12 — Evidência do dono.** Confirmado com teste: a policy de inserir em `evidences` exige o dono da trilha (`owns_track`), não `can_view_track`, e o storage só aceita arquivo na pasta da própria pessoa; um colaborador aceito não grava evidência nem arquivo no marco do dono.
- **N13 — `decide_suggestion` trava a trilha.** Antes travava só a sugestão; agora pega a linha de `tracks` (`for update`) antes, na ordem das outras RPCs. `update_track` atualiza a linha de `tracks` antes de mexer em fases e marcos, então aceitar e editar ao mesmo tempo ficam em fila e não passam juntos dos limites 20/200 nem repetem posição.
- **N14 — Fila do dono.** `collaboration()` lia pendentes e decididas juntas com limite 100 (por data de criação), então um histórico longo empurrava pendentes para fora. Agora são duas consultas: todas as pendentes (o banco já limita a 50) e as decididas mais recentes por `decided_at` (50; o dono mostra 10, C18).
- **N15 — Erros na tela.** A tela da trilha engolia o erro ao carregar a colaboração e mostrava a trilha como se não houvesse colaboração; agora o dono e o colaborador veem um erro com "Tentar de novo" (`collab.loadError`) no lugar dos painéis. Um colaborador removido (ou que saiu em outra aba) com a página aberta que tenta uma ação recebe "Você não colabora mais nesta trilha" (`collab.removedNotice`) com o botão de voltar, e os painéis de membro somem; ao recarregar, a trilha privada não aparece mais. `signOut` também zera o contador da navegação (`useCollabBadges`), como o rascunho do "Montar com IA".
- **N16 — Hidratação.** No primeiro carregamento, o middleware de login buscava o perfil e o guardava no estado compartilhado **antes** da hidratação; o servidor não tem o perfil (no demo ele vive no navegador), então o primeiro quadro do cliente divergia (a pessoa marcada em "Ver a demo como" em Ajustes, o `@handle` na prévia do editor). Agora, durante a hidratação, o middleware só confere o perfil (para mandar a conta nova ao `/welcome`) sem guardar; o layout carrega o perfil no estado depois de montar. Vale também para o modo Supabase. "Ver a demo como" só existe no modo demo (`v-if="mode === 'demo'"`), conferido por teste.
- **N17 — Conferido sem mudança.** O diff de uma sugestão mostra um link cuja url, tipo ou custo mudou mesmo com o mesmo título (`resourcesText` escreve título, tipo, custo e url, e a comparação usa o link inteiro).
- **N18 — Testes novos.** Banco (`tests/db/collaboration.test.ts`): payload com espaços guardado aparado (sugestão e versão editada), payload bruto grande recusado, a FK de `collab_progress` e as travas em ordem, apagar um marco com progresso/atividade/"boa!" de colaborador pelo `update_track` leva tudo junto, membro sem amizade vê e dá "boa!" e os outros não, colaborador não grava evidência nem arquivo do dono, a remoção não deixa nada (progresso, pendentes, atividades, "boa!", follow) e o follow fica quando a trilha continua visível; as 9 policies restritivas conferidas pelo texto (`qual`/`with_check`) e exercitadas abrindo a escrita por um instante numa transação desfeita (a sessão da pessoa escreve, o token de IA não). Unitários: o mapeamento da fila no Supabase (50 pendentes com 150 decididas), o diff de link, o demo (follow, "boa!" entre membros, ações de quem foi removido), `tests/unit/settings-page.test.ts`, `tests/unit/track-screen-collab.test.ts` e `sign-out`. E2E: `collab.spec.ts` carrega páginas inteiras depois de trocar de pessoa e exige zero aviso de hidratação.

### Checklist no Supabase hospedado (antes do deploy do código)
1. Aplicar `20261210000900_collaboration.sql` (SQL Editor ou `supabase db push` pelo dono). A migration não usa `alter function … set`, extensão nova nem `set_config`.
2. Conferir: `select count(*) from pg_policies where tablename in ('track_collaborators','track_suggestions','collab_progress')` (as policies de leitura e as 9 restritivas de IA aparecem), e `select proname from pg_proc where proname in ('invite_collaborator','decide_suggestion','collab_badges')` (3 linhas).
3. Rodar `npm run db:types` e comparar com `shared/types/database.ts` (o espelho foi escrito à mão).
4. Só então fazer o deploy do código. Depois, no app: ligar a colaboração numa trilha, convidar uma conta amiga, aceitar, sugerir, aceitar a sugestão.
