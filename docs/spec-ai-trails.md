# Spec — Marcos com conteúdo, "Montar com IA" e trilhas colaborativas

Atualizado: 2026-12-10 · status: features 1 e 2 **implementadas** (ver "Notas de implementação"); feature 3 em **rascunho** (decisões D1–D4 tomadas pelo dono em 2026-12-10)

## Por quê
Hoje um marco é uma linha de checklist: título, tag, data. O dono quer que cada marco carregue **informação de estudo** (notas, links, como praticar), que uma IA monte uma trilha detalhada sob medida para quem quer aprender algo, e que amigos possam colaborar numa trilha, com o dono aprovando.

São três features, nesta ordem, porque cada uma depende da anterior:
1. **Marcos com conteúdo** — notas e recursos (links) em cada marco, no app, no formato de lista e no MCP.
2. **Montar com IA** — um botão que gera um prompt pronto para colar em qualquer IA; a IA entrevista a pessoa, pesquisa e cria a trilha pelo MCP.
3. **Trilhas colaborativas** — o dono convida amigos; eles sugerem, o dono aceita, edita ou recusa.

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

**Implementado** em `/tracks/new/ai` (detalhes e divergências em "Notas de implementação (feature 2)", no fim). O prompt abaixo foi o ponto de partida; a versão em uso está em `shared/prompts/`.

- Botão **"Montar com IA"** em `/tracks/new` (e no vazio de "Minhas trilhas").
- A pessoa escreve (ou dita, com o microfone do navegador quando houver) **o que quer aprender** e, opcionalmente, algo sobre si.
- O app monta o prompt abaixo com essas respostas, o idioma da interface e o endereço do MCP, e mostra **Copiar** e atalhos "Abrir no Claude / ChatGPT" quando a IA aceitar texto pela URL.
- Se a IA da pessoa ainda não está conectada, a tela mostra como conectar (Configurações › Apps de IA conectados) e lembra que sem conexão a IA devolve a trilha no formato de lista para colar.
- O prompt fica versionado no repositório (`shared/prompts/build-trail.<lang>.md`), em inglês e português, com variáveis `{{goal}}`, `{{about}}`, `{{language}}`, `{{mcp_url}}`.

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

**Proposta (a confirmar):**
- O dono liga "Colaboração" numa trilha e convida amigos (só amigos, por enquanto).
- Colaborador vê a trilha (mesmo que seja só amigos/privada) e pode **sugerir**: novo marco, mudança num marco, recurso novo, nota. Não edita direto.
- O dono vê as sugestões numa fila na trilha e aceita, edita antes de aceitar ou recusa. Aceitar aplica pela RPC de escrita normal.
- Cada colaborador tem o próprio progresso na trilha (D4): concluir um marco, a evidência e as datas são de cada um; a estrutura (fases, marcos, notas, links) é do dono e muda só por sugestão aceita.
- Tabelas novas `track_collaborators` e `track_suggestions`, com RLS; o guard de token de IA vale (a IA de um colaborador também só sugere).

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

