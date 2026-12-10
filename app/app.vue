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
useHead({
  htmlAttrs: { lang: locale },
  link: () => i18nHead.value.link ?? [],
  meta: () => i18nHead.value.meta ?? [],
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
