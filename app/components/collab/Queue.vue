<template>
  <section class="flex flex-col gap-4 rounded-card bg-surface p-5 shadow-soft ring-2 ring-sun-soft" aria-labelledby="collab-queue-title" data-testid="collab-queue">
    <div class="flex flex-wrap items-center gap-2.5">
      <span class="grid size-9 place-items-center rounded-full bg-sun-soft text-lg" aria-hidden="true">💡</span>
      <h2 id="collab-queue-title" class="text-lg font-extrabold">{{ $t('collab.queue') }}</h2>
      <span class="num rounded-full bg-sun px-2.5 py-0.5 text-[12px] font-extrabold text-on-color" data-testid="collab-queue-count">{{ $t('collab.queueCount', { count: pending.length }, pending.length) }}</span>
    </div>

    <TransitionGroup name="q" tag="div" class="flex flex-col gap-3">
      <article
        v-for="s in pending" :key="s.id"
        class="flex flex-col gap-3 rounded-[20px] bg-surface-2 p-4"
        :data-testid="`suggestion-${s.id}`"
        :data-kind="s.kind"
      >
        <header class="flex items-start gap-2.5">
          <UiAvatar :profile="s.author" :size="34" />
          <div class="flex min-w-0 flex-1 flex-col">
            <p class="text-[15px] leading-snug">
              <i18n-t :keypath="`collab.kind.${s.kind}`" scope="global" tag="span">
                <template #name><b>{{ s.author.displayName || s.author.handle }}</b></template>
                <template #phase><b>{{ phaseTitle(s) }}</b></template>
                <template #milestone><b>“{{ milestoneOf(s)?.title ?? $t('collab.goneTarget') }}”</b></template>
              </i18n-t>
            </p>
            <span class="text-xs text-muted">{{ relativeTime(s.createdAt, locale) }}</span>
          </div>
        </header>

        <p v-if="s.message" class="relative self-start rounded-2xl rounded-tl-md bg-surface px-3.5 py-2 text-sm shadow-soft" data-testid="suggestion-message">{{ s.message }}</p>

        <p v-if="gone(s)" class="rounded-xl bg-coral-soft px-3 py-2 text-sm font-semibold text-coral" data-testid="suggestion-gone">{{ $t('collab.gone') }}</p>
        <CollabDiff v-else :kind="s.kind" :rows="diffOf(s)" />

        <div class="flex flex-wrap gap-2">
          <UiBtn v-if="!gone(s)" variant="mint" size="sm" :disabled="busy" :data-testid="`suggestion-accept-${s.id}`" @click="emit('accept', s)">✓ {{ $t('collab.accept') }}</UiBtn>
          <UiBtn v-if="!gone(s)" variant="soft" size="sm" class="bg-surface!" :disabled="busy" :data-testid="`suggestion-edit-${s.id}`" @click="emit('edit', s)">✎ {{ $t('collab.editAccept') }}</UiBtn>
          <UiBtn variant="ghost" size="sm" :disabled="busy" :data-testid="`suggestion-reject-${s.id}`" @click="emit('reject', s)">{{ $t('collab.reject') }}</UiBtn>
        </div>
      </article>
    </TransitionGroup>
  </section>
</template>

<script setup lang="ts">
import type { Milestone, Phase, Suggestion } from '~~/shared/types/domain'
import { suggestionDiff } from '~~/shared/utils/collab'

const props = defineProps<{ suggestions: Suggestion[], phases: Phase[], busy: boolean }>()
const emit = defineEmits<{ accept: [s: Suggestion], edit: [s: Suggestion], reject: [s: Suggestion] }>()
const { locale } = useI18n()

const pending = computed(() => props.suggestions.filter(s => s.status === 'pending'))
const milestones = computed(() => props.phases.flatMap(p => p.milestones))
const milestoneOf = (s: Suggestion): Milestone | undefined => milestones.value.find(m => m.id === s.milestoneId)
const phaseTitle = (s: Suggestion) => props.phases.find(p => p.id === s.phaseId)?.title ?? ''
const gone = (s: Suggestion) => (s.kind === 'edit_milestone' && !milestoneOf(s)) || (s.kind === 'add_milestone' && !props.phases.some(p => p.id === s.phaseId))
const diffOf = (s: Suggestion) => suggestionDiff(s.kind, s.payload, milestoneOf(s) ?? null)
</script>

<style scoped>
.q-enter-active, .q-leave-active { transition: opacity .3s ease, transform .3s ease; }
.q-enter-from, .q-leave-to { opacity: 0; transform: translateY(-6px) scale(.98); }
@media (prefers-reduced-motion: reduce) {
  .q-enter-active, .q-leave-active { transition: none; }
}
</style>
