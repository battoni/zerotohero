<template>
  <form class="grid gap-5 lg:grid-cols-[340px_minmax(0,1fr)]" novalidate data-testid="track-editor" @submit.prevent="save">
    <!-- Build with AI: its own page, so it sits above the in-place starts -->
    <NuxtLink
      v-if="isNew" :to="localePath('/tracks/new/ai')"
      class="cover-violet group relative flex items-center gap-3.5 overflow-hidden rounded-2xl p-4 text-white shadow-soft lg:col-span-2"
      data-testid="editor-start-ai"
    >
      <span class="absolute -right-6 -top-10 size-32 rounded-full bg-white/10" aria-hidden="true" />
      <span class="relative grid size-11 shrink-0 place-items-center rounded-full bg-white/20 text-xl" aria-hidden="true">✨</span>
      <span class="relative flex min-w-0 flex-1 flex-col">
        <b class="font-extrabold">{{ $t('editor.start.ai') }}</b>
        <span class="text-[13px] text-white/90">{{ $t('editor.start.aiHint') }}</span>
      </span>
      <span class="relative text-xl font-black transition-transform group-hover:translate-x-1" aria-hidden="true">→</span>
    </NuxtLink>
    <!-- How to start (first on phones too, before anything gets typed) -->
    <div v-if="isNew" class="grid gap-2.5 lg:col-span-2 [grid-template-columns:repeat(auto-fit,minmax(150px,1fr))]" role="group" :aria-label="$t('editor.startLabel')">
      <button
        v-for="s in STARTS" :key="s" type="button" :aria-pressed="start === s"
        class="flex flex-col gap-1 rounded-2xl p-3.5 text-left"
        :class="start === s ? 'bg-violet-soft shadow-[inset_0_0_0_2px_var(--violet)]' : 'bg-surface-2'"
        :data-testid="`editor-start-${s}`"
        @click="start = s"
      >
        <b class="font-extrabold">{{ $t(`editor.start.${s}`) }}</b>
        <span class="text-[13px] text-muted">{{ $t(`editor.start.${s}Hint`) }}</span>
      </button>
    </div>
    <!-- Paste -->
    <div v-if="isNew && start === 'paste'" class="flex flex-col lg:col-span-2 gap-2.5 rounded-2xl bg-surface-2 p-4">
      <label class="label">
        {{ $t('editor.pasteLabel') }}
        <textarea id="editor-paste" v-model="pasted" rows="8" class="field num bg-surface!" :placeholder="$t('editor.pastePlaceholder')" aria-describedby="editor-paste-hint" data-testid="editor-paste" />
      </label>
      <p id="editor-paste-hint" class="text-[13px] text-muted">{{ $t('editor.pasteHint') }}</p>
      <div v-if="parsed" class="flex flex-col gap-1.5 text-[13px]">
        <span class="font-semibold">{{ $t('editor.pastePreview', {
          phases: $t('editor.pastePhases', { count: parsed.track.phases.length }, parsed.track.phases.length),
          milestones: $t('editor.pasteMilestones', { count: parsedCount }, parsedCount),
        }) }}</span>
        <template v-if="parsed.errors.length">
          <span class="font-bold text-coral">{{ $t('editor.pasteErrors') }}</span>
          <ul class="list-inside list-disc text-coral" data-testid="editor-paste-errors">
            <li v-for="(e, i) in parsed.errors.slice(0, 6)" :key="i">{{ $t(`editor.pasteError.${e.code}`, { line: e.line, value: e.value ?? '' }) }}</li>
          </ul>
        </template>
      </div>
      <div>
        <UiBtn size="sm" variant="primary" :disabled="!parsedCount" data-testid="editor-paste-apply" @click="applyPaste">{{ $t('editor.pasteApply') }}</UiBtn>
      </div>
      <!-- The new-trail page offers to link a build with AI here (docs/spec-ai-builds.md, B13). -->
      <slot name="paste-extra" />
    </div>

    <!-- Template -->
    <div v-if="isNew && start === 'template'" class="flex flex-col lg:col-span-2 gap-2 rounded-2xl bg-surface-2 p-4">
      <span class="text-[13px] font-bold text-muted">{{ $t('editor.templatePick') }}</span>
      <p v-if="templatesPending" class="text-[13px] text-muted">{{ $t('common.loading') }}</p>
      <p v-else-if="!templates?.length" class="text-[13px] text-muted">{{ $t('editor.templateEmpty') }}</p>
      <div v-for="tpl in templates" :key="tpl.id" class="flex items-center justify-between gap-3 rounded-xl bg-surface px-3 py-2">
        <span class="flex min-w-0 items-center gap-2 font-semibold">
          <span aria-hidden="true">{{ tpl.emoji }}</span>
          <span class="truncate">{{ tpl.title }}</span>
          <span class="text-xs text-muted">· {{ tpl.owner.displayName || tpl.owner.handle }}</span>
        </span>
        <UiBtn size="sm" :data-testid="`editor-template-${tpl.id}`" @click="applyTemplate(tpl.id)">{{ $t('editor.templateUse') }}</UiBtn>
      </div>
    </div>

    <!-- Identity -->
    <div class="flex flex-col gap-3.5">
      <div class="relative flex min-h-[150px] flex-col justify-between overflow-hidden rounded-[20px] p-5 text-white transition-[background]" :class="`cover-${form.color}`" data-testid="editor-cover">
        <span class="absolute -bottom-12 -right-8 size-40 rounded-full bg-white/15" aria-hidden="true" />
        <span class="relative text-4xl" aria-hidden="true">{{ form.emoji || '🎯' }}</span>
        <p class="relative text-2xl font-black" aria-hidden="true">{{ form.title || $t('editor.namePlaceholder') }}</p>
      </div>

      <label class="label">
        {{ $t('editor.name') }}
        <input id="editor-title" v-model="form.title" class="field" :aria-invalid="errorKey === 'editor.errorTitle' || undefined" :aria-describedby="errorKey === 'editor.errorTitle' ? 'editor-error' : undefined" maxlength="80" :placeholder="$t('editor.namePlaceholder')" data-testid="editor-title">
      </label>
      <label class="label">
        {{ $t('editor.goal') }}
        <textarea id="editor-goal" v-model="goal" class="field" rows="2" maxlength="280" :placeholder="$t('editor.goalPlaceholder')" data-testid="editor-goal" />
      </label>
      <div class="flex flex-col gap-1.5">
        <label class="label">
          <span class="flex items-baseline justify-between gap-2">
            {{ $t('editor.shareText') }}
            <span class="num text-[12px] font-medium" :class="shareTextLength >= LIMITS.shareText ? 'text-coral' : ''" aria-hidden="true" data-testid="editor-share-text-count">{{ $t('editor.shareTextCount', { count: shareTextLength, max: LIMITS.shareText }) }}</span>
          </span>
          <textarea
            id="editor-share-text" v-model="shareText" class="field" rows="2" :maxlength="LIMITS.shareText"
            :placeholder="$t('editor.shareTextPlaceholder')" aria-describedby="editor-share-text-hint" data-testid="editor-share-text"
          />
        </label>
        <p id="editor-share-text-hint" class="text-[13px] text-muted">{{ $t('editor.shareTextHint') }}</p>
      </div>
      <div class="grid grid-cols-[96px_minmax(0,1fr)] gap-3">
        <label class="label">
          {{ $t('editor.emoji') }}
          <input id="editor-emoji" v-model="form.emoji" class="field text-center text-lg" maxlength="8" data-testid="editor-emoji">
        </label>
        <label class="label">
          {{ $t('editor.date') }}
          <input id="editor-date" v-model="targetDate" type="date" class="field num" data-testid="editor-date">
        </label>
      </div>
      <div class="flex flex-wrap gap-1.5" role="group" :aria-label="$t('editor.emoji')">
        <button
          v-for="e in EMOJIS" :key="e" type="button"
          class="grid size-9 place-items-center rounded-xl text-lg hover:bg-surface-2"
          :class="form.emoji === e ? 'bg-surface-2' : ''"
          :aria-pressed="form.emoji === e" @click="form.emoji = e"
        >
          {{ e }}
        </button>
      </div>
      <div class="label">
        {{ $t('editor.color') }}
        <div class="flex flex-wrap gap-2">
          <button
            v-for="c in TRACK_COLORS" :key="c" type="button"
            class="size-9 rounded-full border-[3px]" :class="[`cover-${c}`, form.color === c ? 'border-ink' : 'border-transparent']"
            :aria-label="$t(`editor.colors.${c}`)" :aria-pressed="form.color === c" :data-testid="`editor-color-${c}`"
            @click="form.color = c"
          />
        </div>
      </div>
      <div class="label">
        {{ $t('editor.visibility') }}
        <div class="flex flex-wrap gap-1.5" role="group" :aria-label="$t('editor.visibility')">
          <button
            v-for="v in TRACK_VISIBILITIES" :key="v" type="button" :aria-pressed="form.visibility === v"
            class="rounded-full px-3 py-1.5 text-[13px] font-semibold"
            :class="form.visibility === v ? 'bg-violet text-on-color' : 'bg-surface-2 text-muted'"
            :data-testid="`editor-visibility-${v}`"
            @click="form.visibility = v"
          >
            {{ $t(`track.visibility.${v}`) }}
          </button>
        </div>
      </div>
      <TrackSharePreview
        :title="form.title" :emoji="form.emoji" :color="form.color" :goal="goal" :share-text="shareText"
        :visibility="form.visibility" :done="previewProgress.done" :total="previewProgress.total" :handle="me?.handle ?? ''"
      />
    </div>

    <!-- Structure -->
    <div class="flex flex-col gap-3.5">

      <div class="flex items-center justify-between">
        <h2 class="text-lg font-extrabold">{{ $t('editor.phases') }}</h2>
        <span class="text-[13px] text-muted">{{ $t('editor.milestoneCount', { count: totalMilestones }, totalMilestones) }}</span>
      </div>

      <TransitionGroup tag="div" name="list" class="flex flex-col gap-3">
        <div v-for="(phase, pi) in form.phases" :key="phase.key" class="flex flex-col gap-2 rounded-2xl bg-surface p-3.5 shadow-soft" :data-testid="`editor-phase-${pi}`">
          <div class="flex items-center gap-2">
            <input
              :id="`phase-${phase.key}`" v-model="phase.title" class="field font-extrabold" maxlength="60"
              :aria-label="$t('editor.phaseTitle')" :placeholder="$t('editor.phaseTitle')" :data-testid="`editor-phase-title-${pi}`"
            >
            <UiIconBtn :id="`up-${phase.key}`" :label="$t('editor.moveUp')" :disabled="pi === 0" @click="move(form.phases, pi, -1, phase.key)">↑</UiIconBtn>
            <UiIconBtn :id="`down-${phase.key}`" :label="$t('editor.moveDown')" :disabled="pi === form.phases.length - 1" @click="move(form.phases, pi, 1, phase.key)">↓</UiIconBtn>
            <UiIconBtn :label="$t('editor.remove')" :disabled="form.phases.length === 1" @click="form.phases.splice(pi, 1)">✕</UiIconBtn>
          </div>
          <div v-for="(m, mi) in phase.milestones" :key="m.key" class="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 rounded-xl bg-surface-2 p-2 sm:grid-cols-[minmax(0,1fr)_110px_140px_auto]" :data-testid="`editor-milestone-${pi}-${mi}`">
            <div class="flex min-w-0 items-center gap-2">
              <span v-if="m.completedAt" class="shrink-0 rounded-full bg-mint px-2 py-0.5 text-[11px] font-bold text-on-color">{{ $t('editor.completedKept') }}</span>
              <input :id="`ms-${m.key}`" v-model="m.title" class="field bg-surface!" maxlength="140" :aria-label="$t('editor.milestoneTitle')" :placeholder="$t('editor.milestoneTitle')" :data-testid="`editor-milestone-title-${pi}-${mi}`">
            </div>
            <input :id="`tag-${m.key}`" v-model="m.tag" class="field bg-surface! max-sm:order-3" maxlength="24" :aria-label="$t('editor.tag')" :placeholder="`#${$t('editor.tag').toLowerCase()}`">
            <input :id="`due-${m.key}`" v-model="m.dueDate" type="date" class="field num bg-surface! max-sm:order-4" :aria-label="$t('editor.due')">
            <div class="flex gap-1 max-sm:row-start-1 max-sm:col-start-2">
              <button
                :id="`content-${m.key}`" type="button"
                class="relative grid size-8 shrink-0 place-items-center rounded-full text-sm hover:bg-surface"
                :class="m.open ? 'bg-violet-soft text-violet' : 'text-muted'"
                :aria-expanded="m.open" :aria-controls="`content-panel-${m.key}`"
                :aria-label="$t('editor.contentToggle', { title: m.title || $t('editor.milestoneTitle') })"
                :title="$t('editor.content')"
                :data-testid="`editor-content-toggle-${pi}-${mi}`"
                @click="m.open = !m.open"
              >
                <span aria-hidden="true">📝</span>
                <span v-if="contentCount(m)" class="num absolute -right-0.5 -top-0.5 grid min-w-4 place-items-center rounded-full bg-violet px-1 text-[10px] font-bold leading-4 text-on-color" aria-hidden="true">{{ contentCount(m) }}</span>
              </button>
              <UiIconBtn :id="`up-${m.key}`" :label="$t('editor.moveUp')" :disabled="mi === 0" @click="move(phase.milestones, mi, -1, m.key)">↑</UiIconBtn>
              <UiIconBtn :id="`down-${m.key}`" :label="$t('editor.moveDown')" :disabled="mi === phase.milestones.length - 1" @click="move(phase.milestones, mi, 1, m.key)">↓</UiIconBtn>
              <UiIconBtn :label="$t('editor.remove')" :data-testid="`editor-remove-${pi}-${mi}`" @click="removeMilestone(phase, mi)">✕</UiIconBtn>
            </div>

            <!-- Study content: notes, practice, done when, links -->
            <div
              v-if="m.open" :id="`content-panel-${m.key}`"
              class="order-last col-span-full flex flex-col gap-3 rounded-xl bg-surface p-3"
              :data-testid="`editor-content-${pi}-${mi}`"
            >
              <label class="label">
                <span class="flex items-baseline justify-between gap-2">
                  {{ $t('editor.notes') }}
                  <span class="num text-[11px] font-medium" :class="len(m.notes) > LIMITS.notes ? 'text-coral' : ''" aria-hidden="true">{{ $t('editor.counter', { count: len(m.notes), max: LIMITS.notes }) }}</span>
                </span>
                <textarea
                  :id="`notes-${m.key}`" v-model="m.notes" rows="4" class="field" :maxlength="LIMITS.notes * 2"
                  :placeholder="$t('editor.notesPlaceholder')" :aria-describedby="`notes-hint-${m.key}`"
                  :aria-invalid="errorField === `notes-${m.key}` || undefined"
                  :data-testid="`editor-notes-${pi}-${mi}`"
                />
                <span :id="`notes-hint-${m.key}`" class="text-[12px] font-medium">{{ $t('editor.notesHint') }}</span>
              </label>
              <div class="grid gap-3 sm:grid-cols-2">
                <label class="label">
                  {{ $t('editor.practice') }}
                  <textarea
                    :id="`practice-${m.key}`" v-model="m.practice" rows="2" class="field" :maxlength="LIMITS.practice"
                    :placeholder="$t('editor.practicePlaceholder')" :aria-invalid="errorField === `practice-${m.key}` || undefined"
                    :data-testid="`editor-practice-${pi}-${mi}`"
                  />
                </label>
                <label class="label">
                  {{ $t('editor.doneWhen') }}
                  <textarea
                    :id="`done-when-${m.key}`" v-model="m.doneWhen" rows="2" class="field" :maxlength="LIMITS.doneWhen"
                    :placeholder="$t('editor.doneWhenPlaceholder')" :aria-invalid="errorField === `done-when-${m.key}` || undefined"
                    :data-testid="`editor-done-when-${pi}-${mi}`"
                  />
                </label>
              </div>

              <div class="flex flex-col gap-2" role="group" :aria-labelledby="`resources-label-${m.key}`">
                <span :id="`resources-label-${m.key}`" class="flex items-baseline justify-between gap-2 text-[13px] font-bold text-muted">
                  {{ $t('editor.resources') }}
                  <span class="num text-[11px] font-medium">{{ $t('editor.counter', { count: m.resources.length, max: LIMITS.resources }) }}</span>
                </span>
                <div
                  v-for="(r, ri) in m.resources" :key="r.key"
                  class="grid grid-cols-2 gap-2 rounded-xl bg-surface-2 p-2 md:grid-cols-[minmax(0,1.1fr)_minmax(0,1.4fr)_120px_110px_auto]"
                  :data-testid="`editor-resource-${pi}-${mi}-${ri}`"
                >
                  <input
                    :id="`res-title-${r.key}`" v-model="r.title" class="field bg-surface! max-md:col-span-2" :maxlength="LIMITS.resourceTitle"
                    :aria-label="$t('editor.resourceTitle')" :placeholder="$t('editor.resourceTitle')"
                    :aria-invalid="errorField === `res-title-${r.key}` || undefined"
                    :data-testid="`editor-resource-title-${pi}-${mi}-${ri}`"
                  >
                  <input
                    :id="`res-url-${r.key}`" v-model="r.url" type="url" inputmode="url" class="field bg-surface! max-md:col-span-2" :maxlength="LIMITS.resourceUrl"
                    :aria-label="$t('editor.resourceUrl')" placeholder="https://"
                    :aria-invalid="errorField === `res-url-${r.key}` || undefined"
                    :data-testid="`editor-resource-url-${pi}-${mi}-${ri}`"
                  >
                  <select :id="`res-kind-${r.key}`" v-model="r.kind" class="field bg-surface!" :aria-label="$t('editor.resourceKind')" :data-testid="`editor-resource-kind-${pi}-${mi}-${ri}`">
                    <option v-for="k in RESOURCE_KINDS" :key="k" :value="k">{{ $t(`milestone.kinds.${k}`) }}</option>
                  </select>
                  <select :id="`res-cost-${r.key}`" v-model="r.cost" class="field bg-surface!" :aria-label="$t('editor.resourceCost')" :data-testid="`editor-resource-cost-${pi}-${mi}-${ri}`">
                    <option v-for="c in RESOURCE_COSTS" :key="c" :value="c">{{ $t(`milestone.costs.${c}`) }}</option>
                  </select>
                  <div class="col-span-2 flex justify-end gap-1 md:col-span-1">
                    <UiIconBtn :id="`up-${r.key}`" :label="$t('editor.moveUp')" :disabled="ri === 0" @click="move(m.resources, ri, -1, r.key)">↑</UiIconBtn>
                    <UiIconBtn :id="`down-${r.key}`" :label="$t('editor.moveDown')" :disabled="ri === m.resources.length - 1" @click="move(m.resources, ri, 1, r.key)">↓</UiIconBtn>
                    <UiIconBtn :label="$t('editor.removeResource')" :data-testid="`editor-resource-remove-${pi}-${mi}-${ri}`" @click="m.resources.splice(ri, 1)">✕</UiIconBtn>
                  </div>
                </div>
                <button
                  type="button" class="self-start rounded-full px-3 py-1.5 text-sm font-bold text-violet hover:bg-violet-soft disabled:opacity-40 disabled:hover:bg-transparent"
                  :disabled="m.resources.length >= LIMITS.resources" :data-testid="`editor-add-resource-${pi}-${mi}`"
                  @click="addResource(m)"
                >
                  + {{ $t('editor.addResource') }}
                </button>
              </div>
            </div>
          </div>
          <button type="button" class="self-start rounded-full px-3 py-1.5 text-sm font-bold text-violet hover:bg-violet-soft" :data-testid="`editor-add-milestone-${pi}`" @click="addMilestone(phase)">
            + {{ $t('editor.addMilestone') }}
          </button>
        </div>
      </TransitionGroup>
      <button type="button" class="self-start rounded-full px-3 py-1.5 text-sm font-bold text-violet hover:bg-violet-soft" data-testid="editor-add-phase" @click="addPhase">
        + {{ $t('editor.addPhase') }}
      </button>

      <p v-if="errorKey" id="editor-error" class="rounded-xl bg-coral-soft px-3 py-2 text-sm font-semibold text-coral" role="alert" data-testid="editor-error">{{ $t(errorKey, errorParams) }}</p>
      <div class="flex flex-wrap gap-2">
        <UiBtn type="submit" variant="primary" :disabled="saving" data-testid="editor-save">
          {{ saving ? $t('editor.saving') : (isNew ? $t('editor.save') : $t('editor.update')) }}
        </UiBtn>
        <UiBtn variant="ghost" data-testid="editor-cancel" @click="cancel">{{ $t('track.cancel') }}</UiBtn>
      </div>
    </div>

    <UiConfirm
      :open="!!pendingRemove"
      :title="$t('editor.removeDoneTitle')"
      :body="pendingRemove ? $t('editor.removeDoneBody', { title: pendingRemove.phase.milestones[pendingRemove.index]?.title ?? '' }) : ''"
      :confirm-label="$t('editor.removeDoneYes')"
      :cancel-label="$t('editor.keep')"
      @confirm="confirmRemove"
      @cancel="pendingRemove = null"
    />
  </form>
