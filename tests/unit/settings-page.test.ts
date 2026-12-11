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
const me = ref<{ id: string, handle: string, displayName: string | null } | null>(null)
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
  me.value = { id: 'u-alex', handle: 'alex', displayName: 'Alex' }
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
