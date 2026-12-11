// Collaborative trails in demo mode: the in-memory repository follows the same rules as
// the RPCs of 20261210000900_collaboration.sql (docs/spec-ai-trails.md, feature 3).
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { beforeEach, describe, expect, it } from 'vitest'
import { createDemoRepository, DEMO_ME } from '../../app/repositories/demo'
import { RepoError } from '../../app/repositories/types'

const dir = join(__dirname, '..', '..', 'seed', 'demo')
const files = Object.fromEntries(readdirSync(dir).map(f => [f, readFileSync(join(dir, f), 'utf8')]))
const NOW = new Date('2026-09-17T12:00:00Z')
const PORTFOLIO = 't-alex.first-portfolio'
const VUE = 't-luiza.vue-zero-to-senior'
const AWS = 't-rafa.aws-developer-8-weeks'

let repo: ReturnType<typeof createDemoRepository>

beforeEach(() => {
  repo = createDemoRepository({ files, now: () => NOW })
})

const ids = async (trackId: string) => (await repo.getTrack(trackId))!.phases.flatMap(p => p.milestones)

describe('the seeded collaboration', () => {
  it('shows the owner a queue, the members and their progress', async () => {
    const c = (await repo.collaboration(PORTFOLIO))!
    expect(c.role).toBe('owner')
    expect(c.members.map(m => [m.profile.handle, m.role, m.status, m.done])).toEqual([['alex', 'owner', 'accepted', 3], ['ana', 'collaborator', 'accepted', 2]])
    expect(c.suggestions.map(s => [s.id, s.kind, s.status])).toEqual([['s-demo-deploy', 'add_milestone', 'pending'], ['s-demo-api', 'edit_milestone', 'pending']])
    expect(await repo.collabBadges()).toEqual({ invites: 1, suggestions: 2, requests: 1 })
  })

  it('shows Alex his own progress on Lu\'s trail, his suggestions and Rafa\'s invite', async () => {
    const t = (await repo.getTrack(VUE))!
    expect(t).toMatchObject({ isOwner: false, isCollaborator: true, done: 2 })
    expect(t.recentEvidence).toMatchObject([{ kind: 'link', url: 'https://github.com/alex/vue-product-card' }])
    const c = (await repo.collaboration(VUE))!
    expect(c.role).toBe('collaborator')
    expect(c.suggestions.map(s => s.status)).toEqual(['pending', 'rejected'])
    expect(await repo.listSharedTracks()).toMatchObject([{ id: VUE, done: 2 }])
    expect(await repo.myInvites()).toMatchObject([{ trackId: AWS, owner: { handle: 'rafa' } }])
    // A pending invitee does not read the trail.
    const aws = await repo.getTrack(AWS)
    expect(aws?.isCollaborator ?? false).toBe(false)
  })
})