</template>

<script setup lang="ts">
import type { TrackInput } from '~~/shared/types/domain'
import { completionAt } from '~~/shared/utils/dates'
import {
  LIMITS, RESOURCE_COSTS, RESOURCE_KINDS, TRACK_COLORS, TRACK_VISIBILITIES, isResourceUrl, normalizeNotes, parseTrackList,
  type ParseResult, type ParsedTrack, type Resource, type ResourceCost, type ResourceKind, type TrackColor, type TrackVisibility,
} from '~~/shared/utils/track-list'

const props = defineProps<{
  initial?: TrackInput
  cancelTo: string
  draftKey: string
  templateId?: string
  /** Milestone id whose content area starts open (from the milestone panel's "Edit"). */
  openMilestoneId?: string
  /** How a new trail starts (`/tracks/new?start=paste`, linked from "Build with AI"). */
  startWith?: 'paste'
}>()
const emit = defineEmits<{ save: [input: TrackInput, done: (ok: boolean) => void, sourceId: string | null, fromPaste: boolean] }>()
const { t } = useI18n()
const repo = useRepo()
const localePath = useLocalePath()

const EMOJIS = ['🎯', '🚀', '🤖', '☁️', '🐍', '🟩', '🗣️', '🎨', '📚', '🧠', '🏅', '💼']
const STARTS = ['blank', 'template', 'paste'] as const

