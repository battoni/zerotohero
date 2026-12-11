<template>
  <form class="grid gap-5 lg:grid-cols-[340px_minmax(0,1fr)]" novalidate data-testid="course-form" @submit.prevent="save">
    <!-- Identity -->
    <div class="flex flex-col gap-3.5">
      <div class="relative flex min-h-[150px] flex-col justify-between overflow-hidden rounded-[20px] p-5 text-white transition-[background]" :class="`cover-${form.color}`" data-testid="course-cover">
        <span class="absolute -bottom-12 -right-8 size-40 rounded-full bg-white/15" aria-hidden="true" />
        <span class="absolute -bottom-16 right-16 size-28 rounded-full bg-white/10" aria-hidden="true" />
        <span class="relative text-4xl" aria-hidden="true">{{ form.emoji || COURSE_DEFAULT_EMOJI }}</span>
        <div class="relative" aria-hidden="true">
          <span class="text-[12px] font-bold uppercase tracking-wide opacity-85">{{ $t('course.cardLabel', { count: selected.length }, selected.length) }}</span>
          <p class="text-2xl font-black">{{ form.title || $t('course.namePlaceholder') }}</p>
        </div>
      </div>

      <label class="label">
        {{ $t('course.name') }}
        <input
          id="course-title" v-model="form.title" class="field" :maxlength="COURSE_LIMITS.title" :placeholder="$t('course.namePlaceholder')"
          :aria-invalid="errorKey === 'course.errorTitle' || undefined" :aria-describedby="errorKey === 'course.errorTitle' ? 'course-error' : undefined"
          data-testid="course-title"
        >
      </label>
      <label class="label">
        {{ $t('course.goal') }}
        <textarea id="course-goal" v-model="form.goal" class="field" rows="2" :maxlength="COURSE_LIMITS.goal" :placeholder="$t('course.goalPlaceholder')" data-testid="course-goal" />
      </label>
      <label class="label w-24">
        {{ $t('editor.emoji') }}
        <input id="course-emoji" v-model="form.emoji" class="field text-center text-lg" maxlength="8" data-testid="course-emoji">
      </label>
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
            :aria-label="$t(`editor.colors.${c}`)" :aria-pressed="form.color === c" :data-testid="`course-color-${c}`"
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
            :data-testid="`course-visibility-${v}`"
            @click="form.visibility = v"
          >
            {{ $t(`course.visibility.${v}`) }}
          </button>
        </div>
        <span class="text-[13px] font-medium" data-testid="course-visibility-hint">{{ $t(`course.visibilityHint.${form.visibility}`) }}</span>
      </div>
    </div>

    <!-- Trails: the chosen ones in order, then the picker -->
    <div class="flex flex-col gap-3.5">
      <div class="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="course-trails-title" class="text-lg font-extrabold">{{ $t('course.trails') }}</h2>
        <span class="num text-[13px] text-muted" data-testid="course-count">{{ $t('course.selected', { count: selected.length, max: COURSE_LIMITS.trails }) }}</span>
      </div>
      <p class="text-[13px] text-muted">{{ $t('course.trailsHint') }}</p>

      <ol v-if="selected.length" class="flex flex-col gap-2" aria-labelledby="course-trails-title" data-testid="course-selected">
        <TransitionGroup name="list">
          <li
            v-for="(tr, i) in selected" :key="tr.id"
            class="flex items-center gap-3 rounded-2xl bg-surface p-2.5 pl-3 shadow-soft"
            :data-testid="`course-selected-${tr.id}`"
          >
            <span class="num grid size-7 shrink-0 place-items-center rounded-full bg-surface-2 text-[13px] font-bold" aria-hidden="true">{{ i + 1 }}</span>
            <span class="grid size-9 shrink-0 place-items-center rounded-xl text-lg text-white" :class="`cover-${tr.color}`" aria-hidden="true">{{ tr.emoji }}</span>
            <span class="flex min-w-0 flex-1 flex-col">
              <b class="truncate font-bold">{{ tr.title }}</b>
              <span class="text-[12px] text-muted">{{ $t(`track.visibility.${tr.visibility}`) }} · <span class="num whitespace-nowrap">{{ $t('track.progress', { done: tr.done, total: tr.total }) }}</span></span>
            </span>
            <span class="flex shrink-0 items-center">
              <UiIconBtn :label="$t('course.moveUp', { title: tr.title })" :disabled="i === 0" :data-testid="`course-up-${tr.id}`" @click="move(i, -1)">↑</UiIconBtn>
              <UiIconBtn :label="$t('course.moveDown', { title: tr.title })" :disabled="i === selected.length - 1" :data-testid="`course-down-${tr.id}`" @click="move(i, 1)">↓</UiIconBtn>
              <UiIconBtn :label="$t('course.remove', { title: tr.title })" :data-testid="`course-remove-${tr.id}`" @click="toggle(tr.id)">×</UiIconBtn>
            </span>
          </li>
        </TransitionGroup>
      </ol>
      <p v-else class="rounded-2xl border-2 border-dashed border-line p-4 text-[13px] text-muted" data-testid="course-selected-empty">{{ $t('course.pickHint') }}</p>
      <p v-if="publicWithHidden" class="rounded-xl bg-sun-soft px-3.5 py-2.5 text-[13px] font-semibold text-sun" data-testid="course-hidden-note">{{ $t('course.publicHiddenNote') }}</p>

      <div class="flex flex-col gap-2.5 rounded-2xl bg-surface-2 p-3.5">
        <label class="label">
          {{ $t('course.search') }}
          <input id="course-search" v-model="query" type="search" class="field bg-surface!" :placeholder="$t('course.searchPlaceholder')" data-testid="course-search">
        </label>
        <p v-if="pending" class="text-[13px] text-muted">{{ $t('common.loading') }}</p>
        <div v-else-if="loadError" class="flex flex-wrap items-center gap-2 text-[13px] font-semibold text-coral" role="alert">
          {{ $t('course.trailsError') }}
          <UiBtn size="sm" variant="danger" @click="loadTrails">{{ $t('common.retry') }}</UiBtn>
        </div>
        <p v-else-if="!myTrails.length" class="text-[13px] text-muted" data-testid="course-no-trails">
          {{ $t('course.noTrails') }}
          <NuxtLink :to="localePath('/tracks/new')" class="font-bold text-violet underline underline-offset-2">{{ $t('home.newTrack') }}</NuxtLink>
        </p>
        <p v-else-if="!filtered.length" class="text-[13px] text-muted" data-testid="course-no-match">{{ $t('course.noMatch') }}</p>
        <ul v-else class="flex max-h-[420px] flex-col gap-1 overflow-y-auto pr-1" :aria-label="$t('course.pickLabel')" data-testid="course-picker">
          <li v-for="tr in filtered" :key="tr.id">
            <label
              class="flex items-center gap-3 rounded-xl p-2 hover:bg-surface"
              :class="{ 'opacity-50': full && !isSelected(tr.id) }"
              :data-testid="`course-pick-${tr.id}`"
            >
              <input
                type="checkbox" class="size-4 shrink-0 accent-[var(--violet)]" :checked="isSelected(tr.id)"
                :disabled="full && !isSelected(tr.id)" @change="toggle(tr.id)"
              >
              <span class="grid size-8 shrink-0 place-items-center rounded-lg text-base text-white" :class="`cover-${tr.color}`" aria-hidden="true">{{ tr.emoji }}</span>
              <span class="flex min-w-0 flex-1 flex-col">
                <span class="truncate font-semibold">{{ tr.title }}</span>
                <span class="text-[12px] text-muted">{{ $t(`track.visibility.${tr.visibility}`) }} · <span class="num whitespace-nowrap">{{ $t('track.progress', { done: tr.done, total: tr.total }) }}</span></span>
              </span>
            </label>
          </li>
        </ul>
        <p v-if="full" class="text-[13px] font-semibold text-sun" role="status" data-testid="course-full">{{ $t('course.full', { max: COURSE_LIMITS.trails }) }}</p>
      </div>
    </div>

    <div class="flex flex-wrap items-center gap-3 lg:col-span-2">
      <UiBtn type="submit" variant="primary" :disabled="saving" data-testid="course-save">{{ isNew ? $t('course.create') : $t('course.save') }}</UiBtn>
      <UiBtn variant="ghost" :to="cancelTo" data-testid="course-cancel">{{ $t('track.cancel') }}</UiBtn>
      <p v-if="errorKey" id="course-error" class="rounded-xl bg-coral-soft px-3.5 py-2 text-sm font-semibold text-coral" role="alert" data-testid="course-error">{{ $t(errorKey) }}</p>
    </div>
  </form>
