<template>
  <TrackScreen :track-id="id" :public-track="publicTrack" />
</template>

<script setup lang="ts">
// A trail by id. A public one also lives at /u/<handle>/<slug>, where TrackScreen sends the
// browser (docs/spec-pretty-urls.md); private and friends-only trails stay here (U5).
const route = useRoute()
const id = computed(() => String(route.params.id))
const publicTrack = await usePublicData('tracks', id)
</script>
