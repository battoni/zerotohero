<template>
  <article
    class="group relative flex flex-col overflow-hidden rounded-[20px] bg-surface-2 transition-transform focus-within:-translate-y-0.5 hover:-translate-y-0.5"
    :data-testid="`course-card-${course.id}`"
  >
    <div class="relative flex h-[136px] shrink-0 items-start justify-between gap-3 overflow-hidden p-4 text-white" :class="`cover-${course.color}`" :data-testid="`card-cover-${course.id}`">
      <!-- Stacked sheets: a course is several trails. -->
      <span class="absolute -bottom-10 -right-8 size-32 rounded-full bg-white/15" aria-hidden="true" />
      <span class="absolute -bottom-14 right-10 size-24 rounded-full bg-white/10" aria-hidden="true" />
      <div class="relative min-w-0">
        <span class="text-3xl leading-none" aria-hidden="true">{{ course.emoji }}</span>
        <span class="mt-2 block text-[12px] font-bold uppercase tracking-wide opacity-85">{{ $t('course.cardLabel', { count: course.trackCount }, course.trackCount) }}</span>
        <h2 :id="titleId" :title="course.title" class="mt-0.5 line-clamp-2 text-lg font-extrabold leading-tight [overflow-wrap:anywhere]" :data-testid="`card-title-${course.id}`">{{ course.title }}</h2>
      </div>
      <UiProgressRing :value="pct" light class="relative" />
    </div>
    <div class="flex flex-1 flex-col gap-1.5 p-4">
      <template v-if="course.total && !course.next">
        <span class="text-xs font-bold text-mint">{{ $t('course.allDone') }}</span>
      </template>
      <template v-else-if="course.next">
        <span class="text-xs font-bold text-muted">{{ $t('course.nextIn', { trail: course.next.trackTitle }) }}</span>
        <span class="font-bold">{{ course.next.milestoneTitle }}</span>
      </template>
      <span class="mt-auto text-[13px] text-muted">
        <span class="num">{{ $t('track.progress', { done: course.done, total: course.total }) }}</span>
        ·
        <template v-if="showOwner"><span :data-testid="`course-card-owner-${course.id}`">{{ $t('track.by', { name: course.owner.displayName || course.owner.handle }) }}</span></template>
        <template v-else>{{ $t(`course.visibility.${course.visibility}`) }}</template>
      </span>
    </div>
    <NuxtLink
      :to="localePath(coursePathOf(course))"
      class="absolute inset-0 z-[1] rounded-[20px] focus-visible:outline-3 focus-visible:outline-offset-2"
      :aria-labelledby="titleId"
      :data-testid="`course-link-${course.id}`"
    />
  </article>
</template>

<script setup lang="ts">
import type { CourseSummary } from '~~/shared/types/domain'
import { coursePathOf } from '~~/shared/utils/course'
import { percent } from '~~/shared/utils/progress'

/** showOwner: someone else's course (the ones I follow): the owner's name instead of the visibility. */
const props = defineProps<{ course: CourseSummary, showOwner?: boolean }>()
const localePath = useLocalePath()
const titleId = useId()
const pct = computed(() => percent(props.course.done, props.course.total))
</script>
