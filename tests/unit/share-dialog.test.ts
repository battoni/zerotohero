// @vitest-environment nuxt
// The Share dialog (docs/spec-notifications.md, N20+): copy the link (with "Copied"), "Share
// via…" only where the platform has it, pick friends with a search, send with a note, the
// "already in it" and "sent today" states, and the private-trail state for owner and not.
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import { enableAutoUnmount, flushPromises } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import Dialog from '../../app/components/share/Dialog.vue'
import { createDemoRepository, DEMO_ME } from '../../app/repositories/demo'
import type { DataRepository } from '../../app/repositories/types'

const dir = join(process.cwd(), 'seed', 'demo')
const files = Object.fromEntries(readdirSync(dir).map(f => [f, readFileSync(join(dir, f), 'utf8')]))
const PORTFOLIO = 't-alex.first-portfolio'

const h = vi.hoisted(() => ({ repo: null as unknown as DataRepository }))
mockNuxtImport('useRepo', () => () => h.repo)

let demo: ReturnType<typeof createDemoRepository>
enableAutoUnmount(afterEach)
beforeEach(() => {
  demo = createDemoRepository({ files, now: () => new Date('2026-09-17T12:00:00Z') })
  demo.switchUser(DEMO_ME)
  h.repo = demo
  HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
    this.setAttribute('open', '')
  }
  HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
    this.removeAttribute('open')
  }
})

const props = (over: Record<string, unknown> = {}) => ({
  open: true, kind: 'track' as const, id: PORTFOLIO, title: 'My first portfolio', path: '/u/alex/my-first-portfolio',
  visibility: 'public' as const, isOwner: true, ownerName: 'Alex', editPath: `/tracks/${PORTFOLIO}/edit`, ...over,
})

const mount = async (over: Record<string, unknown> = {}) => {
  const w = await mountSuspended(Dialog, { props: props(over), attachTo: document.body })
  await flushPromises()
  return w
}

describe('the Share dialog', () => {
  it('copies the absolute address and says "Copied"; no "Share via…" without navigator.share', async () => {
    const writeText = vi.fn(async () => {})
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
    Object.defineProperty(navigator, 'share', { value: undefined, configurable: true })
    const w = await mount()
    const url = (w.find('[data-testid="share-url"]').element as HTMLInputElement).value
    expect(url).toMatch(/^https?:\/\/[^/]+\/u\/alex\/my-first-portfolio$/)
    expect(w.find('[data-testid="share-native"]').exists()).toBe(false)
    await w.find('[data-testid="share-copy"]').trigger('click')
    await flushPromises()
    expect(writeText).toHaveBeenCalledWith(url)
    expect(w.find('[data-testid="share-copy"]').text()).toBe('Copied')
    expect(w.find('[data-testid="share-copy-status"]').text()).toContain('Link copied')
  })

  it('offers "Share via…" where the platform has it', async () => {
    const share = vi.fn(async () => {})
    Object.defineProperty(navigator, 'share', { value: share, configurable: true })
    const w = await mount()
    await w.find('[data-testid="share-native"]').trigger('click')
    await flushPromises()
    expect(share).toHaveBeenCalledWith(expect.objectContaining({ title: 'My first portfolio' }))
    Object.defineProperty(navigator, 'share', { value: undefined, configurable: true })
  })

  it('picks friends with a search, sends with a note, then shows "sent today"', async () => {
    const w = await mount()
    expect(w.find('[data-testid="share-member-ana"]').exists()).toBe(true)
    expect(w.find('[data-testid="share-send"]').attributes('disabled')).toBeDefined()
    await w.find('[data-testid="share-search"]').setValue('raf')
    expect(w.findAll('[data-testid^="share-friend-"]').map(x => x.attributes('data-testid'))).toEqual(['share-friend-rafa'])
    await w.find('[data-testid="share-pick-rafa"]').setValue(true)
    await w.find('[data-testid="share-search"]').setValue('')
    await w.find('[data-testid="share-pick-luiza"]').setValue(true)
    expect(w.find('[data-testid="share-send"]').text()).toBe('Send to 2 friends')
    await w.find('[data-testid="share-message"]').setValue('Start here')
    await w.find('[data-testid="share-send"]').trigger('click')
    await flushPromises()
    expect(w.find('[data-testid="share-result"]').text()).toBe('Sent to 2 friends.')
    expect(w.find('[data-testid="share-shared-rafa"]').exists()).toBe(true)
    demo.switchUser('u-rafa')
    expect((await demo.notifications()).find(n => n.kind === 'track_shared')).toMatchObject({ message: 'Start here' })
  })

  it('a note over 280 characters cannot be sent', async () => {
    const w = await mount()
    await w.find('[data-testid="share-pick-rafa"]').setValue(true)
    await w.find('[data-testid="share-message"]').setValue('x'.repeat(281))
    expect(w.find('[data-testid="share-send"]').attributes('disabled')).toBeDefined()
    expect(w.find('[data-testid="share-message"]').attributes('aria-invalid')).toBe('true')
  })

  it('a private trail explains why; the owner gets a link to change it, someone else does not', async () => {
    const w = await mount({ visibility: 'private' })
    expect(w.find('[data-testid="share-private"]').exists()).toBe(true)
    expect(w.find('[data-testid="share-friends"]').exists()).toBe(false)
    expect(w.find('[data-testid="share-change-visibility"]').attributes('href')).toContain(`/tracks/${PORTFOLIO}/edit`)
    // The link can still be copied.
    expect(w.find('[data-testid="share-copy"]').exists()).toBe(true)
    const other = await mount({ visibility: 'private', isOwner: false })
    expect(other.find('[data-testid="share-change-visibility"]').exists()).toBe(false)
    expect(other.find('[data-testid="share-owner-only"]').exists()).toBe(true)
  })

  it('a non-owner of something not public is told only the owner sends it, and the friend list is never asked for (N26)', async () => {
    const shareTargets = vi.spyOn(demo, 'shareTargets')
    const w = await mount({ visibility: 'friends', isOwner: false, ownerName: 'Ana' })
    expect(w.find('[data-testid="share-owner-only"]').text()).toBe('Only the owner (Ana) can send this to friends. Copy the link instead.')
    expect(w.find('[data-testid="share-friends"]').exists()).toBe(false)
    expect(w.find('[data-testid="share-copy"]').exists()).toBe(true)
    expect(shareTargets).not.toHaveBeenCalled()
    // A public one is anyone's to send.
    const pub = await mount({ visibility: 'public', isOwner: false, ownerName: 'Ana' })
    expect(pub.find('[data-testid="share-owner-only"]').exists()).toBe(false)
    expect(shareTargets).toHaveBeenCalled()
  })
})
