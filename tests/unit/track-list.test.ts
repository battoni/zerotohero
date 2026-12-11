import { describe, expect, it } from 'vitest'
import { LIMITS, parseTrackList, toTrackList } from '../../shared/utils/track-list'

const FULL = `# Rumo ao AI-Native
> Passar na certificação até 31/10.
emoji: 🤖 | color: violet | due: 2026-10-31 | visibility: public

## Ferramenta
- [x] Revisar os 18 itens do guia #preparo @2026-09-15
## Especificar
- [ ] Reescrever 3 tarefas em critérios mensuráveis #prática @2026-09-18
- Escrever uma spec com casos de borda #prática
`

describe('parseTrackList', () => {
  it('parses a full list', () => {
    const { track, errors } = parseTrackList(FULL)
    expect(errors).toEqual([])
    expect(track).toEqual({
      title: 'Rumo ao AI-Native',
      goal: 'Passar na certificação até 31/10.',
      emoji: '🤖',
      color: 'violet',
      due: '2026-10-31',
      visibility: 'public',
      phases: [
        { title: 'Ferramenta', milestones: [{ title: 'Revisar os 18 itens do guia', tag: 'preparo', date: '2026-09-15', done: true }] },
        { title: 'Especificar', milestones: [
          { title: 'Reescrever 3 tarefas em critérios mensuráveis', tag: 'prática', date: '2026-09-18', done: false },
          { title: 'Escrever uma spec com casos de borda', tag: 'prática', date: null, done: false },
        ] },
      ],
    })
  })

  it('turns plain text into one milestone per line in the default phase', () => {
    const { track, errors } = parseTrackList('Read chapter 1\n\n  Build the demo  \nShip it\n')
    expect(errors).toEqual([])
    expect(track.title).toBeNull()
    expect(track.phases).toEqual([{ title: null, milestones: [
      { title: 'Read chapter 1', tag: null, date: null, done: false },
      { title: 'Build the demo', tag: null, date: null, done: false },
      { title: 'Ship it', tag: null, date: null, done: false },
    ] }])
  })

  it('puts milestones before the first heading in the default phase', () => {
    const { track } = parseTrackList('- one\n## Later\n- two')
    expect(track.phases.map(p => [p.title, p.milestones.length])).toEqual([[null, 1], ['Later', 1]])
  })

  it('accepts *, + and numbered bullets and uppercase X', () => {
    const { track } = parseTrackList('* a\n+ b\n1. c\n2) d\n- [X] e')
    expect(track.phases[0]!.milestones.map(m => [m.title, m.done])).toEqual([['a', false], ['b', false], ['c', false], ['d', false], ['e', true]])
  })

  it('keeps later hashtags in the title and uses only the first as tag', () => {
    const { track } = parseTrackList('- Learn #vue and #nuxt')
    expect(track.phases[0]!.milestones[0]).toMatchObject({ title: 'Learn and #nuxt', tag: 'vue' })
  })

  it('reports invalid metadata and dates without failing', () => {
    const { track, errors } = parseTrackList('# T\ncolor: pink | visibility: secret | due: 2026-02-30 | mood: great\n- x @2026-13-01')
    expect(track.color).toBeNull()
    expect(track.visibility).toBeNull()
    expect(track.due).toBeNull()
    expect(errors).toEqual([
      { line: 2, code: 'invalid_color', value: 'pink' },
      { line: 2, code: 'invalid_visibility', value: 'secret' },
      { line: 2, code: 'invalid_date', value: '2026-02-30' },
      { line: 2, code: 'unknown_meta', value: 'mood' },
      { line: 3, code: 'invalid_date', value: '2026-13-01' },
    ])
    expect(track.phases[0]!.milestones[0]).toMatchObject({ title: 'x', date: null })
  })

  it('treats "key: value" after the first milestone as a milestone, not metadata', () => {
    const { track } = parseTrackList('- first\nnote: remember this')
    expect(track.phases[0]!.milestones.map(m => m.title)).toEqual(['first', 'note: remember this'])
  })

  it('clips long titles and reports them', () => {
    const long = 'x'.repeat(LIMITS.milestoneTitle + 10)
    const { track, errors } = parseTrackList(`- ${long}`)
    expect(track.phases[0]!.milestones[0]!.title).toHaveLength(LIMITS.milestoneTitle)
    expect(errors[0]).toMatchObject({ line: 1, code: 'too_long' })
  })

  it('enforces the milestone and phase limits', () => {
    const many = Array.from({ length: LIMITS.milestones + 5 }, (_, i) => `- m${i}`).join('\n')
    const r1 = parseTrackList(many)
    expect(r1.track.phases[0]!.milestones).toHaveLength(LIMITS.milestones)
    expect(r1.errors).toEqual([{ line: LIMITS.milestones + 1, code: 'too_many_milestones' }])

    const phases = Array.from({ length: LIMITS.phases + 2 }, (_, i) => `## P${i}\n- m${i}`).join('\n')
    const r2 = parseTrackList(phases)
    expect(r2.track.phases).toHaveLength(LIMITS.phases)
    expect(r2.errors.filter(e => e.code === 'too_many_phases')).toHaveLength(1)
    expect(r2.track.phases.flatMap(p => p.milestones)).toHaveLength(LIMITS.phases)
  })

  it('reports an empty input', () => {
    expect(parseTrackList('  \n\n').errors).toEqual([{ line: 1, code: 'empty' }])
  })

  it('handles CRLF line endings', () => {
    const { track } = parseTrackList('# T\r\n- a\r\n- b\r\n')
    expect(track.phases[0]!.milestones.map(m => m.title)).toEqual(['a', 'b'])
  })
})