- **M1 — Onde fica o prompt.** `shared/prompts/build-trail.en.md` e `build-trail.pt-BR.md` (o pt-BR escrito em português, não traduzido ao pé da letra). Variáveis `{{goal}}`, `{{about}}`, `{{language}}`, `{{mcp_url}}` e `{{site_url}}`, mais seções condicionais `{{#about}}…{{/about}}` / `{{^about}}…{{/about}}`: sem "sobre mim", a seção diz que nada foi contado ainda e que a entrevista vai descobrir. Quem preenche é `shared/utils/build-trail-prompt.ts` (puro): uma passada para seções e uma para variáveis, então `{{…}}` digitado pela pessoa entra como texto e nunca é expandido. A página importa os dois arquivos com `?raw`.
- **M2 — Fiel ao que existe.** O prompt cita só ferramentas reais do MCP (`explore_public_trails`, `create_trail`, `get_trail_as_list`, `update_trail`, `get_my_week`, `get_trail`, `complete_milestone`) e explica que `create_trail` recebe tudo pelo campo `list` (notas, recursos, praticar e pronto quando vão na sintaxe da lista), com `visibility` e `share_text` opcionais; o objetivo vai na linha `> `. Traz a sintaxe completa do formato de lista com todos os limites de `LIMITS`, os tipos e custos reais e um exemplo. A estimativa de horas vai no começo das notas (não há campo próprio). No pt-BR, o caminho é "Ajustes › Apps de IA conectados", o nome real na interface (a spec dizia "Configurações").
- **M3 — Testes do prompt** (`tests/unit/build-trail-prompt.test.ts`): toda variável usada e substituída, nenhum `{{` sobrando, "sobre mim" vazio lido com naturalidade e sem linhas em branco triplas, só ferramentas que existem em `TOOL_NAMES` e as mesmas nas duas línguas, todos os limites/tipos/custos/cores/visibilidades citados, e o bloco de exemplo passa em `parseTrackList` sem erro (todo marco com tag, data, notas, recurso, praticar e pronto quando).
- **M4 — Tela.** Rota `/tracks/new/ai` (para quem está logado; a regex de visitante do middleware não casa com dois segmentos, então nada mudou lá). `tracks/new.vue` virou `tracks/new/index.vue`. Entradas: um cartão em destaque acima de "Em branco / De um modelo / Colar uma lista" e um botão no vazio de "Minhas trilhas". `/tracks/new?start=paste` abre direto em "Colar uma lista" (link da dica de conexão). A tela tem as duas perguntas (≤ 500 e ≤ 1000), um botão de ditado, a prévia ao vivo (as palavras da pessoa destacadas; recolhida em altura fixa no celular, com "Ver o prompt inteiro"), Copiar, Abrir no Claude / ChatGPT e a dica de conexão. As respostas ficam em estado compartilhado, então trocar de língua não as perde.
- **M5 — Ditado.** Web Speech API (`SpeechRecognition`/`webkitSpeechRecognition`), botão escondido quando o navegador não tem; idioma = língua da interface (`en-US`/`pt-BR`); dita no último campo focado (o objetivo por padrão), com estados de microfone bloqueado, nada ouvido, sem rede e erro genérico. O app não envia nem guarda áudio nem texto (o que o serviço de voz do navegador faz é com o navegador), por isso a política de privacidade não mudou; a tela diz isso numa linha.
- **M6 — Links e o limite de URL.** `https://claude.ai/new?q=` e `https://chatgpt.com/?q=` com `encodeURIComponent`. Até `MAX_PREFILL_URL` = 14.000 caracteres de URL o prompt vai no link; acima disso o botão abre o site sem `q`, copia o prompt e mostra "cole na conversa". Medido em 2026-12-10: o prompt típico dá ~10,5 mil (en) e ~12 mil (pt-BR) caracteres de URL; com as duas respostas no máximo passa de 19 mil e cai no fallback. As bordas dos dois sites aceitaram URLs de até 40 mil caracteres (chatgpt.com 200; claude.ai responde 403 de desafio anti-robô a qualquer tamanho, nunca 414); o teto de 14 mil fica abaixo dos ~16 KB comuns em CDNs. Não verificado: se os apps de fato preenchem o campo com um texto desse tamanho logado.
- **M7 — Conexão.** Mesma fonte de Ajustes › Apps de IA conectados (`auth.oauth.listGrants()`). Com algum app: "Conectado: …, a IA cria a trilha direto". Sem app, com erro ou no modo demo: endereço do MCP com Copiar, link para Ajustes e o lembrete de que sem conexão a IA devolve uma lista para "Colar uma lista".
- **M8 — O que vai para onde.** Nada vai ao servidor do Zero to Hero. O prompt vai para a área de transferência (Copiar) ou na URL do Claude/ChatGPT (Abrir), sempre por ação da pessoa.
