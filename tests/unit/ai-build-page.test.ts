// @vitest-environment nuxt
// The "Build with AI" page (docs/spec-ai-trails.md, feature 2; docs/spec-ai-builds.md): connection,
// saved build, research inline (B7), private "About me" (B3, B18, B19) and Groq dictation (B4, B23),
// with the repository, Supabase, the microphone and fetch faked.
import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import { enableAutoUnmount, flushPromises, type VueWrapper } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import Page from '../../app/pages/tracks/new/ai.vue'
import { AI_ABOUT_ME, AI_BUILD_DRAFT, emptyAiAboutMe, emptyAiBuildDraft } from '../../app/utils/ai-build'
import type { AiBuild, AiBuildInput } from '../../shared/types/domain'

const h = vi.hoisted(() => ({
  mode: 'supabase' as 'demo' | 'supabase',
  query: {} as Record<string, string>,
  listGrants: (async () => ({ data: [] as { client: { name: string | null } }[], error: null as unknown })) as () => Promise<{ data: { client: { name: string | null } }[] | null, error: unknown }>,
  builds: new Map<string, AiBuild>(),
  aboutMe: '',
  saveBuild: vi.fn(),
  setAboutMe: vi.fn(),
}))
mockNuxtImport('useSession', () => () => ({ mode: h.mode }))
mockNuxtImport('useRoute', () => () => ({ query: h.query, path: '/tracks/new/ai' }))
mockNuxtImport('useSupabaseClient', () => () => ({ auth: { oauth: { listGrants: () => h.listGrants() } } }))
mockNuxtImport('useRepo', () => () => ({
  getBuild: async (id: string) => h.builds.get(id) ?? null,
  saveBuild: h.saveBuild,
  aboutMe: async () => h.aboutMe,
  setAboutMe: h.setAboutMe,
  addBuildFile: async () => {
    throw new Error('not here')
  },
  removeBuildFile: async () => {},
  buildFileUrl: async () => 'https://files.test/x',
}))

const build = (over: Partial<AiBuild> = {}): AiBuild => ({
  id: '11111111-1111-4111-8111-111111111111', goal: 'Learn Rust', research: 'Compared three books.', trackId: null, trackPath: null,
  linkedAt: null, createdAt: '2026-12-10T10:00:00Z', updatedAt: '2026-12-10T10:00:00Z',
  files: [{ id: 'f-1', buildId: '11111111-1111-4111-8111-111111111111', name: 'syllabus.pdf', mimeType: 'application/pdf', size: 2048, createdAt: '2026-12-10T10:00:00Z' }],
  ...over,
})
const field = (w: VueWrapper, id: string) => w.find(`[data-testid="${id}"]`).element as HTMLTextAreaElement
const preview = (w: VueWrapper) => w.find('[data-testid="ai-preview"]').text()

async function mount(query: Record<string, string> = {}) {
  h.query = query
  const w = await mountSuspended(Page)
  await flushPromises()
  return w
}

enableAutoUnmount(afterEach)
beforeEach(() => {
  useState(AI_BUILD_DRAFT, emptyAiBuildDraft).value = emptyAiBuildDraft()
  useState(AI_ABOUT_ME, emptyAiAboutMe).value = emptyAiAboutMe()
  h.mode = 'supabase'
  h.listGrants = async () => ({ data: [], error: null })
  h.builds = new Map()
  h.aboutMe = ''
  h.saveBuild.mockReset()
  h.saveBuild.mockImplementation(async (input: AiBuildInput) => input)
  h.setAboutMe.mockReset()
  h.setAboutMe.mockImplementation(async () => {})
  Object.defineProperty(navigator, 'clipboard', { value: { writeText: vi.fn(async () => {}) }, configurable: true })
})

describe('connection hint', () => {
  it('names the connected apps when the account has granted access', async () => {
    h.listGrants = async () => ({ data: [{ client: { name: 'Claude' } }, { client: { name: 'ChatGPT' } }], error: null })
    const w = await mount()
    expect(w.find('[data-testid="ai-connected"]').text()).toContain('Claude, ChatGPT')
    expect(w.find('[data-testid="ai-not-connected"]').exists()).toBe(false)
  })

  it('shows how to connect with no grant, on an error, and in demo', async () => {
    for (const setup of [
      () => (h.listGrants = async () => ({ data: null, error: new Error('nope') })),
      () => (h.listGrants = async () => Promise.reject(new Error('offline'))),
      () => (h.mode = 'demo'),
    ]) {
      setup()
      const w = await mount()
      expect(w.find('[data-testid="ai-not-connected"]').exists()).toBe(true)
      expect(w.find('[data-testid="ai-connected"]').exists()).toBe(false)
    }
  })
})