interface EditResource { key: number, title: string, url: string, kind: ResourceKind, cost: ResourceCost }
interface EditMilestone {
  key: number
  id?: string
  title: string
  tag: string
  dueDate: string
  completedAt: string | null
  notes: string
  practice: string
  doneWhen: string
  resources: EditResource[]
  /** The content area is expanded. */
  open: boolean
}
type InputMilestone = TrackInput['phases'][number]['milestones'][number]
interface EditPhase { key: number, id?: string, title: string, milestones: EditMilestone[] }

let keySeq = 0
const nextKey = () => ++keySeq
const isNew = computed(() => !props.initial)

interface Draft {
  form: { title: string, emoji: string, color: TrackColor, visibility: TrackVisibility, phases: EditPhase[] }
  goal: string
  shareText: string
  targetDate: string
  sourceId: string | null
}

// Unsaved edits live in shared state, so switching language (a new route) keeps them.
const draft = useState<Draft | null>(`track-draft:${props.draftKey}`, () => null)
const saved = draft.value
if (saved) {
  // A draft kept from before milestone content existed: give it the new fields.
  for (const m of saved.form.phases.flatMap(p => p.milestones)) {
    m.notes ??= ''
    m.practice ??= ''
    m.doneWhen ??= ''
    m.resources ??= []
    m.open ??= false
  }
  keySeq = Math.max(0, ...saved.form.phases.flatMap(p => [p.key, ...p.milestones.flatMap(m => [m.key, ...m.resources.map(r => r.key)])]))
}

