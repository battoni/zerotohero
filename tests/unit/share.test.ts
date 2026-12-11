// Sharing a trail or a course (docs/spec-notifications.md, N20+): the pure rules of the dialog
// and the demo repository with the rules of 20261211000500_share.sql.
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { beforeEach, describe, expect, it } from 'vitest'
import { createDemoRepository } from '../../app/repositories/demo'
import { RepoError } from '../../app/repositories/types'
import { notificationLink } from '../../shared/utils/notifications'
import { filterTargets, sendState, shareMessage, shareUrl } from '../../shared/utils/share'
import type { ShareTarget } from '../../shared/types/domain'

const dir = join(__dirname, '..', '..', 'seed', 'demo')
const files = Object.fromEntries(readdirSync(dir).map(f => [f, readFileSync(join(dir, f), 'utf8')]))
const PORTFOLIO = 't-alex.first-portfolio'
const PYTHON = 't-alex.python-foundations'
const COURSE = 'c-alex.become-a-developer'

const target = (handle: string, canSee = true, displayName: string | null = null): ShareTarget =>
  ({ profile: { id: `u-${handle}`, handle, displayName, avatarUrl: null }, canSee, shared: false, member: false })

describe('the pure rules', () => {
  it('builds the absolute address', () => {
    expect(shareUrl('https://zerotohero.battoni.dev/', '/pt-BR/u/ana/x')).toBe('https://zerotohero.battoni.dev/pt-BR/u/ana/x')
    expect(shareUrl('http://localhost:3111', 'tracks/1')).toBe('http://localhost:3111/tracks/1')
  })

  it('decides what "Send to friends" shows', () => {
    expect(sendState('private', [target('ana')]).mode).toBe('private')
    expect(sendState('public', []).mode).toBe('none')
    expect(sendState('friends', [target('bia', false)])).toMatchObject({ mode: 'hidden', leftOut: 1 })
    expect(sendState('friends', [target('ana'), target('bia', false)])).toMatchObject({ mode: 'list', leftOut: 1, pickable: [{ profile: { handle: 'ana' } }] })
  })

  it('filters by name or handle, ignoring case, accents and "@"', () => {
    const list = [target('ana', true, 'Ana Lúcia'), target('rafa', true, 'Rafa')]
    expect(filterTargets(list, '@RAF').map(t => t.profile.handle)).toEqual(['rafa'])
    expect(filterTargets(list, 'lucia').map(t => t.profile.handle)).toEqual(['ana'])
    expect(filterTargets(list, ' ')).toHaveLength(2)
  })

  it('trims the note and caps it at 280 characters', () => {
    expect(shareMessage('  ')).toEqual({ value: null, tooLong: false })
    expect(shareMessage(' hi ')).toEqual({ value: 'hi', tooLong: false })
    expect(shareMessage('😀'.repeat(280)).tooLong).toBe(false)
    expect(shareMessage('x'.repeat(281)).tooLong).toBe(true)
  })
})

describe('the demo repository', () => {
  let repo: ReturnType<typeof createDemoRepository>
  let now: Date
  const as = (id: string) => repo.switchUser(id)
  const sharedWithMe = async () => (await repo.notifications()).filter(n => n.kind === 'track_shared' || n.kind === 'course_shared')

  beforeEach(() => {
    now = new Date('2026-09-17T12:00:00Z')
    repo = createDemoRepository({ files, now: () => now })
  })

  it('lists my friends with who can see it and who is already in it', async () => {
    const list = await repo.shareTargets('track', PORTFOLIO)
    expect(list.map(t => [t.profile.handle, t.canSee, t.member, t.shared])).toEqual([
      ['ana', true, true, false], ['luiza', true, false, false], ['rafa', true, false, false],
    ])
  })

  it('sends with a note; the friend gets a notification linking to the plain trail address; nothing for me', async () => {
    expect(await repo.shareWithFriends('track', PORTFOLIO, ['u-rafa', 'u-luiza'], '  Worth it ')).toBe(2)
    expect(await sharedWithMe()).toEqual([])
    as('u-rafa')
    const [n] = await sharedWithMe()
    expect(n).toMatchObject({ kind: 'track_shared', actor: { handle: 'alex' }, message: 'Worth it', track: { id: PORTFOLIO } })
    expect(notificationLink(n!)).toBe('/u/alex/my-first-portfolio')
    expect(notificationLink(n!)).not.toContain('join')
  })

  it('a course too', async () => {
    expect(await repo.shareWithFriends('course', COURSE, ['u-ana'], null)).toBe(1)
    as('u-ana')
    const [n] = await sharedWithMe()
    expect(n).toMatchObject({ kind: 'course_shared', course: { id: COURSE }, message: null })
    expect(notificationLink(n!)).toMatch(/^\/u\/alex\/c\//)
  })

  it('dedupes within 24 hours and shows "sent today"; after a day it sends again', async () => {
    expect(await repo.shareWithFriends('track', PORTFOLIO, ['u-rafa'], null)).toBe(1)
    expect(await repo.shareWithFriends('track', PORTFOLIO, ['u-rafa'], null)).toBe(0)
    expect((await repo.shareTargets('track', PORTFOLIO)).find(t => t.profile.handle === 'rafa')!.shared).toBe(true)
    now = new Date(now.getTime() + 25 * 3_600_000)
    expect(await repo.shareWithFriends('track', PORTFOLIO, ['u-rafa'], null)).toBe(1)
  })

  it('only friends; only those who can see it; never an item I cannot see; validates', async () => {
    await expect(repo.shareWithFriends('track', PORTFOLIO, ['u-bruno'], null)).rejects.toThrow(RepoError)
    await expect(repo.shareWithFriends('track', PORTFOLIO, [], null)).rejects.toThrow(/recipients/)
    await expect(repo.shareWithFriends('track', PORTFOLIO, ['u-rafa'], 'x'.repeat(281))).rejects.toThrow(/message/)
    // Ana makes a friend (Carla) who is not Alex's friend: Alex's friends-only trail is not hers to tell.
    as('u-ana')
    await repo.requestFriend('u-carla')
    as('u-carla')
    await repo.respondFriend('u-ana', true)
    as('u-ana')
    const list = await repo.shareTargets('track', PYTHON)
    expect(list.map(t => [t.profile.handle, t.canSee, t.member])).toEqual([['alex', true, true], ['carla', false, false]])
    expect(await repo.shareWithFriends('track', PYTHON, ['u-carla'], null)).toBe(0)
    as('u-carla')
    expect(await sharedWithMe()).toEqual([])
    expect(await repo.shareTargets('track', PYTHON)).toEqual([])
    await expect(repo.shareWithFriends('track', PYTHON, ['u-ana'], null)).rejects.toThrow(/not_found/)
  })
})
