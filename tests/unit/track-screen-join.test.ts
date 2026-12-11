// @vitest-environment nuxt
// The shared-link choice screen on the trail page (docs/spec-join.md): opens on the first
// visit only, each card does its way in, a choice carried through sign-in (?join=) is done
// once, and the owner decides requests on the trail.
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import { enableAutoUnmount, flushPromises } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import Screen from '../../app/components/track/Screen.vue'
import { createDemoRepository, DEMO_ME } from '../../app/repositories/demo'
import type { DataRepository } from '../../app/repositories/types'
import { markPendingJoin, pendingJoinKey, PENDING_JOIN_TTL_MS } from '../../shared/utils/join'

const ENGLISH = 't-ana.technical-english'
const PORTFOLIO = 't-alex.first-portfolio'
const VUE = 't-luiza.vue-zero-to-senior'
const dir = join(process.cwd(), 'seed', 'demo')
const files = Object.fromEntries(readdirSync(dir).map(f => [f, readFileSync(join(dir, f), 'utf8')]))

const h = vi.hoisted(() => ({ repo: null as unknown as DataRepository, navigate: vi.fn() }))
mockNuxtImport('useRepo', () => () => h.repo)
mockNuxtImport('useSession', () => () => ({ loggedIn: ref(true), me: ref({ id: 'u-alex', handle: 'alex', displayName: 'Alex' }), mode: 'demo' }))
mockNuxtImport('navigateTo', () => h.navigate)

let demo: ReturnType<typeof createDemoRepository>
enableAutoUnmount(afterEach)
beforeEach(() => {
  h.navigate.mockReset()
  demo = createDemoRepository({ files, now: () => new Date('2026-09-17T12:00:00Z') })
  demo.switchUser(DEMO_ME)
  h.repo = Object.assign(Object.create(demo), { collabBadges: async () => ({ invites: 0, suggestions: 0, requests: 0 }) }) as DataRepository
})

const mount = async (trackId: string, route?: string) => {
  const w = await mountSuspended(Screen, { props: { trackId, publicTrack: null }, ...(route ? { route } : {}) })
  for (let i = 0; i < 4; i++) await flushPromises()
  return w
}
const isOpen = (w: Awaited<ReturnType<typeof mount>>) => !!w.find('[data-testid="join-choice"]').element.closest('dialog')?.open

describe('the choice screen', () => {
  it('opens by itself on a friend\'s trail, as a friend; "Just look around" is remembered', async () => {
    const w = await mount(ENGLISH)
    expect(isOpen(w)).toBe(true)
    expect(w.find('[data-testid="join-choice"]').attributes('data-friends')).toBe('true')
    expect(w.findAll('[data-testid^="join-card-"]')).toHaveLength(3)
    expect(w.find('[data-testid="join-confirm"]').attributes('disabled')).toBeDefined()
    await w.find('[data-testid="join-look"]').trigger('click')
    await flushPromises()
    expect(isOpen(w)).toBe(false)
    expect((await demo.joinOptions(ENGLISH))!.choice).toBe('look')

    const again = await mount(ENGLISH)
    expect(isOpen(again)).toBe(false)
    await again.find('[data-testid="track-join-open"]').trigger('click')
    await flushPromises()
    expect(isOpen(again)).toBe(true)
  })

  it('follow: follows, remembers, closes and says so', async () => {
    const w = await mount(ENGLISH)
    await w.find('[data-testid="join-radio-follow"]').setValue(true)
    await w.find('[data-testid="join-confirm"]').trigger('click')
    for (let i = 0; i < 3; i++) await flushPromises()
    expect(await demo.joinOptions(ENGLISH)).toMatchObject({ choice: 'follow', following: true })
    expect(isOpen(w)).toBe(false)
    expect(w.find('[data-testid="track-notice"]').exists()).toBe(true)
  })

  it('use as template: copies once and opens the copy', async () => {
    const w = await mount(ENGLISH)
    await w.find('[data-testid="join-radio-template"]').setValue(true)
    await w.find('[data-testid="join-confirm"]').trigger('click')
    for (let i = 0; i < 3; i++) await flushPromises()
    const o = (await demo.joinOptions(ENGLISH))!
    expect(o).toMatchObject({ choice: 'template' })
    expect(o.copyId).toBeTruthy()
    expect(h.navigate).toHaveBeenCalledWith(expect.stringContaining(o.copyId!))
  })

  it('collaborate: sends a request, then the card shows it with withdraw', async () => {
    const w = await mount(ENGLISH)
    await w.find('[data-testid="join-radio-collaborate"]').setValue(true)
    await w.find('[data-testid="join-confirm"]').trigger('click')
    for (let i = 0; i < 3; i++) await flushPromises()
    expect(await demo.joinOptions(ENGLISH)).toMatchObject({ choice: 'collaborate', requested: true })
    await w.find('[data-testid="track-join-open"]').trigger('click')
    await flushPromises()
    expect(w.find('[data-testid="join-card-collaborate"]').attributes('data-state')).toBe('requested')
    expect(w.find('[data-testid="join-confirm"]').attributes('disabled')).toBeDefined()
    await w.find('[data-testid="join-withdraw"]').trigger('click')
    await flushPromises()
    expect((await demo.joinOptions(ENGLISH))!.requested).toBe(false)
  })

  it('is not there for the owner or a collaborator', async () => {
    for (const id of [PORTFOLIO, VUE]) {
      const w = await mount(id)
      expect(w.find('[data-testid="join-choice"]').exists()).toBe(false)
      expect(w.find('[data-testid="track-join-open"]').exists()).toBe(false)
    }
  })
})