describe('parseTrackList — tags, bare headings, meta case and future dates', () => {
  const now = new Date('2026-09-17T12:00:00Z')
  it('keeps numeric hashtags in the title', () => {
    const { track } = parseTrackList('- Fix issue #42 #bug', { now })
    expect(track.phases[0]!.milestones[0]).toMatchObject({ title: 'Fix issue #42', tag: 'bug' })
  })
  it('ignores a bare "#" line', () => {
    const { track } = parseTrackList('# \n# Real title\n- a', { now })
    expect(track.title).toBe('Real title')
    expect(track.phases[0]!.milestones.map(m => m.title)).toEqual(['a'])
  })
  it('treats capitalised meta-like lines as milestones', () => {
    const { track, errors } = parseTrackList('# T\nDue: finish reading\n- b', { now })
    expect(track.due).toBeNull()
    expect(errors).toEqual([])
    expect(track.phases[0]!.milestones.map(m => m.title)).toEqual(['Due: finish reading', 'b'])
  })
  it('flags completion dates in the future and drops them', () => {
    const localNoon = new Date(2026, 8, 17, 12)
    const { track, errors } = parseTrackList('- [x] done @2026-09-17\n- [x] tomorrow @2026-09-18\n- [ ] due @2026-12-01', { now: localNoon })
    expect(errors).toEqual([{ line: 2, code: 'future_date', value: '2026-09-18' }])
    expect(track.phases[0]!.milestones.map(m => m.date)).toEqual(['2026-09-17', null, '2026-12-01'])
  })
  it('can skip the future check', () => {
    expect(parseTrackList('- [x] later @2030-01-01', { now: null }).errors).toEqual([])
  })
})

describe('toTrackList', () => {
  it('round-trips a parsed trail', () => {
    const { track } = parseTrackList(FULL)
    expect(parseTrackList(toTrackList(track)).track).toEqual(track)
  })

  it('round-trips titles that contain hashtags and at-signs', () => {
    const track = {
      title: null, goal: null, emoji: null, color: null, due: null, visibility: null,
      phases: [{ title: null, milestones: [
        { title: 'Learn #rust with @2026-01-01 friends', tag: null, date: null, done: false },
        { title: 'C# basics #1', tag: 'lang', date: '2026-02-03', done: true },
      ] }],
    }
    expect(parseTrackList(toTrackList(track)).track).toEqual(track)
  })

  it('round-trips an untitled phase after a named one', () => {
    const track = {
      title: 'T', goal: null, emoji: null, color: null, due: null, visibility: null,
      phases: [
        { title: 'Named', milestones: [{ title: 'a', tag: null, date: null, done: false }] },
        { title: null, milestones: [{ title: 'b', tag: null, date: null, done: false }] },
      ],
    }
    expect(parseTrackList(toTrackList(track)).track).toEqual(track)
  })

  it('keeps a leading "Note: …" line as a milestone', () => {
    const { track, errors } = parseTrackList('# T\nNote: bring snacks\n- a')
    expect(errors).toEqual([])
    expect(track.phases[0]!.milestones.map(m => m.title)).toEqual(['Note: bring snacks', 'a'])
  })

  it('round-trips a default phase followed by named phases', () => {
    const { track } = parseTrackList('- loose\n## Named\n- inside #t @2026-01-02')
    expect(parseTrackList(toTrackList(track)).track).toEqual(track)
  })
})

