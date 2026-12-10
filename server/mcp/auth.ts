// OAuth for the MCP endpoint (docs/spec-mcp.md). Supabase Auth is the authorization
// server; this app is only the protected resource. Pure of Nuxt/Nitro so tests can call it.
import { createRemoteJWKSet, errors, jwtVerify, type JWTVerifyGetKey } from 'jose'

export interface McpAuthConfig {
  /** Public origin of the app, e.g. https://zerotohero.battoni.dev */
  siteUrl: string
  /** The Supabase project URL, e.g. https://<ref>.supabase.co */
  supabaseUrl: string
}

export interface TokenInfo {
  userId: string
  clientId: string
  token: string
}

export class TokenError extends Error {}

const trim = (u: string) => u.replace(/\/+$/, '')

export const resourceUrl = (c: McpAuthConfig) => `${trim(c.siteUrl)}/mcp`
export const issuer = (c: McpAuthConfig) => `${trim(c.supabaseUrl)}/auth/v1`
export const metadataUrl = (c: McpAuthConfig) => `${trim(c.siteUrl)}/.well-known/oauth-protected-resource`

/** RFC 9728 protected resource metadata. */
export function protectedResourceMetadata(c: McpAuthConfig) {
  return {
    resource: resourceUrl(c),
    authorization_servers: [issuer(c)],
    bearer_methods_supported: ['header'],
    scopes_supported: ['openid', 'email', 'profile'],
    resource_name: 'Zero to Hero',
  }
}

/** The challenge that sends an MCP client to the metadata above (RFC 9728 §5.1). */
export function wwwAuthenticate(c: McpAuthConfig, error?: 'invalid_token'): string {
  return `Bearer resource_metadata="${metadataUrl(c)}"${error ? `, error="${error}"` : ''}`
}

// One key set per project URL, kept across requests on a warm instance (jose caches and refreshes it).
const keySets = new Map<string, JWTVerifyGetKey>()
function projectKeys(c: McpAuthConfig): JWTVerifyGetKey {
  const url = `${issuer(c)}/.well-known/jwks.json`
  let set = keySets.get(url)
  if (!set) {
    set = createRemoteJWKSet(new URL(url), { cacheMaxAge: 10 * 60_000, cooldownDuration: 30_000 })
    keySets.set(url, set)
  }
  return set
}

export function bearerToken(header: string | undefined | null): string | null {
  const m = header?.match(/^Bearer\s+([\w-]+\.[\w-]+\.[\w-]+)\s*$/i)
  return m ? m[1]! : null
}

/**
 * Checks signature (project JWKS, asymmetric keys only), issuer and expiry, and that the
 * token was issued to an OAuth client (`client_id` claim) for a signed-in person.
 */
export async function verifyAccessToken(token: string, c: McpAuthConfig, keys: JWTVerifyGetKey = projectKeys(c)): Promise<TokenInfo> {
  try {
    const { payload } = await jwtVerify(token, keys, {
      issuer: issuer(c),
      // Supabase OAuth access tokens carry aud "authenticated" (no custom access token hook
      // here); Supabase does not bind them to this /mcp resource (no RFC 8707 audience).
      audience: 'authenticated',
      algorithms: ['ES256', 'RS256', 'EdDSA'],
      requiredClaims: ['sub', 'exp'],
    })
    const clientId = typeof payload.client_id === 'string' ? payload.client_id : ''
    if (!clientId) throw new TokenError('not an OAuth client token')
    if (payload.role !== 'authenticated' || typeof payload.sub !== 'string' || !payload.sub) throw new TokenError('not a user token')
    return { userId: payload.sub, clientId, token }
  }
  catch (e) {
    if (e instanceof TokenError) throw e
    if (e instanceof errors.JOSEError) throw new TokenError(e.code)
    throw e
  }
}

/**
 * A disconnected app (grant revoked in Settings) loses its sessions at once, but its last
 * access token stays well-signed until it expires. Asking Auth for the user closes that gap.
 */
export async function assertSessionAlive(token: string, c: McpAuthConfig & { supabaseKey: string }, fetchFn: typeof fetch = fetch): Promise<void> {
  const r = await fetchFn(`${issuer(c)}/user`, { headers: { apikey: c.supabaseKey, Authorization: `Bearer ${token}` } })
  if (r.status === 401 || r.status === 403) throw new TokenError('session ended')
  if (!r.ok) throw new Error(`auth check failed: ${r.status}`)
}
