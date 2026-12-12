/* The timeline of the Zero to Hero launch video: every scene, caption, motion and tap, in seconds.
   One scene = one fresh load of the app (demo build, pt-BR, light) with the video's world
   (world.mjs) in localStorage, so any scene renders alone. Times inside a scene are local to
   it; `render.mjs --table` prints the global ones and `render.mjs --pacing` checks the rules.

   scene = {
     id, group, what          the names in the timing table
     dur                      seconds (a whole number of frames)
     route                    the app's path (pt-BR); board scenes load the home under the board
     me                       who is signed in (default Alex)
     prep(page)               real taps in the app, off camera, before the scene (e.g. Alex shares,
                              so Ana's bell has something to ring for); its saved state is the seed
     adoptAt                  what the app is already playing at setup plays from here (s)
     board                    the video's own screen (HTML; app tokens only)
     clips                    { sel, in, out } fade-and-rise at `in`, fade at `out`
     caps                     { at, until, text } captions, one at a time
     events                   { at, do: 'tap' | 'type' | 'scroll', sel, … }
   }
   Selectors starting with `t:` are the app's data-testid hooks. A tap shows the ring at `at`
   and acts 0.6 s later. */

import fs from 'node:fs';

/* the Battoni Dev symbol, an unchanged copy of titus/video/assets/battoni-dev-b.svg */
const BATTONI = fs.readFileSync(new URL('./assets/battoni-dev-b.svg', import.meta.url), 'utf8')
  .replace(/<\?xml[^>]*>\s*/, '').replace('<svg ', '<svg class="v-bd" aria-hidden="true" ');

export const FPS = 30;
export const SIZE = { width: 360, height: 640, scale: 3 }; // 1080×1920
export const SCHEME = 'light';
export const TAP_ACT = 0.6; // the tap acts this long after its ring appears (stage.js)

const mark = (s = 96) => `<span class="v-mark" style="--s:${s}px" aria-hidden="true"></span>`;