</template>

<script setup lang="ts">
import type { CourseInput, TrackSummary } from '~~/shared/types/domain'
import { COURSE_DEFAULT_EMOJI, COURSE_LIMITS, isCourseSlugConflict, matchesQuery, moveItem } from '~~/shared/utils/course'
import { TRACK_COLORS, TRACK_VISIBILITIES } from '~~/shared/utils/track-list'

const props = defineProps<{
  initial?: CourseInput
  cancelTo: string
  /** Trails already in the course that the picker list may not have (archived ones). */
  initialTrails?: TrackSummary[]
}>()
const emit = defineEmits<{ save: [input: CourseInput, done: (ok: boolean, error?: unknown) => void] }>()
const repo = useRepo()
const localePath = useLocalePath()

const EMOJIS = ['📚', '🧭', '🚀', '🎓', '🧠', '🛠️', '☁️', '🐍', '🎨', '🗣️', '🏅', '💼']
const isNew = computed(() => !props.initial)

const form = reactive({
  title: props.initial?.title ?? '',
  goal: props.initial?.goal ?? '',
  emoji: props.initial?.emoji ?? COURSE_DEFAULT_EMOJI,
  color: props.initial?.color ?? 'sky',
  visibility: props.initial?.visibility ?? 'private',
})
const order = ref<string[]>([...(props.initial?.trackIds ?? [])])

