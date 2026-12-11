<template>
  <section class="flex flex-col gap-4 rounded-card border-2 border-dashed border-line bg-surface p-5 shadow-soft" :aria-label="$t('ideas.admin.title')" data-testid="idea-admin">
    <h2 class="flex items-center gap-2 font-extrabold">
      <span class="rounded-full bg-ink px-2.5 py-0.5 text-[11px] font-extrabold uppercase tracking-wider text-surface">{{ $t('ideas.admin.badge') }}</span>
      {{ $t('ideas.admin.title') }}
    </h2>

    <form class="flex flex-col gap-3" data-testid="idea-admin-status-form" @submit.prevent="saveStatus">
      <label class="label">
        <span class="text-ink">{{ $t('ideas.admin.status') }}</span>
        <select v-model="status" class="field" data-testid="idea-admin-status">
          <option v-for="s in IDEA_SETTABLE_STATUSES" :key="s" :value="s">{{ $t(`ideas.status.${s}`) }}</option>
        </select>
      </label>
      <label class="label">
        <span class="flex items-baseline justify-between gap-2">
          <span class="text-ink">{{ $t('ideas.admin.note') }}</span>
          <span class="num text-[12px] font-medium" aria-hidden="true">{{ [...note].length }}/{{ IDEA_LIMITS.note }}</span>
        </span>
        <textarea v-model="note" rows="3" class="field" :maxlength="IDEA_LIMITS.note" :placeholder="$t('ideas.admin.notePlaceholder')" data-testid="idea-admin-note" />
      </label>
      <div class="flex items-center gap-3">
        <UiBtn type="submit" variant="ink" size="sm" :disabled="busy" data-testid="idea-admin-save">{{ $t('ideas.admin.save') }}</UiBtn>
        <span v-if="saved" class="text-sm font-bold text-mint" role="status" data-testid="idea-admin-saved">{{ $t('ideas.admin.saved') }}</span>
      </div>
    </form>

    <div v-if="idea.status !== 'merged' && targets.length" class="flex flex-col gap-2">
      <label class="label">
        <span class="text-ink">{{ $t('ideas.admin.merge') }}</span>
        <select v-model="mergeInto" class="field" data-testid="idea-admin-merge-target">
          <option value="">{{ $t('ideas.admin.mergeNone') }}</option>
          <option v-for="x in targets" :key="x.id" :value="x.id">{{ x.title }}</option>
        </select>
      </label>
      <span class="text-[13px] text-muted">{{ $t('ideas.admin.mergeHint') }}</span>
      <UiBtn size="sm" class="w-fit" :disabled="busy || !mergeInto" data-testid="idea-admin-merge" @click="merge">{{ $t('ideas.admin.mergeAction') }}</UiBtn>
    </div>

    <div class="flex flex-wrap gap-2 border-t border-line pt-4">
      <UiBtn size="sm" :variant="idea.hidden ? 'mint' : 'soft'" :disabled="busy" data-testid="idea-admin-hide" @click="act(() => repo.setIdeaHidden(idea.id, !idea.hidden))">
        {{ idea.hidden ? $t('ideas.admin.unhide') : $t('ideas.admin.hide') }}
      </UiBtn>
      <UiBtn size="sm" variant="danger" :disabled="busy" data-testid="idea-admin-delete" @click="emit('remove')">{{ $t('ideas.page.remove') }}</UiBtn>
    </div>
    <p v-if="failed" class="rounded-xl bg-coral-soft px-3 py-2 text-sm font-semibold text-coral" role="alert">{{ $t('ideas.admin.error') }}</p>
  </section>
</template>

<script setup lang="ts">
import type { IdeaDetail, IdeaStatus, IdeaSummary } from '~~/shared/types/domain'
import { IDEA_LIMITS, IDEA_SETTABLE_STATUSES } from '~~/shared/utils/ideas'

const props = defineProps<{ idea: IdeaDetail }>()
const emit = defineEmits<{ changed: [], remove: [] }>()
const repo = useRepo()

const status = ref<Exclude<IdeaStatus, 'merged'>>(props.idea.status === 'merged' ? 'received' : props.idea.status)
const note = ref(props.idea.adminNote ?? '')
const mergeInto = ref('')
const targets = ref<IdeaSummary[]>([])
const busy = ref(false)
const saved = ref(false)
const failed = ref(false)

watch(() => props.idea, (i) => {
  status.value = i.status === 'merged' ? 'received' : i.status
  note.value = i.adminNote ?? ''
})

async function act(fn: () => Promise<void>) {
  busy.value = true
  failed.value = false
  saved.value = false
  try {
    await fn()
    emit('changed')
    return true
  }
  catch {
    failed.value = true
    return false
  }
  finally {
    busy.value = false
  }
}

async function saveStatus() {
  if (await act(() => repo.setIdeaStatus(props.idea.id, status.value, note.value.trim() || null))) saved.value = true
}

async function merge() {
  const into = mergeInto.value
  if (into && await act(() => repo.mergeIdea(props.idea.id, into))) mergeInto.value = ''
}

onMounted(async () => {
  const all = await repo.listIdeas({ type: props.idea.type, sort: 'new', status: 'all' }).catch(() => [])
  targets.value = all.filter(x => x.id !== props.idea.id && x.status !== 'merged' && !x.hidden)
})
</script>
