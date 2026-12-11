// @vitest-environment nuxt
// The "Build with AI" page (docs/spec-ai-trails.md, feature 2): the connected-app branch and
// dictation, with Supabase and SpeechRecognition faked.
import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import { enableAutoUnmount, flushPromises, type VueWrapper } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import Page from '../../app/pages/tracks/new/ai.vue'
import { AI_BUILD_DRAFT, emptyAiBuildDraft } from '../../app/utils/ai-build'
import type { DictationEventLike, DictationRecognizer } from '../../app/utils/dictation'

const h = vi.hoisted(() => ({
  mode: 'supabase' as 'demo' | 'supabase',
  listGrants: (async () => ({ data: [] as { client: { name: string | null } }[], error: null as unknown })) as () => Promise<{ data: { client: { name: string | null } }[] | null, error: unknown }>,
}))
mockNuxtImport('useSession', () => () => ({ mode: h.mode }))
mockNuxtImport('useSupabaseClient', () => () => ({ auth: { oauth: { listGrants: () => h.listGrants() } } }))

class FakeRecognizer implements DictationRecognizer {
  static last: FakeRecognizer | null = null
  lang = ''
  continuous = false
  interimResults = false
  stopped = false
  onresult: ((e: DictationEventLike) => void) | null = null
  onerror: ((e: { error: string }) => void) | null = null
  onend: (() => void) | null = null
  constructor() {
    FakeRecognizer.last = this
  }

  start() {}
  stop() {
    this.stopped = true
  }

  abort() {}
  emit(results: [string, boolean][]) {
    this.onresult?.({ resultIndex: 0, results: results.map(([transcript, isFinal]) => ({ isFinal, 0: { transcript } })) })
  }
}

const field = (w: VueWrapper, id: string) => w.find(`[data-testid="${id}"]`).element as HTMLTextAreaElement

enableAutoUnmount(afterEach)
beforeEach(() => {
  useState(AI_BUILD_DRAFT, emptyAiBuildDraft).value = emptyAiBuildDraft()
  h.mode = 'supabase'
  FakeRecognizer.last = null
})
afterEach(() => {
  delete (window as { SpeechRecognition?: unknown }).SpeechRecognition
})

describe('connection hint', () => {
  it('names the connected apps when the account has granted access', async () => {
    h.listGrants = async () => ({ data: [{ client: { name: 'Claude' } }, { client: { name: 'ChatGPT' } }], error: null })
    const w = await mountSuspended(Page)
    await flushPromises()
    expect(w.find('[data-testid="ai-connected"]').exists()).toBe(true)
    expect(w.find('[data-testid="ai-connected"]').text()).toContain('Claude, ChatGPT')
    expect(w.find('[data-testid="ai-not-connected"]').exists()).toBe(false)
  })

  it('shows how to connect with no grant, on an error, and in demo', async () => {
    for (const setup of [
      () => (h.listGrants = async () => ({ data: [], error: null })),
      () => (h.listGrants = async () => ({ data: null, error: new Error('nope') })),
      () => (h.listGrants = async () => Promise.reject(new Error('offline'))),
      () => (h.mode = 'demo'),
    ]) {
      setup()
      const w = await mountSuspended(Page)
      await flushPromises()
      expect(w.find('[data-testid="ai-not-connected"]').exists()).toBe(true)
      expect(w.find('[data-testid="ai-connected"]').exists()).toBe(false)
    }
  })
})

describe('dictation', () => {
  async function mountWithMic() {
    (window as { SpeechRecognition?: unknown }).SpeechRecognition = FakeRecognizer
    const w = await mountSuspended(Page)
    await flushPromises()
    return w
  }

  it('hides the mic when the browser has no speech recognition', async () => {
    const w = await mountSuspended(Page)
    await flushPromises()
    expect(w.find('[data-testid="ai-mic"]').exists()).toBe(false)
  })

  it('writes Android-style cumulative finals once, after what was typed', async () => {
    const w = await mountWithMic()
    await w.find('[data-testid="ai-goal"]').setValue('I want')
    await w.find('[data-testid="ai-mic"]').trigger('click')
    const rec = FakeRecognizer.last!
    expect(rec.lang).toBe('en-US')
    rec.emit([['to learn', true]])
    rec.emit([['to learn', true], ['to learn Rust', true]])
    rec.emit([['to learn', true], ['to learn Rust', true], ['to learn Rust for backend', false]])
    await flushPromises()
    expect(field(w, 'ai-goal').value).toBe('I want to learn Rust')
    expect(field(w, 'ai-about').value).toBe('')
    // The words being heard are shown but never put in the live region.
    expect(w.find('[data-testid="ai-mic-interim"]').text()).toBe('for backend')
    expect(w.find('[data-testid="ai-mic-status"]').attributes('data-state')).toBe('listening')
    expect(w.find('[data-testid="ai-mic-status"]').text()).not.toContain('backend')
  })

  it('writes desktop-style incremental finals once', async () => {
    const w = await mountWithMic()
    await w.find('[data-testid="ai-mic"]').trigger('click')
    const rec = FakeRecognizer.last!
    rec.emit([['Spanish', true]])
    rec.emit([['Spanish', true], [' for travel', true]])
    await flushPromises()
    expect(field(w, 'ai-goal').value).toBe('Spanish for travel')
  })

  it('stops when the other field gets focus; the highlight stays where the words go until it ends', async () => {
    const w = await mountWithMic()
    await w.find('[data-testid="ai-mic"]').trigger('click')
    const rec = FakeRecognizer.last!
    expect(w.find('[data-testid="ai-goal"]').attributes('data-dictating')).toBe('true')
    await w.find('[data-testid="ai-about"]').trigger('focus')
    expect(rec.stopped).toBe(true)
    // A last result on its way still lands in the goal, which is still highlighted.
    rec.emit([['Rust', true]])
    await flushPromises()
    expect(w.find('[data-testid="ai-goal"]').attributes('data-dictating')).toBe('true')
    expect(w.find('[data-testid="ai-about"]').attributes('data-dictating')).toBe('false')
    expect(field(w, 'ai-goal').value).toBe('Rust')
    expect(field(w, 'ai-about').value).toBe('')
    rec.onend?.()
    await flushPromises()
    expect(w.find('[data-testid="ai-goal"]').attributes('data-dictating')).toBe('false')
    expect(w.find('[data-testid="ai-mic-status"]').attributes('data-state')).toBe('stopped')
    // The next session goes to the field focused last.
    await w.find('[data-testid="ai-mic"]').trigger('click')
    expect(w.find('[data-testid="ai-about"]').attributes('data-dictating')).toBe('true')
  })

  it('announces a blocked microphone', async () => {
    const w = await mountWithMic()
    await w.find('[data-testid="ai-mic"]').trigger('click')
    FakeRecognizer.last!.onerror?.({ error: 'not-allowed' })
    FakeRecognizer.last!.onend?.()
    await flushPromises()
    expect(w.find('[data-testid="ai-mic-status"]').attributes('data-state')).toBe('error')
  })
})