describe('the saved build', () => {
  it('starts a draft with a build id the prompt names', async () => {
    const w = await mount()
    const id = w.find('[data-testid="ai-build"]').attributes('data-build-id')!
    expect(id).toMatch(/^[0-9a-f-]{36}$/)
    expect(preview(w)).toContain(id)
    expect(preview(w)).toContain('get_build')
  })

  it('copy writes the clipboard first, then saves goal and research under that id', async () => {
    const w = await mount()
    await w.find('[data-testid="ai-goal"]').setValue('Learn Go')
    await w.find('[data-testid="ai-research"]').setValue('Tour of Go is free.')
    await w.find('[data-testid="ai-copy"]').trigger('click')
    await flushPromises()
    const id = w.find('[data-testid="ai-build"]').attributes('data-build-id')
    expect(navigator.clipboard.writeText).toHaveBeenCalledOnce()
    expect(h.saveBuild).toHaveBeenCalledWith({ id, goal: 'Learn Go', research: 'Tour of Go is free.' })
    expect(w.find('[data-testid="ai-save-status"]').attributes('data-state')).toBe('saved')
  })

  it('a failed save is said, and the prompt still copies', async () => {
    h.saveBuild.mockImplementation(async () => {
      throw new Error('offline')
    })
    const w = await mount()
    await w.find('[data-testid="ai-goal"]').setValue('Learn Go')
    await w.find('[data-testid="ai-copy"]').trigger('click')
    await flushPromises()
    expect(w.find('[data-testid="ai-copy"]').attributes('data-copied')).toBe('true')
    expect(w.find('[data-testid="ai-save-status"]').attributes('data-state')).toBe('error')
  })

  it('?build=<id> fills everything from the saved build', async () => {
    const b = build()
    h.builds.set(b.id, b)
    const w = await mount({ build: b.id })
    expect(w.find('[data-testid="ai-build"]').attributes('data-build-id')).toBe(b.id)
    expect(field(w, 'ai-goal').value).toBe('Learn Rust')
    expect(field(w, 'ai-research').value).toBe('Compared three books.')
    expect(w.find('[data-testid="ai-file-f-1"]').exists()).toBe(true)
    expect(w.find('[data-testid="ai-linked"]').exists()).toBe(false)
  })

  it('a build linked to a trail says so, with the link', async () => {
    const b = build({ trackId: 't-1', trackPath: '/@alex/rust' })
    h.builds.set(b.id, b)
    const w = await mount({ build: b.id })
    expect(w.find('[data-testid="ai-linked"]').exists()).toBe(true)
    expect(w.find('[data-testid="ai-linked-open"]').attributes('href')).toContain('/@alex/rust')
  })

  it('an unknown build shows an error and keeps a fresh draft', async () => {
    const w = await mount({ build: '22222222-2222-4222-8222-222222222222' })
    expect(w.find('[data-testid="ai-load-error"]').exists()).toBe(true)
    expect(w.find('[data-testid="ai-build"]').attributes('data-build-id')).toMatch(/^[0-9a-f-]{36}$/)
  })
})

describe('research inline (B7)', () => {
  it('without a connected app the research and the files go in the prompt, with the list to attach', async () => {
    const b = build()
    h.builds.set(b.id, b)
    const w = await mount({ build: b.id })
    expect((w.find('[data-testid="ai-inline"]').element as HTMLInputElement).checked).toBe(true)
    expect(preview(w)).toContain('Compared three books.')
    expect(preview(w)).toContain('syllabus.pdf')
    expect(w.find('[data-testid="ai-attach-f-1"]').exists()).toBe(true)
  })

  it('with a connected app they still go in by default (the prompt may be opened in an AI that is not connected), and unticking leaves them out', async () => {
    h.listGrants = async () => ({ data: [{ client: { name: 'Claude' } }], error: null })
    const b = build()
    h.builds.set(b.id, b)
    const w = await mount({ build: b.id })
    expect((w.find('[data-testid="ai-inline"]').element as HTMLInputElement).checked).toBe(true)
    expect(preview(w)).toContain('Compared three books.')
    expect(preview(w)).toContain(b.id)
    expect(w.find('[data-testid="ai-attach-list"]').exists()).toBe(true)
    await w.find('[data-testid="ai-inline"]').setValue(false)
    expect(preview(w)).not.toContain('Compared three books.')
    expect(w.find('[data-testid="ai-attach-list"]').exists()).toBe(false)
  })
})

describe('about me', () => {
  it('is prefilled from the private profile and saved back on blur, only when changed', async () => {
    h.aboutMe = 'Night owl.'
    const w = await mount()
    expect(field(w, 'ai-about').value).toBe('Night owl.')
    expect(preview(w)).toContain('Night owl.')
    await w.find('[data-testid="ai-about"]').trigger('blur')
    expect(h.setAboutMe).not.toHaveBeenCalled()
    await w.find('[data-testid="ai-about"]').setValue('Night owl, 4 h a week.')
    await w.find('[data-testid="ai-about"]').trigger('blur')
    await flushPromises()
    expect(h.setAboutMe).toHaveBeenCalledWith('Night owl, 4 h a week.')
    expect(w.find('[data-testid="ai-about-status"]').attributes('data-state')).toBe('saved')
  })

  it('moves the first version\'s per-build "about" into an empty "About me" (B19)', async () => {
    useState(AI_BUILD_DRAFT, emptyAiBuildDraft).value = { ...emptyAiBuildDraft(), goal: 'Rust', about: 'Old about text' }
    const w = await mount()
    expect(field(w, 'ai-about').value).toBe('Old about text')
    expect(useState(AI_BUILD_DRAFT, emptyAiBuildDraft).value.about).toBeUndefined()
  })
})

