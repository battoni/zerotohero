import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { clipText, previewMeta, seoTags, trackDescription, type Translate } from '../../app/utils/preview-meta'
import { safeNextPath } from '../../app/utils/next-path'
import type { PublicProfileData, PublicTrackData } from '../../shared/types/domain'

// A tiny stand-in for vue-i18n over the real locale files: named values and "a | b" plurals.
const load = (name: string) => JSON.parse(readFileSync(join(__dirname, '..', '..', 'i18n', 'locales', name), 'utf8'))
function translator(messages: Record<string, unknown>): Translate {
  return (key, named = {}, plural) => {
    let msg = key.split('.').reduce<unknown>((o, k) => (o as Record<string, unknown>)?.[k], messages)
    if (typeof msg !== 'string') throw new Error(`missing ${key}`)
    if (plural !== undefined) {
      const forms = msg.split(' | ')
      msg = forms.length === 2 ? forms[plural === 1 ? 0 : 1] : forms[Math.min(plural, forms.length - 1)]
    }
    return (msg as string).replace(/\{(\w+)\}/g, (_, k) => String(named[k]))
  }
}
const en = translator(load('en.json'))
const pt = translator(load('pt-BR.json'))
const SITE = 'https://zerotohero.example/'

const track: PublicTrackData = {
  id: '11111111-1111-4111-8111-111111111111',
  slug: 'aws-solutions-architect',
  title: 'AWS Solutions Architect',
  goal: null,
  shareText: null,
  emoji: '☁️',
  color: 'sky',
  owner: { handle: 'ana', displayName: 'Ana', avatarUrl: null },
  done: 3,
  total: 12,
  phases: [],
}

const profile: PublicProfileData = {
  profile: { handle: 'ana', displayName: 'Ana Prado', avatarUrl: null },
  tracks: [
    { id: 'a', title: 'One', emoji: '🎯', color: 'violet', done: 1, total: 2 },
    { id: 'b', title: 'Two', emoji: '🦀', color: 'coral', done: 0, total: 5 },
  ],
  courses: [],
}

describe('previewMeta: public trail', () => {
  it('uses emoji and title, the card image and the article type', () => {
    const m = previewMeta({ kind: 'track', track }, { t: en, siteUrl: SITE, locale: 'en' })
    expect(m.title).toBe('☁️ AWS Solutions Architect')
    expect(m.image).toBe(`https://zerotohero.example/og/track/${track.id}.png`)
    expect(m.type).toBe('article')
    expect(m.imageAlt).toContain('25%')
  })

  it('describes with the goal when there is one, cut to 200 characters', () => {
    const goal = 'Pass the exam. '.repeat(30)
    const m = previewMeta({ kind: 'track', track: { ...track, goal } }, { t: en, siteUrl: SITE, locale: 'en' })
    expect([...m.description].length).toBe(200)
    expect(m.description.endsWith('…')).toBe(true)
    expect(m.description.startsWith('Pass the exam. Pass')).toBe(true)
  })

  it('describes with the share text first, over the goal', () => {
    const m = previewMeta({ kind: 'track', track: { ...track, goal: 'Pass the exam', shareText: '  My road to\nthe AWS badge  ' } }, { t: en, siteUrl: SITE, locale: 'en' })
    expect(m.description).toBe('My road to the AWS badge')
  })

  it('clips a long share text to 200 characters', () => {
    const m = previewMeta({ kind: 'track', track: { ...track, shareText: '🎯 step. '.repeat(40) } }, { t: en, siteUrl: SITE, locale: 'en' })
    expect([...m.description].length).toBe(200)
    expect(m.description.endsWith('…')).toBe(true)
  })

  it('a blank share text falls back to the goal, then to progress', () => {
    expect(previewMeta({ kind: 'track', track: { ...track, goal: 'Pass the exam', shareText: '   ' } }, { t: en, siteUrl: SITE, locale: 'en' }).description).toBe('Pass the exam')
    expect(previewMeta({ kind: 'track', track: { ...track, goal: ' ', shareText: '' } }, { t: en, siteUrl: SITE, locale: 'en' }).description).toBe('3 of 12 milestones · by @ana')
  })

  it('trackDescription is what the tags use (the editor preview calls the same code)', () => {
    const tr = { ...track, shareText: 'Hello' }
    expect(trackDescription(tr, en)).toBe(previewMeta({ kind: 'track', track: tr }, { t: en, siteUrl: SITE, locale: 'en' }).description)
  })

  it('falls back to progress and owner, in the page language', () => {
    expect(previewMeta({ kind: 'track', track }, { t: en, siteUrl: SITE, locale: 'en' }).description).toBe('3 of 12 milestones · by @ana')
    expect(previewMeta({ kind: 'track', track }, { t: pt, siteUrl: SITE, locale: 'pt-BR' }).description).toBe('3 de 12 marcos · por @ana')
  })
})

