// The shared-link choice screen (docs/spec-join.md): the pure rules in shared/utils/join.ts and
// the demo repository, which repeats the rules of 20261211000300_join_requests.sql.
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { beforeEach, describe, expect, it } from 'vitest'
import { createDemoRepository, DEMO_ME } from '../../app/repositories/demo'
import { RepoError } from '../../app/repositories/types'
import type { JoinOptions } from '../../shared/types/domain'
import { JOIN_LIMITS, PENDING_JOIN_TTL_MS, initialCard, isJoinChoice, joinFromQuery, joinReturnPath, markPendingJoin, opensByItself, pendingJoinKey, takePendingJoin, visitorChoiceKey } from '../../shared/utils/join'

const dir = join(__dirname, '..', '..', 'seed', 'demo')
const files = Object.fromEntries(readdirSync(dir).map(f => [f, readFileSync(join(dir, f), 'utf8')]))
const START = new Date('2026-09-17T12:00:00Z')
const PORTFOLIO = 't-alex.first-portfolio'
const ENGLISH = 't-ana.technical-english'
const VUE = 't-luiza.vue-zero-to-senior'

const none: JoinOptions = { choice: null, following: false, copyId: null, requested: false, invited: false, collaborator: false, friends: false, full: false }

describe('pure rules', () => {
  it('opens by itself only until there is a choice or any way in', () => {
    expect(opensByItself(none)).toBe(true)
    expect(opensByItself(null)).toBe(false)
    for (const patch of [{ choice: 'look' as const }, { following: true }, { copyId: 't1' }, { requested: true }, { invited: true }, { collaborator: true }]) {
      expect(opensByItself({ ...none, ...patch })).toBe(false)
    }
    // Friendship and a full trail do not count as a choice.
    expect(opensByItself({ ...none, friends: true, full: true })).toBe(true)
  })

  it('starts on the remembered card, else on what the person already does', () => {
    expect(initialCard(none)).toBeNull()
    expect(initialCard({ ...none, choice: 'look' })).toBeNull()
    expect(initialCard({ ...none, choice: 'template', following: true })).toBe('template')
    expect(initialCard({ ...none, requested: true, following: true })).toBe('collaborate')
    expect(initialCard({ ...none, invited: true })).toBe('collaborate')
    expect(initialCard({ ...none, following: true, copyId: 'x' })).toBe('follow')
    expect(initialCard({ ...none, copyId: 'x' })).toBe('template')
  })

  it('carries only the three cards through sign-in, on the bare address', () => {
    expect(joinFromQuery('follow')).toBe('follow')
    expect(joinFromQuery(['collaborate', 'follow'])).toBe('collaborate')
    expect(joinFromQuery('look')).toBeNull()
    expect(joinFromQuery('delete')).toBeNull()
    expect(joinFromQuery(undefined)).toBeNull()
    expect(joinReturnPath('/u/ana/technical-english?join=follow#x', 'template')).toBe('/u/ana/technical-english?join=template')
    expect(isJoinChoice('look')).toBe(true)
    expect(isJoinChoice('maybe')).toBe(false)
    expect(visitorChoiceKey('t1')).toBe('zth_join:t1')
  })

  it('the pending-join marker is read once, only while fresh, and only as one of the three cards (J19)', () => {
    const m = new Map<string, string>()
    const store = { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) }
    const at = 1_000_000_000
    markPendingJoin('t1', 'follow', at, store)
    expect(m.has(pendingJoinKey('t1'))).toBe(true)
    expect(takePendingJoin('t2', at, store)).toBeNull()
    expect(takePendingJoin('t1', at + 1000, store)).toBe('follow')
    expect(takePendingJoin('t1', at + 1000, store)).toBeNull()
    markPendingJoin('t1', 'template', at, store)
    expect(takePendingJoin('t1', at + PENDING_JOIN_TTL_MS + 1, store)).toBeNull()
    expect(m.size).toBe(0)
    m.set(pendingJoinKey('t1'), JSON.stringify({ card: 'look', at }))
    expect(takePendingJoin('t1', at, store)).toBeNull()
    m.set(pendingJoinKey('t1'), 'junk')
    expect(takePendingJoin('t1', at, store)).toBeNull()
    m.set(pendingJoinKey('t1'), JSON.stringify({ card: 'follow', at: at + 60_000 }))
    expect(takePendingJoin('t1', at, store)).toBeNull()
  })
})

