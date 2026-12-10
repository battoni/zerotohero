import { describe, expect, it } from 'vitest'
import { returnsAfterSignIn, safeReturnPath } from '../../app/utils/return-to'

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
