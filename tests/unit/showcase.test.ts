import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { PublicShowcaseCourse, PublicShowcaseTrail, TrackSummary } from '../../shared/types/domain'
import { SHOWCASE_COURSES, SHOWCASE_LIMIT, mixShowcase, shapeShowcase, shapeShowcaseCourses, showcaseFromSummaries } from '../../shared/utils/showcase'
import { createDemoRepository } from '../../app/repositories/demo'
import { landingBurst, siteHost } from '../../app/utils/landing'

const track = (id: string, owner = 'u1', copies = 0) => ({ id, owner_id: owner, slug: `s-${id}`, title: `T ${id}`, emoji: '🦀', color: 'coral' as const, copies_count: copies })
const profile = (id: string, handle: string) => ({ id, handle, display_name: null, avatar_url: null })

describe('shapeShowcase', () => {
  it('joins owner and progress and keeps the order', () => {
    const out = shapeShowcase(
      [track('a', 'u1', 5), track('b', 'u2', 2)],
      [profile('u1', 'ana'), profile('u2', 'rafa')],
      [{ track_id: 'a', total: 9, done: 5 }, { track_id: 'b', total: 4, done: 4 }],
    )
    expect(out.map(t => t.id)).toEqual(['a', 'b'])
    expect(out[0]).toEqual({ kind: 'trail', id: 'a', slug: 's-a', title: 'T a', emoji: '🦀', color: 'coral', copiesCount: 5, done: 5, total: 9, owner: { handle: 'ana', displayName: null, avatarUrl: null } })
  })

  it('drops trails with no milestones or no owner', () => {
    const out = shapeShowcase(
      [track('a'), track('b'), track('c', 'gone')],
      [profile('u1', 'ana')],
      [{ track_id: 'a', total: 0, done: 0 }, { track_id: 'b', total: 3, done: 1 }, { track_id: 'c', total: 3, done: 1 }],
    )
    expect(out.map(t => t.id)).toEqual(['b'])
  })

  it('stops at the limit', () => {
    const tracks = Array.from({ length: 10 }, (_, i) => track(`t${i}`))
    const progress = tracks.map(t => ({ track_id: t.id, total: 2, done: 1 }))
    expect(shapeShowcase(tracks, [profile('u1', 'ana')], progress)).toHaveLength(SHOWCASE_LIMIT)
  })
})

describe('shapeShowcaseCourses', () => {
  const course = (id: string, owner = 'u1') => ({ id, owner_id: owner, slug: `c-${id}`, title: `C ${id}`, emoji: '🧭', color: 'violet' as const })

  it('counts only the trails the anonymous read returned, with their combined progress', () => {
    const out = shapeShowcaseCourses(
      [course('a')],
      // course_trails() for anon: only the public, non-archived trails (K2).
      [{ course_id: 'a', track_id: 't1' }, { course_id: 'a', track_id: 't2' }],
      [profile('u1', 'ana')],
      [{ track_id: 't1', total: 10, done: 4 }, { track_id: 't2', total: 5, done: 5 }, { track_id: 'private', total: 50, done: 1 }],
    )
    expect(out).toEqual([{ kind: 'course', id: 'a', slug: 'c-a', title: 'C a', emoji: '🧭', color: 'violet', trailCount: 2, done: 9, total: 15, owner: { handle: 'ana', displayName: null, avatarUrl: null } }])
  })

  it('drops courses with nothing visible to count, or with no owner', () => {
    const out = shapeShowcaseCourses(
      [course('empty'), course('blank'), course('gone', 'nobody'), course('ok')],
      [{ course_id: 'blank', track_id: 't0' }, { course_id: 'gone', track_id: 't1' }, { course_id: 'ok', track_id: 't1' }],
      [profile('u1', 'ana')],
      [{ track_id: 't0', total: 0, done: 0 }, { track_id: 't1', total: 3, done: 1 }],
    )
    expect(out.map(c => c.id)).toEqual(['ok'])
  })
})

