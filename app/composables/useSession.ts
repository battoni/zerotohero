import type { Profile } from '~~/shared/types/domain'

/** One sign-in model for both data modes. */
export function useSession() {
  const mode = useDataMode()
  const nuxtApp = useNuxtApp()
  const demoCookie = useCookie<string>('zth_demo', { default: () => '', sameSite: 'lax', maxAge: 60 * 60 * 24 * 30 })
  // Shared state is the source of truth within the app; the cookie carries it across reloads and SSR.
  const demoSession = useState<boolean>('zth-demo-session', () => demoCookie.value === '1')
  const user = useSupabaseUser()
  // The session lands before the claims right after a password sign-in; either one means signed in.
  const session = useSupabaseSession()
  const me = useState<Profile | null>('me', () => null)
  const aiBuildDraft = useState(AI_BUILD_DRAFT, emptyAiBuildDraft)
  const aiAboutMe = useState(AI_ABOUT_ME, emptyAiAboutMe)
  const collabBadges = useCollabBadges()
  const notifications = useNotifications()

  const loggedIn = computed(() => (mode === 'demo' ? demoSession.value : !!(user.value || session.value)))
  const userId = computed(() => (mode === 'demo' ? null : (user.value?.sub as string | undefined) ?? null))

  async function loadMe(force = false): Promise<Profile | null> {
    if (!loggedIn.value) {
      me.value = null
      return null
    }
    // A profile cached for another account (sign-out/sign-in without a reload) is stale.
    if (me.value && !force && (userId.value === null || me.value.id === userId.value)) return me.value
    me.value = await useRepo().me()
    return me.value
  }

  /**
   * Right after a real sign-in: a returning user gets the language saved in the
   * profile; a new one keeps the language they signed up in (onboarding saves it).
   */
  async function afterSignIn() {
    const { locale, setLocale } = nuxtApp.$i18n
    const profile = await loadMe(true).catch(() => null)
    const target = profile?.onboarded ? profile.locale : locale.value
    // Back to where sign-in started (the OAuth consent page); new accounts get there after onboarding.
    const back = profile?.onboarded ? takeReturn() : null
    if (back) {
      await navigateTo(localizeReturnPath(back, target))
      if (target !== locale.value) await setLocale(target)
      return
    }
    // Back to the page that sent them to sign in; a new user keeps it for after onboarding.
    const next = profile?.onboarded ? useNextPath().take() : null
    // Navigate first: setLocale would otherwise re-navigate the current page (and remount it).
    await navigateTo(nuxtApp.$localePath(next ?? '/tracks', target))
    if (target !== locale.value) await setLocale(target)
  }

  function enterDemo() {
    demoSession.value = true
    demoCookie.value = '1'
  }

  async function signOut() {
    me.value = null
    // Sign-out navigates without a reload: drop what this account typed, so the next one can't see it.
    aiBuildDraft.value = emptyAiBuildDraft()
    aiAboutMe.value = emptyAiAboutMe()
    collabBadges.clear()
    notifications.clear()
    if (mode === 'demo') {
      demoSession.value = false
      demoCookie.value = ''
    }
    else await useSupabaseClient().auth.signOut()
  }

  return { mode, loggedIn, me, loadMe, afterSignIn, enterDemo, signOut }
}