describe('membership', () => {
  it('invites friends only, and the invitee accepts or declines', async () => {
    const python = (await repo.listMyTracks()).find(t => t.title === 'Python foundations')!
    await expect(repo.inviteCollaborator(python.id, 'u-bruno')).rejects.toMatchObject({ code: 'forbidden' })
    await expect(repo.inviteCollaborator(python.id, DEMO_ME)).rejects.toBeInstanceOf(RepoError)
    await repo.inviteCollaborator(python.id, 'u-luiza')
    await repo.inviteCollaborator(python.id, 'u-luiza')
    expect((await repo.collaboration(python.id))!.members.map(m => [m.profile.handle, m.status])).toEqual([['alex', 'accepted'], ['luiza', 'pending']])

    repo.switchUser('u-luiza')
    expect((await repo.getTrack(python.id))?.isCollaborator ?? false).toBe(false)
    expect((await repo.myInvites()).map(i => i.trackId)).toEqual([python.id])
    await repo.respondInvite(python.id, true)
    expect((await repo.getTrack(python.id))!.isCollaborator).toBe(true)
    expect((await repo.listSharedTracks()).map(t => t.id)).toContain(python.id)
  })

  it('declining removes the invite; the owner cannot invite into someone else\'s trail', async () => {
    await repo.respondInvite(AWS, false)
    expect(await repo.myInvites()).toEqual([])
    await expect(repo.inviteCollaborator(VUE, 'u-ana')).rejects.toMatchObject({ code: 'not_found' })
  })

  it('removing a member takes their progress, pending suggestions and feed items; leaving works too', async () => {
    repo.switchUser('u-ana')
    expect((await repo.feed()).some(f => f.type === 'milestone_completed' && f.actor.handle === 'ana' && f.track.id === PORTFOLIO)).toBe(true)
    repo.switchUser(DEMO_ME)
    await repo.removeCollaborator(PORTFOLIO, 'u-ana')
    expect((await repo.collaboration(PORTFOLIO))!.members).toHaveLength(1)
    expect((await repo.collaboration(PORTFOLIO))!.suggestions).toEqual([])
    expect((await repo.feed()).some(f => f.type === 'milestone_completed' && f.actor.handle === 'ana' && f.track.id === PORTFOLIO)).toBe(false)
    repo.switchUser('u-ana')
    expect((await repo.getTrack(PORTFOLIO))!.isCollaborator).toBe(false)
    expect(await repo.collaboration(PORTFOLIO)).toBeNull()

    repo.switchUser(DEMO_ME)
    await repo.removeCollaborator(VUE, DEMO_ME)
    expect(await repo.listSharedTracks()).toEqual([])
  })

  it('a follow made while a member goes with the membership, unless the trail is still visible', async () => {
    const python = (await repo.listMyTracks()).find(t => t.title === 'Python foundations')! // visibility: friends
    await repo.inviteCollaborator(python.id, 'u-luiza')
    repo.switchUser('u-luiza')
    await repo.respondInvite(python.id, true)
    await repo.setFollowing(python.id, true)
    repo.switchUser(DEMO_ME)
    // Still Alex's friend: the trail stays visible to her, so the follow stays.
    await repo.removeCollaborator(python.id, 'u-luiza')
    expect((await repo.getTrack(python.id))!.followers.map(f => f.handle)).toContain('luiza')

    await repo.inviteCollaborator(python.id, 'u-luiza')
    repo.switchUser('u-luiza')
    await repo.respondInvite(python.id, true)
    repo.switchUser(DEMO_ME)
    await repo.removeFriend('u-luiza') // the collaboration survives an unfriending (C11)
    await repo.removeCollaborator(python.id, 'u-luiza')
    expect((await repo.getTrack(python.id))!.followers.map(f => f.handle)).not.toContain('luiza')
    expect((await repo.feed()).some(f => f.type === 'track_followed' && f.actor.handle === 'luiza' && f.track.id === python.id)).toBe(false)
    repo.switchUser('u-luiza')
    expect(await repo.getTrack(python.id)).toBeNull()
  })

  it('a removed collaborator\'s actions answer not found, and the trail is gone from their lists', async () => {
    const before = await ids(VUE)
    repo.switchUser('u-luiza')
    await repo.removeCollaborator(VUE, DEMO_ME)
    repo.switchUser(DEMO_ME)
    for (const action of [
      () => repo.completeSharedMilestone(before.find(m => !m.completedAt)!.id),
      () => repo.reopenSharedMilestone(before.find(m => m.completedAt)!.id),
      () => repo.suggestChange(VUE, { kind: 'add_phase', payload: { title: 'Late' } }),
      () => repo.removeCollaborator(VUE, DEMO_ME),
    ]) {
      await expect(action()).rejects.toMatchObject({ code: 'not_found' })
    }
    expect((await repo.getTrack(VUE))?.isCollaborator ?? false).toBe(false)
    expect(await repo.listSharedTracks()).toEqual([])
    expect(await repo.collaboration(VUE)).toBeNull()
  })

  it('ending the collaboration removes everyone', async () => {
    await repo.endCollaboration(PORTFOLIO)
    expect((await repo.collaboration(PORTFOLIO))!.members).toHaveLength(1)
    expect(await repo.collabBadges()).toEqual({ invites: 1, suggestions: 0, requests: 1 })
  })
})