describe('mixShowcase', () => {
  const tr = (id: string) => ({ kind: 'trail', id } as PublicShowcaseTrail)
  const co = (id: string) => ({ kind: 'course', id } as PublicShowcaseCourse)
  const ids = (list: { id: string }[]) => list.map(x => x.id)

  it('alternates from a trail, with at most SHOWCASE_COURSES courses', () => {
    const out = mixShowcase(['t1', 't2', 't3', 't4', 't5', 't6'].map(tr), ['c1', 'c2', 'c3'].map(co))
    expect(out).toHaveLength(SHOWCASE_LIMIT)
    expect(out.filter(x => x.kind === 'course')).toHaveLength(SHOWCASE_COURSES)
    expect(ids(out)).toEqual(['t1', 'c1', 't2', 'c2', 't3', 't4'])
  })

  it('lets courses fill the strip when trails run short, and the other way round', () => {
    expect(ids(mixShowcase([tr('t1')], ['c1', 'c2', 'c3', 'c4', 'c5', 'c6', 'c7'].map(co)))).toEqual(['t1', 'c1', 'c2', 'c3', 'c4', 'c5'])
    expect(ids(mixShowcase([], [co('c1')]))).toEqual(['c1'])
    expect(ids(mixShowcase([tr('t1'), tr('t2')], []))).toEqual(['t1', 't2'])
    expect(mixShowcase([], [])).toEqual([])
  })
})

describe('demo showcase courses', () => {
  const dir = join(__dirname, '..', '..', 'seed', 'demo')
  const files = Object.fromEntries(readdirSync(dir).map(f => [f, readFileSync(join(dir, f), 'utf8')]))

  it('lists others\' public courses as a visitor counts them', async () => {
    const repo = createDemoRepository({ files, now: () => new Date('2026-09-17T12:00:00Z') })
    // Alex (the demo user) sees Lu's course, not his own.
    expect((await repo.showcaseCourses()).map(c => [c.id, c.owner.handle, c.trailCount])).toEqual([['c-luiza.frontend-the-long-game', 'luiza', 1]])
    // Seen as Rafa: Alex's course counts only its public trail, never the friends-only one (K2).
    repo.switchUser('u-rafa')
    const alex = (await repo.showcaseCourses()).find(c => c.id === 'c-alex.become-a-developer')!
    expect(alex.trailCount).toBe(1)
    expect(JSON.stringify(alex)).not.toContain('Python')
  })
})

describe('showcaseFromSummaries', () => {
  const summary = (id: string, over: Partial<TrackSummary> = {}) => ({
    id, ownerId: 'u2', title: id, goal: null, shareText: null, emoji: '☁️', color: 'sky', targetDate: null, visibility: 'public',
    sourceTrackId: null, copiesCount: 0, createdAt: '2026-01-01', slug: id, archived: false, total: 3, done: 1,
    nextMilestoneTitle: null, lastCompletedAt: null,
    owner: { id: 'u2', handle: 'rafa', displayName: 'Rafa', avatarUrl: null, locale: 'en', onboarded: true },
    ...over,
  }) as TrackSummary

  it('keeps public trails of others, most copied first', () => {
    const out = showcaseFromSummaries([
      summary('low', { copiesCount: 1 }),
      summary('mine', { ownerId: 'me', copiesCount: 99 }),
      summary('friends', { visibility: 'friends', copiesCount: 50 }),
      summary('empty', { total: 0, copiesCount: 40 }),
      summary('high', { copiesCount: 7 }),
    ], 'me')
    expect(out.map(t => t.id)).toEqual(['high', 'low'])
    expect(out[0]!.owner).toEqual({ handle: 'rafa', displayName: 'Rafa', avatarUrl: null })
  })
})

describe('landing helpers', () => {
  it('siteHost takes the host of the configured site', () => {
    expect(siteHost('https://zerotohero.battoni.dev')).toBe('zerotohero.battoni.dev')
    expect(siteHost('http://localhost:3000/')).toBe('localhost:3000')
  })

  it('landingBurst spreads pieces on the circle', () => {
    const pieces = landingBurst(4, 10)
    expect(pieces).toHaveLength(4)
    expect(pieces[0]).toMatchObject({ x: 0, y: -10 })
    expect(pieces.every(p => Math.round(Math.hypot(p.x, p.y)) === 10)).toBe(true)
  })
})
