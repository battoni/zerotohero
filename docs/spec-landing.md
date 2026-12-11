# Spec — Landing nova

Atualizado: 2026-12-11 · status: **construída; segunda volta (cursos, estudar junto, IA ampliada, notificações e compartilhar, vitrine com cursos) construída** (decisões L1–L4 do dono e L5–L16 da construção, em "Segunda volta")

## Por quê
O dono (2026-12-10): "A home é simples demais e não tem animação. Quero uma página incrível, com animações. Quem vai usar são, na maioria, desenvolvedores e pessoas muito estudadas que querem se esforçar mais, aprender mais, ser mais produtivas e compartilhar com os amigos. Ela tem que empolgar o visitante a usar e apresentar todas as funcionalidades que temos."

A landing antiga (`app/pages/index.vue`) tinha um título, um desenho parado e quatro cards iguais. Não mostrava a IA, a lista colada, as trilhas públicas, os links bonitos nem a comemoração, que são o que diferencia o app.

## Público e tom
- Desenvolvedores e gente que estuda por conta própria: certificação, linguagem nova, virada de carreira.
- Tom confiante, direto e um pouco brincalhão. Toques de dev de verdade (a lista em texto puro virando trilha, uma IA chamando ferramentas MCP, a leitura de progresso em números), sem fantasia de "hacker".
- Texto escrito nativamente em inglês e em português do Brasil, não traduzido palavra por palavra.

## Ideia central
**A própria página é uma trilha.** Cada seção abre com um marco (o mesmo anel do caminho da trilha, `TrackTrail`) que é riscado com confete quando a seção entra na tela. A última seção é o marco atual, em violeta: "o próximo é seu". O visitante percorre a página como percorreria uma trilha.

## Seções
Todas dentro do container do layout padrão, com o sistema visual do app (tokens de `main.css`, Figtree, capas `cover-<cor>`, cantos de 18–28px, `shadow-soft`, chips preenchidos, abas em pílula). Mono (IBM Plex Mono) só em números e em código (a lista colada e o terminal).

