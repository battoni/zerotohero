// The shared-link choice screen for courses (docs/spec-join.md, "Cursos"): the demo repository
// repeats the rules of 20261211000900_course_join.sql (follow and its cascade, the unfollow
// rule, the template of visible trails, one approval for every trail, silent decline), and the
// notification center names and links the three new kinds.
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { beforeEach, describe, expect, it } from 'vitest'
import { createDemoRepository, DEMO_ME } from '../../app/repositories/demo'
import { notificationKey, notificationLink } from '../../shared/utils/notifications'
import type { AppNotification } from '../../shared/types/domain'

const dir = join(__dirname, '..', '..', 'seed', 'demo')
const files = Object.fromEntries(readdirSync(dir).map(f => [f, readFileSync(join(dir, f), 'utf8')]))
const START = new Date('2026-09-17T12:00:00Z')
const COURSE = 'c-alex.become-a-developer'
const PYTHON = 't-alex.python-foundations'
const PORTFOLIO = 't-alex.first-portfolio'

let now: Date
let repo: ReturnType<typeof createDemoRepository>
beforeEach(() => {
  now = START
  repo = createDemoRepository({ files, now: () => now })
})

const followed = async () => {
  const out: string[] = []
  for (const id of [PYTHON, PORTFOLIO]) if ((await repo.joinOptions(id))?.following) out.push(id)
  return out
}

describe('options', () => {
  it('a friend sees every trail; a stranger sees the public one and how many are hidden; nothing for the owner', async () => {
    repo.switchUser('u-ana')
    expect(await repo.courseJoinOptions(COURSE)).toMatchObject({ choice: null, following: false, copyId: null, requested: false, invited: false, collaborator: false, friends: true, full: false, trails: 2, hidden: 0 })
    repo.switchUser('u-carla')
    expect(await repo.courseJoinOptions(COURSE)).toMatchObject({ friends: false, trails: 1, hidden: 1 })
    repo.switchUser(DEMO_ME)
    expect(await repo.courseJoinOptions(COURSE)).toBeNull()
  })

  it('remembers the choice; refuses an unknown one and the owner', async () => {
    repo.switchUser('u-ana')
    await repo.setCourseJoinChoice(COURSE, 'look')
    expect((await repo.courseJoinOptions(COURSE))!.choice).toBe('look')
    await expect(repo.setCourseJoinChoice(COURSE, 'maybe' as never)).rejects.toMatchObject({ code: 'invalid' })
    repo.switchUser(DEMO_ME)
    await expect(repo.setCourseJoinChoice(COURSE, 'look')).rejects.toMatchObject({ code: 'not_found' })
  })
})

describe('follow (CJ-c)', () => {
  it('follows the course and only the trails the follower sees; the owner gets one course notification', async () => {
    repo.switchUser('u-carla')
    await repo.followCourse(COURSE)
    expect(await followed()).toEqual([PORTFOLIO])
    expect((await repo.listFollowedCourses()).map(c => [c.id, c.trackCount])).toEqual([[COURSE, 1]])
    repo.switchUser(DEMO_ME)
    const mine = await repo.notifications()
    expect(mine.filter(n => n.kind === 'course_followed').map(n => n.course?.id)).toEqual([COURSE])
    expect(mine.some(n => n.kind === 'track_followed' && n.actor?.id === 'u-carla')).toBe(false)
  })

  it('a trail the owner adds later is followed automatically; one unfollowed on its own stays unfollowed', async () => {
    repo.switchUser('u-ana')
    await repo.followCourse(COURSE)
    await repo.setFollowing(PYTHON, false)
    repo.switchUser(DEMO_ME)
    const added = await repo.createTrack({ title: 'Added later', goal: null, emoji: '🧪', color: 'mint', visibility: 'public', targetDate: null, phases: [{ title: 'A', milestones: [{ title: 'One' }] }] } as never)
    const c = (await repo.getCourse(COURSE))!
    await repo.saveCourse(COURSE, { title: c.title, goal: c.goal, emoji: c.emoji, color: c.color, visibility: c.visibility, trackIds: [...c.trails.map(t => t.id), added] })
    repo.switchUser('u-ana')
    expect((await repo.joinOptions(added))!.following).toBe(true)
    expect((await repo.joinOptions(PYTHON))!.following).toBe(false)
  })

  it('unfollowing takes back the trails followed through it, keeps one followed before, or keeps all on request', async () => {
    repo.switchUser('u-ana')
    await repo.setFollowing(PORTFOLIO, true)
    await repo.followCourse(COURSE)
    expect(await followed()).toEqual([PYTHON, PORTFOLIO])
    await repo.unfollowCourse(COURSE, true)
    expect(await followed()).toEqual([PORTFOLIO])
    expect((await repo.courseJoinOptions(COURSE))!.following).toBe(false)
    await repo.followCourse(COURSE)
    await repo.unfollowCourse(COURSE, false)
    expect(await followed()).toEqual([PYTHON, PORTFOLIO])
    expect(await repo.listFollowedCourses()).toEqual([])
  })

  it('the owner cannot follow their own course', async () => {
    await expect(repo.followCourse(COURSE)).rejects.toMatchObject({ code: 'invalid' })
  })
})