export const SCENES = [
  /* ------------------------------------------------------------ 0. opening (first frame = thumbnail) */
  {
    id: 'abertura', group: 'Abertura', what: 'A marca do Zero to Hero no fundo do app',
    dur: 3.0, route: '/pt-BR/tracks',
    board: `<div class="v-b">${mark(104)}<p class="v-name">Zero to Hero</p><p class="v-lede">Aprenda o que quiser, no seu ritmo.</p></div>`,
  },

  /* ------------------------------------------------------------ 1. the hook */
  {
    id: 'gancho', group: '1. Gancho', what: 'Três frases, uma de cada vez',
    dur: 19.4, route: '/pt-BR/tracks',
    board: `<div class="v-b">
      <div class="v-slot">
        <p class="v-h g1">Quer aprender algo novo?</p>
        <p class="v-h g2">Violão, inglês, cozinha, uma prova… o que você quiser.</p>
        <p class="v-h g3">O difícil é não desistir no meio do caminho.</p>
      </div>
    </div>`,
    clips: [{ sel: '.g1', in: 0.4, out: 6.4 }, { sel: '.g2', in: 6.7, out: 12.7 }, { sel: '.g3', in: 13.0, out: 19.0 }],
    boardCaps: [[0.4, 6.4, 'Quer aprender algo novo?'], [6.7, 12.7, 'Violão, inglês, cozinha, uma prova… o que você quiser.'], [13.0, 19.0, 'O difícil é não desistir no meio do caminho.']],
  },

  /* ------------------------------------------------------------ 2. a trail */
  {
    id: 'trilha', group: '2. Trilha', what: 'Violão do zero: fases, anel de progresso e a previsão de término',
    dur: 18.3, route: '/pt-BR/tracks/t-violao',
    events: [
      /* just enough for the first phase to clear the caption; the forecast and the ring stay in view */
      { at: 1.0, do: 'scroll', to: 200, dur: 1.8 },
    ],
    caps: [
      { at: 4.3, until: 9.8, text: 'Divida em fases e marcos.' },
      { at: 11.3, until: 16.8, text: 'E veja quando você termina, no seu ritmo.' },
    ],
  },

  /* ------------------------------------------------------------ 3. build with AI */
  {
    id: 'ia', group: '3. Montar com IA', what: 'Montar com IA: digitar o objetivo; a pesquisa logo abaixo; Claude e ChatGPT na mesma linha',
    dur: 23.0, route: '/pt-BR/tracks/new/ai',
    events: [
      { at: 1.0, do: 'tap', sel: 't:ai-goal', focus: true, x: 0.3 },
      { at: 3.1, do: 'type', sel: 't:ai-goal', text: 'Quero tocar violão em 3 meses, 30 minutos por dia.' },
      /* first stop: the typed goal and the research box under it, with the caption */
      { at: 8.2, do: 'scroll', sel: 't:ai-research', align: 0.36, dur: 1.6 },
      /* second stop: Claude and ChatGPT on one row, held silent; the files and "Sobre mim" boxes sit
         between the two on a phone, so the scroll passes them */
      { at: 18.8, do: 'scroll', sel: 't:ai-send-row', align: 0.62, dur: 2.4 },
    ],
    caps: [{ at: 11.3, until: 17.3, text: 'Não sabe por onde começar? A IA monta a trilha com você.' }],
  },

  /* ------------------------------------------------------------ 4. completing a milestone */
  {
    id: 'marco', group: '4. Concluir marco', what: 'Tocar em "Batida com abafado", concluir com um link de evidência, comemoração',
    dur: 21.0, route: '/pt-BR/tracks/t-violao',
    events: [
      { at: 0.6, do: 'scroll', sel: 't:milestone-open-t-violao-p1-m2', align: 0.42, dur: 1.6 },
      { at: 2.8, do: 'tap', sel: 't:milestone-open-t-violao-p1-m2', x: 0.35 },
      { at: 5.0, do: 'tap', sel: 't:milestone-complete' },
      { at: 7.1, do: 'type', sel: 't:evidence-url', text: 'https://youtu.be/minha-batida' },
      { at: 11.3, do: 'tap', sel: 't:complete-submit' },
    ],
    caps: [{ at: 13.5, until: 19.5, text: 'Cada marco concluído é comemorado.' }],
  },

  /* ------------------------------------------------------------ 5. a course */
  {
    id: 'curso', group: '5. Cursos', what: 'Curso "Inglês em 3 meses": o anel somado e as três trilhas em ordem',
    dur: 10.0, route: '/pt-BR/courses/c-ingles',
    events: [{ at: 3.4, do: 'scroll', sel: 't:course-trails', align: 0.2, dur: 3.0 }],
    caps: [{ at: 1.8, until: 7.9, text: 'Junte trilhas num curso, na ordem certa.' }],
  },

  /* ------------------------------------------------------------ 6. sharing */
  {
    id: 'compartilhar', group: '6. Compartilhar', what: 'Alex compartilha "Corrida: dos 0 aos 5 km" com Ana e Rafa',
    dur: 12.8, route: '/pt-BR/tracks/t-corrida',
    events: [
      { at: 1.0, do: 'tap', sel: 't:track-share' },
      { at: 4.7, do: 'tap', sel: 't:share-friend-ana', x: 0.15 },
      { at: 6.9, do: 'tap', sel: 't:share-friend-rafa', x: 0.15 },
      { at: 9.1, do: 'tap', sel: 't:share-send' },
    ],
    caps: [{ at: 3.1, until: 11.2, text: 'Chame seus amigos para aprender junto.' }],
  },
  {
    id: 'amiga', group: '6. Compartilhar', what: 'Como Ana: o sino toca, o aviso do Alex, e a tela de escolha (Seguir / Usar como modelo / Colaborar)',
    dur: 19.1, route: '/pt-BR/tracks', me: 'u-ana', adoptAt: 1.0,
    /* off camera, in the app itself: Alex shares the running trail with Ana and Rafa */
    prep: async (page) => {
      await page.goto('/pt-BR/tracks/t-corrida');
      await page.getByTestId('track-share').click();
      await page.getByTestId('share-friend-ana').click();
      await page.getByTestId('share-friend-rafa').click();
      await page.getByTestId('share-send').click();
      await page.getByTestId('share-result').waitFor();
    },
    events: [
      { at: 2.6, do: 'tap', sel: 't:nav-bell' },
      { at: 5.0, do: 'tap', sel: '[data-testid="notif-list"] [data-testid^="notif-n-"]', x: 0.4 },
      { at: 7.2, do: 'scroll', in: 'dialog[open] > div', sel: 't:join-card-collaborate', align: 0.5, dur: 1.6 },
      { at: 9.4, do: 'tap', sel: 't:join-card-collaborate', x: 0.5 },
    ],
    caps: [{ at: 11.6, until: 17.6, text: 'Siga, use como modelo ou estude junto.' }],
  },

  /* ------------------------------------------------------------ 7. together */
  {
    id: 'juntos', group: '7. Juntos', what: 'Cozinha do dia a dia, da Lu: Lu e Alex com o seu anel cada; em Amigos, Alex aplaude o marco que a Lu acabou de concluir',
    dur: 20.1, route: '/pt-BR/tracks/t-cozinha',
    events: [
      { at: 0.5, do: 'scroll', sel: 't:collab-together', align: 0.42, dur: 1.6 },
      { at: 10.5, do: 'tap', sel: 't:nav-friends' },
      { at: 14.2, do: 'tap', sel: 't:kudos-a-t-cozinha-p1-m1' },
    ],
    caps: [
      { at: 3.6, until: 9.6, text: 'Cada um no seu ritmo, todo mundo vendo o progresso.' },
      { at: 12.6, until: 18.6, text: 'E um anima o outro a cada marco.' },
    ],
  },

  /* ------------------------------------------------------------ 8. ideas */
  {
    id: 'ideias', group: '8. Ideias', what: 'A lâmpada → o quadro de ideias, um voto',
    dur: 15.1, route: '/pt-BR/tracks',
    events: [
      { at: 1.0, do: 'tap', sel: 't:header-ideas' },
      { at: 3.1, do: 'scroll', sel: 't:idea-card-i-lembrete', align: 0.45, dur: 1.8 },
      { at: 5.5, do: 'tap', sel: '[data-testid="idea-card-i-lembrete"] [data-testid="idea-vote"]' },
    ],
    caps: [{ at: 7.6, until: 13.6, text: 'Tem uma ideia ou achou um problema? Me conta por aqui.' }],
  },

  /* ------------------------------------------------------------ 9. closing */
  {
    id: 'fecho', group: '9. Fecho', what: '"Comece a sua: zerotohero.battoni.dev" e "Desenvolvido por Battoni Dev"',
    dur: 10.0, route: '/pt-BR/tracks',
    board: `<div class="v-b">
      ${mark(84)}
      <p class="v-h f1">Comece a sua:</p>
      <p class="v-url f2">zerotohero.battoni.dev</p>
      <p class="v-credit f3">${BATTONI}<span>Desenvolvido por Battoni Dev</span></p>
    </div>`,
    clips: [{ sel: '.v-mark', in: 0.3 }, { sel: '.f1', in: 0.7 }, { sel: '.f2', in: 1.1 }, { sel: '.f3', in: 2.4 }],
    boardCaps: [[0.7, 10.0, 'Comece a sua: zerotohero.battoni.dev'], [2.4, 10.0, 'Desenvolvido por Battoni Dev']],
  },
];