describe('previewMeta: public profile', () => {
  it('uses name and handle, a pluralized count and the profile card', () => {
    const m = previewMeta({ kind: 'profile', profile }, { t: en, siteUrl: SITE, locale: 'en' })
    expect(m.title).toBe('Ana Prado (@ana)')
    expect(m.description).toBe('2 public trails')
    expect(m.image).toBe('https://zerotohero.example/og/user/ana.png')
    expect(m.type).toBe('profile')
  })

  it('asks for the card in Portuguese on a Portuguese page', () => {
    const one = { ...profile, tracks: profile.tracks.slice(0, 1) }
    const m = previewMeta({ kind: 'profile', profile: one }, { t: pt, siteUrl: SITE, locale: 'pt-BR' })
    expect(m.description).toBe('1 trilha pública')
    expect(m.image).toBe('https://zerotohero.example/og/user/ana.png?lang=pt-BR')
  })

  it('falls back to the handle without a display name', () => {
    const m = previewMeta({ kind: 'profile', profile: { ...profile, profile: { ...profile.profile, displayName: null } } }, { t: en, siteUrl: SITE, locale: 'en' })
    expect(m.title).toBe('ana (@ana)')
  })
})

describe('previewMeta: generic', () => {
  it('uses the site name with the slogan and the static image per language', () => {
    const m = previewMeta({ kind: 'generic' }, { t: en, siteUrl: SITE, locale: 'en' })
    expect(m.title).toBe('Zero to Hero · From zero to hero, one milestone at a time')
    expect(m.image).toBe('https://zerotohero.example/og-default.png')
    expect(m.type).toBe('website')
    expect(previewMeta({ kind: 'generic' }, { t: pt, siteUrl: SITE, locale: 'pt-BR' }).image).toBe('https://zerotohero.example/og-default.pt-BR.png')
  })

  it('never carries data from a trail or profile', () => {
    const m = JSON.stringify(previewMeta({ kind: 'generic' }, { t: en, siteUrl: SITE, locale: 'en' }))
    expect(m).not.toContain('ana')
    expect(m).not.toContain('AWS')
  })
})

describe('seoTags', () => {
  it('sets the large card, the image size and the same image for X', () => {
    const tags = seoTags(previewMeta({ kind: 'track', track }, { t: en, siteUrl: SITE, locale: 'en' }))
    expect(tags).toMatchObject({
      twitterCard: 'summary_large_image',
      ogImageWidth: 1200,
      ogImageHeight: 630,
      ogType: 'article',
      ogTitle: '☁️ AWS Solutions Architect',
    })
    expect(tags.twitterImage).toBe(tags.ogImage)
  })
})

describe('clipText', () => {
  it('collapses whitespace and leaves short text alone', () => {
    expect(clipText('  a\n\nb  ')).toBe('a b')
  })

  it('counts emoji as one character', () => {
    expect(clipText('🎯🎯🎯🎯', 3)).toBe('🎯🎯…')
  })
})

describe('safeNextPath', () => {
  it('keeps in-app paths without the locale prefix', () => {
    expect(safeNextPath('/tracks/abc')).toBe('/tracks/abc')
    expect(safeNextPath('/pt-BR/tracks/abc')).toBe('/tracks/abc')
    expect(safeNextPath('/pt-BR')).toBe('/')
    expect(safeNextPath('/tracks/new?from=abc')).toBe('/tracks/new?from=abc')
  })

  it('refuses other sites, odd values and the sign-in pages', () => {
    for (const bad of ['//evil.example', '/\\evil.example', 'https://evil.example', 'tracks', '', null, 42, '/login', '/pt-BR/login?next=/x', '/confirm', `/${'a'.repeat(400)}`]) {
      expect(safeNextPath(bad), String(bad)).toBeNull()
    }
  })
})
