const PUBLIC = new Set(['/', '/login', '/confirm', '/privacidade', '/termos'])
// A trail or profile page lets a signed-out visitor in and decides there: public →
// read-only page, anything else → /login (docs/spec-previews.md). Trails also live at
// /u/<handle>/<slug> (docs/spec-pretty-urls.md). Courses the same way: /courses/<id> and
// /u/<handle>/c/<slug> (docs/spec-courses.md).
const OPEN_TO_VISITORS = /^\/(?:tracks\/(?!new$)[^/]+|courses\/(?!new$)[^/]+|u\/[^/]+(?:\/[^/]+|\/c\/[^/]+)?)$/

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
      // On the first load this runs before hydration: filling the shared profile now would
      // make the client's first frame differ from the server's (which has no profile), e.g.
      // the persona switch in Settings or the handle in the editor's preview. Check it
      // without storing; the layout loads it into the shared state once mounted.
      const me = useNuxtApp().isHydrating ? await useRepo().me() : await loadMe()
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
