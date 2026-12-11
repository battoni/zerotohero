// @vitest-environment nuxt
// The ideas screens (docs/spec-ideas.md): the form (dictation into the explanation, screenshots
// checked before sending, row then upload) and the idea page (official reply, admin tools only
// for admins, a bug's privacy note), over the demo repository.
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import { enableAutoUnmount, flushPromises } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import FormPage from '../../app/pages/ideas/new.vue'
import IdeaPage from '../../app/pages/ideas/[id].vue'
import BoardPage from '../../app/pages/ideas/index.vue'
import { createDemoRepository, DEMO_ME } from '../../app/repositories/demo'
import type { DataRepository } from '../../app/repositories/types'

const dir = join(process.cwd(), 'seed', 'demo')
const files = Object.fromEntries(readdirSync(dir).map(f => [f, readFileSync(join(dir, f), 'utf8')]))

const h = vi.hoisted(() => ({ repo: null as unknown as DataRepository, mode: 'supabase' as 'demo' | 'supabase' }))
mockNuxtImport('useRepo', () => () => h.repo)
mockNuxtImport('useSession', () => () => ({ mode: h.mode, me: ref(null), loadMe: async () => null, signOut: async () => {}, loggedIn: ref(true) }))

let demo: ReturnType<typeof createDemoRepository>
enableAutoUnmount(afterEach)
beforeEach(() => {
  demo = createDemoRepository({ files, now: () => new Date('2026-12-11T12:00:00Z') })
  demo.switchUser(DEMO_ME)
  h.repo = demo
  h.mode = 'supabase'
  globalThis.URL.createObjectURL = () => 'blob:preview'
  globalThis.URL.revokeObjectURL = () => {}
})

const pick = async (w: Awaited<ReturnType<typeof mountSuspended>>, list: File[]) => {
  const input = w.find('[data-testid="idea-shots-input"]')
  Object.defineProperty(input.element, 'files', { value: list, configurable: true })
  await input.trigger('change')
  await flushPromises()
}

describe('the form', () => {
  it('offers dictation for the explanation, previews screenshots and refuses an SVG', async () => {
    const w = await mountSuspended(FormPage, { route: '/ideas/new?type=bug' })
    expect(w.find('[data-testid="idea-form-type-bug"]').attributes('aria-checked')).toBe('true')
    expect(w.find('[data-testid="idea-form-visibility"]').text()).toMatch(/private/i)
    expect(w.find('[data-testid="ai-dictation"]').exists()).toBe(true)
    expect(w.find('[data-testid="ai-mic"]').exists()).toBe(true)
    await pick(w, [new File(['<svg/>'], 'x.svg', { type: 'image/svg+xml' }), new File([new Uint8Array(10)], 'a.png', { type: 'image/png' })])
    expect(w.findAll('[data-testid="idea-shot"]')).toHaveLength(1)
    expect(w.find('[data-testid="idea-shots-error"]').exists()).toBe(true)
    await w.find('[data-testid="idea-shot-remove"]').trigger('click')
    expect(w.findAll('[data-testid="idea-shot"]')).toHaveLength(0)
  })

  it('checks the title, then submits the row and uploads each screenshot after it', async () => {
    const order: string[] = []
    const create = vi.spyOn(demo, 'createIdea').mockImplementation(async () => {
      order.push('create')
      return 'i-new'
    })
    const attach = vi.spyOn(demo, 'addIdeaAttachment').mockImplementation(async () => {
      order.push('attach')
      return { id: 'a', ideaId: 'i-new', mimeType: 'image/png', size: 10, url: null, createdAt: '' }
    })
    const w = await mountSuspended(FormPage, { route: '/ideas/new' })
    await w.find('[data-testid="idea-form-title"]').setValue('Hi')
    await w.find('[data-testid="idea-form"]').trigger('submit')
    await flushPromises()
    expect(w.find('[data-testid="idea-form-error"]').exists()).toBe(true)
    expect(create).not.toHaveBeenCalled()
    await w.find('[data-testid="idea-form-title"]').setValue('Dark mode for the cards')
    await w.find('[data-testid="idea-form-description"]').setValue('At night.')
    await pick(w, [new File([new Uint8Array(10)], 'a.png', { type: 'image/png' })])
    await w.find('[data-testid="idea-form"]').trigger('submit')
    await flushPromises()
    expect(create).toHaveBeenCalledWith({ type: 'idea', title: 'Dark mode for the cards', description: 'At night.', area: null })
    expect(attach).toHaveBeenCalledTimes(1)
    expect(order).toEqual(['create', 'attach'])
  })

  it('in the demo, says dictation needs an account', async () => {
    h.mode = 'demo'
    const w = await mountSuspended(FormPage, { route: '/ideas/new' })
    expect(w.find('[data-testid="ai-mic-unavailable"]').exists()).toBe(true)
    expect(w.find('[data-testid="idea-shots-demo"]').exists()).toBe(true)
  })
})

