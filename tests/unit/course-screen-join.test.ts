// @vitest-environment nuxt
// The shared-link choice screen on the course page (docs/spec-join.md, "Cursos"): opens on the
// first visit only, each card does its way in (follow, copy and open the copy with its result,
// ask), unfollowing asks about the trails, a `?join=` waits for the J19 marker, and the owner
// approves a course request on the page.
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import { enableAutoUnmount, flushPromises } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import Screen from '../../app/components/course/Screen.vue'
import { buildDemoState, createDemoRepository, DEMO_ME, type DemoState } from '../../app/repositories/demo'
import { NOTHING_TO_JOIN, RepoError, type DataRepository } from '../../app/repositories/types'
import { markPendingJoin } from '../../shared/utils/join'

const COURSE = 'c-alex.become-a-developer'
const dir = join(process.cwd(), 'seed', 'demo')
const files = Object.fromEntries(readdirSync(dir).map(f => [f, readFileSync(join(dir, f), 'utf8')]))

const h = vi.hoisted(() => ({ repo: null as unknown as DataRepository, navigate: vi.fn() }))
mockNuxtImport('useRepo', () => () => h.repo)
mockNuxtImport('useSession', () => () => ({ loggedIn: ref(true), me: ref({ id: 'u-ana', handle: 'ana', displayName: 'Ana' }), mode: 'demo' }))
mockNuxtImport('navigateTo', () => h.navigate)

let demo: ReturnType<typeof createDemoRepository>
enableAutoUnmount(afterEach)
beforeEach(() => {
  h.navigate.mockReset()
  demo = createDemoRepository({ files, now: () => new Date('2026-09-17T12:00:00Z') })
  demo.switchUser('u-ana')
  h.repo = Object.assign(Object.create(demo), { collabBadges: async () => ({ invites: 0, suggestions: 0, requests: 0 }) }) as DataRepository
  sessionStorage.clear()
})

const mount = async (route?: string) => {
  const w = await mountSuspended(Screen, { props: { courseId: COURSE, publicCourse: null }, ...(route ? { route } : {}) })
  for (let i = 0; i < 5; i++) await flushPromises()
  return w
}
type W = Awaited<ReturnType<typeof mount>>

/** Runs the screen over a seeded state the test changed first. */
function withState(s: DemoState) {
  demo = createDemoRepository({ files, now: () => new Date('2026-09-17T12:00:00Z'), storage: { load: () => s, save() {} } })
  demo.switchUser('u-ana')
  h.repo = Object.assign(Object.create(demo), { collabBadges: async () => ({ invites: 0, suggestions: 0, requests: 0 }) }) as DataRepository
}
const isOpen = (w: W) => !!w.find('[data-testid="join-choice"]').element.closest('dialog')?.open
const pick = async (w: W, card: string) => {
  await w.find(`[data-testid="join-radio-${card}"]`).setValue(true)
  await w.find('[data-testid="join-confirm"]').trigger('click')
  for (let i = 0; i < 4; i++) await flushPromises()
}

