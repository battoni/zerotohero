<template>
  <UiSheet :open="open" :title="heading" @close="emit('close')">
    <form v-if="open" class="flex flex-col gap-4" novalidate data-testid="suggest-form" @submit.prevent="submit">
      <p v-if="milestone && kind === 'edit_milestone'" class="-mt-2 text-[13px] font-semibold text-muted">{{ milestone.title }}</p>

      <label v-if="kind === 'add_milestone' && mode === 'suggest' && phases.length > 1" class="label">
        {{ $t('collab.phase') }}
        <select id="suggest-phase" v-model="selectedPhase" class="field" data-testid="suggest-phase">
          <option v-for="p in phases" :key="p.id" :value="p.id">{{ p.title }}</option>
        </select>
      </label>

      <label class="label">
        {{ kind === 'add_phase' ? $t('collab.phaseTitle') : $t('collab.milestoneTitle') }}
        <input
          id="suggest-title" v-model="form.title" class="field" :maxlength="kind === 'add_phase' ? LIMITS.phaseTitle : LIMITS.milestoneTitle"
          :aria-invalid="issueField === 'suggest-title' || undefined" :aria-describedby="issueField === 'suggest-title' ? 'suggest-error' : undefined"
          data-testid="suggest-title"
        >
      </label>

      <template v-if="kind !== 'add_phase'">
        <label class="label">
          {{ $t('collab.tag') }}
          <input id="suggest-tag" v-model="form.tag" class="field" :maxlength="LIMITS.tag" data-testid="suggest-tag">
        </label>
        <label class="label">
          <span class="flex items-baseline justify-between gap-2">
            {{ $t('editor.notes') }}
            <span class="num text-[11px] font-medium" :class="len(form.notes) > LIMITS.notes ? 'text-coral' : ''" aria-hidden="true">{{ $t('editor.counter', { count: len(form.notes), max: LIMITS.notes }) }}</span>
          </span>
          <textarea
            id="suggest-notes" v-model="form.notes" rows="4" class="field" :maxlength="LIMITS.notes * 2" :placeholder="$t('editor.notesPlaceholder')"
            :aria-invalid="issueField === 'suggest-notes' || undefined" data-testid="suggest-notes"
          />
        </label>
        <div class="grid gap-3 sm:grid-cols-2">
          <label class="label">
            {{ $t('editor.practice') }}
            <textarea id="suggest-practice" v-model="form.practice" rows="2" class="field" :maxlength="LIMITS.practice" :placeholder="$t('editor.practicePlaceholder')" data-testid="suggest-practice" />
          </label>
          <label class="label">
            {{ $t('editor.doneWhen') }}
            <textarea id="suggest-done-when" v-model="form.doneWhen" rows="2" class="field" :maxlength="LIMITS.doneWhen" :placeholder="$t('editor.doneWhenPlaceholder')" data-testid="suggest-done-when" />
          </label>
        </div>
        <div class="flex flex-col gap-2" role="group" aria-labelledby="suggest-resources-label">
          <span id="suggest-resources-label" class="flex items-baseline justify-between gap-2 text-[13px] font-bold text-muted">
            {{ $t('editor.resources') }}
            <span class="num text-[11px] font-medium">{{ $t('editor.counter', { count: form.resources.length, max: LIMITS.resources }) }}</span>
          </span>
          <div v-for="(r, ri) in form.resources" :key="ri" class="grid grid-cols-2 gap-2 rounded-xl bg-surface-2 p-2" :data-testid="`suggest-resource-${ri}`">
            <input
              :id="`suggest-res-title-${ri}`" v-model="r.title" class="field col-span-2 bg-surface!" :maxlength="LIMITS.resourceTitle"
              :aria-label="$t('editor.resourceTitle')" :placeholder="$t('editor.resourceTitle')" :data-testid="`suggest-resource-title-${ri}`"
            >
            <input
              :id="`suggest-res-url-${ri}`" v-model="r.url" type="url" inputmode="url" class="field col-span-2 bg-surface!" :maxlength="LIMITS.resourceUrl"
              :aria-label="$t('editor.resourceUrl')" placeholder="https://" :data-testid="`suggest-resource-url-${ri}`"
            >
            <select v-model="r.kind" class="field bg-surface!" :aria-label="$t('editor.resourceKind')" :data-testid="`suggest-resource-kind-${ri}`">
              <option v-for="k in RESOURCE_KINDS" :key="k" :value="k">{{ $t(`milestone.kinds.${k}`) }}</option>
            </select>
            <div class="flex items-center gap-1">
              <select v-model="r.cost" class="field min-w-0 flex-1 bg-surface!" :aria-label="$t('editor.resourceCost')" :data-testid="`suggest-resource-cost-${ri}`">
                <option v-for="c in RESOURCE_COSTS" :key="c" :value="c">{{ $t(`milestone.costs.${c}`) }}</option>
              </select>
              <UiIconBtn :label="$t('editor.removeResource')" :data-testid="`suggest-resource-remove-${ri}`" @click="form.resources.splice(ri, 1)">✕</UiIconBtn>
            </div>
          </div>
          <button
            type="button" class="self-start rounded-full px-3 py-1.5 text-sm font-bold text-violet hover:bg-violet-soft disabled:opacity-40"
            :disabled="form.resources.length >= LIMITS.resources" data-testid="suggest-add-resource"
            @click="form.resources.push({ title: '', url: '', kind: 'article', cost: 'free' })"
          >
            + {{ $t('editor.addResource') }}
          </button>
        </div>
      </template>

      <label v-if="mode === 'suggest'" class="label">
        {{ $t('collab.message', { name: ownerName }) }}
        <textarea id="suggest-message" v-model="message" rows="2" class="field" :maxlength="COLLAB_LIMITS.message" :placeholder="$t('collab.messagePlaceholder')" data-testid="suggest-message" />
      </label>

      <p v-if="errorKey" id="suggest-error" class="rounded-xl bg-coral-soft px-3 py-2 text-sm font-semibold text-coral" role="alert" data-testid="suggest-error">{{ $t(errorKey) }}</p>

      <div class="flex flex-wrap gap-2">
        <UiBtn type="submit" :variant="mode === 'decide' ? 'mint' : 'primary'" :disabled="saving" data-testid="suggest-submit">
          {{ saving ? $t('collab.sending') : mode === 'decide' ? $t('collab.acceptEdited') : $t('collab.send') }}
        </UiBtn>
        <UiBtn variant="ghost" @click="emit('close')">{{ $t('track.cancel') }}</UiBtn>
      </div>
    </form>
  </UiSheet>