describe('the idea page and the board', () => {
  it('shows the official reply and the admin tools to an admin', async () => {
    const w = await mountSuspended(IdeaPage, { route: '/ideas/i-weekly' })
    await flushPromises()
    expect(w.find('[data-testid="idea-title"]').text()).toBe('A weekly email with my progress')
    expect(w.find('[data-testid="idea-note"]').exists()).toBe(true)
    expect(w.find('[data-official="true"] [data-testid="idea-comment-official"]').exists()).toBe(true)
    expect(w.find('[data-testid="idea-admin"]').exists()).toBe(true)
    expect(w.find('[data-testid="idea-comment-official-toggle"]').exists()).toBe(true)
  })

  it('hides the admin tools from everyone else; a bug says it is private', async () => {
    demo.switchUser('u-ana')
    const w = await mountSuspended(IdeaPage, { route: '/ideas/i-bug-bell' })
    await flushPromises()
    expect(w.find('[data-testid="idea-admin"]').exists()).toBe(false)
    expect(w.find('[data-testid="idea-comment-official-toggle"]').exists()).toBe(false)
    expect(w.find('[data-testid="idea-bug-private"]').exists()).toBe(true)
    expect(w.findAll('[data-testid="idea-shot-view"]')).toHaveLength(1)
    demo.switchUser('u-rafa')
    const other = await mountSuspended(IdeaPage, { route: '/ideas/i-bug-bell' })
    await flushPromises()
    expect(other.find('[data-testid="idea-not-found"]').exists()).toBe(true)
  })

  it('the board votes in place and labels the bug tab by role', async () => {
    const w = await mountSuspended(BoardPage, { route: '/ideas' })
    await flushPromises()
    expect(w.find('[data-testid="ideas-tab-bug"]').text()).toBe('All bugs')
    const card = w.find('[data-testid="idea-card-i-pomodoro"]')
    await card.find('[data-testid="idea-vote"]').trigger('click')
    await flushPromises()
    expect(card.find('[data-testid="idea-vote"]').attributes('aria-pressed')).toBe('true')
    expect(card.find('[data-testid="idea-vote-count"]').text()).toBe('3')
    expect((await demo.getIdea('i-pomodoro'))!.voted).toBe(true)
    demo.switchUser('u-rafa')
    const r = await mountSuspended(BoardPage, { route: '/ideas' })
    await flushPromises()
    expect(r.find('[data-testid="ideas-tab-bug"]').text()).toBe('My bug reports')
  })

  it('the board shows a page at a time; "Load more" appends the next one in the same order', async () => {
    // Alex runs the board, so the throttle does not stop the setup.
    for (let k = 1; k <= 31; k++) await demo.createIdea({ type: 'idea', title: `Extra idea ${String(k).padStart(2, '0')}`, description: '', area: null })
    const total = (await demo.listIdeas({ type: 'idea', sort: 'new', status: 'all', limit: 100 })).length
    expect(total).toBeGreaterThan(30)
    const w = await mountSuspended(BoardPage, { route: '/ideas?sort=new&status=all' })
    await flushPromises()
    expect(w.findAll('[data-testid^="idea-card-"][data-type]')).toHaveLength(30)
    await w.find('[data-testid="ideas-more"]').trigger('click')
    await flushPromises()
    const ids = w.findAll('[data-testid^="idea-card-"][data-type]').map(c => c.attributes('data-testid'))
    expect(ids).toHaveLength(total)
    expect(new Set(ids).size).toBe(total)
    expect(w.find('[data-testid="ideas-more"]').exists()).toBe(false)
  })

  it('the admin finds the merge target by title', async () => {
    const w = await mountSuspended(IdeaPage, { route: '/ideas/i-notion' })
    await flushPromises()
    await w.find('[data-testid="idea-admin-merge-search"]').setValue('weekly')
    await new Promise(r => setTimeout(r, 300))
    await flushPromises()
    await w.find('[data-testid="idea-admin-merge-target"]').trigger('click')
    await flushPromises()
    const options = w.findAll('[data-testid^="idea-admin-merge-target-option-"]').map(o => o.attributes('data-testid'))
    // The merged duplicate is never a target.
    expect(options).toEqual(['idea-admin-merge-target-option-i-weekly'])
    await w.find('[data-testid="idea-admin-merge-search"]').setValue('nothing like this')
    await new Promise(r => setTimeout(r, 300))
    await flushPromises()
    expect(w.find('[data-testid="idea-admin-merge-target"]').exists()).toBe(false)
    expect(w.find('[data-testid="idea-admin-merge-none"]').exists()).toBe(true)
  })

  it('a bug merged into one its reporter cannot read says so, instead of a dead end', async () => {
    demo.switchUser('u-rafa')
    const mine = await demo.createIdea({ type: 'bug', title: 'Bell count is wrong', description: '', area: null })
    demo.switchUser(DEMO_ME)
    await demo.mergeIdea(mine, 'i-bug-bell')
    demo.switchUser('u-rafa')
    const w = await mountSuspended(IdeaPage, { route: `/ideas/${mine}` })
    await flushPromises()
    expect(w.find('[data-testid="idea-merged"]').text()).toMatch(/another report of the same problem/)
  })
})