| # | Seção (`data-testid`) | Mensagem | Ilustração e animação |
|---|---|---|---|
| 1 | Hero (`landing-hero`) | O que é, em uma frase: trilhas de marcos que dá para terminar, juntas em cursos, com a IA montando o plano e os amigos junto; e os dois botões | Um cartão de trilha vivo: os marcos vão sendo riscados um a um, a barra e o anel de progresso enchem, a leitura em números conta, e o marco concluído solta confete e o selo "Marco concluído!". Ciclo longo e calmo |
| 2 | Trilha (`landing-trail`) | Fases, marcos, tags, data alvo e previsão de término pelo seu ritmo; cada marco com anotações, links, como praticar e o que conta como feito | Fases com marcos e tags; a linha do caminho enche, e a previsão ("nesse ritmo você termina por volta de…") aparece com a data |
| 3 | Lista colada (`landing-paste`) | Uma lista em texto puro vira uma trilha inteira; é assim que a saída de uma IA entra | À esquerda, o texto no formato real do parser (`#`, `>`, `##`, `- [x]`, `#tag`, `@data`) digitado linha a linha; à direita, as fases e marcos aparecendo na mesma ordem |
| 4 | Evidência e comemoração (`landing-evidence`) | Concluir um marco com evidência opcional (link, nota, arquivo, certificado) e tempo gasto; cada marco tem festa | A folha de conclusão com as pílulas de evidência, o tempo em minutos e o cartão verde de comemoração com confete |
| 5 | Cursos (`landing-courses`) | Juntar as próprias trilhas num curso em ordem, com progresso combinado e o próximo marco; curso público: os outros seguem, usam como modelo (cópia privada do curso e das trilhas que veem) ou pedem para colaborar | O cartão do curso ("Curso · 3 trilhas"): as trilhas entram empilhando na ordem ("Trilha 1, 2, 3"), as barras enchem, o anel combinado vai a 37% (11 de 30), aparece "Próximo: …" e as três formas de participar |
| 6 | IA (`landing-ai`) | Os dois caminhos de "Montar com IA": descrever ou ditar o objetivo, juntar pesquisa e arquivos e mandar para o Claude ou o ChatGPT (a IA devolve uma lista para colar); ou conectar a IA pelo MCP e ela monta a trilha ou o curso sozinha. Lê, cria, atualiza, conclui e revisa; **nunca apaga** | À esquerda, o painel de montar: o objetivo digitado, a onda do ditado, a pesquisa, dois anexos e os três botões numa linha só ("Copiar prompt" vira ícone no estreito). À direita, o terminal: `get_build`, `create_trail`, `create_course`, `complete_milestone` em sequência. Embaixo, a lista fechada do que a IA pode fazer, com "Apagar qualquer coisa" riscado |
| 7 | Estudar junto (`landing-together`) | Explorar trilhas e cursos públicos ou abrir o link de um amigo e escolher como entrar (Seguir, Usar como modelo, Colaborar); colaborar = a mesma trilha, cada um com o próprio progresso lado a lado, sugestões que quem criou aceita, aplausos | A tela de escolha com os três cartões; "Colaborar" é marcado e "Pedir para colaborar" é apertado. Depois, a faixa "Juntos" da mesma trilha: os marcos de Ana e os seus enchendo lado a lado, a sugestão de marco "Aceita" e o "Aplaudido" acendendo |
| 8 | Notificações e compartilhar (`landing-notify`) | O sininho (pedidos de amizade, aplausos, colaboração, lembretes de marco vencido e trilha parada); "Compartilhar" com o link limpo (prévia rica) ou o envio direto para amigos com recado; o quadro de ideias e bugs (votar, comentar, capturas; bug privado) | Três painéis: o sino balança, o contador sobe de 3 para 4 e a notificação nova desliza no topo; a folha de compartilhar com "Copiar link" → "Copiado", dois amigos marcados, "Enviar para 2 amigos" e "Enviado para 2 amigos."; o quadro com o voto subindo de 41 para 42 e um relato de bug com captura, "Só você e a equipe veem" |
| 9 | Trilhas e cursos reais (`landing-showcase`) | Prova social com dado real: trilhas e cursos públicos de verdade | Fileira de até 6 cartões, misturando trilhas e cursos (ver Dados); o curso leva o selo "Curso · N trilhas". Some inteira quando não há nenhum ou a leitura falha |
| 10 | Detalhes (`landing-extras`) | Notas, links e prática em cada marco; ditado; sua semana num relance; links limpos com prévia; perfil público em `/u/voce`; tema claro e escuro; português e inglês; grátis; login com Google ou GitHub. Só o que existe: sem "vem aí" | Faixa de pílulas; sem animação própria além da entrada |
| 11 | Chamada final (`landing-final`) | Fechamento forte: "o próximo marco é seu" | Bloco grande em `cover-violet` com o marco atual pulsando de leve e o botão principal |

Nada é anunciado sem existir: a lista acima é o que o app faz hoje (spec-mvp, spec-previews, spec-mcp, spec-pretty-urls, spec-ai-trails, spec-ai-builds, spec-courses, spec-join, spec-notifications, spec-ideas). Sem depoimento inventado e sem número de usuários.

## Botões
- Principal (`landing-cta` no hero, `landing-final-cta` no fim): deslogado → `/login`; logado → `/tracks` (como hoje).
- Demo (`landing-demo`): só no modo demo e deslogado, entra no demo e vai para `/tracks` (como hoje; os testes e2e dependem dele).