describe('a choice carried through sign-in (?join=, J19)', () => {
  beforeEach(() => sessionStorage.clear())
  const spyWays = () => ({
    follow: vi.spyOn(h.repo, 'setFollowing'),
    copy: vi.spyOn(h.repo, 'copyTrack'),
    ask: vi.spyOn(h.repo, 'askToJoin'),
    invite: vi.spyOn(h.repo, 'respondInvite'),
  })
  const noneCalled = (s: ReturnType<typeof spyWays>) => {
    for (const fn of Object.values(s)) expect(fn).not.toHaveBeenCalled()
  }
  const stripped = () => expect(h.navigate).toHaveBeenCalledWith(
    expect.objectContaining({ query: expect.not.objectContaining({ join: expect.anything() }) }),
    { replace: true },
  )
  const picked = (w: Awaited<ReturnType<typeof mount>>, card: string) =>
    expect(w.find(`[data-testid="join-card-${card}"]`).attributes('data-picked')).toBe('true')

  it('without the marker of this tab\'s dialog, a crafted link only opens the screen with that card picked', async () => {
    for (const card of ['follow', 'template', 'collaborate'] as const) {
      h.navigate.mockReset()
      const s = spyWays()
      const w = await mount(ENGLISH, `/tracks/${ENGLISH}?join=${card}`)
      expect(isOpen(w)).toBe(true)
      picked(w, card)
      noneCalled(s)
      stripped()
      expect(await demo.joinOptions(ENGLISH)).toMatchObject({ choice: null, following: false, copyId: null, requested: false })
      vi.restoreAllMocks()
    }
  })

  it('with the matching marker it is done once, and the marker is gone', async () => {
    markPendingJoin(ENGLISH, 'follow')
    const s = spyWays()
    const w = await mount(ENGLISH, `/tracks/${ENGLISH}?join=follow`)
    for (let i = 0; i < 3; i++) await flushPromises()
    expect(s.follow).toHaveBeenCalledTimes(1)
    expect(await demo.joinOptions(ENGLISH)).toMatchObject({ choice: 'follow', following: true })
    expect(isOpen(w)).toBe(false)
    expect(sessionStorage.getItem(pendingJoinKey(ENGLISH))).toBeNull()
    stripped()
  })

  it('a marker for another card, or a stale one, opens the screen instead', async () => {
    markPendingJoin(ENGLISH, 'template')
    const s = spyWays()
    const w = await mount(ENGLISH, `/tracks/${ENGLISH}?join=follow`)
    expect(isOpen(w)).toBe(true)
    picked(w, 'follow')
    noneCalled(s)
    expect(sessionStorage.getItem(pendingJoinKey(ENGLISH))).toBeNull()

    markPendingJoin(ENGLISH, 'follow', Date.now() - PENDING_JOIN_TTL_MS - 1000)
    const stale = await mount(ENGLISH, `/tracks/${ENGLISH}?join=follow`)
    expect(isOpen(stale)).toBe(true)
    noneCalled(s)
  })

  it('never accepts an invite from a URL, even with the marker', async () => {
    demo.switchUser('u-ana')
    await demo.inviteCollaborator(ENGLISH, DEMO_ME)
    demo.switchUser(DEMO_ME)
    markPendingJoin(ENGLISH, 'collaborate')
    const s = spyWays()
    const w = await mount(ENGLISH, `/tracks/${ENGLISH}?join=collaborate`)
    expect(isOpen(w)).toBe(true)
    picked(w, 'collaborate')
    expect(w.find('[data-testid="join-card-collaborate"]').attributes('data-state')).toBe('invited')
    noneCalled(s)
    expect((await demo.joinOptions(ENGLISH))!.invited).toBe(true)
  })

  it('a request already out opens the screen, without "sent" again nor a new remembered choice', async () => {
    await demo.askToJoin(ENGLISH)
    markPendingJoin(ENGLISH, 'collaborate')
    const s = spyWays()
    const remember = vi.spyOn(h.repo, 'setJoinChoice')
    const w = await mount(ENGLISH, `/tracks/${ENGLISH}?join=collaborate`)
    expect(isOpen(w)).toBe(true)
    expect(w.find('[data-testid="join-card-collaborate"]').attributes('data-state')).toBe('requested')
    expect(w.find('[data-testid="track-notice"]').exists()).toBe(false)
    noneCalled(s)
    expect(remember).not.toHaveBeenCalled()
  })
})

describe('the owner\'s requests on the trail', () => {
  it('accepting Bruno makes him a collaborator and a friend', async () => {
    const w = await mount(PORTFOLIO)
    expect(w.find('[data-testid="join-request-bruno"]').exists()).toBe(true)
    await w.find('[data-testid="join-accept-bruno"]').trigger('click')
    for (let i = 0; i < 3; i++) await flushPromises()
    expect(w.find('[data-testid="join-request-bruno"]').exists()).toBe(false)
    expect((await demo.collaboration(PORTFOLIO))!.members.map(m => m.profile.handle)).toContain('bruno')
    expect((await demo.friends()).friends.map(f => f.handle)).toContain('bruno')
  })

  it('declining is quiet and only drops it from the list', async () => {
    const w = await mount(PORTFOLIO)
    await w.find('[data-testid="join-decline-bruno"]').trigger('click')
    for (let i = 0; i < 3; i++) await flushPromises()
    expect(w.find('[data-testid="join-requests"]').exists()).toBe(false)
    expect((await demo.collaboration(PORTFOLIO))!.members.map(m => m.profile.handle)).not.toContain('bruno')
  })
})
