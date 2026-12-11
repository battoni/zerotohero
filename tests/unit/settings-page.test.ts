// @vitest-environment nuxt
// Settings: "See the demo as" (docs/spec-ai-trails.md, C20) exists only in demo mode.
import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import { enableAutoUnmount, flushPromises } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import Page from '../../app/pages/settings.vue'
import { DEMO_PERSONAS } from '../../app/repositories/demo'

const h = vi.hoisted(() => ({
  mode: 'supabase' as 'demo' | 'supabase',
  switchUser: vi.fn(),
  loadMe: vi.fn(),
  collabBadges: vi.fn(async () => ({ invites: 0, suggestions: 0, requests: 0 })),
  aboutMe: 'I study at night',
  setAboutMe: vi.fn(async (_text: string) => {}),
}))
const me = ref<{ id: string, handle: string, displayName: string | null, onboarded?: boolean } | null>(null)
mockNuxtImport('useSession', () => () => ({ mode: h.mode, me, loadMe: h.loadMe, signOut: async () => {}, loggedIn: ref(true) }))
mockNuxtImport('useDemoRepo', () => () => ({ switchUser: h.switchUser, reset: () => {} }))
mockNuxtImport('useRepo', () => () => ({
  collabBadges: h.collabBadges, updateProfile: async () => me.value,
  aboutMe: async () => h.aboutMe, setAboutMe: h.setAboutMe,
}))
mockNuxtImport('useSupabaseClient', () => () => ({ auth: { oauth: { listGrants: async () => ({ data: [], error: null }) } } }))

enableAutoUnmount(afterEach)
beforeEach(() => {
  h.switchUser.mockReset()
  h.loadMe.mockReset()
  h.loadMe.mockImplementation(async () => me.value)
  h.setAboutMe.mockReset()
  // Onboarded, so the auth middleware lets a routed mount stay on /settings.
  me.value = { id: 'u-alex', handle: 'alex', displayName: 'Alex', onboarded: true }
})

describe('see the demo as', () => {
  it('is not rendered with real accounts (Supabase mode)', async () => {
    h.mode = 'supabase'
    const w = await mountSuspended(Page)
    await flushPromises()
    expect(w.find('[data-testid="settings-demo-as"]').exists()).toBe(false)
    expect(w.find('[data-testid="settings-demo-reset"]').exists()).toBe(false)
    for (const p of DEMO_PERSONAS) expect(w.find(`[data-testid="settings-demo-as-${p.handle}"]`).exists()).toBe(false)
  })

  it('in demo mode lists the personas and switches to the chosen one', async () => {
    h.mode = 'demo'
    const w = await mountSuspended(Page)
    await flushPromises()
    expect(w.find('[data-testid="settings-demo-as"]').exists()).toBe(true)
    expect(w.find('[data-testid="settings-demo-as-alex"]').attributes('aria-pressed')).toBe('true')
    h.loadMe.mockImplementation(async () => (me.value = { id: 'u-luiza', handle: 'luiza', displayName: 'Lu' }))
    await w.find('[data-testid="settings-demo-as-luiza"]').trigger('click')
    await flushPromises()
    expect(h.switchUser).toHaveBeenCalledWith('u-luiza')
    expect(h.loadMe).toHaveBeenLastCalledWith(true)
    expect(w.find('[data-testid="settings-demo-as-luiza"]').attributes('aria-pressed')).toBe('true')
    expect(w.find('[data-testid="settings-demo-as-alex"]').attributes('aria-pressed')).toBe('false')
    expect(h.collabBadges).toHaveBeenCalled()
  })
})

