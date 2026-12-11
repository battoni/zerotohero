# Spec — Marcos com conteúdo, "Montar com IA" e trilhas colaborativas

Atualizado: 2026-12-10 · status: **rascunho** (decisões D1–D4 tomadas pelo dono em 2026-12-10)

## Por quê
Hoje um marco é uma linha de checklist: título, tag, data. O dono quer que cada marco carregue **informação de estudo** (notas, links, como praticar), que uma IA monte uma trilha detalhada sob medida para quem quer aprender algo, e que amigos possam colaborar numa trilha, com o dono aprovando.

São três features, nesta ordem, porque cada uma depende da anterior:
1. **Marcos com conteúdo** — notas e recursos (links) em cada marco, no app, no formato de lista e no MCP.
2. **Montar com IA** — um botão que gera um prompt pronto para colar em qualquer IA; a IA entrevista a pessoa, pesquisa e cria a trilha pelo MCP.
3. **Trilhas colaborativas** — o dono convida amigos; eles sugerem, o dono aceita, edita ou recusa.

---

## 1. Marcos com conteúdo

**Proposta (a confirmar):**
- `milestones.notes text` (até ~4.000 caracteres), em Markdown simples (negrito, itálico, listas, links, código). Renderizado com sanitização; nada de HTML cru.
- `milestone_resources`: `title`, `url` (só `https://`), `kind` (`article`, `video`, `course`, `book`, `repo`, `docs`, `certification`, `community`, `tool`), `cost` (`free`, `paid`, `freemium`), `position`. Até 10 por marco.
- `milestones.practice` (como praticar) e `milestones.done_when` (como saber que terminei), texto curto cada um (D2).
- Tela da trilha: o marco abre num painel com as notas e os recursos (ícone por tipo, selo grátis/pago). Editor: área de notas e lista de recursos por marco.
- Formato de lista: linhas indentadas sob o marco viram notas; `> [video, free] Título — https://…` vira recurso. Assim "Colar lista", `get_trail_as_list`, `create_trail` e `update_trail` carregam tudo sem ferramenta nova.
- RLS: mesma visibilidade da trilha; guard de token de IA vale igual (escrita só pelas RPCs).
- Preview e trilha pública mostram as notas e os recursos (é o conteúdo que torna a trilha útil como modelo).

## 2. Montar com IA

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
