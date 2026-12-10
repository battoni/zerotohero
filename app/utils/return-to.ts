// Where to go after sign-in and onboarding when someone was sent away mid-flow (today:
// the OAuth consent page). Kept in a short-lived cookie because OAuth providers bring
// the browser back to /confirm and drop any query we add. Same-origin paths only.

const COOKIE = 'zth_return_to'

/** A same-origin relative path (`/x?y`), or null. Rejects `//host`, `/\host`, schemes and control characters. */
export function safeReturnPath(value: unknown): string | null {
  if (typeof value !== 'string' || value.length > 2048) return null
  if (!value.startsWith('/') || value.startsWith('//')) return null
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001F\u007F\\]/.test(value)) return null
  try {
    const url = new URL(value, 'https://same.origin')
    if (url.origin !== 'https://same.origin') return null
    return `${url.pathname}${url.search}`
  }
  catch {
    return null
  }
}

/** Pages worth coming back to after signing in (path without the locale prefix). */
export const returnsAfterSignIn = (path: string) => path === '/oauth/consent'

function returnCookie() {
  return useCookie<string | null>(COOKIE, { default: () => null, sameSite: 'lax', maxAge: 60 * 30, path: '/' })
}

export function rememberReturn(fullPath: string) {
  const safe = safeReturnPath(fullPath)
  if (safe) returnCookie().value = safe
}

/** The remembered path, once: reading it clears it. */
export function takeReturn(): string | null {
  const cookie = returnCookie()
  const value = safeReturnPath(cookie.value)
  cookie.value = null
  return value
}
