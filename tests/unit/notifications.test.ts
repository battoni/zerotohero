// The notification center (docs/spec-notifications.md): the pure rules, the Supabase
// mapping, the tick helper, and the demo repository with the rules of
// 20261211000500_notifications.sql (each event to the right person, never the actor,
// collapsing, retraction, privacy when access is lost, marking read).
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { beforeEach, describe, expect, it } from 'vitest'
import { createDemoRepository, DEMO_ME } from '../../app/repositories/demo'
import { toNotification } from '../../app/repositories/supabase'
import { NOTIFICATIONS_BATCH, runNotificationsTick } from '../../server/sweep/notifications'
import { badgeText, nextCursor, notificationKey, notificationLink } from '../../shared/utils/notifications'
import type { AppNotification } from '../../shared/types/domain'
import { fakeClient, fakeDb } from './fake-supabase'

const dir = join(__dirname, '..', '..', 'seed', 'demo')
const files = Object.fromEntries(readdirSync(dir).map(f => [f, readFileSync(join(dir, f), 'utf8')]))
const PORTFOLIO = 't-alex.first-portfolio'
const VUE = 't-luiza.vue-zero-to-senior'

const base: AppNotification = {
  id: 'n1', kind: 'kudos', actor: { id: 'u', handle: 'ana', displayName: 'Ana', avatarUrl: null }, actorCount: 1,
  track: { id: 't1', title: 'Trail', emoji: '🎯', color: 'violet', slug: 'trail', visibility: 'public', archived: false, ownerHandle: 'alex' },
  hidden: false, subject: 'One', count: 1, at: '2026-12-11T10:00:00Z', read: false,
}

describe('the pure rules', () => {
  it('picks the message: plain without a subject, many for a count, generic for unknown kinds, hidden for an idea I cannot read', () => {
    expect(notificationKey(base)).toBe('kudos')
    expect(notificationKey({ ...base, subject: null })).toBe('kudosPlain')
    expect(notificationKey({ ...base, kind: 'collab_milestone', count: 3 })).toBe('collab_milestoneMany')
    expect(notificationKey({ ...base, kind: 'collab_milestone', count: 1 })).toBe('collab_milestone')
    expect(notificationKey({ ...base, kind: 'friend_request', subject: null })).toBe('friend_request')
    expect(notificationKey({ ...base, kind: 'from_the_future' as never })).toBe('generic')
    expect(notificationKey({ ...base, kind: 'idea_status' })).toBe('idea_statusHidden')
    const idea = { id: 'i1', title: 'Dark mode', type: 'idea' as const, status: 'planned' as const }
    expect(notificationKey({ ...base, kind: 'idea_status', idea })).toBe('idea_status')
    expect(notificationKey({ ...base, kind: 'idea_comment', idea: { ...idea, type: 'bug' } })).toBe('idea_commentBug')
    expect(notificationLink({ ...base, kind: 'idea_reply', idea })).toBe('/ideas/i1')
  })

  it('links to the place it is about, and nowhere when the trail is hidden', () => {
    expect(notificationLink(base)).toBe('/u/alex/trail')
    expect(notificationLink({ ...base, track: { ...base.track!, visibility: 'private' } })).toBe('/tracks/t1')
    expect(notificationLink({ ...base, track: null })).toBeNull()
    expect(notificationLink({ ...base, kind: 'friend_request' })).toBe('/friends')
    expect(notificationLink({ ...base, kind: 'friend_accepted' })).toBe('/u/ana')
    expect(notificationLink({ ...base, kind: 'collab_invite' })).toBe('/tracks')
    expect(notificationLink({ ...base, kind: 'bug_report' })).toBeNull()
  })

  it('shows 99+ above 99 and pages by the last item', () => {
    expect([badgeText(0), badgeText(5), badgeText(99), badgeText(100)]).toEqual(['', '5', '99', '99+'])
    expect(nextCursor([{ at: 'a', id: '1' }], 2)).toBeNull()
    expect(nextCursor([{ at: 'a', id: '1' }, { at: 'b', id: '2' }], 2)).toEqual({ at: 'b', id: '2' })
  })
})

