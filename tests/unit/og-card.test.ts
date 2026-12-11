// @vitest-environment node
// The preview card renderer: real fonts, no network (emoji loader stubbed).
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'
import { clip, courseCard, defaultCard, emojiCode, pluralize, profileCard, renderCard, trackCard, type CardFont } from '../../server/og/card'
import { loadFonts } from '../../server/og/fonts'

const ROOT = join(__dirname, '..', '..')
let fonts: CardFont[]
const noEmoji = async () => null

/** Width and height from the PNG IHDR chunk. */
function pngSize(png: Buffer) {
  expect(png.subarray(0, 8)).toEqual(Buffer.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]))
  return { width: png.readUInt32BE(16), height: png.readUInt32BE(20) }
}

beforeAll(async () => {
  fonts = await loadFonts(async file => readFileSync(join(ROOT, 'server', 'assets', 'fonts', file)))
})

describe('cards', () => {
  it('draws a trail card as a 1200×630 PNG under 300 KB', async () => {
    const png = await renderCard(trackCard({ title: 'Inglês fluente em 2027, com uma meta bem longa para cortar', emoji: '🇬🇧', color: 'coral', handle: 'ana', done: 3, total: 12 }), fonts, noEmoji)
    expect(pngSize(png)).toEqual({ width: 1200, height: 630 })
    expect(png.length).toBeLessThan(300_000)
  }, 30_000)

  it('draws a course card with its "Course · N trails" chip (docs/spec-courses.md)', async () => {
    const node = courseCard({ title: 'Become a developer', emoji: '🧭', color: 'sky', handle: 'alex', done: 3, total: 9, label: 'Course · 2 trails' })
    expect(JSON.stringify(node)).toContain('Course · 2 trails')
    expect(JSON.stringify(trackCard({ title: 'T', emoji: '🎯', color: 'sky', handle: 'alex', done: 0, total: 1 }))).not.toContain('Course')
    const png = await renderCard(node, fonts, noEmoji)
    expect(pngSize(png)).toEqual({ width: 1200, height: 630 })
  }, 30_000)

  it('draws a profile card with the initial when there is no avatar', async () => {
    const png = await renderCard(profileCard({ name: 'Ana Prado', handle: 'ana', avatar: null, trailsLabel: '2 public trails' }), fonts, noEmoji)
    expect(pngSize(png)).toEqual({ width: 1200, height: 630 })
    expect(png.length).toBeLessThan(300_000)
  }, 30_000)

  it('the committed generic cards are 1200×630 PNGs under 300 KB', () => {
    for (const file of ['og-default.png', 'og-default.pt-BR.png']) {
      const png = readFileSync(join(ROOT, 'public', file))
      expect(pngSize(png)).toEqual({ width: 1200, height: 630 })
      expect(png.length).toBeLessThan(300_000)
    }
  })

  it('draws the generic card', async () => {
    const png = await renderCard(defaultCard({ slogan: 'From zero to hero, one milestone at a time' }), fonts, noEmoji)
    expect(pngSize(png)).toEqual({ width: 1200, height: 630 })
  }, 30_000)
})

describe('card text', () => {
  it('clips long titles at a word with an ellipsis', () => {
    expect(clip('short', 10)).toBe('short')
    expect(clip('one two three four five six', 15)).toBe('one two three…')
  })

  it('pluralizes like vue-i18n', () => {
    expect(pluralize('{count} public trail | {count} public trails', 1)).toBe('1 public trail')
    expect(pluralize('{count} public trail | {count} public trails', 3)).toBe('3 public trails')
    expect(pluralize('none | {count} one | {count} many', 0)).toBe('none')
  })

  it('names Twemoji files by code point', () => {
    expect(emojiCode('🎯')).toBe('1f3af')
    expect(emojiCode('☁️')).toBe('2601')
    expect(emojiCode('🇬🇧')).toBe('1f1ec-1f1e7')
    expect(emojiCode('👩‍💻')).toBe('1f469-200d-1f4bb')
  })
})
