<template>
  <div class="flex flex-col gap-5 pt-4">
    <NuxtLink :to="localePath(type === 'bug' ? { path: '/ideas', query: { type: 'bug' } } : '/ideas')" class="w-fit text-sm font-semibold text-muted hover:text-ink" data-testid="idea-form-back">
      ← {{ $t(type === 'bug' ? 'ideas.page.backBugs' : 'ideas.page.back') }}
    </NuxtLink>
    <h1 class="text-3xl font-black">{{ $t(type === 'bug' ? 'ideas.form.titleBug' : 'ideas.form.titleIdea') }}</h1>

    <form class="flex flex-col gap-4 rounded-card bg-surface p-5 shadow-soft sm:p-6" novalidate data-testid="idea-form" @submit.prevent="submit">
      <fieldset class="flex flex-col gap-2">
        <legend class="label mb-2"><span class="text-ink">{{ $t('ideas.form.type') }}</span></legend>
        <div class="flex flex-wrap gap-2" role="radiogroup" :aria-label="$t('ideas.form.type')">
          <button
            v-for="k in kinds" :key="k.type" type="button" role="radio"
            class="inline-flex items-center gap-2 rounded-full px-4 py-2 text-sm font-bold transition-colors"
            :class="type === k.type ? (k.type === 'bug' ? 'bg-coral text-on-color' : 'bg-violet text-on-color') : 'bg-surface-2 text-muted hover:text-ink'"
            :aria-checked="type === k.type"
            :data-testid="`idea-form-type-${k.type}`"
            @click="setType(k.type)"
          >
            <span aria-hidden="true">{{ k.emoji }}</span>{{ $t(k.label) }}
          </button>
        </div>
        <p class="flex items-center gap-2 text-[13px] font-semibold" :class="type === 'bug' ? 'text-sky' : 'text-muted'" data-testid="idea-form-visibility">
          <span aria-hidden="true">{{ type === 'bug' ? '🔒' : '🌍' }}</span>{{ $t(type === 'bug' ? 'ideas.form.privateBug' : 'ideas.form.publicIdea') }}
        </p>
      </fieldset>

      <div class="flex flex-col gap-1.5">
        <label class="label" for="idea-title">
          <span class="flex items-baseline justify-between gap-2">
            <span class="text-ink">{{ $t('ideas.form.title') }}</span>
            <span class="num text-[12px] font-medium" aria-hidden="true">{{ [...title].length }}/{{ IDEA_LIMITS.title }}</span>
          </span>
        </label>
        <input
          id="idea-title" v-model="title" class="field" :maxlength="IDEA_LIMITS.title" autocomplete="off"
          :placeholder="$t(type === 'bug' ? 'ideas.form.titlePlaceholderBug' : 'ideas.form.titlePlaceholderIdea')"
          :aria-invalid="errorKey === 'ideas.form.errors.title' || undefined"
          data-testid="idea-form-title"
        >
      </div>

      <div class="flex flex-col gap-1.5">
        <label class="label" for="idea-description">
          <span class="flex items-baseline justify-between gap-2">
            <span class="text-ink">{{ $t('ideas.form.description') }}</span>
            <span class="num text-[12px] font-medium" aria-hidden="true" data-testid="idea-form-description-count">{{ [...description].length.toLocaleString(locale) }}/{{ IDEA_LIMITS.description.toLocaleString(locale) }}</span>
          </span>
        </label>
        <textarea
          id="idea-description" v-model="description" rows="6" class="field" :class="{ 'ring-2 ring-violet': dictating }"
          :maxlength="IDEA_LIMITS.description"
          :placeholder="$t(type === 'bug' ? 'ideas.form.descriptionPlaceholderBug' : 'ideas.form.descriptionPlaceholderIdea')"
          data-testid="idea-form-description"
        />
        <AiDictation :demo="mode === 'demo'" :field-label="$t('ideas.form.micField')" @transcript="onTranscript" @busy="dictating = $event" />
      </div>

      <label class="label max-w-sm">
        <span><span class="text-ink">{{ $t('ideas.form.area') }}</span> {{ $t('ideas.form.optional') }}</span>
        <select v-model="area" class="field" data-testid="idea-form-area">
          <option :value="null">{{ $t('ideas.area.none') }}</option>
          <option v-for="a in IDEA_AREAS" :key="a" :value="a">{{ $t(`ideas.area.${a}`) }}</option>
        </select>
      </label>

      <IdeaShots :shots="shots" :busy="sending" :error="shotsError" :demo="mode === 'demo'" @add="addShots" @remove="removeShot" />

      <p v-if="errorKey" class="rounded-xl bg-coral-soft px-3 py-2 text-sm font-semibold text-coral" role="alert" data-testid="idea-form-error">{{ $t(errorKey) }}</p>
      <div class="flex flex-wrap items-center gap-2">
        <UiBtn type="submit" :variant="type === 'bug' ? 'danger' : 'primary'" :disabled="sending || dictating" data-testid="idea-form-submit">
          {{ sending ? $t('ideas.form.submitting') : $t('ideas.form.submit') }}
        </UiBtn>
        <UiBtn variant="ghost" :to="localePath('/ideas')">{{ $t('ideas.form.cancel') }}</UiBtn>
      </div>
    </form>
  </div>