const form = reactive<Draft['form']>(saved?.form ?? {
  title: props.initial?.title ?? '',
  emoji: props.initial?.emoji ?? '🎯',
  color: props.initial?.color ?? 'violet',
  visibility: props.initial?.visibility ?? 'private',
  phases: toEditPhases(props.initial?.phases ?? [{ title: t('editor.defaultPhase'), milestones: [{ title: '', tag: null, dueDate: null }] }]),
})
const goal = ref(saved?.goal ?? props.initial?.goal ?? '')
const shareText = ref(saved?.shareText ?? props.initial?.shareText ?? '')
const shareTextLength = computed(() => [...shareText.value].length)
const targetDate = ref(saved?.targetDate ?? props.initial?.targetDate ?? '')
const sourceId = ref<string | null>(saved?.sourceId ?? null)
const start = ref<typeof STARTS[number]>(sourceId.value ? 'template' : (props.startWith ?? 'blank'))

watch([form, goal, shareText, targetDate, sourceId], () => {
  draft.value = { form: JSON.parse(JSON.stringify(form)), goal: goal.value, shareText: shareText.value, targetDate: targetDate.value, sourceId: sourceId.value }
}, { deep: true })

function discardDraft() {
  draft.value = null
}

// Leaving for another page drops the draft; switching language (same path, other prefix) keeps it.
const stripLocale = (path: string) => path.replace(/^\/pt-BR(?=\/|$)/, '') || '/'
onBeforeRouteLeave((to, from) => {
  if (stripLocale(to.path) !== stripLocale(from.path)) discardDraft()
})

