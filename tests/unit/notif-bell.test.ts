// @vitest-environment nuxt
// The bell and its panel (docs/spec-notifications.md, N-a, N11): a real button whose label
// carries the unread count, a panel that lists the latest, marks one read on click and all
// on "Mark all as read", and closes on Escape with focus back on the bell.
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import { enableAutoUnmount, flushPromises } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import Bell from '../../app/components/notif/Bell.vue'
import { createDemoRepository, DEMO_ME } from '../../app/repositories/demo'
import type { DataRepository } from '../../app/repositories/types'

const dir = join(process.cwd(), 'seed', 'demo')
const files = Object.fromEntries(readdirSync(dir).map(f => [f, readFileSync(join(dir, f), 'utf8')]))

const h = vi.hoisted(() => ({ repo: null as unknown as DataRepository }))
mockNuxtImport('useRepo', () => () => h.repo)

let demo: ReturnType<typeof createDemoRepository>
enableAutoUnmount(afterEach)
beforeEach(() => {
  demo = createDemoRepository({ files, now: () => new Date('2026-09-17T12:00:00Z') })
  demo.switchUser(DEMO_ME)
  h.repo = demo
})

const mount = async () => {
  const w = await mountSuspended(Bell, { attachTo: document.body })
  await useNotifications().refresh()
  await flushPromises()
  return w
}

describe('the bell', () => {
  it('is a button whose label says how many are unread, with a badge', async () => {
    const w = await mount()
    const bell = w.find('[data-testid="nav-bell"]')
    expect(bell.element.tagName).toBe('BUTTON')
    expect(bell.attributes('aria-label')).toBe('Notifications, 6 unread')
    expect(bell.attributes('aria-expanded')).toBe('false')
    expect(w.find('[data-testid="nav-bell-badge"]').text()).toBe('6')
  })

  it('opens the latest, marks one read on click, all on "Mark all as read"', async () => {
    const w = await mount()
    await w.find('[data-testid="nav-bell"]').trigger('click')
    await flushPromises()
    expect(w.find('[data-testid="nav-bell"]').attributes('aria-expanded')).toBe('true')
    const items = w.findAll('[data-testid="notif-list"] li')
    expect(items.length).toBeGreaterThan(3)
    const first = w.find('[data-testid="notif-list"] [data-read="false"]')
    await first.trigger('click')
    await flushPromises()
    expect(await demo.unreadNotifications()).toBe(5)
    expect(useNotifications().unread.value).toBe(5)
    await w.find('[data-testid="nav-bell"]').trigger('click')
    await flushPromises()
    await w.find('[data-testid="notif-mark-all"]').trigger('click')
    await flushPromises()
    expect(await demo.unreadNotifications()).toBe(0)
    expect(w.find('[data-testid="nav-bell-badge"]').exists()).toBe(false)
    expect(w.find('[data-testid="nav-bell"]').attributes('aria-label')).toBe('Notifications')
  })

  it('closes on Escape and gives focus back to the bell', async () => {
    const w = await mount()
    await w.find('[data-testid="nav-bell"]').trigger('click')
    await flushPromises()
    expect(w.find('[data-testid="notif-panel"]').exists()).toBe(true)
    await w.find('[data-testid="notif-panel"]').trigger('keydown', { key: 'Escape' })
    await flushPromises()
    expect(w.find('[data-testid="notif-panel"]').exists()).toBe(false)
    expect(document.activeElement).toBe(w.find('[data-testid="nav-bell"]').element)
  })

  it('says "a trail" and does not link when the trail is no longer visible', async () => {
    h.repo = Object.assign(Object.create(demo), {
      notifications: async () => [{
        id: 'n-x', kind: 'kudos', actor: { id: 'u-ana', handle: 'ana', displayName: 'Ana', avatarUrl: null }, actorCount: 3,
        track: null, hidden: true, subject: null, count: 1, at: '2026-09-17T11:00:00Z', read: false,
      }],
    }) as DataRepository
    const w = await mount()
    await w.find('[data-testid="nav-bell"]').trigger('click')
    await flushPromises()
    const item = w.find('[data-testid="notif-n-x"]')
    expect(item.element.tagName).toBe('BUTTON')
    expect(item.text()).toContain('Ana and 2 others cheered your progress on a trail')
    // Nowhere to go: choosing it closes the panel and gives focus back to the bell.
    await item.trigger('click')
    await flushPromises()
    expect(w.find('[data-testid="notif-panel"]').exists()).toBe(false)
    expect(document.activeElement).toBe(w.find('[data-testid="nav-bell"]').element)
  })

  it('on a phone the panel is a modal sheet: aria-modal, and Tab stays inside', async () => {
    const matchMedia = vi.fn((q: string) => ({ matches: q.includes('max-width'), media: q, addEventListener() {}, removeEventListener() {} }))
    vi.stubGlobal('matchMedia', matchMedia)
    try {
      const w = await mount()
      await w.find('[data-testid="nav-bell"]').trigger('click')
      await flushPromises()
      const panel = w.find('[data-testid="notif-panel"]')
      expect(panel.attributes('aria-modal')).toBe('true')
      const seeAll = w.find('[data-testid="notif-see-all"]').element as HTMLElement
      const markAll = w.find('[data-testid="notif-mark-all"]').element as HTMLElement
      // Tab on the last control wraps to the first; Shift+Tab on the first wraps to the last.
      seeAll.focus()
      await panel.trigger('keydown', { key: 'Tab' })
      expect(document.activeElement).toBe(markAll)
      await panel.trigger('keydown', { key: 'Tab', shiftKey: true })
      expect(document.activeElement).toBe(seeAll)
    }
    finally {
      vi.unstubAllGlobals()
    }
  })

  it('on a computer the panel is a popover: no aria-modal, Tab may leave it', async () => {
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {} }))
    try {
      const w = await mount()
      await w.find('[data-testid="nav-bell"]').trigger('click')
      await flushPromises()
      expect(w.find('[data-testid="notif-panel"]').attributes('aria-modal')).toBeUndefined()
      const seeAll = w.find('[data-testid="notif-see-all"]').element as HTMLElement
      seeAll.focus()
      await w.find('[data-testid="notif-panel"]').trigger('keydown', { key: 'Tab' })
      expect(document.activeElement).toBe(seeAll)
    }
    finally {
      vi.unstubAllGlobals()
    }
  })
})
