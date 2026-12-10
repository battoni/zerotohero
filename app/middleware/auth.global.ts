const PUBLIC = new Set(['/', '/login', '/confirm', '/privacidade', '/termos'])
// A trail or profile page lets a signed-out visitor in and decides there: public →
// read-only page, anything else → /login (docs/spec-previews.md). Trails also live at
// /u/<handle>/<slug> (docs/spec-pretty-urls.md).
const OPEN_TO_VISITORS = /^\/(?:tracks\/(?!new$)[^/]+|u\/[^/]+(?:\/[^/]+)?)$/

export default defineNuxtRouteMiddleware(async (to) => {
  const { loggedIn, loadMe } = useSession()
  const localePath = useLocalePath()
  const path = to.path.replace(/^\/pt-BR(?=\/|$)/, '') || '/'

  if (!PUBLIC.has(path) && !loggedIn.value && !OPEN_TO_VISITORS.test(path)) {
    if (returnsAfterSignIn(path)) rememberReturn(to.fullPath)
    return navigateTo(localePath('/login'))
  }
  if (path === '/login' && loggedIn.value) {
    return navigateTo(localePath('/tracks'))
  }

  // First visit after sign-up: pick a handle before anything else.
  if (import.meta.client && loggedIn.value && !PUBLIC.has(path) && path !== '/welcome') {
    try {
      const me = await loadMe()
      if (me && !me.onboarded) {
        if (returnsAfterSignIn(path)) rememberReturn(to.fullPath)
        return navigateTo(localePath('/welcome'))
      }
    }
    catch {
      // Profile fetch failed (network): let the page render and show its own error.
    }
  }
})