describe('about me (private)', () => {
  it('loads the private text and saves it with the profile only when it changed', async () => {
    h.mode = 'supabase'
    const w = await mountSuspended(Page)
    await flushPromises()
    const area = w.find('[data-testid="settings-about"]')
    expect((area.element as HTMLTextAreaElement).value).toBe('I study at night')
    await w.find('form').trigger('submit')
    await flushPromises()
    expect(h.setAboutMe).not.toHaveBeenCalled()
    await area.setValue('  Beginner, 5 h a week  ')
    await w.find('form').trigger('submit')
    await flushPromises()
    expect(h.setAboutMe).toHaveBeenCalledWith('Beginner, 5 h a week')
  })

  it('formats the counter in the locale, like the build page (4,000 / 4.000)', async () => {
    h.mode = 'supabase'
    const w = await mountSuspended(Page)
    await flushPromises()
    expect(w.find('[data-testid="settings-about-count"]').text()).toBe(`${(16).toLocaleString('en')}/${(4000).toLocaleString('en')}`)
    expect(w.find('[data-testid="settings-about-count"]').text()).toBe('16/4,000')
  })
})

// Sections as tabs (docs/spec-mvp.md, Ajustes): the tab comes from ?tab=, one panel shows,
// Demo exists only in demo mode, and the ideas card moved to the header (docs/spec-ideas.md, I29).
describe('sections as tabs', () => {
  type W = Awaited<ReturnType<typeof mountSuspended>>
  const selected = (w: W) =>
    w.findAll('[role="tab"]').filter(t => t.attributes('aria-selected') === 'true').map(t => t.attributes('data-testid'))
  const visible = (w: W, tab: string) =>
    (w.find(`[data-testid="settings-panel-${tab}"]`).element as HTMLElement).style.display !== 'none'

  it('opens on Profile, with tab, panel and labels wired, and no ideas card', async () => {
    h.mode = 'supabase'
    const w = await mountSuspended(Page, { route: '/settings' })
    await flushPromises()
    expect(w.findAll('[role="tab"]').map(t => t.attributes('data-testid'))).toEqual(['settings-nav-profile', 'settings-nav-account', 'settings-nav-ai'])
    expect(selected(w)).toEqual(['settings-nav-profile'])
    expect(w.find('[data-testid="settings-nav-profile"]').attributes('tabindex')).toBe('0')
    expect(w.find('[data-testid="settings-nav-ai"]').attributes('tabindex')).toBe('-1')
    expect(w.find('[data-testid="settings-nav-ai"]').attributes('aria-controls')).toBe('settings-panel-ai')
    expect(w.find('#settings-panel-ai').attributes('aria-labelledby')).toBe('settings-tab-ai')
    expect(visible(w, 'profile')).toBe(true)
    expect(visible(w, 'ai')).toBe(false)
    expect(w.find('[data-testid="settings-panel-demo"]').exists()).toBe(false)
    expect(w.find('[data-testid="settings-ideas"]').exists()).toBe(false)
  })

  it('takes the tab from the URL, and falls back to Profile for an unknown or demo-only one', async () => {
    h.mode = 'supabase'
    let w = await mountSuspended(Page, { route: '/settings?tab=ai' })
    await flushPromises()
    expect(selected(w)).toEqual(['settings-nav-ai'])
    expect(visible(w, 'ai')).toBe(true)
    expect(visible(w, 'profile')).toBe(false)
    w.unmount()
    w = await mountSuspended(Page, { route: '/settings?tab=demo' })
    await flushPromises()
    expect(selected(w)).toEqual(['settings-nav-profile'])
  })

  it('in demo mode adds the Demo tab, which holds reset and "see the demo as"', async () => {
    h.mode = 'demo'
    const w = await mountSuspended(Page, { route: '/settings?tab=demo' })
    await flushPromises()
    expect(selected(w)).toEqual(['settings-nav-demo'])
    const panel = w.find('[data-testid="settings-panel-demo"]')
    expect(panel.find('[data-testid="settings-demo-reset"]').exists()).toBe(true)
    expect(panel.find('[data-testid="settings-demo-as"]').exists()).toBe(true)
    expect(w.find('[data-testid="settings-panel-account"] [data-testid="settings-signout"]').exists()).toBe(true)
  })
})