describe('send row (B1)', () => {
  it('keeps the three actions in one row, Copy with an accessible name', async () => {
    const w = await mount()
    await w.find('[data-testid="ai-goal"]').setValue('Learn Go')
    const row = w.find('[data-testid="ai-send-row"]')
    expect(row.classes()).toContain('flex-nowrap')
    expect(row.find('[data-testid="ai-copy"]').attributes('aria-label')).toBeTruthy()
    expect(row.find('[data-testid="ai-open-claude"]').exists()).toBe(true)
    expect(row.find('[data-testid="ai-open-chatgpt"]').exists()).toBe(true)
  })
})

describe('dictation', () => {
  class FakeRecorder {
    state = 'inactive'
    mimeType = 'audio/webm'
    ondataavailable: ((e: { data: Blob }) => void) | null = null
    onstop: (() => void) | null = null
    start() {
      this.state = 'recording'
    }

    stop() {
      this.ondataavailable?.({ data: new Blob(['x'], { type: 'audio/webm' }) })
      this.onstop?.()
    }
  }
  let fetchMock: ReturnType<typeof vi.fn>
  beforeEach(() => {
    (window as unknown as { MediaRecorder: unknown }).MediaRecorder = FakeRecorder
    Object.defineProperty(navigator, 'mediaDevices', {
      value: { getUserMedia: async () => ({ getTracks: () => [{ stop() {} }] }) }, configurable: true,
    })
    fetchMock = vi.fn(async () => new Response(JSON.stringify({ text: 'to learn Rust' }), { status: 200 }))
    vi.stubGlobal('fetch', fetchMock)
  })
  afterEach(() => {
    delete (window as unknown as { MediaRecorder?: unknown }).MediaRecorder
    vi.unstubAllGlobals()
  })

  it('appends the transcript to the field focused last, for review, without sending anything', async () => {
    const w = await mount()
    await w.find('[data-testid="ai-goal"]').setValue('I want')
    await w.find('[data-testid="ai-research"]').trigger('focus')
    await w.find('[data-testid="ai-mic"]').trigger('click')
    await flushPromises()
    expect(w.find('[data-testid="ai-research"]').attributes('data-dictating')).toBe('true')
    // Focus moves while recording: the words still land where recording started (B23).
    await w.find('[data-testid="ai-goal"]').trigger('focus')
    await w.find('[data-testid="ai-mic"]').trigger('click')
    await flushPromises()
    await flushPromises()
    expect(field(w, 'ai-research').value).toBe('to learn Rust')
    expect(field(w, 'ai-goal').value).toBe('I want')
    expect(fetchMock).toHaveBeenCalledOnce()
    expect(h.saveBuild).not.toHaveBeenCalled()
    expect(navigator.clipboard.writeText).not.toHaveBeenCalled()
    expect(w.find('[data-testid="ai-research"]').attributes('data-dictating')).toBe('false')
  })

  it('is unavailable when the server has no key (503), and in the demo', async () => {
    fetchMock.mockImplementation(async () => new Response('{"error":"unavailable"}', { status: 503 }))
    const w = await mount()
    await w.find('[data-testid="ai-mic"]').trigger('click')
    await flushPromises()
    await w.find('[data-testid="ai-mic"]').trigger('click')
    await flushPromises()
    await flushPromises()
    expect(w.find('[data-testid="ai-dictation"]').attributes('data-state')).toBe('unavailable')
    expect(w.find('[data-testid="ai-mic"]').exists()).toBe(false)
    h.mode = 'demo'
    const demo = await mount()
    expect(demo.find('[data-testid="ai-mic-unavailable"]').exists()).toBe(true)
    expect(demo.find('[data-testid="ai-mic"]').exists()).toBe(false)
  })

  it('announces a blocked microphone and keeps the button', async () => {
    Object.defineProperty(navigator, 'mediaDevices', {
      value: { getUserMedia: async () => Promise.reject(Object.assign(new Error('no'), { name: 'NotAllowedError' })) }, configurable: true,
    })
    const w = await mount()
    await w.find('[data-testid="ai-mic"]').trigger('click')
    await flushPromises()
    expect(w.find('[data-testid="ai-mic-status"]').attributes('data-state')).toBe('blocked')
    expect(w.find('[data-testid="ai-mic"]').exists()).toBe(true)
  })
})