async function cancel() {
  discardDraft()
  await navigateTo(props.cancelTo)
}
const pasted = ref('')
const errorKey = ref('')
const errorParams = ref<Record<string, string | number>>({})
/** id of the field the current error is about, for aria-invalid. */
const errorField = ref('')
const saving = ref(false)

function toEditPhases(phases: TrackInput['phases']): EditPhase[] {
  return phases.map(p => ({
    key: nextKey(),
    id: p.id,
    title: p.title,
    milestones: p.milestones.map(m => toEditMilestone(m)),
  }))
}

function toEditMilestone(m: InputMilestone): EditMilestone {
  return {
    key: nextKey(),
    id: m.id,
    title: m.title,
    tag: m.tag ?? '',
    dueDate: m.dueDate ?? '',
    completedAt: m.completedAt ?? null,
    notes: m.notes ?? '',
    practice: m.practice ?? '',
    doneWhen: m.doneWhen ?? '',
    resources: (m.resources ?? []).map(r => ({ key: nextKey(), ...r })),
    open: !!m.id && m.id === props.openMilestoneId,
  }
}

const blankMilestone = (): EditMilestone => toEditMilestone({ title: '', tag: null, dueDate: null })

/** Characters, as the database counts them. */
const len = (s: string) => [...s].length

