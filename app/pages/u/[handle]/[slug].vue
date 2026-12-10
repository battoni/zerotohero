<template>
  <TrackScreen :track-id="trackId" :public-track="publicTrack" :resolve-error="resolveError" @retry="refresh" />
</template>

<script setup lang="ts">
// A trail by pretty URL, current or old handle and slug (docs/spec-pretty-urls.md).
// Signed out: the server resolves it (public trails only). Signed in: resolve_track,
// which answers for public trails and the viewer's own; anything else is "not found".
const route = useRoute()
const repo = useRepo()
const { loggedIn } = useSession()
const handle = computed(() => String(route.params.handle))
const slug = computed(() => String(route.params.slug))
const key = computed(() => `${handle.value}/${slug.value}`)

const publicTrack = await usePublicData('trails', key)
const { data: resolved, error: resolveError, refresh } = useAsyncData(
  () => `resolve-${key.value}`,
  () => (loggedIn.value ? repo.resolveTrack(handle.value, slug.value) : Promise.resolve(null)),
  { server: false, watch: [key] },
)
const trackId = computed(() => publicTrack.value?.id ?? (resolved.value === undefined ? undefined : (resolved.value?.id ?? null)))
</script>
