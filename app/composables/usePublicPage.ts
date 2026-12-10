import type { PublicProfileData, PublicTrackData } from '~~/shared/types/domain'
import type { PreviewSubject, Translate } from '~/utils/preview-meta'

/**
 * Public trail or profile data for a signed-out visitor (docs/spec-previews.md),
 * fetched during SSR so the link preview tags are in the HTML. Signed-in users and
 * demo mode get null: their screens load as before, and demo has no server data.
 */
export async function usePublicData<K extends 'tracks' | 'users'>(kind: K, key: Ref<string>) {
  type Data = K extends 'tracks' ? PublicTrackData : PublicProfileData
  const { loggedIn, mode } = useSession()
  const { data } = await useAsyncData<Data | null>(
    () => `public-${kind}-${key.value}`,
    () => (mode === 'demo' || loggedIn.value
      ? Promise.resolve(null)
      : $fetch<Data>(`/api/public/${kind}/${encodeURIComponent(key.value)}`).catch(() => null)),
    { watch: [key], default: () => null },
  )
  return data
}

/**
 * Link preview tags for the current page. A null subject leaves the tags to the
 * generic ones set in app.vue.
 */
export function usePreviewMeta(subject: () => PreviewSubject | null) {
  const { t, locale } = useI18n()
  const siteUrl = String(useRuntimeConfig().public.siteUrl)
  const translate: Translate = (key, named = {}, plural) => (plural === undefined ? t(key, named) : t(key, named, plural))
  const meta = computed(() => {
    const s = subject()
    return s ? previewMeta(s, { t: translate, siteUrl, locale: locale.value }) : null
  })
  const tag = <K extends keyof ReturnType<typeof seoTags>>(k: K) => () => (meta.value ? seoTags(meta.value)[k] : undefined)
  useSeoMeta({
    description: tag('description'),
    ogTitle: tag('ogTitle'),
    ogDescription: tag('ogDescription'),
    ogType: tag('ogType'),
    ogImage: tag('ogImage'),
    ogImageType: tag('ogImageType'),
    ogImageWidth: tag('ogImageWidth'),
    ogImageHeight: tag('ogImageHeight'),
    ogImageAlt: tag('ogImageAlt'),
    twitterCard: tag('twitterCard'),
    twitterTitle: tag('twitterTitle'),
    twitterDescription: tag('twitterDescription'),
    twitterImage: tag('twitterImage'),
    twitterImageAlt: tag('twitterImageAlt'),
  })
  return meta
}

/** /login that comes back to `path` after signing in. */
export function useLoginPath() {
  const localePath = useLocalePath()
  return (next: string) => localePath({ path: '/login', query: { next: safeNextPath(next) ?? undefined } })
}

/** Remembers ?next= across the OAuth round trip (a plain /login forgets it); `take` reads it once. */
export function useNextPath() {
  const cookie = useCookie<string | null>('zth_next', { maxAge: 900, sameSite: 'lax', default: () => null })
  return {
    remember(raw: unknown) {
      cookie.value = safeNextPath(raw)
    },
    take() {
      const path = safeNextPath(cookie.value)
      cookie.value = null
      return path
    },
  }
}