/** How many content parts a milestone has (the badge on its toggle). */
function contentCount(m: EditMilestone): number {
  return (m.notes.trim() ? 1 : 0) + (m.practice.trim() ? 1 : 0) + (m.doneWhen.trim() ? 1 : 0) + m.resources.filter(r => r.title.trim() || r.url.trim()).length
}

function addResource(m: EditMilestone) {
  if (m.resources.length >= LIMITS.resources) return
  const r: EditResource = { key: nextKey(), title: '', url: '', kind: 'article', cost: 'free' }
  m.resources.push(r)
  nextTick(() => document.getElementById(`res-title-${r.key}`)?.focus())
}

/** A typed address without a scheme gets https://; anything else is left for validation. */
function cleanUrl(url: string): string {
  const u = url.trim()
  return u && !/^[a-z][a-z0-9+.-]*:/i.test(u) ? `https://${u.replace(/^\/+/, '')}` : u
}

// The link preview's fallback line counts what would be saved: named milestones, done ones.
const previewProgress = computed(() => {
  const ms = form.phases.flatMap(p => p.milestones.filter(m => m.title.trim()))
  return { done: ms.filter(m => m.completedAt).length, total: ms.length }
})
const { me, loadMe } = useSession()
onMounted(() => {
  if (!me.value) loadMe().catch(() => {})
  if (props.openMilestoneId) {
    const m = form.phases.flatMap(p => p.milestones).find(x => x.id === props.openMilestoneId)
    if (m) {
      m.open = true
      nextTick(() => document.getElementById(`content-panel-${m.key}`)?.scrollIntoView({ block: 'center' }))
    }
  }
})

