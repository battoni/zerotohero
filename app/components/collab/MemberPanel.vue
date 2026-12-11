<template>
  <section class="flex flex-col gap-3 rounded-[18px] bg-surface p-4 shadow-soft" aria-labelledby="collab-member-title" data-testid="collab-member">
    <h2 id="collab-member-title" class="flex items-center gap-2 font-extrabold">
      <span aria-hidden="true">🤝</span> {{ $t('collab.memberTitle') }}
    </h2>
    <p class="text-[13px] text-muted">{{ $t('collab.memberBody', { name: ownerName }) }}</p>
    <div class="flex flex-wrap gap-2">
      <UiBtn size="sm" variant="primary" data-testid="collab-suggest-milestone" @click="emit('suggest', 'add_milestone')">+ {{ $t('collab.suggestMilestone') }}</UiBtn>
      <UiBtn size="sm" data-testid="collab-suggest-phase" @click="emit('suggest', 'add_phase')">+ {{ $t('collab.suggestPhase') }}</UiBtn>
    </div>

    <div class="flex flex-col gap-2" data-testid="collab-mine">
      <h3 class="text-[12px] font-extrabold uppercase tracking-[.06em] text-muted">{{ $t('collab.mine') }}</h3>
      <p v-if="!mine.length" class="text-[13px] text-muted">{{ $t('collab.mineEmpty') }}</p>
      <ul class="flex flex-col gap-1.5">
        <li v-for="s in mine" :key="s.id" class="flex items-center gap-2 rounded-xl bg-surface-2 px-3 py-2" :data-testid="`my-suggestion-${s.id}`" :data-status="s.status">
          <span class="flex min-w-0 flex-1 flex-col leading-tight">
            <span class="truncate text-sm font-bold">{{ labelOf(s) }}</span>
            <span class="text-[11px] text-muted">{{ $t(`collab.short.${s.kind}`) }} · {{ relativeTime(s.decidedAt ?? s.createdAt, locale) }}</span>
          </span>
          <span class="shrink-0 rounded-full px-2 py-0.5 text-[11px] font-extrabold" :class="STATUS_TONE[s.status]">{{ $t(`collab.status.${s.status}`) }}</span>
          <UiIconBtn v-if="s.status === 'pending'" :label="$t('collab.withdraw')" :disabled="busy" :data-testid="`collab-withdraw-${s.id}`" @click="withdraw(s.id)">✕</UiIconBtn>
        </li>
      </ul>
    </div>

    <UiBtn size="sm" variant="ghost" class="self-start text-coral! hover:bg-coral-soft!" :disabled="busy" data-testid="collab-leave" @click="confirmLeave = true">{{ $t('collab.leave') }}</UiBtn>

    <UiConfirm
      :open="confirmLeave"
      :title="$t('collab.leaveTitle')"
      :body="$t('collab.leaveBody')"
      :confirm-label="$t('collab.leaveYes')"
      :busy="busy"
      @confirm="leave"
      @cancel="confirmLeave = false"
    />
  </section>
</template>

<script setup lang="ts">
import type { Collaboration, Phase, Suggestion, SuggestionKind, SuggestionStatus } from '~~/shared/types/domain'

const props = defineProps<{ trackId: string, collab: Collaboration, phases: Phase[], meId: string | undefined }>()
const emit = defineEmits<{ suggest: [kind: SuggestionKind], changed: [], left: [], error: [e: unknown] }>()
const repo = useRepo()
const { locale } = useI18n()
const busy = ref(false)
const confirmLeave = ref(false)

const owner = computed(() => props.collab.members.find(m => m.role === 'owner')?.profile)
const ownerName = computed(() => owner.value?.displayName || owner.value?.handle || '')
const mine = computed(() => props.collab.suggestions.filter(s => s.author.id === props.meId))
const STATUS_TONE: Record<SuggestionStatus, string> = { pending: 'bg-sun-soft text-sun', accepted: 'bg-mint-soft text-mint', rejected: 'bg-surface text-muted' }

function labelOf(s: Suggestion) {
  if (s.kind === 'edit_milestone') return props.phases.flatMap(p => p.milestones).find(m => m.id === s.milestoneId)?.title ?? s.payload.title ?? '—'
  return s.payload.title ?? '—'
}

async function withdraw(id: string) {
  busy.value = true
  try {
    await repo.withdrawSuggestion(id)
    emit('changed')
  }
  catch (e) {
    emit('error', e)
  }
  finally {
    busy.value = false
  }
}

async function leave() {
  busy.value = true
  try {
    if (props.meId) await repo.removeCollaborator(props.trackId, props.meId)
    confirmLeave.value = false
    emit('left')
  }
  catch (e) {
    emit('error', e)
  }
  finally {
    busy.value = false
  }
}
</script>
