// Where to go after sign-in and onboarding when someone was sent away mid-flow (today:
// the OAuth consent page). Kept in a short-lived cookie because OAuth providers bring
// the browser back to /confirm and drop any query we add. Same-origin paths only.
// Its sibling is `zth_next` (?next= on /login, app/composables/usePublicPage.ts): only one
// destination ever wins, so taking either cookie clears both.
import { safeNextPath } from './next-path'

const COOKIE = 'zth_return_to'
export const NEXT_COOKIE = 'zth_next'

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

export function nextCookie() {
  return useCookie<string | null>(NEXT_COOKIE, { default: () => null, sameSite: 'lax', maxAge: 900, path: '/' })
}

export function rememberReturn(fullPath: string) {
  const safe = safeReturnPath(fullPath)
  if (safe) returnCookie().value = safe
}

/** Drops the remembered consent return (a newer ?next= on /login replaces it). */
export function forgetReturn() {
  returnCookie().value = null
}

interface CookieRef { value: string | null }
export interface AfterSignInCookies { returnTo: CookieRef, next: CookieRef }

/** Reads one of the two after-sign-in destinations, once, and clears both. */
export function takeAfterSignIn(cookies: AfterSignInCookies, which: keyof AfterSignInCookies): string | null {
  const raw = cookies[which].value
  cookies.returnTo.value = null
  cookies.next.value = null
  return which === 'returnTo' ? safeReturnPath(raw) : safeNextPath(raw)
}

const afterSignInCookies = (): AfterSignInCookies => ({ returnTo: returnCookie(), next: nextCookie() })

/** The remembered path, once: reading it clears it (and any ?next= left behind). */
export function takeReturn(): string | null {
  return takeAfterSignIn(afterSignInCookies(), 'returnTo')
}

/** The remembered ?next= path (without locale prefix), once; clears the consent return too. */
export function takeNext(): string | null {
  return takeAfterSignIn(afterSignInCookies(), 'next')
}

/** A remembered return path in the given language: `/pt-BR` prefix for pt-BR, none for English. */
export function localizeReturnPath(path: string, locale: string): string {
  const bare = path.replace(/^\/pt-BR(?=[/?#]|$)/, '') || '/'
  if (locale !== 'pt-BR') return bare
  return bare === '/' ? '/pt-BR' : bare.startsWith('/?') || bare.startsWith('/#') ? `/pt-BR${bare.slice(1)}` : `/pt-BR${bare}`
}