describe('milestone content in the list (docs/spec-mvp.md §4)', () => {
  const RICH = `# Learn Vue
## Basics
- [ ] Components and props #study
  Read the **official guide** first.
  - props down
  - events up

  Then build something small.
  > [docs, free] Vue guide — https://vuejs.org/guide/
  > [video | freemium] Vue Mastery intro - https://www.vuemastery.com/courses/intro
  > [curso, pago] [Vue 3 course](https://example.com/vue3)
  practice: Build a counter with two components.
  done when: You can explain props vs emits.
- [ ] Routing
  praticar: Add two pages.
  pronto quando: Navigation works without reloads.
`

  it('reads notes, resources, practice and done when under a milestone', () => {
    const { track, errors } = parseTrackList(RICH)
    expect(errors).toEqual([])
    const [a, b] = track.phases[0]!.milestones
    expect(a).toEqual({
      title: 'Components and props',
      tag: 'study',
      date: null,
      done: false,
      notes: 'Read the **official guide** first.\n- props down\n- events up\n\nThen build something small.',
      resources: [
        { title: 'Vue guide', url: 'https://vuejs.org/guide/', kind: 'docs', cost: 'free' },
        { title: 'Vue Mastery intro', url: 'https://www.vuemastery.com/courses/intro', kind: 'video', cost: 'freemium' },
        { title: 'Vue 3 course', url: 'https://example.com/vue3', kind: 'course', cost: 'paid' },
      ],
      practice: 'Build a counter with two components.',
      doneWhen: 'You can explain props vs emits.',
    })
    expect(b).toEqual({ title: 'Routing', tag: null, date: null, done: false, practice: 'Add two pages.', doneWhen: 'Navigation works without reloads.' })
  })

  it('parses an old list exactly as before (no content keys at all)', () => {
    const { track } = parseTrackList(FULL)
    for (const m of track.phases.flatMap(p => p.milestones)) {
      expect(Object.keys(m).sort()).toEqual(['date', 'done', 'tag', 'title'])
    }
  })

  it('keeps sibling bullets at the same indentation as milestones', () => {
    const { track } = parseTrackList('## P\n  - one\n  - two\n    detail of two')
    expect(track.phases[0]!.milestones.map(m => [m.title, m.notes])).toEqual([['one', undefined], ['two', 'detail of two']])
  })

  it('keeps a "> goal" line without brackets as the goal, and a resource before any milestone is the goal too', () => {
    const { track } = parseTrackList('# T\n> [video, free] not a resource — https://a.dev\n- a\n> more goal')
    expect(track.goal).toBe('[video, free] not a resource — https://a.dev more goal')
    expect(track.phases[0]!.milestones[0]!.resources).toBeUndefined()
  })

  it('accepts a resource with only a URL and uses the address as title', () => {
    const { track } = parseTrackList('- a\n  > [repo, free] https://github.com/vuejs/core')
    expect(track.phases[0]!.milestones[0]!.resources).toEqual([{ title: 'github.com/vuejs/core', url: 'https://github.com/vuejs/core', kind: 'repo', cost: 'free' }])
  })

  it('reports bad resources: unknown kind or cost, no link, http, javascript', () => {
    const { track, errors } = parseTrackList([
      '- a',
      '  > [podcast, free] Show — https://a.dev',
      '  > [video] No cost — https://a.dev',
      '  > [video, free] No link',
      '  > [video, free] Plain http — http://a.dev',
      '  > [video, free] Script — javascript:alert(1)',
    ].join('\n'))
    expect(track.phases[0]!.milestones[0]!.resources).toBeUndefined()
    expect(errors.map(e => [e.line, e.code])).toEqual([
      [2, 'invalid_resource'], [3, 'invalid_resource'], [4, 'invalid_resource'], [5, 'invalid_url'], [6, 'invalid_resource'],
    ])
  })

  it('keeps at most 10 resources per milestone and reports the rest once', () => {
    const lines = ['- a', ...Array.from({ length: LIMITS.resources + 2 }, (_, i) => `  > [article, free] R${i} — https://a.dev/${i}`)]
    const { track, errors } = parseTrackList(lines.join('\n'))
    expect(track.phases[0]!.milestones[0]!.resources).toHaveLength(LIMITS.resources)
    expect(errors).toEqual([{ line: LIMITS.resources + 2, code: 'too_many_resources' }])
  })

  it('clips notes, practice, done when and resource titles at the limits', () => {
    const list = [
      '- a',
      `  ${'n'.repeat(LIMITS.notes + 5)}`,
      `  > [article, free] ${'t'.repeat(LIMITS.resourceTitle + 5)} — https://a.dev`,
      `  practice: ${'p'.repeat(LIMITS.practice + 5)}`,
      `  done when: ${'d'.repeat(LIMITS.doneWhen + 5)}`,
    ].join('\n')
    const { track, errors } = parseTrackList(list)
    const m = track.phases[0]!.milestones[0]!
    expect(m.notes).toHaveLength(LIMITS.notes)
    expect(m.resources![0]!.title).toHaveLength(LIMITS.resourceTitle)
    expect(m.practice).toHaveLength(LIMITS.practice)
    expect(m.doneWhen).toHaveLength(LIMITS.doneWhen)
    expect(errors.map(e => [e.line, e.code])).toEqual([[3, 'too_long'], [4, 'too_long'], [5, 'too_long'], [2, 'too_long']])
  })

  it('drops the content of a milestone over the limit instead of making milestones of it', () => {
    const many = [...Array.from({ length: LIMITS.milestones }, (_, i) => `- m${i}`), '- extra', '  its notes', '  practice: x'].join('\n')
    const { track } = parseTrackList(many)
    const ms = track.phases[0]!.milestones
    expect(ms).toHaveLength(LIMITS.milestones)
    expect(ms.at(-1)).toEqual({ title: `m${LIMITS.milestones - 1}`, tag: null, date: null, done: false })
  })

  it('round-trips content, including note lines that look like content', () => {
    const track = {
      title: 'T', goal: 'G', emoji: null, color: null, due: null, visibility: null,
      phases: [{ title: 'P', milestones: [
        {
          title: 'a', tag: 't', date: null, done: false,
          notes: 'Para one\nline two\n\n> a quote\n> [video, free] not a resource — https://a.dev\npractice: not the field\n\\ backslash\n```\n# code\n  indented\n```\n- item\n  - nested',
          resources: [
            { title: 'Doc — with dash', url: 'https://a.dev/x?y=1#z', kind: 'docs' as const, cost: 'free' as const },
            { title: 'Book', url: 'https://b.dev', kind: 'book' as const, cost: 'paid' as const },
          ],
          practice: 'Do it',
          doneWhen: 'It works',
        },
        { title: 'b', tag: null, date: '2026-01-02', done: true, doneWhen: 'Only this' },
      ] }],
    }
    const text = toTrackList(track)
    expect(text).toContain('  > [docs, free] Doc — with dash — https://a.dev/x?y=1#z')
    expect(text).toContain('  practice: Do it')
    expect(text).toContain('  done when: Only this')
    expect(parseTrackList(text).track).toEqual(track)
  })

  it('round-trips the rich example', () => {
    const { track } = parseTrackList(RICH)
    expect(parseTrackList(toTrackList(track)).track).toEqual(track)
  })
})