describe('the course choice screen', () => {
  it('opens by itself for a friend with the course texts; "Just look around" is remembered', async () => {
    const w = await mount()
    expect(isOpen(w)).toBe(true)
    expect(w.find('[data-testid="join-choice"]').attributes('data-kind')).toBe('course')
    expect(w.findAll('[data-testid^="join-card-"]')).toHaveLength(3)
    expect(w.find('[data-testid="join-hidden-note"]').exists()).toBe(false)
    await w.find('[data-testid="join-look"]').trigger('click')
    await flushPromises()
    expect((await demo.courseJoinOptions(COURSE))!.choice).toBe('look')
    const again = await mount()
    expect(isOpen(again)).toBe(false)
  })

  it('follow: follows the course and its trails, says so; "Following" opens the unfollow choice', async () => {
    const w = await mount()
    await pick(w, 'follow')
    expect(await demo.courseJoinOptions(COURSE)).toMatchObject({ choice: 'follow', following: true })
    expect((await demo.joinOptions('t-alex.python-foundations'))!.following).toBe(true)
    expect(w.find('[data-testid="course-notice"]').exists()).toBe(true)
    await w.find('[data-testid="course-unfollow-open"]').trigger('click')
    await w.find('[data-testid="course-unfollow-only"]').trigger('click')
    for (let i = 0; i < 4; i++) await flushPromises()
    expect((await demo.courseJoinOptions(COURSE))!.following).toBe(false)
    expect((await demo.joinOptions('t-alex.python-foundations'))!.following).toBe(true)
  })

  it('template: a stranger is told how many trails stay out; the copy is made and opened', async () => {
    demo.switchUser('u-carla')
    const w = await mount()
    expect(w.find('[data-testid="join-hidden-note"]').text()).toMatch(/1/)
    await pick(w, 'template')
    const o = (await demo.courseJoinOptions(COURSE))!
    expect(o.copyId).toBeTruthy()
    expect(h.navigate).toHaveBeenCalledWith(expect.stringContaining(o.copyId!))
    // The copy's page shows the result once.
    const copy = await mountSuspended(Screen, { props: { courseId: o.copyId!, publicCourse: null } })
    for (let i = 0; i < 5; i++) await flushPromises()
    expect(copy.find('[data-testid="course-copied"]').text()).toMatch(/1/)
    expect(copy.find('[data-testid="course-copied-skipped"]').exists()).toBe(true)
  })

  it('collaborate: sends one request; the card then shows it with withdraw', async () => {
    const w = await mount()
    await pick(w, 'collaborate')
    expect(await demo.courseJoinOptions(COURSE)).toMatchObject({ choice: 'collaborate', requested: true })
    await w.find('[data-testid="course-join-open"]').trigger('click')
    await flushPromises()
    expect(w.find('[data-testid="join-card-collaborate"]').attributes('data-state')).toBe('requested')
    expect(w.find('[data-testid="join-withdraw"]').exists()).toBe(true)
  })

  it('?join= without the marker only opens the screen with that card; with it, does it once', async () => {
    const w = await mount(`/courses/${COURSE}?join=follow`)
    expect(isOpen(w)).toBe(true)
    expect(w.find('[data-testid="join-card-follow"]').attributes('data-picked')).toBe('true')
    expect((await demo.courseJoinOptions(COURSE))!.following).toBe(false)

    markPendingJoin(`course:${COURSE}`, 'follow')
    await mount(`/courses/${COURSE}?join=follow`)
    for (let i = 0; i < 4; i++) await flushPromises()
    expect((await demo.courseJoinOptions(COURSE))!.following).toBe(true)
  })

  it('the owner sees no screen and approves a course request on the page', async () => {
    demo.switchUser('u-carla')
    await demo.askToJoinCourse(COURSE)
    demo.switchUser(DEMO_ME)
    const w = await mount()
    expect(w.find('[data-testid="course-join-open"]').exists()).toBe(false)
    expect(w.find('[data-testid="course-join-request-carla"]').exists()).toBe(true)
    // The row says what an approval opens; Accept asks once more before anything happens (CJ19).
    const access = w.find('[data-testid="course-join-access-carla"]')
    expect([access.attributes('data-trails'), access.attributes('data-private')]).toEqual(['2', '0'])
    await w.find('[data-testid="course-join-accept-carla"]').trigger('click')
    await flushPromises()
    expect(w.find('[data-testid="course-join-confirming-carla"]').exists()).toBe(true)
    // Not a friend yet: the confirm step says approving also makes them a friend (J25).
    const [pending] = await demo.incomingCourseJoinRequests()
    expect(w.find('[data-testid="course-join-confirm-friend-carla"]').exists()).toBe(!pending!.friends)
    expect(await demo.incomingCourseJoinRequests()).toHaveLength(1)
    await w.find('[data-testid="course-join-cancel-carla"]').trigger('click')
    await flushPromises()
    expect(w.find('[data-testid="course-join-confirming-carla"]').exists()).toBe(false)
    await w.find('[data-testid="course-join-accept-carla"]').trigger('click')
    await flushPromises()
    await w.find('[data-testid="course-join-confirm-carla"]').trigger('click')
    for (let i = 0; i < 4; i++) await flushPromises()
    expect(w.find('[data-testid="course-join-request-carla"]').exists()).toBe(false)
    expect(w.find('[data-testid="course-notice"]').text()).toMatch(/2/)
  })

  it('the owner\'s row counts the private trails an approval opens (CJ19)', async () => {
    const s = buildDemoState(files, new Date('2026-09-17T12:00:00Z'))
    s.tracks.find(t => t.id === 't-alex.python-foundations')!.visibility = 'private'
    withState(s)
    demo.switchUser('u-rafa')
    await demo.askToJoinCourse(COURSE)
    demo.switchUser(DEMO_ME)
    const w = await mount()
    const access = w.find('[data-testid="course-join-access-rafa"]')
    expect([access.attributes('data-trails'), access.attributes('data-private')]).toEqual(['2', '1'])
  })

  it('nothing left to join: the owner is told why approving failed, and the request stays (CJ13)', async () => {
    const s = buildDemoState(files, new Date('2026-09-17T12:00:00Z'))
    withState(s)
    demo.switchUser('u-carla')
    await demo.askToJoinCourse(COURSE)
    for (const t of s.tracks) if (t.ownerId === DEMO_ME) t.archived = true
    demo.switchUser(DEMO_ME)
    const w = await mount()
    await w.find('[data-testid="course-join-accept-carla"]').trigger('click')
    await flushPromises()
    await w.find('[data-testid="course-join-confirm-carla"]').trigger('click')
    for (let i = 0; i < 4; i++) await flushPromises()
    expect(w.find('[data-testid="course-action-error"]').attributes('data-reason')).toBe('nothing-to-join')
    expect(w.find('[data-testid="course-join-request-carla"]').exists()).toBe(true)
  })

  it('nothing left to join: the asker is told so on the screen (CJ13)', async () => {
    h.repo = Object.assign(Object.create(demo), {
      collabBadges: async () => ({ invites: 0, suggestions: 0, requests: 0 }),
      askToJoinCourse: async () => { throw new RepoError('invalid', NOTHING_TO_JOIN) },
    }) as DataRepository
    const w = await mount()
    await pick(w, 'collaborate')
    expect(w.find('[data-testid="join-error"]').attributes('data-reason')).toBe('nothing-to-join')
  })
})