## Dados
- **Trilhas e cursos reais (seção 9):** `GET /api/public/showcase`, lida no SSR com o cliente **anônimo** (publishable key, sem sessão), como o resto de `server/utils/public-read.ts`. Trilhas: públicas, não arquivadas, com ao menos um marco, por cópias e depois pela atualização mais recente, com dono (handle, nome, avatar), progresso e contador de cópias. Cursos: públicos, pela atualização mais recente; `course_trails()` chamada como anônimo devolve só as trilhas públicas e não arquivadas de cada um (K2, K19), e delas saem **só a contagem e o progresso**, nunca título. Curso sem marco visível fica de fora. A fileira mistura (`mixShowcase`): até 6, no máximo 2 cursos (mais só quando faltam trilhas), alternando a partir de uma trilha. Nenhuma tabela, policy, grant ou função nova: as policies `to anon` de `20261210000200_public_read.sql` e `20261211000200_courses.sql` já cobrem. Cache de borda de 5 minutos. Erro em uma metade → só a outra; nas duas → lista vazia.
- **Modo demo:** não há dado no servidor; a seção usa o seed demo (`seed/demo/`): as trilhas públicas do Explorar do demo e os cursos públicos (`showcaseCourses()`, só do repositório demo), fora os do próprio usuário demo. O seed ganhou um curso público da Lu ("Frontend, the long game", com a trilha de Vue), para haver curso de outra pessoa.
- Cada cartão leva ao endereço bonito, aberto a visitantes: `/u/<handle>/<slug>` (trilha) ou `/u/<handle>/c/<slug>` (curso).
- O resto das ilustrações é desenho com conteúdo de exemplo, sem se passar por dado real.

## Movimento
- Só CSS e SVG, com `transform`, `opacity`, `clip-path` e `stroke-dashoffset`. Nenhuma biblioteca nova.
- Entradas por rolagem com `IntersectionObserver`: só o que está abaixo da dobra no carregamento espera para entrar; o que já está na tela aparece direto (sem piscar). Sem JS, tudo aparece completo.
- As ilustrações de cada seção começam quando a seção entra na tela e terminam no estado final (tocam uma vez). Só o cartão do hero repete, num ciclo longo.
- **`prefers-reduced-motion: reduce`:** nenhuma animação. O estado padrão de cada elemento, sem animação, é o estado **final** (marcos riscados, barras cheias, textos completos, cartão de preview aberto); a animação só vai do começo até ele. Assim a página fica completa e legível com o movimento desligado.

## Acessibilidade
- Um `h1` (o título do hero), um `h2` por seção, `h3` dentro delas.
- Ilustrações são `aria-hidden="true"`; o que elas mostram está dito no texto da seção. A fileira de trilhas e cursos reais é conteúdo de verdade (links com nome; no curso, o selo "Curso · N trilhas" também descreve o link).
- Foco visível em todos os links e botões; contraste AA nos dois temas (os tokens já passam; texto sobre as capas é branco).
- Nada depende de hover.

## Desempenho
- Página SSR, sem imagem rasterizada nova, sem fonte nova.
- Ilustrações com tamanho reservado (sem layout shift).
- JS da página: só o observer de entrada e a leitura das trilhas e cursos reais.

## Pronto quando
- As 11 seções aparecem em 390px, 1024px e 1440px, nos temas claro e escuro, em inglês e em português, sem texto cortado nem sobreposto.
- Com movimento reduzido, todas as ilustrações mostram o estado final.
- `npm run gates` passa; o e2e do demo cobre: todas as seções renderizam, o botão principal deslogado leva ao login, o demo entra, e movimento reduzido mostra o estado final.
- Meta tags da home continuam as genéricas (cartão padrão).