describe('contentIssues and isResourceUrl', () => {
  it('accepts https links with a host and refuses the rest', async () => {
    const { isResourceUrl } = await import('../../shared/utils/track-list')
    expect(isResourceUrl('https://vuejs.org/guide/')).toBe(true)
    expect(isResourceUrl('https://a.dev/x?y=1#z')).toBe(true)
    for (const bad of ['http://a.dev', 'javascript:alert(1)', 'https://', 'https:///path', 'https://a b.dev', 'https://a.dev/\n', 'https://user@a.dev', 'data:text/html,x', `https://a.dev/${'x'.repeat(LIMITS.resourceUrl)}`]) {
      expect(isResourceUrl(bad), bad).toBe(false)
    }
  })

  it('reports each limit the database would refuse', async () => {
    const { contentIssues } = await import('../../shared/utils/track-list')
    const r = { title: 'x', url: 'https://a.dev', kind: 'video' as const, cost: 'free' as const }
    expect(contentIssues({ notes: 'ok', practice: 'ok', doneWhen: 'ok', resources: [r] })).toEqual([])
    expect(contentIssues({
      notes: 'n'.repeat(LIMITS.notes + 1),
      practice: 'p'.repeat(LIMITS.practice + 1),
      doneWhen: 'd'.repeat(LIMITS.doneWhen + 1),
      resources: [...Array.from({ length: LIMITS.resources }, () => r), { ...r, title: ' ', url: 'http://a.dev' }],
    })).toEqual(['notes', 'practice', 'done_when', 'too_many_resources', 'resource_title', 'resource_url'])
    // Characters, not UTF-16 units: 4000 emoji fit.
    expect(contentIssues({ notes: '🎯'.repeat(LIMITS.notes) })).toEqual([])
  })
})