describe('suggestions', () => {
  it('a collaborator suggests; invalid ones and the owner are refused', async () => {
    const vue = await repo.getTrack(VUE)
    const phase = vue!.phases[0]!.id
    const id = await repo.suggestChange(VUE, { kind: 'add_milestone', phaseId: phase, payload: { title: '  Teleport  ', tag: '' }, message: ' hi ' })
    const c = (await repo.collaboration(VUE))!
    expect(c.suggestions.find(s => s.id === id)).toMatchObject({ payload: { title: 'Teleport', tag: null }, message: 'hi' })
    await expect(repo.suggestChange(VUE, { kind: 'add_milestone', phaseId: phase, payload: { title: ' ' } })).rejects.toMatchObject({ code: 'invalid' })
    await expect(repo.suggestChange(VUE, { kind: 'edit_milestone', milestoneId: 'nope', payload: { title: 'x' } })).rejects.toMatchObject({ code: 'not_found' })
    await expect(repo.suggestChange(PORTFOLIO, { kind: 'add_phase', payload: { title: 'Mine' } })).rejects.toMatchObject({ code: 'not_found' })
    await repo.withdrawSuggestion(id)
    expect((await repo.collaboration(VUE))!.suggestions.some(s => s.id === id)).toBe(false)
  })

  it('accepting a new milestone appends it with its content', async () => {
    await repo.decideSuggestion('s-demo-deploy', true)
    const build = (await repo.getTrack(PORTFOLIO))!.phases.find(p => p.title === 'Build')!
    expect(build.milestones.at(-1)).toMatchObject({ title: 'Deploy every project with CI', tag: 'project', completedAt: null })
    expect(build.milestones.at(-1)!.resources).toHaveLength(1)
    expect((await repo.collaboration(PORTFOLIO))!.suggestions[0]).toMatchObject({ id: 's-demo-api', status: 'pending' })
    await expect(repo.decideSuggestion('s-demo-deploy', true)).rejects.toMatchObject({ code: 'invalid' })
  })

  it('edit then accept applies the owner\'s version and keeps the original', async () => {
    await repo.decideSuggestion('s-demo-api', true, { practice: '  Login and one protected route.  ' })
    const api = (await ids(PORTFOLIO)).find(m => m.title.startsWith('Project two'))!
    expect(api.practice).toBe('Login and one protected route.')
    expect(api.resources).toEqual([])
    const s = (await repo.collaboration(PORTFOLIO))!.suggestions.find(x => x.id === 's-demo-api')!
    expect(s).toMatchObject({ status: 'accepted', appliedPayload: { practice: 'Login and one protected route.' } })
    expect(s.payload.resources).toHaveLength(1)
  })

  it('rejecting keeps the trail as it was; a gone target is a clear error', async () => {
    await repo.decideSuggestion('s-demo-deploy', false)
    expect((await ids(PORTFOLIO)).some(m => m.title.startsWith('Deploy'))).toBe(false)

    // The owner drops the milestone the edit targets.
    const t = (await repo.getTrack(PORTFOLIO))!
    await repo.updateTrack(PORTFOLIO, {
      title: t.title, goal: t.goal, shareText: t.shareText, emoji: t.emoji, color: t.color, targetDate: t.targetDate, visibility: t.visibility,
      phases: t.phases.map(p => ({ id: p.id, title: p.title, milestones: p.milestones.filter(m => !m.title.startsWith('Project two')).map(m => ({ id: m.id, title: m.title, tag: m.tag, dueDate: m.dueDate })) })),
    })
    await expect(repo.decideSuggestion('s-demo-api', true)).rejects.toMatchObject({ code: 'not_found' })
    expect((await repo.collaboration(PORTFOLIO))!.suggestions.find(x => x.id === 's-demo-api')!.milestoneId).toBeNull()
  })

  it('only the owner decides', async () => {
    await expect(repo.decideSuggestion('s-demo-composable', true)).rejects.toMatchObject({ code: 'not_found' })
  })
})

