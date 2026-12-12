/* The video's own demo world: the shape of the app's DemoState (app/repositories/demo.ts,
   version 11), filled with fictional, non-technical trails and the demo's own personas
   (Alex, Ana, Rafa, Lu, Carla). It lives here, for the video only: the app's seed/demo/ is
   untouched. Every scene starts from this state; the app itself writes whatever the scene
   does on top of it (a share, a completion, a vote).

   All dates hang from NOW, the moment the page's clock is frozen at (stage.js), so the
   greeting, the forecast and "há 2 dias" come out the same on every render. */

export const VERSION = 11; // DEMO_STATE_VERSION
export const KEY = `zth_demo_v${VERSION}`;
export const NOW = Date.UTC(2026, 11, 11, 18, 0, 0); // Fri 11 Dec 2026, 15:00 in Brasília
const DAY = 86_400_000;
const ago = (days) => new Date(NOW - days * DAY).toISOString();

const PEOPLE = [
  ['u-alex', 'alex', 'Alex'], ['u-ana', 'ana', 'Ana'], ['u-rafa', 'rafa', 'Rafa'],
  ['u-luiza', 'luiza', 'Lu'], ['u-carla', 'carla', 'Carla'],
].map(([id, handle, displayName]) => ({ id, handle, displayName, avatarUrl: null, locale: 'pt-BR', onboarded: true }));

/* A trail: phases of [title, daysAgoDone | null, extra?] milestones. */
const TRAILS = [
  {
    id: 't-violao', owner: 'u-alex', title: 'Violão do zero', emoji: '🎸', color: 'violet', visibility: 'friends', created: 40,
    goal: 'Tocar cinco músicas inteiras, do começo ao fim.',
    phases: [
      ['Primeiros passos', [['Conhecer as partes do violão', 27], ['Afinar sozinho', 23], ['Acordes Mi menor e Lá menor', 19]]],
      ['Ritmo', [['Trocar de acorde sem parar', 12], ['Batida básica em quatro tempos', 4],
        ['Batida com abafado', null, {
          notes: 'Abafe as cordas com a palma da mão no **segundo** e no **quarto** tempo. Devagar primeiro.',
          practice: '10 minutos por dia, junto com um metrônomo bem lento.',
          doneWhen: 'Você grava 30 segundos sem perder o ritmo.',
        }],
        ['Tocar junto com o metrônomo', null]]],
      ['Músicas', [['Primeira música inteira', null], ['Acorde de Fá com pestana', null], ['Cinco músicas no repertório', null]]],
    ],
  },
  {
    id: 't-corrida', owner: 'u-alex', title: 'Corrida: dos 0 aos 5 km', emoji: '🏃', color: 'coral', visibility: 'friends', created: 30,
    goal: 'Correr 5 km sem parar, sem pressa e sem lesão.',
    phases: [
      ['Começo', [['Caminhar 30 minutos, três vezes na semana', 20], ['Alternar 1 minuto correndo e 2 andando', 9], ['Correr 5 minutos sem parar', null]]],
      ['Constância', [['Correr 10 minutos sem parar', null], ['Correr 20 minutos sem parar', null], ['Três treinos por semana, um mês inteiro', null]]],
      ['Os 5 km', [['Correr 3 km', null], ['Correr 4 km', null], ['Correr 5 km', null]]],
    ],
  },
  {
    id: 't-ingles-basico', owner: 'u-alex', title: 'Inglês: o básico', emoji: '📘', color: 'sky', visibility: 'friends', created: 90,
    goal: 'Ler, ouvir e me apresentar sem travar.',
    phases: [
      ['Começo', [['Me apresentar em inglês', 80], ['Os números e as horas', 76], ['Os verbos do dia a dia', 70]]],
      ['Ouvido', [['Um episódio de série com legenda em inglês', 63], ['Um podcast curto por dia, uma semana', 55]]],
      ['Escrita', [['Escrever sobre o meu dia em cinco frases', 48]]],
    ],
  },
  {
    id: 't-ingles-viagem', owner: 'u-alex', title: 'Inglês para viajar', emoji: '✈️', color: 'sky', visibility: 'friends', created: 45,
    goal: 'Me virar sozinho no aeroporto, no hotel e no restaurante.',
    phases: [
      ['No aeroporto', [['Check-in e imigração', 25], ['Pedir informação', 16], ['Entender os avisos do portão', 6]]],
      ['No hotel', [['Fazer e mudar uma reserva', null], ['Resolver um problema no quarto', null]]],
      ['Na rua', [['Pedir num restaurante', null], ['Pegar transporte', null], ['Comprar e trocar uma peça', null]]],
    ],
  },
  {
    id: 't-conversa', owner: 'u-alex', title: 'Conversação sem medo', emoji: '💬', color: 'mint', visibility: 'friends', created: 45,
    goal: 'Uma conversa de dez minutos sem voltar para o português.',
    phases: [
      ['Soltar a voz', [['Falar sozinho por dois minutos', null], ['Gravar um áudio e ouvir de volta', null]]],
      ['Com gente', [['Uma conversa com um amigo', null], ['Uma aula de conversação', null], ['Dez minutos sem português', null]]],
    ],
  },
  {
    id: 't-cozinha', owner: 'u-luiza', title: 'Cozinha do dia a dia', emoji: '🍳', color: 'sun', visibility: 'friends', created: 35,
    goal: 'Cozinhar a semana inteira sem pedir comida.',
    phases: [
      ['Básico', [['Arroz soltinho', 24], ['Feijão na pressão', 20], ['Ovo do jeito certo', 15]]],
      ['Pratos', [['Frango grelhado suculento', 9], ['Um molho de tomate caseiro', 0.05], ['Legumes assados', null]]],
      ['A semana', [['Planejar o cardápio da semana', null], ['Marmitas para cinco dias', null]]],
    ],
  },
  {
    id: 't-foto', owner: 'u-ana', title: 'Fotografia com o celular', emoji: '📷', color: 'mint', visibility: 'friends', created: 30,
    goal: 'Fotos bonitas das viagens, só com o celular.',
    phases: [
      ['Olhar', [['Regra dos terços', 12], ['Luz natural', 3]]],
      ['Editar', [['Ajustes básicos no próprio celular', null], ['Um álbum de dez fotos', null]]],
    ],
  },
  {
    id: 't-pao', owner: 'u-rafa', title: 'Pão caseiro', emoji: '🍞', color: 'sun', visibility: 'friends', created: 30,
    goal: 'Um pão de fermentação natural no fim de semana.',
    phases: [['Fermento', [['Criar o fermento natural', 14], ['Alimentar por uma semana', 7]]], ['Forno', [['Primeiro pão', 2], ['Pão com casca crocante', null]]]],
  },
];