## Notas da construção (2026-12-10)
- **Componentes** em `app/components/landing/` (`Section`, `Node`, `HeroCard`, `TrailViz`, `PasteViz`, `EvidenceViz`, `CoursesViz`, `AiViz`, `TogetherViz`, `NotifyViz`, `ShowcaseCard`; `SocialViz` e `ShareViz` saíram na segunda volta); a entrada por rolagem em `app/composables/useLandingReveal.ts`; todo o movimento em `app/assets/css/landing.css`, dentro de `@layer components` para que os utilitários do Tailwind (`md:hidden`…) continuem ganhando.
- **A mesma trilha de exemplo** ("Rust para devs backend") atravessa hero, lista colada, evidência, IA e compartilhamento, para a página contar uma história só. É desenho, rotulado como exemplo pelo contexto; não aparece como dado real.
- **Domínio nas ilustrações** (terminal, link e preview) vem do `NUXT_PUBLIC_SITE_URL`, como na prévia do editor; em dev aparece `localhost`.
- **Datas por extenso** nas ilustrações ("14 de março"): o mês curto em pt-BR termina em ponto e brigava com o ponto final da frase de previsão.
- **Botão principal logado** ganhou texto próprio ("Abrir minhas trilhas"); o destino continua `/tracks`.
- **`UiBtn`** ganhou o tamanho `lg`.
- **Testes:** `tests/unit/showcase.test.ts` (montagem da fileira e helpers) e `e2e/landing.spec.ts` (seções em en e pt-BR, CTAs deslogado e logado, 390px sem rolagem lateral, movimento reduzido sem animação e com os estados finais).

## Segunda volta (2026-12-11)
Depois da landing, entraram no app cursos, "Montar com IA" com pesquisa, arquivos e ditado, a escrita de cursos pela IA, a tela de escolha do link (trilha e curso), a colaboração, o sininho, o "Compartilhar" e o quadro de ideias e bugs. A página foi atualizada para mostrar tudo isso sem inchar.

### Decisões do dono
| | Decisão |
| --- | --- |
| L1 | Seções novas, cada uma um marco da trilha da página, no mesmo sistema visual: **Cursos**, **Estudar junto** (tela de escolha + trilha colaborativa), **IA ampliada** (a seção existente, não uma duplicada) e **Notificações e compartilhar** (sininho, "Compartilhar", quadro de ideias). Fundir ou reordenar para a página não inchar. |
| L2 | "Detalhes" sem o "vem aí" (marcos ricos, "Montar com IA" e colaboração já existem); só funcionalidades reais e pequenas. |
| L3 | A vitrine mostra trilhas **e** cursos públicos reais: até 6, misturados, curso marcado (selo + número de trilhas), link para o endereço bonito; some quando não há; só leitura anônima; demo usa o seed. Nunca item privado ou só de amigos, nem título de trilha privada de um curso público. |
| L4 | O hero pode cobrir trilhas e cursos; mesmo tom, texto nativo nas duas línguas. |

