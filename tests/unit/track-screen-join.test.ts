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

  it('a choice carried through sign-in (?join=) is done without asking again', async () => {
    const w = await mount(ENGLISH, `/tracks/${ENGLISH}?join=follow`)
    for (let i = 0; i < 3; i++) await flushPromises()
    expect(await demo.joinOptions(ENGLISH)).toMatchObject({ choice: 'follow', following: true })
    expect(isOpen(w)).toBe(false)
  })

  it('is not there for the owner or a collaborator', async () => {
    for (const id of [PORTFOLIO, VUE]) {
      const w = await mount(id)
      expect(w.find('[data-testid="join-choice"]').exists()).toBe(false)
      expect(w.find('[data-testid="track-join-open"]').exists()).toBe(false)
    }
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