const totalMilestones = computed(() => form.phases.reduce((n, p) => n + p.milestones.filter(m => m.title.trim()).length, 0))

function move<T>(list: T[], index: number, delta: number, key: number) {
  const to = index + delta
  if (to < 0 || to >= list.length) return
  const [item] = list.splice(index, 1)
  list.splice(to, 0, item!)
  // Keep focus on the moved row: same arrow if it is still usable, otherwise the other one.
  nextTick(() => {
    const same = document.getElementById(`${delta < 0 ? 'up' : 'down'}-${key}`) as HTMLButtonElement | null
    const other = document.getElementById(`${delta < 0 ? 'down' : 'up'}-${key}`) as HTMLButtonElement | null
    ;(same && !same.disabled ? same : other)?.focus()
  })
}

const pendingRemove = ref<{ phase: EditPhase, index: number } | null>(null)

function removeMilestone(phase: EditPhase, index: number) {
  if (phase.milestones[index]?.completedAt) pendingRemove.value = { phase, index }
  else phase.milestones.splice(index, 1)
}

function confirmRemove() {
  const p = pendingRemove.value
  if (p) p.phase.milestones.splice(p.index, 1)
  pendingRemove.value = null
}

function addMilestone(phase: EditPhase) {
  const m = blankMilestone()
  phase.milestones.push(m)
  nextTick(() => document.getElementById(`ms-${m.key}`)?.focus())
}

function addPhase() {
  const p: EditPhase = { key: nextKey(), title: '', milestones: [blankMilestone()] }
  form.phases.push(p)
  nextTick(() => document.getElementById(`phase-${p.key}`)?.focus())
}

// Paste a list
const parsed = computed<ParseResult | null>(() => (pasted.value.trim() ? parseTrackList(pasted.value) : null))
const parsedCount = computed(() => parsed.value?.track.phases.reduce((n, p) => n + p.milestones.length, 0) ?? 0)

function fillFrom(track: ParsedTrack) {
  if (track.title) form.title = track.title
  if (track.goal) goal.value = track.goal
  if (track.emoji) form.emoji = track.emoji
  if (track.color) form.color = track.color
  if (track.visibility) form.visibility = track.visibility
  if (track.due) targetDate.value = track.due
  form.phases = toEditPhases(track.phases.map(p => ({
    title: p.title ?? t('editor.defaultPhase'),
    milestones: p.milestones.map(m => ({
      title: m.title,
      tag: m.tag,
      dueDate: m.done ? null : m.date,
      completedAt: m.done ? (m.date ? completionAt(m.date) : new Date().toISOString()) : null,
      notes: m.notes ?? null,
      practice: m.practice ?? null,
      doneWhen: m.doneWhen ?? null,
      resources: m.resources ?? [],
    })),
  })))
}

function applyPaste() {
  if (!parsed.value) return
  sourceId.value = null
  fillFrom(parsed.value.track)
  // Applied lists live in the form now; save must not re-apply over later edits.
  pasted.value = ''
}

// Arriving from Explore (?from=…): prefill from that template once, unless a draft already exists.
onMounted(() => {
  if (props.templateId && !saved) {
    start.value = 'template'
    applyTemplate(props.templateId)
  }
})

// Start from a template
const { data: templates, pending: templatesPending, execute: loadTemplates } = useAsyncData('editor-templates', () => repo.explore({ filter: 'popular' }), {
  server: false,
  immediate: false,
})
watch(start, (s) => {
  if (s === 'template' && !templates.value) loadTemplates()
})

async function applyTemplate(id: string) {
  errorKey.value = ''
  const tpl = await repo.getTrack(id).catch(() => null)
  if (!tpl) {
    errorKey.value = 'editor.templateMissing'
    start.value = 'template'
    return
  }
  sourceId.value = id
  form.title = tpl.title
  goal.value = tpl.goal ?? ''
  shareText.value = tpl.shareText ?? ''
  form.emoji = tpl.emoji
  form.color = tpl.color
  form.phases = toEditPhases(tpl.phases.map(p => ({
    title: p.title,
    milestones: p.milestones.map(m => ({
      title: m.title, tag: m.tag, dueDate: null, notes: m.notes, practice: m.practice, doneWhen: m.doneWhen, resources: m.resources,
    })),
  })))
}

