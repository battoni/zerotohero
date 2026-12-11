// @vitest-environment nuxt
// The trail screen with a collaboration that fails to load, and a collaborator removed
// while the page is open (docs/spec-ai-trails.md, feature 3, notes after the review).
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import { enableAutoUnmount, flushPromises } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import Screen from '../../app/components/track/Screen.vue'
import { createDemoRepository, DEMO_ME } from '../../app/repositories/demo'
import { RepoError, type DataRepository } from '../../app/repositories/types'

const VUE = 't-luiza.vue-zero-to-senior'
const dir = join(process.cwd(), 'seed', 'demo')
const files = Object.fromEntries(readdirSync(dir).map(f => [f, readFileSync(join(dir, f), 'utf8')]))

const h = vi.hoisted(() => ({ repo: null as unknown as DataRepository }))
mockNuxtImport('useRepo', () => () => h.repo)
mockNuxtImport('useSession', () => () => ({ loggedIn: ref(true), me: ref({ id: 'u-alex', handle: 'alex', displayName: 'Alex' }), mode: 'demo' }))

let demo: ReturnType<typeof createDemoRepository>
enableAutoUnmount(afterEach)
beforeEach(() => {
  demo = createDemoRepository({ files, now: () => new Date('2026-09-17T12:00:00Z') })
  demo.switchUser(DEMO_ME) // Alex collaborates on Lu's trail
  h.repo = Object.assign(Object.create(demo), { collabBadges: async () => ({ invites: 0, suggestions: 0, requests: 0 }) }) as DataRepository
})

const mount = async () => {
  const w = await mountSuspended(Screen, { props: { trackId: VUE, publicTrack: null } })
  await flushPromises()
  await flushPromises()
  return w
}

describe('collaboration on the trail screen', () => {
  it('a failed collaboration load shows an error with a retry, not a trail without collaboration', async () => {
    let fail = true
    const collaboration = vi.fn((id: string) => (fail ? Promise.reject(new RepoError('network')) : demo.collaboration(id)))
    h.repo.collaboration = collaboration
    const w = await mount()
    expect(w.find('[data-testid="track-shared-badge"]').exists()).toBe(true)
    expect(w.find('[data-testid="collab-load-error"]').exists()).toBe(true)
    expect(w.find('[data-testid="collab-member"]').exists()).toBe(false)
    fail = false
    await w.find('[data-testid="collab-load-error"] button').trigger('click')
    await flushPromises()
    expect(collaboration).toHaveBeenCalledTimes(2)
    expect(w.find('[data-testid="collab-load-error"]').exists()).toBe(false)
    expect(w.find('[data-testid="collab-member"]').exists()).toBe(true)
  })

  it('a collaborator removed meanwhile gets a clear message instead of a generic error', async () => {
    h.repo.completeSharedMilestone = () => Promise.reject(new RepoError('not_found', 'milestone not found'))
    const w = await mount()
    const open = (await demo.getTrack(VUE))!.phases.flatMap(p => p.milestones).find(m => !m.completedAt)!
    await w.find(`[data-testid="toggle-${open.id}"]`).trigger('click')
    await flushPromises()
    expect(w.find('[data-testid="collab-removed"]').exists()).toBe(true)
    expect(w.find('[data-testid="track-action-error"]').exists()).toBe(false)
    expect(w.find('[data-testid="collab-member"]').exists()).toBe(false)
  })

  it('any other failure stays the generic error', async () => {
    h.repo.completeSharedMilestone = () => Promise.reject(new RepoError('network'))
    const w = await mount()
    const open = (await demo.getTrack(VUE))!.phases.flatMap(p => p.milestones).find(m => !m.completedAt)!
    await w.find(`[data-testid="toggle-${open.id}"]`).trigger('click')
    await flushPromises()
    expect(w.find('[data-testid="track-action-error"]').exists()).toBe(true)
    expect(w.find('[data-testid="collab-removed"]').exists()).toBe(false)
  })
})
