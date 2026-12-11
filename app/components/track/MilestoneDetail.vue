<template>
  <UiSheet :open="open" :title="milestone?.title ?? ''" @close="emit('close')">
    <div v-if="milestone" class="flex flex-col gap-5" data-testid="milestone-detail">
      <div class="-mt-2 flex flex-wrap items-center gap-2 text-[13px] text-muted">
        <span v-if="milestone.completedAt" class="inline-flex items-center gap-1 rounded-full bg-mint-soft px-2.5 py-0.5 font-bold text-mint">
          <svg viewBox="0 0 24 24" fill="none" class="size-3.5" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7" stroke="currentColor" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round" /></svg>
          {{ $t('track.doneOn', { date: formatDate(milestone.completedAt, locale) }) }}
        </span>
        <span v-else-if="milestone.dueDate" class="num">{{ $t('track.due', { date: formatDate(milestone.dueDate, locale) }) }}</span>
        <UiChip v-if="milestone.tag" :tone="toneFor(milestone.tag)">{{ milestone.tag }}</UiChip>
      </div>

      <section v-if="milestone.notes" class="flex flex-col gap-2" data-testid="milestone-notes">
        <h3 class="section-title">{{ $t('milestone.notes') }}</h3>
        <UiMarkdown :source="milestone.notes" class="text-[15px]" />
      </section>

      <section v-if="milestone.resources.length" class="flex flex-col gap-2" data-testid="milestone-resources">
        <h3 class="section-title">{{ $t('milestone.resources') }}</h3>
        <ul class="flex flex-col gap-2">
          <li v-for="(r, i) in milestone.resources" :key="`${i}-${r.url}`">
            <a
              :href="r.url" target="_blank" rel="noopener noreferrer nofollow"
              class="group grid grid-cols-[40px_minmax(0,1fr)_auto] items-center gap-3 rounded-2xl bg-surface-2 p-2.5 pr-3 transition-[filter] hover:brightness-[1.03]"
              :data-testid="`milestone-resource-${i}`"
            >
              <span class="grid size-10 place-items-center rounded-xl text-lg" :class="KIND_TONE[r.kind]" aria-hidden="true">{{ KIND_ICON[r.kind] }}</span>
              <span class="flex min-w-0 flex-col">
                <span class="font-bold leading-snug group-hover:underline group-hover:underline-offset-2">{{ r.title }}<span class="sr-only"> ({{ $t('milestone.newTab') }})</span></span>
                <span class="truncate text-[12px] text-muted">{{ $t(`milestone.kinds.${r.kind}`) }} · {{ host(r.url) }}</span>
              </span>
              <span class="rounded-full px-2.5 py-0.5 text-[12px] font-bold" :class="COST_TONE[r.cost]" :data-testid="`milestone-resource-cost-${i}`">{{ $t(`milestone.costs.${r.cost}`) }}</span>
            </a>
          </li>
        </ul>
      </section>

      <section v-if="milestone.practice" class="flex flex-col gap-2 rounded-2xl bg-violet-soft p-4" data-testid="milestone-practice">
        <h3 class="section-title text-violet!">
          <span aria-hidden="true">🛠️</span> {{ $t('milestone.practice') }}
        </h3>
        <p class="whitespace-pre-line break-words">{{ milestone.practice }}</p>
      </section>

      <section v-if="milestone.doneWhen" class="flex flex-col gap-2 rounded-2xl bg-mint-soft p-4" data-testid="milestone-done-when">
        <h3 class="section-title text-mint!">
          <span aria-hidden="true">✅</span> {{ $t('milestone.doneWhen') }}
        </h3>
        <p class="whitespace-pre-line break-words">{{ milestone.doneWhen }}</p>
      </section>

      <p v-if="!hasContent(milestone)" class="rounded-2xl bg-surface-2 p-4 text-sm text-muted" data-testid="milestone-empty">
        {{ editable && editTo ? $t('milestone.emptyOwner') : $t('milestone.empty') }}
      </p>

      <div v-if="editable || suggestable" class="flex flex-wrap gap-2">
        <UiBtn v-if="editable && !milestone.completedAt" variant="mint" data-testid="milestone-complete" @click="emit('complete', milestone)">{{ $t('track.completeWithEvidence') }}</UiBtn>
        <UiBtn v-if="editable && editTo" variant="ghost" :to="editTo" data-testid="milestone-edit">{{ $t('milestone.edit') }}</UiBtn>
        <UiBtn v-if="suggestable" variant="soft" data-testid="milestone-suggest" @click="emit('suggest', milestone)">✎ {{ $t('collab.suggestChange') }}</UiBtn>
      </div>
    </div>
  </UiSheet>
</template>

<script setup lang="ts">
import type { Milestone } from '~~/shared/types/domain'
import { hasContent, type ResourceCost, type ResourceKind } from '~~/shared/utils/track-list'

defineProps<{
  open: boolean
  milestone: Milestone | null
  /** The viewer tracks progress here (owner or collaborator): offers completion. */
  editable: boolean
  /** Owner only: where to edit the content. */
  editTo?: string
  /** A collaborator: offers "Suggest a change". */
  suggestable?: boolean
}>()
const emit = defineEmits<{ close: [], complete: [milestone: Milestone], suggest: [milestone: Milestone] }>()
const { locale } = useI18n()

const KIND_ICON: Record<ResourceKind, string> = {
  article: '📄', video: '▶️', course: '🎓', book: '📚', repo: '🗂️', docs: '📘', certification: '🏅', community: '💬', tool: '🛠️',
}
const KIND_TONE: Record<ResourceKind, string> = {
  article: 'bg-sky-soft', video: 'bg-coral-soft', course: 'bg-violet-soft', book: 'bg-sun-soft', repo: 'bg-surface',
  docs: 'bg-sky-soft', certification: 'bg-mint-soft', community: 'bg-violet-soft', tool: 'bg-sun-soft',
}
const COST_TONE: Record<ResourceCost, string> = {
  free: 'bg-mint-soft text-mint',
  paid: 'bg-coral-soft text-coral',
  freemium: 'bg-sun-soft text-sun',
}

function host(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '')
  }
  catch {
    return url
  }
}
</script>

<style scoped>
.section-title {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  font-weight: 800;
  letter-spacing: .06em;
  text-transform: uppercase;
  color: var(--muted);
}
</style>