function fail(key: string, field = '', params: Record<string, string | number> = {}) {
  errorKey.value = key
  errorParams.value = params
  errorField.value = field
  if (field) nextTick(() => document.getElementById(field)?.focus())
}

/** The content of a milestone as it will be saved, or the first problem with it. */
function contentOf(m: EditMilestone): { ok: Pick<InputMilestone, 'notes' | 'practice' | 'doneWhen' | 'resources'> } | { fail: [string, string, Record<string, string | number>] } {
  const title = m.title.trim()
  const notes = normalizeNotes(m.notes)
  if (notes && len(notes) > LIMITS.notes) return { fail: ['editor.errorNotes', `notes-${m.key}`, { title, max: LIMITS.notes }] }
  const practice = m.practice.trim() || null
  if (practice && len(practice) > LIMITS.practice) return { fail: ['editor.errorPractice', `practice-${m.key}`, { title, max: LIMITS.practice }] }
  const doneWhen = m.doneWhen.trim() || null
  if (doneWhen && len(doneWhen) > LIMITS.doneWhen) return { fail: ['editor.errorDoneWhen', `done-when-${m.key}`, { title, max: LIMITS.doneWhen }] }
  const resources: Resource[] = []
  // A row left completely empty is ignored, like a blank milestone row.
  for (const r of m.resources.filter(x => x.title.trim() || x.url.trim())) {
    const url = cleanUrl(r.url)
    if (!isResourceUrl(url)) return { fail: ['editor.errorResourceUrl', `res-url-${r.key}`, { title }] }
    if (!r.title.trim()) return { fail: ['editor.errorResourceTitle', `res-title-${r.key}`, { title }] }
    resources.push({ title: r.title.trim(), url, kind: r.kind, cost: r.cost })
  }
  if (resources.length > LIMITS.resources) return { fail: ['editor.errorResources', `content-${m.key}`, { title, max: LIMITS.resources }] }
  return { ok: { notes, practice, doneWhen, resources } }
}

function save() {
  errorKey.value = ''
  errorParams.value = {}
  errorField.value = ''
  // A pasted list that wasn't applied yet is what the user means to save.
  if (isNew.value && start.value === 'paste' && parsedCount.value) {
    applyPaste()
  }
  if (!form.title.trim()) {
    errorKey.value = 'editor.errorTitle'
    document.getElementById('editor-title')?.focus()
    return
  }
  // Blank milestone rows are ignored rather than blocking the save.
  const phases = form.phases.map(p => ({ ...p, milestones: p.milestones.filter(m => m.title.trim()) }))
  if (!phases.length) {
    errorKey.value = 'editor.errorEmpty'
    return
  }
  if (phases.some(p => !p.title.trim())) {
    errorKey.value = 'editor.errorPhases'
    return
  }
  if (phases.some(p => !p.milestones.length)) {
    errorKey.value = 'editor.errorPhaseEmpty'
    return
  }
  const contents = new Map<number, Pick<InputMilestone, 'notes' | 'practice' | 'doneWhen' | 'resources'>>()
  for (const m of phases.flatMap(p => p.milestones)) {
    const c = contentOf(m)
    if ('fail' in c) {
      m.open = true
      nextTick(() => fail(...c.fail))
      return
    }
    contents.set(m.key, c.ok)
  }
  const input: TrackInput = {
    title: form.title.trim(),
    goal: goal.value.trim() || null,
    shareText: shareText.value.trim() || null,
    emoji: form.emoji.trim() || '🎯',
    color: form.color,
    targetDate: targetDate.value || null,
    visibility: form.visibility,
    phases: phases.map(p => ({
      ...(p.id ? { id: p.id } : {}),
      title: p.title.trim(),
      milestones: p.milestones.map(m => ({
        ...(m.id ? { id: m.id } : {}),
        title: m.title.trim(),
        tag: m.tag.trim().replace(/^#/, '') || null,
        dueDate: m.dueDate || null,
        ...(!m.id && m.completedAt ? { completedAt: m.completedAt } : {}),
        // The editor shows every field, so it always sends them all (blank clears).
        ...contents.get(m.key)!,
      })),
    })),
  }
  saving.value = true
  emit('save', input, (ok) => {
    saving.value = false
    if (ok) discardDraft()
    else errorKey.value = 'editor.errorSave'
  }, sourceId.value, isNew.value && start.value === 'paste' && !sourceId.value)
}
</script>

<style scoped>
.list-move, .list-enter-active, .list-leave-active { transition: all .2s ease; }
.list-enter-from, .list-leave-to { opacity: 0; transform: translateY(6px); }
</style>