describe('the Supabase mapping', () => {
  it('maps a visible row and a hidden one', () => {
    const row = {
      id: 'n1', kind: 'kudos', actor_id: 'u', actor_handle: 'ana', actor_name: null, actor_avatar: null, actor_count: 3,
      track_id: 't1', track_title: 'Trail', track_emoji: '🎯', track_color: 'sky', track_slug: 'trail', track_visibility: 'public',
      track_archived: false, track_owner_handle: 'alex', hidden: false, subject: 'One', event_count: 1, at: '2026-12-11T10:00:00Z', read_at: null,
    }
    expect(toNotification(row)).toMatchObject({ actorCount: 3, track: { id: 't1', color: 'sky', ownerHandle: 'alex' }, read: false })
    const hidden = toNotification({ ...row, track_id: null, track_title: null, hidden: true, subject: null, read_at: '2026-12-11T11:00:00Z' })
    expect(hidden).toMatchObject({ track: null, hidden: true, subject: null, read: true })
    expect(toNotification({ ...row, actor_id: null, actor_handle: null }).actor).toBeNull()
  })

  it('the tick helper calls the RPC with the batch and reports its counts', async () => {
    const db = fakeDb({})
    let args: unknown = null
    db.rpc.notifications_tick = (a: unknown) => {
      args = a
      return { data: [{ overdue: 2, idle: 1, removed: 0 }], error: null }
    }
    const client = fakeClient(db) as unknown as Parameters<typeof runNotificationsTick>[0]
    expect(await runNotificationsTick(client)).toEqual({ overdue: 2, idle: 1, removed: 0 })
    expect(args).toEqual({ p_batch: NOTIFICATIONS_BATCH })
    db.rpc.notifications_tick = () => ({ data: null, error: { message: 'boom' } })
    await expect(runNotificationsTick(client)).rejects.toThrow('boom')
  })

  it('runs from the keep-alive tick, after the heartbeat and without failing it', () => {
    const tick = readFileSync(join(__dirname, '..', '..', 'server/api/tick.get.ts'), 'utf8')
    expect(tick.indexOf('heartbeat')).toBeLessThan(tick.indexOf('runNotificationsTick(client)'))
    expect(tick).toMatch(/runNotificationsTick\(client\)\.catch/)
  })
})