</template>

<script setup lang="ts">
import type { IdeaArea, IdeaType } from '~~/shared/types/domain'
import { IDEA_AREAS, IDEA_LIMITS, ideaFileIssue, ideaInputIssue, isIdeaArea, type PickedShot } from '~~/shared/utils/ideas'
import { appendTranscript } from '~/utils/voice'
import { RepoError } from '~/repositories/types'

const { t, locale } = useI18n()
const localePath = useLocalePath()
const route = useRoute()
const router = useRouter()
const repo = useRepo()
const { mode } = useSession()

const kinds = [
  { type: 'idea' as const, label: 'ideas.form.typeIdea', emoji: '💡' },
  { type: 'bug' as const, label: 'ideas.form.typeBug', emoji: '🐞' },
]
const type = ref<IdeaType>(route.query.type === 'bug' ? 'bug' : 'idea')
useHead({ title: () => t(type.value === 'bug' ? 'ideas.form.titleBug' : 'ideas.form.titleIdea') })
const title = ref('')
const description = ref('')
const area = ref<IdeaArea | null>(isIdeaArea(route.query.area) ? route.query.area : null)
const shots = ref<PickedShot[]>([])
const shotsError = ref('')
const errorKey = ref('')
const sending = ref(false)
const dictating = ref(false)
let keySeq = 0

function setType(next: IdeaType) {
  type.value = next
  router.replace({ query: next === 'bug' ? { ...route.query, type: 'bug' } : { ...route.query, type: undefined } })
}

function onTranscript(text: string) {
  description.value = appendTranscript(description.value, text, IDEA_LIMITS.description)
}

function addShots(files: File[]) {
  shotsError.value = ''
  for (const file of files) {
    const issue = ideaFileIssue(file, shots.value.length)
    if (issue) {
      shotsError.value = t(`ideas.form.errors.file.${issue}`)
      if (issue === 'count') break
      continue
    }
    shots.value.push({ key: `s${++keySeq}`, file, url: URL.createObjectURL(file) })
  }
}

function removeShot(key: string) {
  const s = shots.value.find(x => x.key === key)
  if (s) URL.revokeObjectURL(s.url)
  shots.value = shots.value.filter(x => x.key !== key)
  shotsError.value = ''
}

async function submit() {
  errorKey.value = ''
  const issue = ideaInputIssue({ title: title.value, description: description.value })
  if (issue) {
    errorKey.value = `ideas.form.errors.${issue}`
    return
  }
  sending.value = true
  let id: string
  try {
    id = await repo.createIdea({ type: type.value, title: title.value, description: description.value, area: area.value })
  }
  catch (e) {
    errorKey.value = e instanceof RepoError && e.code === 'invalid' && /too many/.test(e.message) ? 'ideas.form.errors.throttle' : 'ideas.form.errors.generic'
    sending.value = false
    return
  }
  // Row before upload (I2): each screenshot is registered, then sent. A failed one does not undo the submission.
  let failed = 0
  for (const s of shots.value) {
    await repo.addIdeaAttachment(id, s.file).catch(() => {
      failed++
    })
  }
  await navigateTo(localePath({ path: `/ideas/${id}`, query: { sent: failed ? `failed-${failed}` : '1' } }))
}

onBeforeUnmount(() => {
  for (const s of shots.value) URL.revokeObjectURL(s.url)
})
</script>
