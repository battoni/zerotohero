// Courses (docs/spec-courses.md): the pure helpers, the preview tags and card of a public
// course, and the demo repository's mirror of the database rules (K1–K8).
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { beforeEach, describe, expect, it } from 'vitest'
import { createDemoRepository, DEMO_ME } from '../../app/repositories/demo'
import { previewMeta, type Translate } from '../../app/utils/preview-meta'
import type { CourseInput, PublicCourseData } from '../../shared/types/domain'
import { COURSE_LIMITS, courseProgress, coursePath, courseSlugBase, isCourseSlugConflict, matchesQuery, moveItem, shapeProfileCourses } from '../../shared/utils/course'
import { pluralize } from '../../server/og/card'

const dir = join(__dirname, '..', '..', 'seed', 'demo')
const files = Object.fromEntries(readdirSync(dir).map(f => [f, readFileSync(join(dir, f), 'utf8')]))
const NOW = new Date('2026-09-17T12:00:00Z')
const load = (name: string) => JSON.parse(readFileSync(join(__dirname, '..', '..', 'i18n', 'locales', name), 'utf8'))

describe('course helpers', () => {
  it('combined progress adds every milestone and points at the first unfinished trail', () => {
    expect(courseProgress([
      { id: 'a', title: 'A', done: 3, total: 3, nextMilestoneTitle: null },
      { id: 'empty', title: 'Empty', done: 0, total: 0, nextMilestoneTitle: null },
      { id: 'b', title: 'B', done: 1, total: 4, nextMilestoneTitle: 'B2' },
      { id: 'c', title: 'C', done: 0, total: 2, nextMilestoneTitle: 'C1' },
    ])).toEqual({ done: 4, total: 9, next: { trackId: 'b', trackTitle: 'B', milestoneTitle: 'B2' } })
    expect(courseProgress([{ id: 'a', title: 'A', done: 2, total: 2, nextMilestoneTitle: null }]).next).toBeNull()
    expect(courseProgress([])).toEqual({ done: 0, total: 0, next: null })
  })

  it('only a public course gets the pretty address', () => {
    expect(coursePath({ id: 'c1', slug: 'become-a-dev', visibility: 'public', ownerHandle: 'ana' })).toBe('/u/ana/c/become-a-dev')
    expect(coursePath({ id: 'c1', slug: 'become-a-dev', visibility: 'friends', ownerHandle: 'ana' })).toBe('/courses/c1')
    expect(coursePath({ id: 'c1', slug: 'become-a-dev', visibility: 'private', ownerHandle: 'ana' })).toBe('/courses/c1')
  })

  it('slug base falls back to "curso"', () => {
    expect(courseSlugBase('Virar dev backend')).toBe('virar-dev-backend')
    expect(courseSlugBase('🧭')).toBe('curso')
  })

  it('moves an item one step and ignores moves off the ends', () => {
    expect(moveItem(['a', 'b', 'c'], 1, -1)).toEqual(['b', 'a', 'c'])
    expect(moveItem(['a', 'b', 'c'], 1, 1)).toEqual(['a', 'c', 'b'])
    expect(moveItem(['a', 'b', 'c'], 0, -1)).toEqual(['a', 'b', 'c'])
    expect(moveItem(['a', 'b', 'c'], 2, 1)).toEqual(['a', 'b', 'c'])
  })

  it('search matches every word in the title or goal, ignoring case and accents', () => {
    expect(matchesQuery({ title: 'Inglês técnico', goal: 'Reuniões em inglês' }, 'ingles reun')).toBe(true)
    expect(matchesQuery({ title: 'Python foundations', goal: null }, 'PYTHON')).toBe(true)
    expect(matchesQuery({ title: 'Python foundations', goal: null }, 'rust')).toBe(false)
    expect(matchesQuery({ title: 'Anything' }, '  ')).toBe(true)
  })

  it('a save that lost its address to another tab says so; anything else is the generic error (K22)', async () => {
    const { RepoError } = await import('../../app/repositories/types')
    expect(isCourseSlugConflict(new RepoError('handle_taken'))).toBe(true)
    for (const e of [new RepoError('invalid'), new RepoError('network'), new Error('x'), null, undefined])
      expect(isCourseSlugConflict(e)).toBe(false)
  })

  it('public courses on a profile count only the trails the visitor sees (K23)', () => {
    const courses = [
      { id: 'c1', slug: 'dev', title: 'Dev', emoji: '🧭', color: 'sky' as const },
      { id: 'c2', slug: 'empty', title: 'Empty', emoji: '📚', color: 'violet' as const },
    ]
    const links = [{ course_id: 'c1', track_id: 't2' }, { course_id: 'c1', track_id: 't1' }]
    const progress = [{ track_id: 't1', total: 4, done: 1 }, { track_id: 't2', total: 2, done: 2 }, { track_id: 'hidden', total: 9, done: 9 }]
    expect(shapeProfileCourses(courses, links, progress)).toEqual([
      { id: 'c1', slug: 'dev', title: 'Dev', emoji: '🧭', color: 'sky', trailCount: 2, done: 3, total: 6 },
      { id: 'c2', slug: 'empty', title: 'Empty', emoji: '📚', color: 'violet', trailCount: 0, done: 0, total: 0 },
    ])
  })
})