// My own trails (K1): the picker lists only these.
const myTrails = ref<TrackSummary[]>([])
const pending = ref(true)
const loadError = ref(false)
async function loadTrails() {
  pending.value = true
  loadError.value = false
  try {
    myTrails.value = await repo.listMyTracks()
  }
  catch {
    loadError.value = true
  }
  finally {
    pending.value = false
  }
}
onMounted(loadTrails)

const known = computed(() => {
  const map = new Map<string, TrackSummary>()
  for (const t of props.initialTrails ?? []) map.set(t.id, t)
  for (const t of myTrails.value) map.set(t.id, t)
  return map
})
const selected = computed(() => order.value.map(id => known.value.get(id)).filter((t): t is TrackSummary => !!t))
const query = ref('')
const filtered = computed(() => myTrails.value.filter(t => matchesQuery(t, query.value)))
const full = computed(() => order.value.length >= COURSE_LIMITS.trails)
const publicWithHidden = computed(() => form.visibility !== 'private' && selected.value.some(t => t.visibility === 'private' || (form.visibility === 'public' && t.visibility !== 'public')))

const isSelected = (id: string) => order.value.includes(id)
function toggle(id: string) {
  if (isSelected(id)) order.value = order.value.filter(x => x !== id)
  else if (!full.value) order.value = [...order.value, id]
}
function move(i: number, step: -1 | 1) {
  order.value = moveItem(order.value, i, step)
}

const errorKey = ref('')
const saving = ref(false)
function save() {
  errorKey.value = ''
  if (!form.title.trim()) {
    errorKey.value = 'course.errorTitle'
    document.getElementById('course-title')?.focus()
    return
  }
  if (!selected.value.length) {
    errorKey.value = 'course.errorTrails'
    return
  }
  saving.value = true
  emit('save', {
    title: form.title.trim(),
    goal: form.goal.trim() || null,
    emoji: form.emoji.trim() || COURSE_DEFAULT_EMOJI,
    color: form.color,
    visibility: form.visibility,
    // Only trails that still exist (one deleted in another tab drops out).
    trackIds: selected.value.map(t => t.id),
  }, (ok, error) => {
    saving.value = false
    if (!ok) errorKey.value = isCourseSlugConflict(error) ? 'course.errorSlugTaken' : 'course.errorSave'
  })
}
</script>

<style scoped>
.list-move { transition: transform .25s ease; }
</style>
