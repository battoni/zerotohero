# Zero to Hero — Roadmap pós-MVP

Atualizado: 2026-12-11 · status: **Fase 1 concluída** (no ar, login Google e GitHub testados) · em construção: preview de link (4.1, antecipada) e MCP (novo)

O MVP da `docs/spec-mvp.md` está pronto. Daqui em diante o produto cresce por fases. Cada item, ao começar, detalha na spec o que muda no modelo de dados, nas telas e nos testes. Esta página guarda a ordem, as decisões já tomadas e o que ainda precisa ser decidido.

**Ordem:** lançar primeiro. Cada fase seguinte já sobe para produção e pode ser testada por outras pessoas.

---

## Fase 1 — Lançamento

### 1.1 Deploy e domínio
- Vercel, em **`zerotohero.battoni.dev`**.
- Variáveis conforme a spec §8. `NUXT_SUPABASE_SECRET_KEY` só em runtime.
- Um checklist de deploy na spec, do projeto zerado ao primeiro login.
- Páginas `/privacidade` e `/termos`, exigidas pelo Google para publicar a tela de consentimento.
- **Pronto quando:** o build de produção roda na Vercel, `/` e `/pt-BR` respondem no domínio, e o CI continua verde.

### 1.2 OAuth Google e GitHub
- Os dois apps de OAuth, os provedores habilitados no Supabase e as redirect URLs `<site>/confirm` e `<site>/pt-BR/confirm`, em local e em produção.
- **Pronto quando:** as duas contas entram, fazem o onboarding e voltam no idioma certo, em produção.

---

## Fase 2 — Base técnica
Vem antes das features porque elas mexem nos mesmos pontos.

### 2.1 Validação unificada
- Hoje os limites e as regras (tamanhos, 20 fases, 200 marcos, datas) se repetem no parser, no editor, no repositório demo e no SQL.
- Uma fonte só em `shared/`, usada pelo parser, pelo editor e pelo demo, e um teste que confere os mesmos números nas `check` do SQL.
- **Pronto quando:** mudar um limite é mudar um arquivo e uma migration, e o teste acusa se os dois divergirem.

### 2.2 Paridade demo × Supabase
- Os dois modos devolvem os mesmos códigos de erro.
- As abas do modo demo não sobrescrevem o estado uma da outra: sincronizar via evento `storage` ou avisar e recarregar.

### 2.3 Bugs pequenos
- Ordem das trilhas no perfil.
- O contador de cópias de um modelo não diminui quando a cópia é apagada.

### 2.4 Testes contra o Supabase real
- Uma suíte de contrato roda o repositório Supabase contra um banco de verdade, com auth, RLS, RPCs e Storage, além do PGlite.
- **Pré-requisito a decidir:** Supabase local exige Docker (ou OrbStack). A alternativa é um segundo projeto na nuvem só para testes.

---

## Fase 3 — Marco e trilha
Um desenho só para os itens 3.1–3.3: uma migration coerente, o formato de lista estendido e o editor atualizado, sempre em ida e volta pelo parser e pelo serializador.

### 3.1 Checklist no marco
- Sub-itens marcáveis dentro do marco, com progresso (`3/18`) no caminho da trilha.
- **Formato de lista:** item indentado sob o marco (`  - [ ] passo`).
- **A decidir no desenho:** concluir todos os sub-itens conclui o marco, ou só sugere concluir?

### 3.2 Notas e links
- Uma descrição curta e links de material em cada marco. Vão junto quando alguém usa a trilha como modelo.

### 3.3 Campos opcionais
- Extensões do marco que não viram tela própria: tempo estimado, custo e um link de referência (prova, voucher, curso).
- **A decidir no desenho:** a lista final de campos e como aparecem no formato de lista.

### 3.4 Exportar como lista
- Botão na trilha que gera o texto no formato de lista, via `toTrackList`, para copiar ou baixar em `.md`.
- Inclui checklist, notas e campos opcionais.

---

## Fase 4 — Páginas públicas e desempenho

### 4.1 SSR com dados — antecipada, em construção (`docs/spec-previews.md`)
- Trilha pública e perfil renderizados no servidor, com título, descrição e `og:image` para o preview de link, e indexáveis.
- As telas privadas continuam carregando no cliente.

### 4.2 Bundle
- Tirar o supabase-js (~48 KB gz) do bundle do modo demo, carregando o módulo conforme o modo.
- Hospedar Figtree e IBM Plex Mono no próprio app, em vez do Google Fonts.

---

## Fase 5 — Social