describe('public course preview', () => {
  const t = (messages: Record<string, unknown>): Translate => (key, named = {}, plural) => {
    let msg = key.split('.').reduce<unknown>((o, k) => (o as Record<string, unknown>)?.[k], messages) as string
    if (plural !== undefined) msg = pluralize(msg, plural)
    return msg.replace(/\{(\w+)\}/g, (_, k) => String(named[k]))
  }
  const course: PublicCourseData = {
    id: 'c-1', slug: 'become-a-developer', title: 'Become a developer', goal: null, emoji: '🧭', color: 'sky',
    owner: { handle: 'alex', displayName: 'Alex', avatarUrl: null }, done: 3, total: 9,
    trails: [{ id: 't1', slug: 'portfolio', title: 'Portfolio', emoji: '🎨', color: 'violet', done: 3, total: 9, nextMilestoneTitle: 'Next' }],
  }

  it('uses the course card and counts only the trails a visitor sees', () => {
    const m = previewMeta({ kind: 'course', course }, { t: t(load('en.json')), siteUrl: 'https://z.test/', locale: 'en' })
    expect(m).toMatchObject({ title: '🧭 Become a developer', image: 'https://z.test/og/course/c-1.png', type: 'article' })
    expect(m.description).toBe('3 of 9 milestones in 1 trail · by @alex')
    expect(m.imageAlt).toBe('Course card: Become a developer, 33% done')
    const pt = previewMeta({ kind: 'course', course: { ...course, goal: 'Do zero ao portfólio' } }, { t: t(load('pt-BR.json')), siteUrl: 'https://z.test', locale: 'pt-BR' })
    expect(pt.image).toBe('https://z.test/og/course/c-1.png?lang=pt-BR')
    expect(pt.description).toBe('Do zero ao portfólio')
  })

  it('the card label is pluralized in both languages', () => {
    expect(pluralize(load('en.json').course.cardLabel, 1)).toBe('Course · 1 trail')
    expect(pluralize(load('pt-BR.json').course.cardLabel, 3)).toBe('Curso · 3 trilhas')
  })
})

