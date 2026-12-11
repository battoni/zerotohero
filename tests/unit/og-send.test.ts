// @vitest-environment node
// sendCard's cache headers: a real card is cached for an hour, the generic card (hidden,
// unknown or broken) only for a minute, so a trail that just went public shows its own card
// soon. Nitro's auto-imports are stubbed; fonts and emoji come from server/assets.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { H3Event } from 'h3'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { trackCard } from '../../server/og/card'

const ASSETS = join(__dirname, '..', '..', 'server', 'assets')

// The i18n plugin compiles locale files into message functions under vitest; the server
// bundle reads them as plain JSON, so do the same here.
vi.mock('~~/i18n/locales/en.json', () => ({ default: JSON.parse(readFileSync(join(__dirname, '..', '..', 'i18n', 'locales', 'en.json'), 'utf8')) }))
vi.mock('~~/i18n/locales/pt-BR.json', () => ({ default: JSON.parse(readFileSync(join(__dirname, '..', '..', 'i18n', 'locales', 'pt-BR.json'), 'utf8')) }))
let headers: Record<string, unknown>
let og: typeof import('../../server/utils/og')

beforeAll(async () => {
  vi.stubGlobal('useStorage', () => ({
    getItemRaw: async (key: string) => {
      try {
        return readFileSync(join(ASSETS, key))
      }
      catch {
        return null
      }
    },
  }))
  vi.stubGlobal('setHeader', (_e: unknown, name: string, value: unknown) => {
    headers[name] = value
  })
  og = await import('../../server/utils/og')
})

const event = {} as H3Event

describe('og card cache', () => {
  it('caches a real card for an hour', async () => {
    headers = {}
    const node = trackCard({ title: 'Learn Rust', emoji: '🎯', color: 'coral', handle: 'ana', done: 1, total: 4 })
    await og.sendCard(event, node, 'en')
    expect(headers['Cache-Control']).toBe(og.CARD_CACHE)
    expect(og.CARD_CACHE).toContain('s-maxage=3600')
  }, 30_000)

  it('caches the generic card for a minute only', async () => {
    headers = {}
    await og.sendCard(event, null, 'pt-BR')
    expect(headers['Content-Type']).toBe('image/png')
    expect(headers['Cache-Control']).toBe(og.GENERIC_CARD_CACHE)
    expect(og.GENERIC_CARD_CACHE).toBe('public, s-maxage=60')
  }, 30_000)
})
