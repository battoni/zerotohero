# Spec — Landing nova

Atualizado: 2026-12-10 · status: **construída**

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
| 1 | Hero (`landing-hero`) | O que é, em uma frase, e os dois botões | Um cartão de trilha vivo: os marcos vão sendo riscados um a um, a barra e o anel de progresso enchem, a leitura em números conta, e o marco concluído solta confete e o selo "Marco concluído!". Ciclo longo e calmo |
| 2 | Trilha (`landing-trail`) | Fases, marcos, tags, data alvo e previsão de término pelo seu ritmo | Fases com marcos e tags; a linha do caminho enche, e a previsão ("nesse ritmo você termina por volta de…") aparece com a data |
| 3 | Lista colada (`landing-paste`) | Uma lista em texto puro vira uma trilha inteira; é assim que a saída de uma IA entra | À esquerda, o texto no formato real do parser (`#`, `>`, `##`, `- [x]`, `#tag`, `@data`) digitado linha a linha; à direita, as fases e marcos aparecendo na mesma ordem |
| 4 | Evidência e comemoração (`landing-evidence`) | Concluir um marco com evidência opcional (link, nota, arquivo, certificado) e tempo gasto; cada marco tem festa | A folha de conclusão com as pílulas de evidência, o tempo em minutos e o cartão verde de comemoração com confete |
| 5 | IA (`landing-ai`) | Conecte Claude, ChatGPT ou outro cliente MCP por OAuth: lê, cria, atualiza, conclui e revisa; **nunca apaga** | Um terminal: o pedido em linguagem natural e as chamadas `create_trail`, `get_trail`, `complete_milestone`, `review_trail` aparecendo em sequência; ao lado, a lista fechada de ferramentas com "apagar" riscado |
| 6 | Modelos e amigos (`landing-social`) | Explorar trilhas públicas, usar como modelo (contador de cópias); seguir amigos, feed, trilhas só para amigos | Cartão de trilha pública com "Usar como modelo" e o contador subindo; feed de amigos com o "boa!" acendendo |
| 7 | Compartilhar (`landing-share`) | Perfil público em `/u/<handle>`, link bonito `/u/<handle>/<trilha>`, preview rico no WhatsApp e no Slack, com o texto do cartão editável | Balão de conversa: o link é digitado e o cartão do preview desdobra |
| 8 | Trilhas reais (`landing-showcase`) | Prova social com dado real: trilhas públicas de verdade | Fileira de cartões de trilhas públicas (ver Dados). Some inteira quando não há nenhuma ou a leitura falha |
| 9 | Detalhes (`landing-extras`) | Semana do que você concluiu, tema claro e escuro, inglês e português, grátis, login com Google ou GitHub. E, discreto, "vem aí": marcos mais ricos, prompt "Montar com IA", trilhas colaborativas | Faixa de pílulas; sem animação própria além da entrada |
| 10 | Chamada final (`landing-final`) | Fechamento forte: "o próximo marco é seu" | Bloco grande em `cover-violet` com o marco atual pulsando de leve e o botão principal |

Nada é anunciado sem existir: a lista acima é o que o app faz hoje (spec-mvp, spec-previews, spec-mcp, spec-pretty-urls). Sem depoimento inventado e sem número de usuários.

## Botões
- Principal (`landing-cta` no hero, `landing-final-cta` no fim): deslogado → `/login`; logado → `/tracks` (como hoje).
- Demo (`landing-demo`): só no modo demo e deslogado, entra no demo e vai para `/tracks` (como hoje; os testes e2e dependem dele).