describe('use as template (CJ-a)', () => {
  it('copies the course privately with only the visible trails, in order, at zero; the original is untouched', async () => {
    const before = await repo.getCourse(COURSE)
    repo.switchUser('u-carla')
    const made = await repo.copyCourse(COURSE)
    expect(made).toMatchObject({ copied: 1, skipped: 1 })
    const copy = (await repo.getCourse(made.id))!
    expect(copy).toMatchObject({ visibility: 'private', title: before!.title, isOwner: true, done: 0 })
    expect(copy.trails.map(t => [t.title, t.sourceTrackId, t.visibility])).toEqual([['My first portfolio', PORTFOLIO, 'private']])
    expect((await repo.courseJoinOptions(COURSE))!.copyId).toBe(made.id)
    repo.switchUser('u-ana')
    expect(await repo.copyCourse(COURSE)).toMatchObject({ copied: 2, skipped: 0 })
    repo.switchUser(DEMO_ME)
    const shape = (c: typeof before) => c && { ...c, trails: c.trails.map(t => [t.id, t.done, t.total, t.visibility]) }
    expect(shape(await repo.getCourse(COURSE))).toEqual(shape(before))
    // Each trail counts as copied, as a trail copied on its own.
    expect((await repo.notifications()).filter(n => n.kind === 'track_copied').length).toBeGreaterThan(0)
  })
})

describe('ask to collaborate (CJ-b)', () => {
  it('one request; one approval joins every trail and makes friends; one notification, none per trail', async () => {
    repo.switchUser('u-carla')
    await repo.askToJoinCourse(COURSE)
    await repo.askToJoinCourse(COURSE)
    expect((await repo.courseJoinOptions(COURSE))!.requested).toBe(true)
    repo.switchUser(DEMO_ME)
    expect((await repo.incomingCourseJoinRequests()).map(r => [r.courseId, r.profile.handle, r.friends])).toEqual([[COURSE, 'carla', false]])
    expect((await repo.collabBadges()).requests).toBe(2)
    expect((await repo.notifications()).filter(n => n.kind === 'course_join_request').map(n => n.course?.id)).toEqual([COURSE])
    expect(await repo.decideCourseJoinRequest(COURSE, 'u-carla', true)).toBe(2)
    expect((await repo.collaboration(PYTHON))!.members.map(m => [m.profile.handle, m.status])).toContainEqual(['carla', 'accepted'])
    expect((await repo.collaboration(PORTFOLIO))!.members.map(m => [m.profile.handle, m.status])).toContainEqual(['carla', 'accepted'])
    expect((await repo.friends()).friends.map(f => f.handle)).toContain('carla')
    repo.switchUser('u-carla')
    const told = await repo.notifications()
    expect(told.filter(n => n.kind === 'course_join_accepted').map(n => n.course?.id)).toEqual([COURSE])
    expect(told.some(n => n.kind === 'join_accepted')).toBe(false)
    expect(await repo.courseJoinOptions(COURSE)).toMatchObject({ collaborator: true, requested: false, trails: 2, hidden: 0 })
  })

  it('a decline is silent and withdrawing and asking again does not reopen it', async () => {
    repo.switchUser('u-carla')
    await repo.askToJoinCourse(COURSE)
    repo.switchUser(DEMO_ME)
    expect(await repo.decideCourseJoinRequest(COURSE, 'u-carla', false)).toBe(0)
    repo.switchUser('u-carla')
    expect((await repo.courseJoinOptions(COURSE))!.requested).toBe(true)
    expect((await repo.notifications()).some(n => n.kind.startsWith('course_join'))).toBe(false)
    await repo.withdrawCourseJoinRequest(COURSE)
    expect((await repo.courseJoinOptions(COURSE))!.requested).toBe(false)
    await repo.askToJoinCourse(COURSE)
    repo.switchUser(DEMO_ME)
    expect(await repo.incomingCourseJoinRequests()).toEqual([])
  })

  it('withdrawing a pending request takes the owner notification away', async () => {
    repo.switchUser('u-carla')
    await repo.askToJoinCourse(COURSE)
    await repo.withdrawCourseJoinRequest(COURSE)
    repo.switchUser(DEMO_ME)
    expect(await repo.incomingCourseJoinRequests()).toEqual([])
    expect((await repo.notifications()).some(n => n.kind === 'course_join_request')).toBe(false)
  })

  it('deleting the course takes its follows, requests and choices; the trail follows stay', async () => {
    repo.switchUser('u-ana')
    await repo.followCourse(COURSE)
    await repo.askToJoinCourse(COURSE)
    repo.switchUser(DEMO_ME)
    await repo.deleteCourse(COURSE)
    expect((await repo.collabBadges()).requests).toBe(1)
    repo.switchUser('u-ana')
    expect(await repo.listFollowedCourses()).toEqual([])
    expect(await followed()).toEqual([PYTHON, PORTFOLIO])
  })
})

describe('notifications of courses', () => {
  const base: AppNotification = {
    id: 'n', kind: 'course_followed', actor: { id: 'u', handle: 'ana', displayName: 'Ana', avatarUrl: null }, actorCount: 1, track: null,
    course: { id: 'c1', title: 'C', emoji: '🧭', color: 'sky', slug: 'c', visibility: 'public', ownerHandle: 'alex' },
    hidden: false, message: null, subject: null, count: 1, at: '2026-12-11T00:00:00Z', read: false,
  }
  it('has its own text and links to the course; nowhere when the course is hidden', () => {
    for (const kind of ['course_followed', 'course_join_request', 'course_join_accepted'] as const) {
      expect(notificationKey({ ...base, kind })).toBe(kind)
      expect(notificationLink({ ...base, kind })).toBe('/u/alex/c/c')
      expect(notificationLink({ ...base, kind, course: null })).toBeNull()
    }
  })
})