</template>

<script setup lang="ts">
import type { Milestone, Phase, SuggestionInput, SuggestionKind, SuggestionPayload } from '~~/shared/types/domain'
import { COLLAB_LIMITS, editPayload, normalizeSuggestion, suggestionIssue, type SuggestionIssue } from '~~/shared/utils/collab'
import { LIMITS, RESOURCE_COSTS, RESOURCE_KINDS, type Resource } from '~~/shared/utils/track-list'

const props = withDefaults(defineProps<{
  open: boolean
  kind: SuggestionKind
  /** suggest: a collaborator proposes; decide: the owner edits a suggestion, then accepts it. */
  mode?: 'suggest' | 'decide'
  phases?: Phase[]
  phaseId?: string | null
  /** The milestone an edit targets, as it is now. */
  milestone?: Milestone | null
  /** decide: the collaborator's payload to start from. */
  initial?: SuggestionPayload | null
  ownerName?: string
}>(), { mode: 'suggest', phases: () => [], phaseId: null, milestone: null, initial: null, ownerName: '' })
const emit = defineEmits<{ close: [], submit: [input: SuggestionInput, done: (ok: boolean) => void] }>()
const { t } = useI18n()

interface Form { title: string, tag: string, notes: string, practice: string, doneWhen: string, resources: Resource[] }
const empty = (): Form => ({ title: '', tag: '', notes: '', practice: '', doneWhen: '', resources: [] })
const form = reactive<Form>(empty())
const selectedPhase = ref<string | null>(null)
const message = ref('')
const errorKey = ref('')
const saving = ref(false)

const heading = computed(() => (props.mode === 'decide' ? t('collab.sheet.decide') : t(`collab.sheet.${props.kind}`)))
const len = (s: string) => [...s].length

const ISSUE_FIELD: Partial<Record<SuggestionIssue, string>> = { title: 'suggest-title', title_long: 'suggest-title', tag: 'suggest-tag', notes: 'suggest-notes' }
const issueField = ref('')

// Each opening starts from the milestone as it is now, then what the suggestion proposes.
watch(() => props.open, (open) => {
  if (!open) return
  const m = props.milestone
  const p = props.initial ?? {}
  Object.assign(form, empty(), m && props.kind === 'edit_milestone'
    ? { title: m.title, tag: m.tag ?? '', notes: m.notes ?? '', practice: m.practice ?? '', doneWhen: m.doneWhen ?? '', resources: m.resources.map(r => ({ ...r })) }
    : {})
  if (p.title !== undefined) form.title = p.title ?? ''
  if (p.tag !== undefined) form.tag = p.tag ?? ''
  if (p.notes !== undefined) form.notes = p.notes ?? ''
  if (p.practice !== undefined) form.practice = p.practice ?? ''
  if (p.doneWhen !== undefined) form.doneWhen = p.doneWhen ?? ''
  if (p.resources !== undefined) form.resources = (p.resources ?? []).map(r => ({ ...r }))
  selectedPhase.value = props.phaseId ?? props.phases[0]?.id ?? null
  message.value = ''
  errorKey.value = ''
  issueField.value = ''
  saving.value = false
})

/** A typed address without a scheme gets https://, as in the editor. */
const withScheme = (u: string) => {
  const v = u.trim()
  return v && !/^[a-z][a-z0-9+.-]*:/i.test(v) ? `https://${v.replace(/^\/+/, '')}` : v
}

function payload(): SuggestionPayload {
  const resources = form.resources.filter(r => r.title.trim() || r.url.trim()).map(r => ({ ...r, url: withScheme(r.url) }))
  if (props.kind === 'add_phase') return normalizeSuggestion('add_phase', { title: form.title })
  if (props.kind === 'edit_milestone' && props.milestone) return editPayload(props.milestone, { ...form, resources })
  return normalizeSuggestion(props.kind, { ...form, resources })
}

function submit() {
  const p = payload()
  const issue = suggestionIssue(props.kind, p, props.mode === 'suggest' ? message.value : null)
  errorKey.value = issue ? `collab.issue.${issue}` : ''
  issueField.value = issue ? (ISSUE_FIELD[issue] ?? '') : ''
  if (issue) {
    nextTick(() => document.getElementById(issueField.value || 'suggest-title')?.focus())
    return
  }
  saving.value = true
  emit('submit', {
    kind: props.kind,
    phaseId: props.kind === 'add_milestone' ? selectedPhase.value : null,
    milestoneId: props.kind === 'edit_milestone' ? (props.milestone?.id ?? null) : null,
    payload: p,
    message: message.value.trim() || null,
  }, (ok) => {
    saving.value = false
    if (!ok) errorKey.value = 'collab.error'
  })
}
</script>
