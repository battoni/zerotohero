<template>
  <section class="flex flex-col gap-4 rounded-card border-2 border-dashed border-line bg-surface p-5 shadow-soft" :aria-label="$t('ideas.admin.title')" data-testid="idea-admin">
    <h2 class="flex items-center gap-2 font-extrabold">
      <span class="rounded-full bg-ink px-2.5 py-0.5 text-[11px] font-extrabold uppercase tracking-wider text-surface">{{ $t('ideas.admin.badge') }}</span>
      {{ $t('ideas.admin.title') }}
    </h2>

    <form class="flex flex-col gap-3" data-testid="idea-admin-status-form" @submit.prevent="saveStatus">
      <label class="label">
        <span class="text-ink">{{ $t('ideas.admin.status') }}</span>
        <UiSelect v-model="status" :options="IDEA_SETTABLE_STATUSES.map(s => ({ value: s, label: $t(`ideas.status.${s}`) }))" data-testid="idea-admin-status" />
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

    <div v-if="idea.status !== 'merged'" class="flex flex-col gap-2" role="group" :aria-labelledby="mergeLabelId">
      <span :id="mergeLabelId" class="text-[13px] font-bold text-ink">{{ $t('ideas.admin.merge') }}</span>
      <!-- The board can outgrow one list: search by title, the menu shows the newest matches. -->
      <label class="label">
        <span>{{ $t('ideas.admin.mergeSearch') }}</span>
        <input v-model="search" type="search" class="field" :placeholder="$t('ideas.admin.mergeSearchPlaceholder')" data-testid="idea-admin-merge-search">
      </label>
      <UiSelect
        v-if="targets.length" v-model="mergeInto" :aria-labelledby="mergeLabelId"
        :options="targets.map(x => ({ value: x.id, label: x.title }))" :placeholder="$t('ideas.admin.mergeNone')" data-testid="idea-admin-merge-target"
      />
      <p v-else-if="searched" class="text-[13px] text-muted" data-testid="idea-admin-merge-none">{{ $t('ideas.admin.mergeNoMatch') }}</p>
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
import { IDEA_LIMITS, IDEA_PAGE, IDEA_SETTABLE_STATUSES } from '~~/shared/utils/ideas'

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

const mergeLabelId = useId()
const search = ref('')
/** A search came back (so "nothing matches" means it). */
const searched = ref(false)
let searchSeq = 0
let searchTimer: ReturnType<typeof setTimeout> | undefined

/** The newest ideas of the same kind whose title matches, minus this one, merged and hidden ones (the targets admin_merge_idea takes). */
async function findTargets() {
  const mine = ++searchSeq
  const page = await repo.listIdeas({ type: props.idea.type, sort: 'new', status: 'all', search: search.value.trim() || undefined, limit: 50 }).catch(() => [])
  if (mine !== searchSeq) return
  targets.value = page.filter(x => x.id !== props.idea.id && x.status !== 'merged' && !x.hidden).slice(0, IDEA_PAGE)
  if (!targets.value.some(x => x.id === mergeInto.value)) mergeInto.value = ''
  searched.value = true
}

watch(search, () => {
  clearTimeout(searchTimer)
  searchTimer = setTimeout(findTargets, 250)
})
onBeforeUnmount(() => clearTimeout(searchTimer))
onMounted(findTargets)
</script>