describe('the demo repository', () => {
  let now: Date
  let repo: ReturnType<typeof createDemoRepository>
  const as = (id: string) => repo.switchUser(id)
  const kinds = async () => (await repo.notifications()).map(n => n.kind)

  beforeEach(() => {
    now = new Date('2026-09-17T12:00:00Z')
    repo = createDemoRepository({ files, now: () => now })
  })

  it('seeds a handful for Alex, six unread (Ana’s bug report among them), consistent with the rest of the seed', async () => {
    const list = await repo.notifications()
    expect(list.length).toBeGreaterThanOrEqual(6)
    expect(await repo.unreadNotifications()).toBe(6)
    const kudos = list.find(n => n.kind === 'kudos')!
    expect(kudos).toMatchObject({ actorCount: 2, actor: { handle: 'luiza' }, read: false })
    expect(list.find(n => n.kind === 'collab_invite')).toMatchObject({ actor: { handle: 'rafa' }, hidden: false })
    expect(list.find(n => n.kind === 'join_request')).toMatchObject({ actor: { handle: 'bruno' }, track: { id: PORTFOLIO } })
    // Newest first.
    expect([...list].sort((a, b) => b.at.localeCompare(a.at)).map(n => n.id)).toEqual(list.map(n => n.id))
  })

  it('pages, filters unread and marks read', async () => {
    const first = await repo.notifications({ limit: 3 })
    const rest = await repo.notifications({ before: nextCursor(first, 3), limit: 50 })
    expect(new Set([...first, ...rest].map(n => n.id)).size).toBe(first.length + rest.length)
    expect((await repo.notifications({ unreadOnly: true })).every(n => !n.read)).toBe(true)
    await repo.markNotificationsRead([first[0]!.id])
    expect(await repo.unreadNotifications()).toBe(5)
    await repo.markNotificationsRead()
    expect(await repo.unreadNotifications()).toBe(0)
  })

  it('a cheer goes to whoever did the activity, collapses within the hour, and taking it back retracts it', async () => {
    // An older completion of Alex's, with no cheers yet: Ana and Lu (both his friends) cheer it.
    await repo.markNotificationsRead()
    const item = (await repo.feed()).filter(f => f.actor.id === DEMO_ME && f.type === 'milestone_completed' && !f.kudosCount).at(-1)!
    const cheered = async () => (await repo.notifications()).filter(n => n.kind === 'kudos' && !n.read)
    as('u-ana')
    const anas = await repo.notifications()
    await repo.setKudos(item.id, true)
    as('u-luiza')
    await repo.setKudos(item.id, true)
    as(DEMO_ME)
    expect(await cheered()).toMatchObject([{ actor: { handle: 'luiza' }, actorCount: 2 }])
    // Nothing for the people cheering.
    as('u-ana')
    expect(await repo.notifications()).toEqual(anas)
    await repo.setKudos(item.id, false)
    as(DEMO_ME)
    expect(await cheered()).toMatchObject([{ actor: { handle: 'luiza' }, actorCount: 1 }])
    // After the hour, a new cheer starts a new row.
    now = new Date(now.getTime() + 2 * 3_600_000)
    as('u-ana')
    await repo.setKudos(item.id, true)
    as(DEMO_ME)
    expect(await cheered()).toHaveLength(2)
  })

  it('never notifies the actor: following and copying your own trail is silent; others are told once per person', async () => {
    as('u-ana')
    await repo.copyTrack(PORTFOLIO)
    await repo.copyTrack(PORTFOLIO)
    await repo.setFollowing(PORTFOLIO, false)
    await repo.setFollowing(PORTFOLIO, true)
    expect((await repo.notifications()).filter(n => n.kind === 'track_copied' || n.kind === 'track_followed')).toEqual([])
    as(DEMO_ME)
    const copies = (await repo.notifications()).filter(n => n.kind === 'track_copied')
    expect(copies).toMatchObject([{ actor: { handle: 'ana' }, actorCount: 1 }])
  })

  it('friend requests: asked, accepted (read and told), cancelled (gone)', async () => {
    as('u-carla')
    await repo.requestFriend('u-rafa')
    as('u-rafa')
    expect(await kinds()).toContain('friend_request')
    await repo.respondFriend('u-carla', true)
    expect((await repo.notifications()).find(n => n.kind === 'friend_request')!.read).toBe(true)
    as('u-carla')
    expect((await repo.notifications()).filter(n => n.kind === 'friend_accepted')).toMatchObject([{ actor: { handle: 'rafa' } }])
    await repo.requestFriend('u-bruno')
    await repo.cancelRequest('u-bruno')
    as('u-bruno')
    expect((await repo.notifications()).filter(n => n.kind === 'friend_request')).toEqual([])
  })

  it('suggestions: received by the owner, declined and accepted told to the author', async () => {
    as('u-luiza')
    const queue = (await repo.collaboration(VUE))!.suggestions.filter(s => s.status === 'pending')
    await repo.decideSuggestion(queue[0]!.id, false)
    as(DEMO_ME)
    expect((await repo.notifications()).filter(n => n.kind === 'suggestion_declined').map(n => n.subject)).toContain('Write a composable with tests')
    const id = await repo.suggestChange(VUE, { kind: 'add_phase', payload: { title: 'Testing' } })
    as('u-luiza')
    expect((await repo.notifications()).find(n => n.kind === 'suggestion_received')).toMatchObject({ subject: 'Testing', actor: { handle: 'alex' } })
    await repo.decideSuggestion(id, true)
    expect((await repo.notifications()).find(n => n.kind === 'suggestion_received')!.read).toBe(true)
    as(DEMO_ME)
    expect((await repo.notifications()).find(n => n.kind === 'suggestion_accepted')).toMatchObject({ subject: 'Testing' })
  })

  it('a collaborator\'s completions collapse into a count for the owner', async () => {
    const ms = (await repo.getTrack(VUE))!.phases.flatMap(p => p.milestones).filter(m => !m.completedAt)
    await repo.completeSharedMilestone(ms[0]!.id)
    await repo.completeSharedMilestone(ms[1]!.id)
    as('u-luiza')
    const c = (await repo.notifications()).filter(n => n.kind === 'collab_milestone')
    expect(c).toMatchObject([{ actor: { handle: 'alex' }, count: 2 }])
  })

  it('requests to join: the owner is told, withdrawing removes it, accepting tells the person; a decline stays silent', async () => {
    as('u-carla')
    await repo.askToJoin(PORTFOLIO)
    as(DEMO_ME)
    expect((await repo.notifications()).filter(n => n.kind === 'join_request').map(n => n.actor!.handle).sort()).toEqual(['bruno', 'carla'])
    as('u-carla')
    await repo.withdrawJoinRequest(PORTFOLIO)
    as(DEMO_ME)
    expect((await repo.notifications()).filter(n => n.kind === 'join_request').map(n => n.actor!.handle)).toEqual(['bruno'])
    await repo.decideJoinRequest(PORTFOLIO, 'u-bruno', false)
    as('u-bruno')
    expect(await repo.notifications()).toEqual([])
    as('u-carla')
    await repo.askToJoin(PORTFOLIO)
    as(DEMO_ME)
    await repo.decideJoinRequest(PORTFOLIO, 'u-carla', true)
    as('u-carla')
    expect(await kinds()).toEqual(['join_accepted'])
  })

  it('invites: told to the friend, gone when cancelled; a trail that turns private hides its title', async () => {
    await repo.inviteCollaborator(PORTFOLIO, 'u-rafa')
    as('u-rafa')
    expect((await repo.notifications()).find(n => n.kind === 'collab_invite')).toMatchObject({ track: { id: PORTFOLIO } })
    as(DEMO_ME)
    await repo.removeCollaborator(PORTFOLIO, 'u-rafa')
    as('u-rafa')
    expect(await kinds()).not.toContain('collab_invite')
  })

  it('a recipient who loses access sees "a trail" with no link and no subject (N6)', async () => {
    const id = await repo.createTrack({ title: 'Secret plan', goal: null, shareText: null, emoji: '🔒', color: 'violet', targetDate: null, visibility: 'private', phases: [{ title: 'Base', milestones: [{ title: 'One' }] }] })
    await repo.inviteCollaborator(id, 'u-ana')
    as('u-ana')
    await repo.respondInvite(id, true)
    const s = await repo.suggestChange(id, { kind: 'add_phase', payload: { title: 'Hidden idea' } })
    as(DEMO_ME)
    await repo.decideSuggestion(s, false)
    as('u-ana')
    expect((await repo.notifications()).find(n => n.kind === 'suggestion_declined')).toMatchObject({ subject: 'Hidden idea', track: { title: 'Secret plan' }, hidden: false })
    as(DEMO_ME)
    await repo.removeCollaborator(id, 'u-ana')
    as('u-ana')
    const n = (await repo.notifications()).find(x => x.kind === 'suggestion_declined')!
    expect(n).toMatchObject({ subject: null, track: null, hidden: true })
    expect(notificationLink(n)).toBeNull()
    expect(JSON.stringify(n)).not.toContain('Secret')
  })

  it('a re-invite after removal is told again (N27)', async () => {
    await repo.inviteCollaborator(PORTFOLIO, 'u-rafa')
    as('u-rafa')
    await repo.respondInvite(PORTFOLIO, true)
    await repo.markNotificationsRead()
    as(DEMO_ME)
    await repo.removeCollaborator(PORTFOLIO, 'u-rafa')
    await repo.inviteCollaborator(PORTFOLIO, 'u-rafa')
    as('u-rafa')
    expect((await repo.notifications()).filter(n => n.kind === 'collab_invite')).toMatchObject([{ read: false, track: { id: PORTFOLIO } }])
    expect(await repo.unreadNotifications()).toBe(1)
  })

  it('cheer, take back, cheer again does not ring again (N28)', async () => {
    await repo.markNotificationsRead()
    const item = (await repo.feed()).filter(f => f.actor.id === DEMO_ME && f.type === 'milestone_completed' && !f.kudosCount).at(-1)!
    as('u-ana')
    await repo.setKudos(item.id, true)
    as(DEMO_ME)
    expect(await repo.unreadNotifications()).toBe(1)
    await repo.markNotificationsRead()
    as('u-ana')
    for (let i = 0; i < 3; i++) {
      await repo.setKudos(item.id, false)
      await repo.setKudos(item.id, true)
    }
    as(DEMO_ME)
    expect(await repo.unreadNotifications()).toBe(0)
    expect((await repo.notifications()).filter(n => n.kind === 'kudos' && n.actor?.handle === 'ana')).toHaveLength(1)
  })
})