### Decisões da construção
| | Decisão | Por quê |
| --- | --- | --- |
| L5 | **11 seções**, nesta ordem: hero, trilha, lista colada, evidência, **cursos**, IA, **estudar junto**, **notificações e compartilhar**, vitrine, detalhes, final. A história: montar a trilha → concluir → agrupar → a IA monta as duas coisas → gente junto → ficar por dentro e espalhar → prova real. | Cursos vêm antes da IA porque a IA também monta curso (`create_course`); estudar junto e compartilhar vêm depois de existir o que compartilhar. |
| L6 | **"Modelos e amigos" (antiga 6) foi fundida em "Estudar junto"**: explorar, usar como modelo e seguir agora são os três cartões da tela de escolha, mais a colaboração. O feed de amigos com aplauso virou o "Aplaudido" na faixa "Juntos" e o aviso de aplauso no sininho. | As duas falavam de usar a trilha de outra pessoa; a tela de escolha é como o app apresenta isso hoje. |
| L7 | **"Compartilhar" (antiga 7) foi fundida em "Notificações e compartilhar"**: o link limpo e a prévia rica estão no texto e na folha de "Compartilhar"; o perfil público e a prévia ficaram como pílulas em "Detalhes". O balão de conversa com a prévia desdobrando saiu. | O "Compartilhar" de hoje é o diálogo (copiar link ou mandar para amigos), e o amigo recebe o envio pelo sininho: as duas coisas contam a mesma história. |
| L8 | A lista colada (3) **continua** separada da IA. | É o caminho sem conexão, que funciona com qualquer IA ou à mão; a seção da IA só aponta para ele ("a IA responde com uma lista para você colar"). |
| L9 | **A IA mostra os dois caminhos lado a lado**, cada um com uma legenda honesta: "Sem conexão? A IA responde com uma lista para você colar." / "Conectada pelo MCP? Ela monta para você." A lista do que a IA pode fazer cita cursos e a pesquisa salva; "Apagar qualquer coisa" continua riscado. O ditado aparece como a onda no botão do microfone e no texto. | O `?q=` do Claude/ChatGPT só abre a conversa com o prompt; sem conexão, quem cria a trilha é a pessoa, colando a lista. As ferramentas da ilustração (`get_build`, `create_trail`, `create_course`, `complete_milestone`) existem em `server/mcp/tools.ts`. |
| L10 | **Botões "Claude" e "ChatGPT"** da ilustração usam o nome curto (`aiBuild.openShort`), numa linha só, e "Copiar prompt" vira ícone abaixo de 640px, como no B1. O laranja do Claude é escurecido (`#B5583A`) para o texto branco passar AA. | Mesmo comportamento da tela real; contraste garantido (o painel é noturno nos dois temas). |
| L11 | **Os textos das ilustrações vêm das chaves do próprio app** quando a coisa existe na tela (`join.*`, `share.*`, `notifications.kind.*`, `ideas.*`, `collab.*`, `aiBuild.*`), com nomes e trilhas de exemplo; só o conteúdo de exemplo é chave nova (`landing.*`). | O que a página mostra é o que a pessoa vai ver, nas duas línguas, sem texto que envelhece separado. |
| L12 | **A mesma história continua**: o curso de exemplo ("Virar dev backend") começa pela trilha de Rust do hero (8 de 12) e o "Próximo" é o marco atual dela ("Publicar uma API com Axum"); a IA cria a trilha e depois o curso com esse nome; a colaboração e o envio são da mesma trilha. | Uma história só, do primeiro marco ao curso. |
| L13 | **Vitrine: no máximo 2 cursos**, alternando a partir de uma trilha; cursos completam quando faltam trilhas e vice-versa (`mixShowcase`). Cursos pela atualização mais recente (curso não tem contador de cópias). Cada metade tem a própria leitura e falha sozinha. | Trilhas continuam o grosso da prova social; dois cursos mostram que eles existem sem tomar a fileira. |
| L14 | **Selo do curso**: "Curso · N trilhas" em pílula violeta abaixo da capa, com N = trilhas que um visitante vê; o mesmo texto vai em `aria-describedby` do link. O cartão de curso não mostra cópias. | Distinguir curso de trilha sem depender de cor, e sem contar trilha escondida (K2). |
| L15 | **Demo**: curso público da Lu no seed, sem mudar `DEMO_STATE_VERSION` (um estado salvo de antes não ganha o curso; a vitrine é lida no SSR, que parte sempre do seed). `showcaseCourses()` só existe no repositório demo (`DemoRepository`), não no contrato. | Mostrar um curso de outra pessoa no demo sem refazer o estado de quem já usa o demo. |
| L16 | **Grades das ilustrações com coluna `minmax(0, 1fr)`** desde o celular. | A coluna implícita (`auto`) crescia até o conteúdo sem quebra (URL, botões em linha) e criava rolagem lateral em 390px. |

### Testes
- `tests/unit/showcase.test.ts`: `shapeShowcase` com `kind`, `shapeShowcaseCourses` (só conta o que a leitura anônima devolveu, descarta curso sem marco ou sem dono), `mixShowcase` (alternância, teto de cursos, preenchimento) e `showcaseCourses()` do demo (curso da Lu para o Alex; como Rafa, o curso do Alex conta só a trilha pública e não cita a de Python).
- `e2e/landing.spec.ts`: as 11 seções em en e pt-BR, um `h2` por seção, vitrine com trilha e curso (o do demo leva a `/u/luiza/c/frontend-the-long-game`, com o selo; o do próprio usuário não aparece), sem rolagem lateral em 390px, e com movimento reduzido os estados finais das seções novas (anel do curso em 37%, notificação nova visível, contadores no último valor, linhas do terminal visíveis).
