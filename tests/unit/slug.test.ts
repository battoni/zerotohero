import { describe, expect, it } from 'vitest'
import { SLUG_FALLBACK, SLUG_MAX, slugify, trailPath, uniqueSlug } from '../../shared/utils/slug'

describe('slugify', () => {
  it('lowercases and drops accents', () => {
    expect(slugify('Inglês Técnico')).toBe('ingles-tecnico')
    expect(slugify('Ação e Coração')).toBe('acao-e-coracao')
    expect(slugify('Straße Œuvre Øl')).toBe('strasse-oeuvre-ol')
  })

  it('drops emoji and punctuation, never doubles or ends with a dash', () => {
    expect(slugify('🚀 Go to the moon! 🌕')).toBe('go-to-the-moon')
    expect(slugify('C++ & C#: a tour (2027)')).toBe('c-c-a-tour-2027')
    expect(slugify('--a  --  b--')).toBe('a-b')
  })

  it('falls back when nothing is left', () => {
    expect(slugify('🚀🔥')).toBe(SLUG_FALLBACK)
    expect(slugify('')).toBe(SLUG_FALLBACK)
    expect(slugify('日本語')).toBe(SLUG_FALLBACK)
  })

  it('cuts at a dash within the limit when it can', () => {
    const s = slugify('word '.repeat(20))
    expect(s.length).toBeLessThanOrEqual(SLUG_MAX)
    expect(s).toMatch(/^word(-word)*$/)
    expect(slugify(`${'a'.repeat(60)} tail`)).toBe('a'.repeat(60))
    expect(slugify('x'.repeat(80))).toBe('x'.repeat(60))
    expect(slugify(`${'a'.repeat(50)} ${'b'.repeat(20)}`)).toBe('a'.repeat(50))
  })
})

describe('uniqueSlug', () => {
  it('adds -2, -3… on collision', () => {
    const taken = new Set(['rust', 'rust-2'])
    expect(uniqueSlug('go', s => taken.has(s))).toBe('go')
    expect(uniqueSlug('rust', s => taken.has(s))).toBe('rust-3')
  })

  it('never hands out a reserved word', () => {
    expect(uniqueSlug(slugify('Edit'), () => false)).toBe('edit-2')
  })
})

describe('trailPath', () => {
  const base = { id: 't1', slug: 'learn-rust', ownerHandle: 'ana', archived: false }
  it('is pretty only for a public, non-archived trail', () => {
    expect(trailPath({ ...base, visibility: 'public' })).toBe('/u/ana/learn-rust')
    expect(trailPath({ ...base, visibility: 'friends' })).toBe('/tracks/t1')
    expect(trailPath({ ...base, visibility: 'private' })).toBe('/tracks/t1')
    expect(trailPath({ ...base, visibility: 'public', archived: true })).toBe('/tracks/t1')
  })
})
