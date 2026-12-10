import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'
import { SignJWT, createLocalJWKSet, exportJWK, generateKeyPair, type JWTVerifyGetKey } from 'jose'
import { TokenError, assertSessionAlive, bearerToken, verifyAccessToken } from '../../server/mcp/auth'
import { DEFAULT_PHASE } from '../../server/mcp/tools'

const config = { siteUrl: 'https://zth.test', supabaseUrl: 'https://ref.supabase.co' }
const ISS = 'https://ref.supabase.co/auth/v1'
const USER = '00000000-0000-4000-8000-000000000001'

let keys: JWTVerifyGetKey
let good: CryptoKey
let other: CryptoKey

beforeAll(async () => {
  const pair = await generateKeyPair('ES256')
  good = pair.privateKey
  other = (await generateKeyPair('ES256')).privateKey
  keys = createLocalJWKSet({ keys: [{ ...(await exportJWK(pair.publicKey)), kid: 'k1', alg: 'ES256' }] })
})

function sign(claims: Record<string, unknown>, opts: { key?: CryptoKey, iss?: string, exp?: string | number } = {}) {
  return new SignJWT({ role: 'authenticated', aud: 'authenticated', client_id: 'claude', ...claims })
    .setProtectedHeader({ alg: 'ES256', kid: 'k1' })
    .setSubject(USER)
    .setIssuer(opts.iss ?? ISS)
    .setIssuedAt()
    .setExpirationTime(opts.exp ?? '1h')
    .sign(opts.key ?? good)
}

describe('bearer token', () => {
  it('reads only a well-formed Bearer header', () => {
    expect(bearerToken(undefined)).toBeNull()
    expect(bearerToken('')).toBeNull()
    expect(bearerToken('Basic abc')).toBeNull()
    expect(bearerToken('Bearer not-a-jwt')).toBeNull()
    expect(bearerToken('Bearer a.b.c')).toBe('a.b.c')
  })
})

describe('access token validation', () => {
  it('accepts a project token issued to an OAuth client', async () => {
    const info = await verifyAccessToken(await sign({}), config, keys)
    expect(info).toMatchObject({ userId: USER, clientId: 'claude' })
  })

  it('refuses a wrong signature', async () => {
    await expect(verifyAccessToken(await sign({}, { key: other }), config, keys)).rejects.toBeInstanceOf(TokenError)
  })

  it('refuses an expired token', async () => {
    await expect(verifyAccessToken(await sign({}, { exp: Math.floor(Date.now() / 1000) - 60 }), config, keys)).rejects.toBeInstanceOf(TokenError)
  })

  it('refuses another issuer', async () => {
    await expect(verifyAccessToken(await sign({}, { iss: 'https://evil.supabase.co/auth/v1' }), config, keys)).rejects.toBeInstanceOf(TokenError)
  })

  it('refuses another audience', async () => {
    await expect(verifyAccessToken(await sign({ aud: 'https://evil.example/mcp' }), config, keys)).rejects.toBeInstanceOf(TokenError)
    await expect(verifyAccessToken(await sign({ aud: undefined }), config, keys)).rejects.toBeInstanceOf(TokenError)
  })

  it('refuses an app session token (no client_id) and an anon token', async () => {
    await expect(verifyAccessToken(await sign({ client_id: undefined }), config, keys)).rejects.toBeInstanceOf(TokenError)
    await expect(verifyAccessToken(await sign({ role: 'anon' }), config, keys)).rejects.toBeInstanceOf(TokenError)
  })

  it('refuses garbage', async () => {
    await expect(verifyAccessToken('a.b.c', config, keys)).rejects.toBeInstanceOf(TokenError)
  })
})

describe('session check', () => {
  const cfg = { ...config, supabaseKey: 'pk' }
  const respond = (status: number) => (async () => new Response('{}', { status })) as unknown as typeof fetch

  it('passes while the session exists', async () => {
    await expect(assertSessionAlive('t', cfg, respond(200))).resolves.toBeUndefined()
  })
  it('refuses a token whose session ended (app disconnected)', async () => {
    await expect(assertSessionAlive('t', cfg, respond(403))).rejects.toBeInstanceOf(TokenError)
    await expect(assertSessionAlive('t', cfg, respond(401))).rejects.toBeInstanceOf(TokenError)
  })
  it('fails loudly when Auth is down', async () => {
    await expect(assertSessionAlive('t', cfg, respond(500))).rejects.not.toBeInstanceOf(TokenError)
  })
})

describe('default phase name', () => {
  it('matches editor.defaultPhase in each locale', () => {
    for (const [locale, word] of Object.entries(DEFAULT_PHASE)) {
      const json = JSON.parse(readFileSync(join(import.meta.dirname, '..', '..', 'i18n', 'locales', `${locale}.json`), 'utf8'))
      expect(json.editor.defaultPhase).toBe(word)
    }
  })
})
