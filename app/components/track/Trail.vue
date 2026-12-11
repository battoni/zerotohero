<template>
  <div class="flex flex-col" data-testid="trail">
    <div v-for="phase in phases" :key="phase.id" class="flex flex-col">
      <div class="flex items-center gap-2.5 pb-2.5 pt-1.5">
        <h2 class="flex items-center gap-2.5 text-[15px] font-extrabold">
          <span>{{ phase.title }}</span>
          <span class="num text-xs font-bold text-muted">{{ $t('track.phaseCount', { done: doneIn(phase), total: phase.milestones.length }) }}</span>
        </h2>
        <button
          v-if="suggestable"
          type="button"
          class="ml-auto rounded-full px-2.5 py-1 text-xs font-bold text-violet hover:bg-violet-soft"
          :aria-label="$t('collab.suggestHereIn', { phase: phase.title })"
          :data-testid="`suggest-here-${phase.id}`"
          @click="emit('suggest', phase)"
        >
          + {{ $t('collab.suggestHere') }}
        </button>
      </div>
      <div
        v-for="m in phase.milestones"
        :key="m.id"
        class="relative grid grid-cols-[34px_minmax(0,1fr)] items-start gap-x-3 gap-y-1 pb-3.5 sm:grid-cols-[34px_minmax(0,1fr)_auto] sm:gap-3"
        :data-testid="`milestone-${m.id}`"
        :data-done="m.completedAt ? 'true' : 'false'"
      >
        <span
          v-if="m.id !== lastId"
          class="absolute bottom-0 left-[15.5px] top-[34px] w-[3px] rounded"
          :class="m.completedAt ? 'bg-mint' : 'bg-surface-2'"
          aria-hidden="true"
        />
        <component
          :is="editable ? 'button' : 'span'"
          :type="editable ? 'button' : undefined"
          class="relative grid size-[34px] place-items-center rounded-full border-[3px] transition-[transform,background,border-color]"
          :class="[
            m.completedAt ? 'border-mint bg-mint' : 'border-ring bg-surface',
            m.id === currentId ? 'border-violet! shadow-[0_0_0_5px_var(--violet-soft)]' : '',
            editable ? 'cursor-pointer hover:scale-110 hover:border-mint' : '',
          ]"
          :aria-pressed="editable ? (m.completedAt ? 'true' : 'false') : undefined"
          :aria-label="editable ? $t('track.toggleDone', { title: m.title }) : undefined"
          :data-testid="editable ? `toggle-${m.id}` : undefined"
          @click="editable && emit('toggle', m)"
        >
          <svg viewBox="0 0 24 24" fill="none" class="size-4 transition-opacity" :class="m.completedAt ? 'opacity-100' : 'opacity-0'" aria-hidden="true">
            <path d="M5 12.5l4.5 4.5L19 7" stroke="var(--on-color)" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round" />
          </svg>
          <UiConfetti :trigger="bursts[m.id] ?? 0" />
        </component>
        <div class="flex min-w-0 flex-col items-start gap-1 pt-1.5">
          <button
            type="button"
            class="rounded-md text-left font-bold underline-offset-[3px] hover:underline focus-visible:underline"
            :class="m.completedAt ? 'text-muted line-through decoration-mint decoration-2 hover:decoration-mint' : ''"
            :aria-label="$t('milestone.open', { title: m.title })"
            :data-testid="`milestone-open-${m.id}`"
            @click="emit('open', m)"
          >
            {{ m.title }}
          </button>
          <div v-if="m.tag || hasContent(m)" class="flex flex-wrap items-center gap-1.5">
            <UiChip v-if="m.tag" :tone="toneFor(m.tag)">{{ m.tag }}</UiChip>
            <span v-if="hasContent(m)" class="flex items-center gap-1" :data-testid="`milestone-indicators-${m.id}`">
              <span v-if="m.notes" class="indicator" :title="$t('milestone.hasNotes')" data-testid="indicator-notes">
                <span aria-hidden="true">📝</span><span class="sr-only">{{ $t('milestone.hasNotes') }}</span>
              </span>
              <span v-if="m.resources.length" class="indicator" :title="$t('milestone.linkCount', { count: m.resources.length }, m.resources.length)" data-testid="indicator-resources">
                <span aria-hidden="true">🔗</span><span class="num" aria-hidden="true">{{ m.resources.length }}</span>
                <span class="sr-only">{{ $t('milestone.linkCount', { count: m.resources.length }, m.resources.length) }}</span>
              </span>
              <span v-if="m.practice || m.doneWhen" class="indicator" :title="$t('milestone.hasPractice')" data-testid="indicator-practice">
                <span aria-hidden="true">🛠️</span><span class="sr-only">{{ $t('milestone.hasPractice') }}</span>
              </span>
            </span>
          </div>
        </div>
        <!-- On phones the date sits under the title, so a long title keeps the full width (the date
             column squeezed it into one word per line at 360px). From sm up it is a column again. -->
        <span v-if="m.completedAt || m.dueDate" class="num col-start-2 whitespace-nowrap text-xs text-muted sm:col-start-auto sm:pt-2" :data-testid="`milestone-date-${m.id}`">
          <template v-if="m.completedAt">{{ $t('track.doneOn', { date: formatDate(m.completedAt, locale) }) }}</template>
          <template v-else-if="m.dueDate">{{ $t('track.due', { date: formatDate(m.dueDate, locale) }) }}</template>
        </span>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import type { Milestone, Phase } from '~~/shared/types/domain'
import { hasContent } from '~~/shared/utils/track-list'

const props = withDefaults(defineProps<{ phases: Phase[], editable: boolean, bursts: Record<string, number>, suggestable?: boolean }>(), { suggestable: false })
const emit = defineEmits<{ toggle: [milestone: Milestone], open: [milestone: Milestone], suggest: [phase: Phase] }>()
const { locale } = useI18n()

const all = computed(() => props.phases.flatMap(p => p.milestones))
const lastId = computed(() => all.value.at(-1)?.id)
const currentId = computed(() => all.value.find(m => !m.completedAt)?.id)
const doneIn = (p: Phase) => p.milestones.filter(m => m.completedAt).length
</script>

<style scoped>
.indicator {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  border-radius: 999px;
  background: var(--surface-2);
  padding: 1px 8px;
  font-size: 11px;
  font-weight: 700;
  line-height: 18px;
  color: var(--muted);
}
</style>
