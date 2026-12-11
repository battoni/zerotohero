import { describe, expect, it } from 'vitest'
import type { TrackSummary } from '../../shared/types/domain'
import { SHOWCASE_LIMIT, shapeShowcase, showcaseFromSummaries } from '../../shared/utils/showcase'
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
    expect(out[0]).toEqual({ id: 'a', slug: 's-a', title: 'T a', emoji: '🦀', color: 'coral', copiesCount: 5, done: 5, total: 9, owner: { handle: 'ana', displayName: null, avatarUrl: null } })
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