describe('demo courses', () => {
  let repo: ReturnType<typeof createDemoRepository>
  beforeEach(() => {
    repo = createDemoRepository({ files, now: () => NOW })
  })
  const input = (trackIds: string[], extra: Partial<CourseInput> = {}): CourseInput =>
    ({ title: 'Cloud path', goal: null, emoji: '☁️', color: 'sky', visibility: 'private', trackIds, ...extra })

  it('seeds Alex\'s public course with his two trails, Python first (K15)', async () => {
    const [c] = await repo.listMyCourses()
    expect(c).toMatchObject({ title: 'Become a developer', visibility: 'public', slug: 'become-a-developer', trackCount: 2 })
    const detail = await repo.getCourse(c!.id)
    expect(detail!.trails.map(tr => tr.title)).toEqual(['Python foundations', 'My first portfolio'])
    expect(detail!.next?.trackTitle).toBe('Python foundations')
    expect(await repo.coursePath(c!.id)).toBe('/u/alex/c/become-a-developer')
  })

  it('others see only the trails they may see, and the progress counts only those (K2)', async () => {
    const seeded = (await repo.listMyCourses())[0]!
    const mine = await repo.getCourse(seeded.id)
    // Make Python private: a friend then sees the course with the portfolio only.
    const python = mine!.trails.find(tr => tr.title === 'Python foundations')!
    const full = await repo.getTrack(python.id)
    await repo.updateTrack(python.id, {
      title: full!.title, goal: full!.goal, shareText: null, emoji: full!.emoji, color: full!.color, targetDate: null, visibility: 'private',
      phases: full!.phases.map(p => ({ id: p.id, title: p.title, milestones: p.milestones.map(m => ({ id: m.id, title: m.title, tag: m.tag, dueDate: m.dueDate })) })),
    })
    repo.switchUser('u-ana')
    const seen = await repo.getCourse(seeded.id)
    expect(seen!.isOwner).toBe(false)
    expect(seen!.trails.map(tr => tr.title)).toEqual(['My first portfolio'])
    expect(seen!.total).toBe(seen!.trails[0]!.total)
    expect(await repo.listMyCourses()).toEqual([])
    // Friends-only course: a friend sees it, a stranger does not.
    repo.switchUser(DEMO_ME)
    const id = await repo.saveCourse(null, input([python.id], { visibility: 'friends' }))
    repo.switchUser('u-ana')
    expect(await repo.getCourse(id)).toMatchObject({ trackCount: 0, total: 0 })
    repo.switchUser('u-carla')
    expect(await repo.getCourse(id)).toBeNull()
    expect(await repo.coursePath(id)).toBeNull()
  })

  it('only my own trails go in (K1), once each, at most 30 (K7)', async () => {
    const mine = (await repo.listMyTracks()).map(tr => tr.id)
    await expect(repo.saveCourse(null, input([...mine, 't-ana.technical-english']))).rejects.toMatchObject({ code: 'forbidden' })
    await expect(repo.saveCourse(null, input([mine[0]!, mine[0]!]))).rejects.toMatchObject({ code: 'invalid' })
    await expect(repo.saveCourse(null, input(mine, { title: '  ' }))).rejects.toMatchObject({ code: 'invalid' })
    await expect(repo.saveCourse(null, input(Array.from({ length: COURSE_LIMITS.trails + 1 }, (_, i) => `t-${i}`)))).rejects.toMatchObject({ code: 'invalid' })
  })

  it('saving replaces the order; deleting a trail takes it out (K6); deleting a course keeps the trails (K5)', async () => {
    const [a, b] = (await repo.listMyTracks()).map(tr => tr.id)
    const id = await repo.saveCourse(null, input([a!, b!]))
    await repo.saveCourse(id, input([b!, a!]))
    expect((await repo.getCourse(id))!.trails.map(tr => tr.id)).toEqual([b, a])
    await repo.deleteTrack(a!)
    expect((await repo.getCourse(id))!.trails.map(tr => tr.id)).toEqual([b])
    await repo.deleteCourse(id)
    expect(await repo.getCourse(id)).toBeNull()
    expect((await repo.listMyTracks()).map(tr => tr.id)).toEqual([b])
    repo.switchUser('u-ana')
    const seeded = 'c-alex.become-a-developer'
    await expect(repo.deleteCourse(seeded)).rejects.toMatchObject({ code: 'not_found' })
    await expect(repo.saveCourse(seeded, input([]))).rejects.toMatchObject({ code: 'not_found' })
  })

  it('slugs follow the title among public courses, with history like trails (K8)', async () => {
    const id = await repo.saveCourse(null, input([], { title: 'Become a developer!', visibility: 'public' }))
    expect(await repo.coursePath(id)).toBe('/u/alex/c/become-a-developer-2')
    await repo.saveCourse(id, input([], { title: 'Cloud journey', visibility: 'public' }))
    expect(await repo.resolveCourse('alex', 'become-a-developer-2')).toEqual({ id, handle: 'alex', slug: 'cloud-journey' })
    await repo.saveCourse(id, input([], { title: 'Cloud journey', visibility: 'private' }))
    expect(await repo.coursePath(id)).toBe(`/courses/${id}`)
    expect(await repo.resolveCourse('alex', 'cloud-journey')).toEqual({ id, handle: 'alex', slug: 'cloud-journey' })
    repo.switchUser('u-ana')
    expect(await repo.resolveCourse('alex', 'cloud-journey')).toBeNull()
    expect(await repo.resolveCourse('ALEX', 'become-a-developer')).toEqual({ id: 'c-alex.become-a-developer', handle: 'alex', slug: 'become-a-developer' })
  })
})
