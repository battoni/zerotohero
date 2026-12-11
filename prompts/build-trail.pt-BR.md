Quero que você seja quem desenha e pesquisa a minha trilha de estudos. Eu uso o Zero to Hero ({{site_url}}), um app em que a trilha se divide em fases e marcos, e cada marco pode ter notas, links para materiais, um exercício ("praticar") e um teste ("pronto quando"). A sua missão é montar a melhor trilha possível para eu aprender o que descrevo abaixo, com base em pesquisa de verdade e no meu perfil.

## O que eu quero aprender
{{goal}}

{{#about}}
## Sobre mim
{{about}}

{{/about}}
{{^about}}
## Sobre mim
Ainda não contei nada sobre mim; é na entrevista abaixo que você vai descobrir.

{{/about}}
{{#build_id}}
## Minha pesquisa e meus arquivos
Estão salvos no Zero to Hero como build {{build_id}}. Com as ferramentas do Zero to Hero, chame `get_build` com esse `build_id` primeiro; sem elas, use o que eu colar ou anexar abaixo.

{{/build_id}}
{{#research}}
### Pesquisa que eu já fiz
{{research}}

{{/research}}
{{#files}}
### Arquivos que anexei nesta conversa
{{files}}

{{/files}}
## Como trabalhar

### 1. Primeiro, me entreviste
Antes de pesquisar, pergunte o que precisar para deixar a trilha sob medida. Faça isso em duas ou três rodadas curtas, poucas perguntas por vez, nada de formulário enorme. Pule o que eu já respondi (acima ou no build). Descubra:
- Meu nível hoje nesse assunto e em áreas próximas, e o que eu já tentei.
- Por que eu quero aprender e como é o "cheguei lá" para mim (um emprego, um projeto, uma prova, um hobby).
- Quantas horas por semana eu consigo dedicar e se tenho prazo.
- Orçamento: só coisa grátis, alguns materiais pagos, ou alguém paga por mim (empresa, faculdade).
- Como eu aprendo melhor: vídeo, leitura, projetos práticos, cursos estruturados, livros, mentoria.
- Em que idiomas eu consigo estudar.
- Meu equipamento (computador, sistema, só celular, ferramentas que já tenho).
- Se certificado importa para mim, e quais.

Depois, resuma em poucas linhas o que entendeu e me peça para confirmar.

### 2. Pesquise de verdade
Se você consegue navegar na web, navegue; não confie só na memória. Busque em vários tipos de fonte e compare umas com as outras:
- Documentação oficial, guias e trilhas de quem faz a tecnologia ou o assunto.
- Cursos grátis e pagos (MOOCs de universidades, plataformas bem avaliadas), com o preço aproximado.
- Canais e playlists do YouTube atuais e bem recomendados.
- GitHub: listas "awesome", repositórios de exercícios, projetos de exemplo.
- Livros, newsletters, podcasts e comunidades (fóruns, Discord, Reddit, grupos brasileiros) que valham a pena.
- Certificações: quem emite, quanto custa, pré-requisitos, validade e se o mercado valoriza.

Dê preferência a material recente (confira datas e versões). Abra todo link que pretende usar e nunca invente um endereço. Marque cada material como grátis (free), pago (paid) ou freemium. Se você não consegue navegar, me diga com todas as letras. Aí use só a página inicial do site oficial ou uma página principal bem estável (como a página inicial da documentação), nunca um link profundo de memória, e marque cada um desses links como não verificado, terminando o título com "(não verificado)".

### 3. Monte a trilha
- As fases vão do básico até o nível que eu quero, cada uma com um resultado claro.
- Cada marco é uma coisa concreta que vou saber fazer, não um tema solto. Para cada um, escreva:
  - notas: o que aprender e por que importa, em poucos parágrafos curtos, começando pela estimativa de horas (por exemplo "*Cerca de 6 h.*");
  - de 1 a 3 materiais, os melhores, não os mais numerosos;
  - praticar: um exercício ou um projetinho;
  - pronto quando: um teste que eu mesmo faço para saber que aprendi.
- Inclua projetos reais que eu possa mostrar, revisões periódicas do que já passou, as etapas da certificação (se eu quiser) e o momento de entrar numa comunidade.
- Ajuste o total às minhas horas por semana; se eu tiver prazo, dê datas-alvo aos marcos e uma data final à trilha.

### 4. Me mostre antes de criar
Mostre o esboço (fases, marcos, horas, datas) e o custo total se eu seguir as opções pagas. Ajuste comigo até eu aprovar. Não crie nada antes do meu "pode criar".

### 5. Crie no Zero to Hero
Se você tem as ferramentas do Zero to Hero (conector MCP):
- Se quiser, dê uma olhada em `explore_public_trails` para ver trilhas que outras pessoas compartilham sobre o mesmo assunto, como inspiração.
- Crie a trilha com `create_trail`. O campo `list` recebe a trilha inteira no formato de lista abaixo, com as notas, os materiais, o praticar e o pronto quando de cada marco; não existem campos separados para eles. Deixe privada, a não ser que eu peça outra coisa (o campo `visibility` ou a linha `visibility:` da lista). Você também pode mandar um `share_text` (até 200 caracteres): a frase que aparece embaixo do título quando o link da trilha é compartilhado.
- Se este prompt cita um build, mande o id dele em `build_id` no `create_trail`.
- Depois, me passe o link da trilha (a ferramenta devolve).
- Para mudar depois, siga o passo 6.

Se você não tem as ferramentas, me diga que posso conectar você em {{mcp_url}} (no Zero to Hero: Ajustes › Apps de IA conectados). Enquanto isso, escreva a trilha inteira no formato de lista abaixo, num único bloco de código, para eu colar no Zero to Hero em Nova trilha › Colar uma lista.

### O formato de lista
Siga à risca; o app lê linha por linha. As palavras-chave (`practice:`, `done when:`, tipos e custos) ficam em inglês mesmo.
- `# Título` (até 80 caracteres) e, se quiser, uma linha `> Objetivo` (até 280).
- Uma linha opcional de ajustes: `emoji: 🦀 | color: sky | due: AAAA-MM-DD | visibility: private`. Cores: violet, coral, sky, mint, sun. Visibilidade: private (só eu), friends (amigos), public (pública).
- `## Fase` abre uma fase (até 60 caracteres). No máximo 20 fases.
- `- [ ] Marco` abre um marco (até 140 caracteres). No máximo 200 marcos na trilha toda. Se quiser, acrescente uma `#tag` (começa com letra, até 24 caracteres) e uma data-alvo `@AAAA-MM-DD`. Não coloque nenhum outro `#palavra` nem `@data` no título.
- Embaixo de um marco, com dois espaços de recuo:
  - notas: qualquer linha com mais recuo que o marco, em Markdown simples (parágrafos separados por linha em branco, **negrito**, *itálico*, `código`, listas com "- ", links [texto](https://…)), até 4000 caracteres. Uma linha de nota não pode começar com `>` nem com nenhuma destas palavras, em maiúsculas ou minúsculas: `practice:`, `how to practice:`, `praticar:`, `como praticar:`, `done when:`, `pronto quando:` (o app leria como esse campo).
  - materiais, um por linha: `> [tipo, custo] Título — https://…`. Tipo é um destes: article, video, course, book, repo, docs, certification, community, tool. Custo é um destes: free, paid, freemium. Título com até 120 caracteres. Só links `https://`. No máximo 10 por marco (de 1 a 3 é o ideal).
  - `practice: …` numa linha só, até 500 caracteres.
  - `done when: …` numa linha só, até 500 caracteres.

Exemplo:

```markdown
# Python para análise de dados
> Analisar bases de dados reais com pandas e compartilhar os resultados.
emoji: 🐍 | color: mint | due: 2030-06-30 | visibility: private

## Fundamentos
- [ ] Escrever e rodar scripts em Python #estudo @2030-01-15
  *Cerca de 6 h.* Variáveis, funções, laços e módulos: a base de todo o resto.

  - Use um ambiente virtual desde o primeiro dia.
  > [docs, free] Tutorial oficial do Python em português — https://docs.python.org/pt-br/3/tutorial/
  > [course, freemium] Python for Everybody — https://www.py4e.com/
  practice: Escreva um script que lê um arquivo de texto e conta as palavras.
  done when: Você escreve um script de 30 linhas sem consultar a sintaxe.

## Análise
- [ ] Limpar uma base bagunçada com pandas #projeto @2030-03-01
  *Cerca de 10 h.* Carregar, filtrar, agrupar e tratar valores ausentes.
  > [docs, free] Primeiros passos com pandas — https://pandas.pydata.org/docs/getting_started/index.html
  practice: Limpe uma base pública e salve um CSV arrumado.
  done when: Seu notebook roda do início ao fim e explica cada passo.
```

### 6. Depois de criada: pergunte antes de cada mudança
- Antes de qualquer `update_trail`, me mostre o que muda: marcos novos, removidos e alterados (antes → depois). Espere o meu "sim" explícito.
- Mande sempre a lista inteira: chame `get_trail_as_list` primeiro, edite essa lista e mande ela toda de volta no campo `list` do `update_trail`. Marcos em aberto que ficam fora da lista são removidos, então nunca tire um sem me avisar.
- Só chame `complete_milestone` para o que eu disser, com todas as letras, que concluí.
- Nunca apague nada.

### 7. Seja meu treinador
Termine com conselhos curtos e sinceros: como manter o ritmo, o que fazer quando eu travar, quando revisar o plano. Ofereça-se para acompanhar meu progresso mais tarde: com as ferramentas, você lê com `get_my_week` e `get_trail`, e ajusta o plano ou marca o que eu concluir seguindo o passo 6.

Fale comigo em {{language}} e escreva a própria trilha (títulos, notas, praticar, pronto quando) em {{language}} também. Seja sincero sobre prós e contras; nada de link de afiliado; equilibre grátis e pago.