describe('demo repository', () => {
  let now: Date
  let repo: ReturnType<typeof createDemoRepository>
  beforeEach(() => {
    now = START
    repo = createDemoRepository({ files, now: () => now })
  })

  it('seeds Bruno, not a friend yet, asking to collaborate on Alex\'s portfolio', async () => {
    expect((await repo.collaboration(PORTFOLIO))!.requests.map(r => [r.profile.handle, r.friends])).toEqual([['bruno', false]])
    expect((await repo.incomingJoinRequests()).map(r => [r.trackId, r.profile.handle])).toEqual([[PORTFOLIO, 'bruno']])
    expect((await repo.collabBadges()).requests).toBe(1)
  })

  it('join options for a friend, nothing for the owner or a trail they cannot see', async () => {
    expect(await repo.joinOptions(ENGLISH)).toEqual({ ...none, friends: true })
    expect(await repo.joinOptions(PORTFOLIO)).toBeNull()
    expect((await repo.joinOptions(VUE))!.collaborator).toBe(true)
    repo.switchUser('u-carla')
    // Alex's friends-only Python trail: Carla is not his friend.
    expect(await repo.joinOptions('t-alex.python-foundations')).toBeNull()
  })

  it('remembers the choice; refuses an unknown one and the owner', async () => {
    await repo.setJoinChoice(ENGLISH, 'look')
    await repo.setJoinChoice(ENGLISH, 'follow')
    expect((await repo.joinOptions(ENGLISH))!.choice).toBe('follow')
    await expect(repo.setJoinChoice(ENGLISH, 'maybe')).rejects.toMatchObject({ code: 'invalid' })
    await expect(repo.setJoinChoice(PORTFOLIO, 'look')).rejects.toMatchObject({ code: 'not_found' })
  })

  it('a copy and a follow show on the options', async () => {
    await repo.setFollowing(ENGLISH, true)
    const copy = await repo.copyTrack(ENGLISH)
    expect(await repo.joinOptions(ENGLISH)).toMatchObject({ following: true, copyId: copy })
  })

  it('a non-friend asks (once), withdraws and asks again; the owner accepts: member and friend', async () => {
    repo.switchUser('u-carla')
    await repo.askToJoin(PORTFOLIO)
    await repo.askToJoin(PORTFOLIO)
    expect((await repo.joinOptions(PORTFOLIO))!.requested).toBe(true)
    await repo.withdrawJoinRequest(PORTFOLIO)
    expect((await repo.joinOptions(PORTFOLIO))!.requested).toBe(false)
    await repo.askToJoin(PORTFOLIO)

    repo.switchUser(DEMO_ME)
    expect((await repo.collaboration(PORTFOLIO))!.requests.map(r => r.profile.handle)).toEqual(['bruno', 'carla'])
    await repo.decideJoinRequest(PORTFOLIO, 'u-carla', true)
    const c = (await repo.collaboration(PORTFOLIO))!
    expect(c.members.map(m => [m.profile.handle, m.status])).toContainEqual(['carla', 'accepted'])
    expect(c.requests.map(r => r.profile.handle)).toEqual(['bruno'])
    expect((await repo.friends()).friends.map(f => f.handle)).toContain('carla')

    // Bruno's pending friend request becomes the friendship, not a second one.
    await repo.decideJoinRequest(PORTFOLIO, 'u-bruno', true)
    const friends = await repo.friends()
    expect(friends.friends.map(f => f.handle)).toContain('bruno')
    expect(friends.incoming.map(f => f.handle)).not.toContain('bruno')
    expect((await repo.collabBadges()).requests).toBe(0)
  })

  it('declining is silent: still "requested" for 30 days, even after withdraw and ask; then a new request', async () => {
    repo.switchUser('u-carla')
    await repo.askToJoin(PORTFOLIO)
    repo.switchUser(DEMO_ME)
    await repo.decideJoinRequest(PORTFOLIO, 'u-carla', false)
    expect((await repo.collaboration(PORTFOLIO))!.requests.map(r => r.profile.handle)).toEqual(['bruno'])
    await expect(repo.decideJoinRequest(PORTFOLIO, 'u-carla', true)).rejects.toMatchObject({ code: 'not_found' })

    repo.switchUser('u-carla')
    expect((await repo.joinOptions(PORTFOLIO))!.requested).toBe(true)
    await repo.withdrawJoinRequest(PORTFOLIO)
    await repo.askToJoin(PORTFOLIO)
    expect((await repo.joinOptions(PORTFOLIO))!.requested).toBe(true)
    repo.switchUser(DEMO_ME)
    expect((await repo.collaboration(PORTFOLIO))!.requests.map(r => r.profile.handle)).toEqual(['bruno'])

    now = new Date(START.getTime() + (JOIN_LIMITS.declineDays + 1) * 86_400_000)
    repo.switchUser('u-carla')
    expect((await repo.joinOptions(PORTFOLIO))!.requested).toBe(false)
    await repo.askToJoin(PORTFOLIO)
    repo.switchUser(DEMO_ME)
    expect((await repo.collaboration(PORTFOLIO))!.requests.map(r => r.profile.handle)).toEqual(['bruno', 'carla'])
  })

  it('the owner and someone invited cannot ask; a collaborator asking is harmless', async () => {
    await expect(repo.askToJoin(PORTFOLIO)).rejects.toMatchObject({ code: 'invalid' })
    // Rafa invited Alex to the AWS trail, which is public.
    await expect(repo.askToJoin('t-rafa.aws-developer-8-weeks')).rejects.toBeInstanceOf(RepoError)
    await repo.askToJoin(VUE)
    expect((await repo.joinOptions(VUE))!.requested).toBe(false)
  })

  it('only the owner decides', async () => {
    repo.switchUser('u-ana')
    await expect(repo.decideJoinRequest(PORTFOLIO, 'u-bruno', true)).rejects.toMatchObject({ code: 'not_found' })
    repo.switchUser(DEMO_ME)
    await expect(repo.decideJoinRequest(PORTFOLIO, 'u-carla', true)).rejects.toMatchObject({ code: 'not_found' })
  })

  it('accepting an invite removes the person\'s open request', async () => {
    repo.switchUser('u-luiza')
    await repo.askToJoin(PORTFOLIO)
    repo.switchUser(DEMO_ME)
    await repo.inviteCollaborator(PORTFOLIO, 'u-luiza')
    repo.switchUser('u-luiza')
    await repo.respondInvite(PORTFOLIO, true)
    repo.switchUser(DEMO_ME)
    expect((await repo.collaboration(PORTFOLIO))!.requests.map(r => r.profile.handle)).toEqual(['bruno'])
  })

  it('limits: 10 open requests per person, 20 asks a day', async () => {
    // Build enough public trails for Carla to ask on.
    repo.switchUser(DEMO_ME)
    const trails: string[] = []
    for (let i = 0; i < 21; i++) {
      trails.push(await repo.createTrack({ title: `Open ${i}`, goal: null, shareText: null, emoji: '🎯', color: 'violet', targetDate: null, visibility: 'public', phases: [{ title: 'A', milestones: [{ title: 'One', tag: null, dueDate: null }] }] }))
    }
    repo.switchUser('u-carla')
    for (let i = 0; i < JOIN_LIMITS.openPerPerson; i++) await repo.askToJoin(trails[i]!)
    await expect(repo.askToJoin(trails[10]!)).rejects.toMatchObject({ code: 'invalid' })
    for (let i = 0; i < JOIN_LIMITS.openPerPerson; i++) await repo.withdrawJoinRequest(trails[i]!)
    for (let i = 10; i < JOIN_LIMITS.perDay; i++) {
      await repo.askToJoin(trails[i]!)
      await repo.withdrawJoinRequest(trails[i]!)
    }
    await expect(repo.askToJoin(trails[20]!)).rejects.toMatchObject({ code: 'invalid' })
    now = new Date(START.getTime() + 25 * 3_600_000)
    await repo.askToJoin(trails[20]!)
  })

  it('a declined request counts as open, and declined or pending answer alike at the caps (J20)', async () => {
    repo.switchUser(DEMO_ME)
    const trails: string[] = []
    for (let i = 0; i < 12; i++) {
      trails.push(await repo.createTrack({ title: `Cap ${i}`, goal: null, shareText: null, emoji: '🎯', color: 'violet', targetDate: null, visibility: 'public', phases: [{ title: 'A', milestones: [{ title: 'One', tag: null, dueDate: null }] }] }))
    }
    repo.switchUser('u-carla')
    for (let i = 0; i < 10; i++) await repo.askToJoin(trails[i]!)
    repo.switchUser(DEMO_ME)
    await repo.decideJoinRequest(trails[0]!, 'u-carla', false)
    repo.switchUser('u-carla')
    // Still 10 open: the declined one counts, as joinOptions shows it as requested.
    await expect(repo.askToJoin(trails[10]!)).rejects.toMatchObject({ code: 'invalid' })
    await repo.withdrawJoinRequest(trails[0]!)
    await repo.withdrawJoinRequest(trails[1]!)
    await repo.askToJoin(trails[10]!)
    await repo.askToJoin(trails[11]!)
    // At the cap again: the declined (A) and the pending (B) one get the same answer.
    await expect(repo.askToJoin(trails[0]!)).rejects.toMatchObject({ code: 'invalid' })
    await expect(repo.askToJoin(trails[1]!)).rejects.toMatchObject({ code: 'invalid' })
  })

  it('deleting a trail takes its requests and choices', async () => {
    repo.switchUser('u-carla')
    await repo.askToJoin(PORTFOLIO)
    await repo.setJoinChoice(PORTFOLIO, 'collaborate')
    repo.switchUser(DEMO_ME)
    await repo.deleteTrack(PORTFOLIO)
    expect(await repo.incomingJoinRequests()).toEqual([])
  })
})