## Dados
- **Trilhas reais (seção 8):** nova rota `GET /api/public/showcase`, lida no SSR com o cliente **anônimo** (publishable key, sem sessão), como o resto de `server/utils/public-read.ts`: até 6 trilhas públicas não arquivadas com ao menos um marco, por cópias e depois pela atualização mais recente, com dono (handle, nome, avatar), progresso e contador de cópias. Nenhuma tabela, policy ou grant novo: as policies `to anon` de `20261210000200_public_read.sql` já cobrem. Cache de borda de 5 minutos. Erro → lista vazia.
- **Modo demo:** não há dado no servidor; a seção usa as trilhas públicas do seed demo (`seed/demo/`, as mesmas do Explorar do demo), fora as do próprio usuário demo.
- Cada cartão leva ao endereço bonito `/u/<handle>/<slug>`, aberto a visitantes.
- O resto das ilustrações é desenho com conteúdo de exemplo, sem se passar por dado real.

## Movimento
- Só CSS e SVG, com `transform`, `opacity`, `clip-path` e `stroke-dashoffset`. Nenhuma biblioteca nova.
- Entradas por rolagem com `IntersectionObserver`: só o que está abaixo da dobra no carregamento espera para entrar; o que já está na tela aparece direto (sem piscar). Sem JS, tudo aparece completo.
- As ilustrações de cada seção começam quando a seção entra na tela e terminam no estado final (tocam uma vez). Só o cartão do hero repete, num ciclo longo.
- **`prefers-reduced-motion: reduce`:** nenhuma animação. O estado padrão de cada elemento, sem animação, é o estado **final** (marcos riscados, barras cheias, textos completos, cartão de preview aberto); a animação só vai do começo até ele. Assim a página fica completa e legível com o movimento desligado.

## Acessibilidade
- Um `h1` (o título do hero), um `h2` por seção, `h3` dentro delas.
- Ilustrações são `aria-hidden="true"`; o que elas mostram está dito no texto da seção. A fileira de trilhas reais é conteúdo de verdade (links com nome).
- Foco visível em todos os links e botões; contraste AA nos dois temas (os tokens já passam; texto sobre as capas é branco).
- Nada depende de hover.

## Desempenho
- Página SSR, sem imagem rasterizada nova, sem fonte nova.
- Ilustrações com tamanho reservado (sem layout shift).
- JS da página: só o observer de entrada e a leitura das trilhas reais.

## Pronto quando
- As 10 seções aparecem em 390px, 1024px e 1440px, nos temas claro e escuro, em inglês e em português, sem texto cortado nem sobreposto.
- Com movimento reduzido, todas as ilustrações mostram o estado final.
- `npm run gates` passa; o e2e do demo cobre: todas as seções renderizam, o botão principal deslogado leva ao login, o demo entra, e movimento reduzido mostra o estado final.
- Meta tags da home continuam as genéricas (cartão padrão).

## Notas da construção (2026-12-10)
- **Componentes** em `app/components/landing/` (`Section`, `Node`, `HeroCard`, `TrailViz`, `PasteViz`, `EvidenceViz`, `AiViz`, `SocialViz`, `ShareViz`, `ShowcaseCard`); a entrada por rolagem em `app/composables/useLandingReveal.ts`; todo o movimento em `app/assets/css/landing.css`, dentro de `@layer components` para que os utilitários do Tailwind (`md:hidden`…) continuem ganhando.
- **A mesma trilha de exemplo** ("Rust para devs backend") atravessa hero, lista colada, evidência, IA e compartilhamento, para a página contar uma história só. É desenho, rotulado como exemplo pelo contexto; não aparece como dado real.
- **Domínio nas ilustrações** (terminal, link e preview) vem do `NUXT_PUBLIC_SITE_URL`, como na prévia do editor; em dev aparece `localhost`.
- **Datas por extenso** nas ilustrações ("14 de março"): o mês curto em pt-BR termina em ponto e brigava com o ponto final da frase de previsão.
- **Botão principal logado** ganhou texto próprio ("Abrir minhas trilhas"); o destino continua `/tracks`.
- **`UiBtn`** ganhou o tamanho `lg`.
- **Testes:** `tests/unit/showcase.test.ts` (montagem da fileira e helpers) e `e2e/landing.spec.ts` (seções em en e pt-BR, CTAs deslogado e logado, 390px sem rolagem lateral, movimento reduzido sem animação e com os estados finais).
