import { describe, expect, it } from 'vitest'
import { localizeReturnPath, returnsAfterSignIn, safeReturnPath, takeAfterSignIn } from '../../app/utils/return-to'

describe('return path after sign-in', () => {
  it('keeps a same-origin path with its query', () => {
    expect(safeReturnPath('/oauth/consent?authorization_id=abc-123')).toBe('/oauth/consent?authorization_id=abc-123')
    expect(safeReturnPath('/pt-BR/oauth/consent?authorization_id=x')).toBe('/pt-BR/oauth/consent?authorization_id=x')
  })

  it.each([
    'https://evil.test/x', '//evil.test/x', '/\\evil.test', '\\\\evil.test', 'javascript:alert(1)',
    'oauth/consent', '/a\nb', '', null, 42, `/${'a'.repeat(2048)}`,
  ])('refuses %s', (value) => {
    expect(safeReturnPath(value)).toBeNull()
  })

  it('only the consent page asks to come back', () => {
    expect(returnsAfterSignIn('/oauth/consent')).toBe(true)
    expect(returnsAfterSignIn('/tracks')).toBe(false)
  })
})

describe('after sign-in cookies', () => {
  const both = () => ({ returnTo: { value: '/oauth/consent?authorization_id=a' as string | null }, next: { value: '/pt-BR/tracks/t1' as string | null } })

  it('taking the consent return clears the ?next= cookie too', () => {
    const c = both()
    expect(takeAfterSignIn(c, 'returnTo')).toBe('/oauth/consent?authorization_id=a')
    expect(c).toEqual({ returnTo: { value: null }, next: { value: null } })
  })

  it('taking ?next= clears the consent return too, and drops the locale prefix', () => {
    const c = both()
    expect(takeAfterSignIn(c, 'next')).toBe('/tracks/t1')
    expect(c).toEqual({ returnTo: { value: null }, next: { value: null } })
  })

  it('clears both even when the taken value is unsafe or missing', () => {
    const c = { returnTo: { value: '//evil.test' as string | null }, next: { value: null as string | null } }
    expect(takeAfterSignIn(c, 'returnTo')).toBeNull()
    expect(c.returnTo.value).toBeNull()
    const d = { returnTo: { value: '/oauth/consent?authorization_id=a' as string | null }, next: { value: null as string | null } }
    expect(takeAfterSignIn(d, 'next')).toBeNull()
    expect(d.returnTo.value).toBeNull()
  })
})

describe('localizeReturnPath', () => {
  it.each([
    ['/oauth/consent?authorization_id=a', 'pt-BR', '/pt-BR/oauth/consent?authorization_id=a'],
    ['/pt-BR/oauth/consent?authorization_id=a', 'pt-BR', '/pt-BR/oauth/consent?authorization_id=a'],
    ['/pt-BR/oauth/consent?authorization_id=a', 'en', '/oauth/consent?authorization_id=a'],
    ['/oauth/consent?authorization_id=a', 'en', '/oauth/consent?authorization_id=a'],
    ['/pt-BR', 'en', '/'],
    ['/', 'pt-BR', '/pt-BR'],
    ['/pt-BRX/a', 'en', '/pt-BRX/a'],
  ])('%s in %s → %s', (path, locale, expected) => {
    expect(localizeReturnPath(path, locale)).toBe(expected)
  })
})
