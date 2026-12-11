<template>
  <article
    class="group relative flex w-[78vw] max-w-[300px] shrink-0 snap-start flex-col overflow-hidden rounded-[22px] bg-surface shadow-soft ring-1 ring-line transition-transform duration-300 focus-within:-translate-y-1 hover:-translate-y-1 sm:w-auto sm:max-w-none"
    :data-testid="`landing-showcase-${trail.id}`"
  >
    <div class="relative flex h-[132px] shrink-0 items-start justify-between gap-3 overflow-hidden p-5 text-white" :class="`cover-${trail.color}`">
      <span class="absolute -bottom-12 -right-10 size-36 rounded-full bg-white/12 transition-transform duration-500 group-hover:scale-110" aria-hidden="true" />
      <div class="relative min-w-0">
        <span class="text-3xl leading-none" aria-hidden="true">{{ trail.emoji }}</span>
        <h3 :id="titleId" :title="trail.title" class="mt-2.5 line-clamp-2 text-lg font-extrabold leading-tight [overflow-wrap:anywhere]">{{ trail.title }}</h3>
      </div>
      <UiProgressRing :value="pct" light class="relative" />
    </div>
    <div class="flex flex-1 flex-col gap-2 p-5">
      <span class="flex items-center gap-2 text-[13px] font-semibold">
        <UiAvatar :profile="trail.owner" :size="24" />
        {{ trail.owner.displayName || trail.owner.handle }}
      </span>
      <span class="mt-auto text-[13px] text-muted">
        <span>{{ $t('public.progress', { done: trail.done, total: trail.total }) }}</span>
        <template v-if="trail.copiesCount > 0"> · {{ $t('explore.usedBy', { count: trail.copiesCount }, trail.copiesCount) }}</template>
      </span>
    </div>
    <NuxtLink
      :to="localePath(`/u/${trail.owner.handle}/${trail.slug}`)"
      class="absolute inset-0 rounded-[22px] focus-visible:outline-3 focus-visible:outline-offset-2"
      :aria-labelledby="titleId"
      :data-testid="`landing-showcase-link-${trail.id}`"
    />
  </article>
</template>

<script setup lang="ts">
import type { PublicShowcaseTrail } from '~~/shared/types/domain'
import { percent } from '~~/shared/utils/progress'

const props = defineProps<{ trail: PublicShowcaseTrail }>()
const localePath = useLocalePath()
const titleId = useId()
const pct = computed(() => percent(props.trail.done, props.trail.total))
</script>