/* Who studies a trail with its owner, and how far each has got (their own progress). */
const TOGETHER = [
  { track: 't-cozinha', user: 'u-alex', by: 'u-luiza', done: [22, 18, 10, 6] },
];

export function buildWorld() {
  const s = {
    version: VERSION, meId: 'u-alex', profiles: structuredClone(PEOPLE), tracks: [], evidences: [],
    friendships: [], follows: [], activities: [], kudos: [], slugHistory: [], handleHistory: [],
    collaborators: [], suggestions: [], collabProgress: [], aboutMe: {}, builds: [], courses: [], courseSlugHistory: [],
    joinRequests: [], joinChoices: [], notifications: [], shares: [], retractions: [],
    admins: [], ideas: [], ideaVotes: [], ideaComments: [], ideaAttachments: [], ideaRateLog: [],
    courseFollows: [], courseFollowTrails: [], courseJoinRequests: [], courseJoinAsks: [], courseJoinChoices: [],
  };
  const pair = (a, b) => s.friendships.push({ requesterId: a, addresseeId: b, status: 'accepted' });
  for (const u of ['u-ana', 'u-rafa', 'u-luiza', 'u-carla']) pair(u, 'u-alex');
  pair('u-ana', 'u-luiza'); pair('u-ana', 'u-rafa'); pair('u-luiza', 'u-carla');

  const slug = (t) => t.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  for (const T of TRAILS) {
    const phases = T.phases.map(([title, ms], pi) => {
      const phaseId = `${T.id}-p${pi}`;
      return {
        id: phaseId, title, position: pi,
        milestones: ms.map(([mt, d, extra = {}], mi) => ({
          id: `${phaseId}-m${mi}`, phaseId, title: mt, tag: null, position: mi, dueDate: null,
          completedAt: d == null ? null : ago(d), timeSpentMinutes: d == null ? null : 30, evidenceCount: 0,
          notes: extra.notes ?? null, practice: extra.practice ?? null, doneWhen: extra.doneWhen ?? null, resources: [],
        })),
      };
    });
    s.tracks.push({
      id: T.id, ownerId: T.owner, title: T.title, goal: T.goal, shareText: null, emoji: T.emoji, color: T.color,
      targetDate: null, visibility: T.visibility, sourceTrackId: null, copiesCount: 0, createdAt: ago(T.created),
      slug: slug(T.title), archived: false, phases,
    });
  }
  const track = (id) => s.tracks.find((t) => t.id === id);
  const msOf = (t) => t.phases.flatMap((p) => p.milestones);

  /* activities, as buildDemoState derives them from the completions */
  for (const t of s.tracks) {
    const done = msOf(t).filter((m) => m.completedAt).sort((a, b) => a.completedAt.localeCompare(b.completedAt));
    if (done.length) s.activities.push({ id: `a-${t.id}-start`, type: 'track_started', actorId: t.ownerId, trackId: t.id, milestoneId: null, createdAt: done[0].completedAt });
    for (const m of done) s.activities.push({ id: `a-${m.id}`, type: 'milestone_completed', actorId: t.ownerId, trackId: t.id, milestoneId: m.id, createdAt: m.completedAt });
    if (done.length && done.length === msOf(t).length) s.activities.push({ id: `a-${t.id}-done`, type: 'track_completed', actorId: t.ownerId, trackId: t.id, milestoneId: null, createdAt: done.at(-1).completedAt });
  }

  /* studying together: membership and each member's own progress */
  for (const g of TOGETHER) {
    const t = track(g.track);
    s.collaborators.push({ trackId: t.id, userId: g.user, invitedBy: g.by, status: 'accepted', createdAt: ago(30) });
    msOf(t).slice(0, g.done.length).forEach((m, i) => {
      const at = ago(g.done[i]);
      s.collabProgress.push({ trackId: t.id, milestoneId: m.id, userId: g.user, completedAt: at, timeSpentMinutes: 40, evidenceKind: null, evidenceUrl: null, evidenceBody: null, learned: null });
      s.activities.push({ id: `a-cp-${m.id}-${g.user}`, type: 'milestone_completed', actorId: g.user, trackId: t.id, milestoneId: m.id, createdAt: at });
    });
  }
  /* Lu's newest milestone (an hour ago) already has Ana's cheer; Alex cheers it in the video */
  s.kudos.push({ activityId: 'a-t-cozinha-p1-m1', userId: 'u-ana' });
  /* Alex's latest violão milestone, cheered by Ana and Lu */
  s.kudos.push({ activityId: 'a-t-violao-p1-m1', userId: 'u-ana' }, { activityId: 'a-t-violao-p1-m1', userId: 'u-luiza' });
  for (const u of ['u-ana', 'u-luiza']) s.follows.push({ userId: u, trackId: 't-violao' });

  /* the course: three of Alex's trails, in order */
  s.courses.push({
    id: 'c-ingles', ownerId: 'u-alex', title: 'Inglês em 3 meses', goal: 'Do básico a uma conversa de verdade na viagem de março.',
    emoji: '🌎', color: 'sky', visibility: 'friends', slug: 'ingles-em-3-meses', createdAt: ago(44), updatedAt: ago(44),
    trackIds: ['t-ingles-basico', 't-ingles-viagem', 't-conversa'], sourceCourseId: null,
  });

  /* Alex's bell: Ana and Lu cheered his rhythm milestone (read), nothing waiting */
  s.notifications.push({
    id: 'n-1', recipientId: 'u-alex', kind: 'kudos', actorIds: ['u-luiza', 'u-ana'], trackId: 't-violao', milestoneId: 't-violao-p1-m1',
    activityId: 'a-t-violao-p1-m1', suggestionId: null, groupKey: 'kudos:a-t-violao-p1-m1', count: 1,
    createdAt: ago(3.5), updatedAt: ago(3.5), readAt: ago(3.4),
  });

  /* the ideas board: friends' ideas, in Portuguese; Alex only votes */
  const idea = (id, authorId, days, title, description, status, voters) => {
    s.ideas.push({ id, authorId, type: 'idea', title, description, area: null, status, adminNote: null, mergedInto: null, hiddenAt: null,
      statusChangedAt: status === 'received' ? null : ago(days / 2), deliveredAt: status === 'delivered' ? ago(days / 2) : null, createdAt: ago(days) });
    voters.forEach((u, k) => s.ideaVotes.push({ ideaId: id, userId: u, createdAt: ago(days - 0.1 * (k + 1)) }));
  };
  idea('i-resumo', 'u-ana', 12, 'Um resumo do meu progresso toda semana', 'No domingo à noite, um resumo curto com os marcos da semana e o próximo de cada trilha.', 'planned', ['u-rafa', 'u-luiza', 'u-carla']);
  idea('i-lembrete', 'u-rafa', 3, 'Lembrete para estudar no horário que eu escolher', 'Um aviso às 20h nos dias em que eu ainda não avancei em nada.', 'received', ['u-luiza', 'u-carla']);
  idea('i-sequencia', 'u-carla', 30, 'Dias seguidos estudando', 'Mostrar quantos dias seguidos eu concluí alguma coisa.', 'delivered', ['u-ana', 'u-rafa', 'u-luiza']);
  idea('i-foco', 'u-luiza', 6, 'Cronômetro de foco dentro do marco', 'Um cronômetro de 25 minutos no marco, e o tempo entra sozinho quando eu concluir.', 'under_review', ['u-ana']);
  return s;
}
