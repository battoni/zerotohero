<template>
  <article
    class="flex items-start gap-3 rounded-card bg-surface p-3.5 shadow-soft transition-shadow sm:gap-4 sm:p-4"
    :class="{ 'opacity-70': item.hidden || item.status === 'merged' }"
    :data-testid="`idea-card-${item.id}`" :data-type="item.type"
  >
    <IdeaVote
      v-if="item.type === 'idea'"
      :count="item.votes" :voted="item.voted" :title="item.title" :busy="busy"
      :closed="item.hidden || item.status === 'merged'"
      @toggle="emit('vote', item)"
    />
    <span v-else class="grid size-14 shrink-0 place-items-center rounded-2xl bg-coral-soft text-2xl" aria-hidden="true">🐞</span>
    <div class="flex min-w-0 flex-1 flex-col gap-1.5">
      <NuxtLink
        :to="localePath(ideaPath(item.id))"
        class="line-clamp-2 break-words text-[15px] font-extrabold leading-snug hover:text-violet focus-visible:text-violet sm:text-base"
        data-testid="idea-card-link"
      >
        {{ item.title }}
      </NuxtLink>
      <div class="flex flex-wrap items-center gap-x-2.5 gap-y-1.5 text-[13px] text-muted">
        <IdeaStatusChip :status="item.status" />
        <span v-if="item.hidden" class="rounded-full bg-coral px-2 py-0.5 text-[11px] font-extrabold uppercase tracking-wider text-on-color" data-testid="idea-card-hidden">{{ $t('ideas.hiddenFlag') }}</span>
        <span v-if="item.area" class="font-semibold">{{ $t(`ideas.area.${item.area}`) }}</span>
        <span class="inline-flex items-center gap-1" data-testid="idea-card-comments">
          <svg viewBox="0 0 24 24" class="size-3.5" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z" /></svg>
          <span class="num">{{ item.comments }}</span>
          <span class="sr-only">{{ $t('ideas.comments', item.comments) }}</span>
        </span>
        <span class="truncate">
          {{ $t('ideas.by', { name: authorName }) }} · <time :datetime="item.createdAt">{{ relativeTime(item.createdAt, locale) }}</time>
        </span>
      </div>
    </div>
  </article>
</template>

<script setup lang="ts">
import type { IdeaSummary } from '~~/shared/types/domain'
import { ideaPath } from '~~/shared/utils/ideas'

const props = defineProps<{ item: IdeaSummary, busy?: boolean }>()
const emit = defineEmits<{ vote: [item: IdeaSummary] }>()
const localePath = useLocalePath()
const { t, locale } = useI18n()
const authorName = computed(() => {
  if (props.item.mine) return t('ideas.you')
  const a = props.item.author
  return a ? (a.displayName || `@${a.handle}`) : t('ideas.formerMember')
})
</script>
