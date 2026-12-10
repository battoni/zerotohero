<template>
  <NuxtLayout>
    <NuxtRouteAnnouncer />
    <NuxtPage />
  </NuxtLayout>
</template>

<script setup lang="ts">
const { t, locale } = useI18n()
// lang on <html>, hreflang alternates, canonical and og:locale for the current route.
const i18nHead = useLocaleHead({ seo: true })
// A page opened at an older address (useCanonicalPath) points them at the current one.
const route = useRoute()
const localePath = useLocalePath()
const canonical = useCanonicalOverride()
const current = computed(() => (canonical.value && canonical.value.from === route.path ? canonical.value.to : null))
const at = (href: unknown, code: 'en' | 'pt-BR') => new URL(localePath(current.value!, code), String(href)).href
useHead({
  htmlAttrs: { lang: locale },
  link: () => (i18nHead.value.link ?? []).map((l) => {
    if (!current.value) return l
    if (l.rel === 'canonical') return { ...l, href: at(l.href, locale.value) }
    if (l.rel === 'alternate') return { ...l, href: at(l.href, String(l.hreflang).startsWith('pt') ? 'pt-BR' : 'en') }
    return l
  }),
  meta: () => (i18nHead.value.meta ?? []).map(m => (current.value && m.property === 'og:url' ? { ...m, content: at(m.content, locale.value) } : m)),
  titleTemplate: title => (title && title !== 'Zero to Hero' ? `${title} · Zero to Hero` : 'Zero to Hero'),
})
// Generic link preview; public trail and profile pages override it (usePreviewMeta).
const siteUrl = String(useRuntimeConfig().public.siteUrl)
const generic = computed(() => seoTags(previewMeta({ kind: 'generic' }, { t: (key: string) => t(key), siteUrl, locale: locale.value })))
useSeoMeta({
  description: () => t('meta.description'),
  ogTitle: () => generic.value.ogTitle,
  ogDescription: () => generic.value.ogDescription,
  ogType: () => generic.value.ogType,
  ogImage: () => generic.value.ogImage,
  ogImageType: () => generic.value.ogImageType,
  ogImageWidth: () => generic.value.ogImageWidth,
  ogImageHeight: () => generic.value.ogImageHeight,
  ogImageAlt: () => generic.value.ogImageAlt,
  twitterCard: () => generic.value.twitterCard,
  twitterTitle: () => generic.value.twitterTitle,
  twitterDescription: () => generic.value.twitterDescription,
  twitterImage: () => generic.value.twitterImage,
  twitterImageAlt: () => generic.value.twitterImageAlt,
})
</script>