describe('own progress', () => {
  it('a collaborator completes and reopens their own, the owner\'s stays', async () => {
    const open = (await ids(VUE)).find(m => !m.completedAt)!
    repo.switchUser('u-luiza')
    const ownerBefore = (await ids(VUE)).map(m => m.completedAt)
    repo.switchUser(DEMO_ME)
    await repo.completeSharedMilestone(open.id, { timeSpentMinutes: 25, evidence: { kind: 'note', body: 'did it' } })
    await repo.completeSharedMilestone(open.id)
    const t = (await repo.getTrack(VUE))!
    expect(t.done).toBe(3)
    expect(t.phases.flatMap(p => p.milestones).find(m => m.id === open.id)).toMatchObject({ timeSpentMinutes: 25, evidenceCount: 1 })
    await expect(repo.completeSharedMilestone(open.id, { evidence: { kind: 'file' } })).rejects.toMatchObject({ code: 'invalid' })

    repo.switchUser('u-luiza')
    const owner = (await repo.getTrack(VUE))!
    expect(owner.isOwner).toBe(true)
    expect(owner.phases.flatMap(p => p.milestones).map(m => m.completedAt)).toEqual(ownerBefore)
    expect((await repo.collaboration(VUE))!.members.find(m => m.profile.handle === 'alex')!.done).toBe(3)
    // The member's completion is in the owner's feed.
    expect((await repo.feed()).some(f => f.actor.handle === 'alex' && f.track.id === VUE && f.milestoneTitle === open.title)).toBe(true)

    repo.switchUser(DEMO_ME)
    await repo.reopenSharedMilestone(open.id)
    expect((await repo.getTrack(VUE))!.done).toBe(2)
    await expect(repo.completeSharedMilestone((await ids(PORTFOLIO))[0]!.id)).rejects.toMatchObject({ code: 'not_found' })
  })

  it('counts toward my week', async () => {
    const open = (await ids(VUE)).find(m => !m.completedAt)!
    const since = new Date(NOW.getTime() - 86_400_000)
    const before = (await repo.myCompletionsSince(since)).length
    await repo.completeSharedMilestone(open.id)
    expect((await repo.myCompletionsSince(since)).length).toBe(before + 1)
  })

  it('a member who is not the author\'s friend sees the completion in the feed and can cheer it', async () => {
    const python = (await repo.listMyTracks()).find(t => t.title === 'Python foundations')!
    for (const who of ['u-luiza', 'u-rafa']) {
      repo.switchUser(DEMO_ME)
      await repo.inviteCollaborator(python.id, who)
      repo.switchUser(who)
      await repo.respondInvite(python.id, true)
    }
    repo.switchUser('u-luiza')
    await repo.removeFriend('u-rafa')
    await repo.completeSharedMilestone((await ids(python.id))[0]!.id)
    repo.switchUser('u-rafa')
    const item = (await repo.feed()).find(f => f.type === 'milestone_completed' && f.actor.handle === 'luiza' && f.track.id === python.id)!
    expect(item).toBeTruthy()
    await repo.setKudos(item.id, true)
    expect((await repo.feed()).find(f => f.id === item.id)).toMatchObject({ kudosCount: 1, kudosByMe: true })
    // Someone outside the trail and not her friend neither sees nor cheers it.
    repo.switchUser('u-bruno')
    expect((await repo.feed()).some(f => f.id === item.id)).toBe(false)
    await expect(repo.setKudos(item.id, true)).rejects.toMatchObject({ code: 'not_found' })
  })

  it('the owner reopening theirs keeps a member\'s feed item', async () => {
    repo.switchUser('u-ana')
    const first = (await ids(PORTFOLIO))[0]!
    expect(first.completedAt).not.toBeNull()
    repo.switchUser(DEMO_ME)
    await repo.reopenMilestone(first.id)
    expect((await repo.feed()).some(f => f.actor.handle === 'ana' && f.milestoneTitle === first.title)).toBe(true)
  })

  it('deleting the trail removes the collaboration', async () => {
    await repo.deleteTrack(PORTFOLIO)
    expect(await repo.collabBadges()).toEqual({ invites: 1, suggestions: 0, requests: 0 })
    repo.switchUser('u-ana')
    expect(await repo.listSharedTracks()).toEqual([])
  })
})