### 5.1 Comentários
- Comentar nas atividades do feed e nas trilhas públicas.
- Cada pessoa apaga o próprio comentário; o dono da trilha apaga qualquer um na trilha dele.
- Leitura segue `can_view_track` e `can_view_activity`.

### 5.2 Notificações (só in-app) — construída (`docs/spec-notifications.md`)
- Sininho no cabeçalho com contador, painel (popover no computador, folha no celular) e a página `/notifications` com filtro e páginas. Sem e-mail e sem push (a tabela já guarda tipo + payload para eles).
- **Eventos:** amizade (pedido, aceite), aplauso, seguir, usar como modelo, convite, pedido para colaborar (a recusa nunca é avisada), sugestão recebida/aceita/recusada, marco de colaborador. Nascem no banco, por triggers, na mesma transação do evento; os barulhentos se agrupam.
- **Lembretes:** marco vencido e trilha parada há 14 dias, gerados pelo `/api/tick` (hoje diário) em lote limitado. Mudou em relação ao previsto aqui: o vencido vira notificação no tick, não cálculo na leitura.
- **Compartilhar** (N20–N25): botão no cabeçalho da trilha e do curso com "Copiar link", "Compartilhar via…" e "Enviar para amigos" (aviso no sino, só para quem consegue ver, dedupe de 24 h, até 50 por hora).
- Comentários (5.1) e o quadro de ideias ganham tipos próprios quando chegarem (os do quadro já estão reservados).

### 5.2b Ideias e bugs — construída (`docs/spec-ideas.md`)
- Quadro `/ideas`: ideias públicas para quem está logado (votar, comentar), relatos de bug privados (só quem relatou e os admins), com capturas de tela num bucket privado e explicação ditada pelo Groq.
- O admin (o dono, em `app_admins`) muda a situação com nota, responde oficialmente, unifica duplicadas e esconde spam. Avisos no sininho com os tipos reservados.
- **Falta:** aplicar a migration `20261211000800_ideas.sql` no Supabase hospedado e cadastrar o dono como admin (checklist na spec).

### 5.3 Trilha com vários donos
- Convidar pessoas para editar a trilha e concluir marcos.
- **A decidir no desenho:** papéis (dono × editor), se a conclusão é da trilha ou de cada pessoa, e o que acontece quando o dono sai.

---

## Fase 6 — IA

### 6.0 Conectar uma IA (MCP) — em construção (`docs/spec-mcp.md`)
- Servidor MCP remoto com OAuth do Supabase: a pessoa conecta o Claude (ou outra IA) e cria, edita, conclui marcos e pede opinião sobre as trilhas. Nunca apaga.

### 6.0b Montar com IA, segunda volta — construída (`docs/spec-ai-builds.md`)
- Pesquisa e arquivos guardados com a montagem, "Sobre mim" privado no perfil, ditado pela Groq e montagens salvas em "Minhas trilhas", ligadas à trilha que nasce delas. A IA conectada lê tudo por `get_build`.

### 6.0c Cursos — construída (`docs/spec-courses.md`)
- Um curso agrupa várias trilhas da própria pessoa, em ordem, com progresso combinado, página, endereço bonito `/u/<handle>/c/<slug>` e prévia de link. Abas Trilhas | Cursos em "Minhas trilhas". IA conectada só lê (`list_my_courses`, `get_course`).

### 6.0d Tela de escolha do link compartilhado — construída (`docs/spec-join.md`)
- Quem abre a trilha de outra pessoa escolhe, na primeira visita, entre Seguir, Usar como modelo e Colaborar (pedido que a dona aprova; aceitar um não amigo também cria a amizade), ou só olha. A escolha fica guardada; "Formas de participar" no cabeçalho reabre. Visitante escolhe, entra e volta com a escolha feita.
- Cursos (seção "Cursos" da spec): a mesma tela para o link de um curso. Seguir o curso segue as trilhas visíveis e as acrescentadas depois; usar como modelo copia o curso e as trilhas visíveis; colaborar é um pedido só, que põe a pessoa em todas as trilhas do curso.

### 6.1 Gerador de perguntas
- Gera perguntas de revisão ou de simulado a partir dos marcos, das notas e do checklist de uma trilha.
- **Decidido:** a pessoa traz a própria chave da API do Claude. O app não paga o uso.
- **Proposta de desenho:** a chave fica só no navegador da pessoa e a chamada vai direto do navegador à API, então o servidor do app nunca vê a chave. Precisa ser confirmada no início do item, junto com o modelo padrão e o formato das perguntas.

---

## Fora do roadmap por enquanto
- Notificação por e-mail ou push. Pode voltar depois da 5.2, se o in-app provar valor.
