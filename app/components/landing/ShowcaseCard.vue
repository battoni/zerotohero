<template>
  <article
    class="group relative flex w-[78vw] max-w-[300px] shrink-0 snap-start flex-col overflow-hidden rounded-[22px] bg-surface shadow-soft ring-1 ring-line transition-transform duration-300 focus-within:-translate-y-1 hover:-translate-y-1 sm:w-auto sm:max-w-none"
    :data-testid="`landing-showcase-${item.id}`"
    :data-kind="item.kind"
  >
    <div class="relative flex h-[132px] shrink-0 items-start justify-between gap-3 overflow-hidden p-5 text-white" :class="`cover-${item.color}`">
      <span class="absolute -bottom-12 -right-10 size-36 rounded-full bg-white/12 transition-transform duration-500 group-hover:scale-110" aria-hidden="true" />
      <div class="relative min-w-0">
        <span class="text-3xl leading-none" aria-hidden="true">{{ item.emoji }}</span>
        <h3 :id="titleId" :title="item.title" class="mt-2.5 line-clamp-2 text-lg font-extrabold leading-tight [overflow-wrap:anywhere]">{{ item.title }}</h3>
      </div>
      <UiProgressRing :value="pct" light class="relative" />
    </div>
    <div class="flex flex-1 flex-col gap-2 p-5">
      <span
        v-if="item.kind === 'course'"
        class="inline-flex items-center gap-1.5 self-start rounded-full bg-violet-soft px-2.5 py-0.5 text-xs font-bold text-violet"
        :data-testid="`landing-showcase-course-${item.id}`"
      >
        <svg viewBox="0 0 24 24" fill="none" class="size-3.5" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7l8-4 8 4-8 4-8-4zM4 12l8 4 8-4M4 17l8 4 8-4" /></svg>
        {{ $t('landing.showcase.course', { count: item.trailCount }, item.trailCount) }}
      </span>
      <span class="flex items-center gap-2 text-[13px] font-semibold">
        <UiAvatar :profile="item.owner" :size="24" />
        {{ item.owner.displayName || item.owner.handle }}
      </span>
      <span class="mt-auto text-[13px] text-muted">
        <span>{{ $t('public.progress', { done: item.done, total: item.total }) }}</span>
        <template v-if="item.kind === 'trail' && item.copiesCount > 0"> · {{ $t('explore.usedBy', { count: item.copiesCount }, item.copiesCount) }}</template>
      </span>
    </div>
    <NuxtLink
      :to="localePath(href)"
      class="absolute inset-0 rounded-[22px] focus-visible:outline-3 focus-visible:outline-offset-2"
      :aria-labelledby="titleId"
      :aria-describedby="item.kind === 'course' ? kindId : undefined"
      :data-testid="`landing-showcase-link-${item.id}`"
    />
    <span v-if="item.kind === 'course'" :id="kindId" class="sr-only">{{ $t('landing.showcase.course', { count: item.trailCount }, item.trailCount) }}</span>
  </article>
</template>

<script setup lang="ts">
import type { PublicShowcaseItem } from '~~/shared/types/domain'
import { percent } from '~~/shared/utils/progress'

const props = defineProps<{ item: PublicShowcaseItem }>()
const localePath = useLocalePath()
const titleId = useId()
const kindId = useId()
const pct = computed(() => percent(props.item.done, props.item.total))
// The pretty public address: /u/<handle>/<slug> for a trail, /u/<handle>/c/<slug> for a course.
const href = computed(() => {
  const h = encodeURIComponent(props.item.owner.handle)
  const s = encodeURIComponent(props.item.slug)
  return props.item.kind === 'course' ? `/u/${h}/c/${s}` : `/u/${h}/${s}`
})
</script>
