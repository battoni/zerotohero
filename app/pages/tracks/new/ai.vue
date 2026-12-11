<template>
  <div class="flex flex-col gap-5 pt-4" data-testid="ai-build" :data-build-id="draft.id">
    <div class="flex flex-col gap-2">
      <NuxtLink :to="localePath('/tracks/new')" class="self-start rounded-full px-2 py-1 -ml-2 text-sm font-bold text-muted hover:bg-surface-2" data-testid="ai-back">
        ← {{ $t('editor.newTitle') }}
      </NuxtLink>
      <h1 class="flex items-center gap-2.5 text-3xl font-black">
        <span class="grid size-10 place-items-center rounded-full bg-violet-soft text-xl" aria-hidden="true">✨</span>
        {{ $t('aiBuild.title') }}
      </h1>
      <p class="text-muted">{{ $t('aiBuild.lede') }}</p>
    </div>

    <p v-if="loadError" class="rounded-xl bg-coral-soft px-4 py-3 text-sm font-semibold text-coral" role="alert" data-testid="ai-load-error">{{ $t('aiBuild.loadError') }}</p>

    <section v-if="linked" class="flex flex-wrap items-center gap-3 rounded-card bg-mint-soft p-4" data-testid="ai-linked">
      <span class="grid size-9 shrink-0 place-items-center rounded-full bg-mint text-on-color" aria-hidden="true">✓</span>
      <b class="font-extrabold">{{ $t('aiBuild.linked.title') }}</b>
      <NuxtLink v-if="linked.trackPath" :to="localePath(linked.trackPath)" class="font-bold text-mint underline underline-offset-2" data-testid="ai-linked-open">{{ $t('aiBuild.linked.open') }}</NuxtLink>
    </section>

    <!-- DOM order is the phone order (questions, preview, send, connection); on wide screens the grid
         puts the preview in its own column, spanning the three rows of the left one. -->
    <div class="grid grid-cols-[minmax(0,1fr)] items-start gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)] lg:grid-rows-[auto_auto_1fr]">
      <!-- 1. What the AI gets -->
      <section class="flex flex-col gap-4 rounded-card bg-surface p-5 shadow-soft lg:col-start-1 lg:row-start-1" :aria-label="$t('aiBuild.questions')">
        <div class="flex flex-col gap-1.5">
          <label for="ai-goal" class="label">
            <span class="flex items-baseline justify-between gap-2">
              <span class="text-ink">{{ $t('aiBuild.goal') }}</span>
              <span class="num text-[12px] font-medium" :class="goalLength >= PROMPT_LIMITS.goal ? 'text-coral' : ''" aria-hidden="true" data-testid="ai-goal-count">{{ goalLength }}/{{ PROMPT_LIMITS.goal }}</span>
            </span>
          </label>
          <textarea
            id="ai-goal" v-model="draft.goal" rows="3" class="field text-[15px]!" :maxlength="PROMPT_LIMITS.goal" required
            :class="ringOf('goal')" :data-dictating="dictatingField === 'goal'"
            :placeholder="$t('aiBuild.goalPlaceholder')" data-testid="ai-goal" @focus="target = 'goal'"
          />
        </div>

        <div class="flex flex-col gap-1.5">
          <label for="ai-research" class="label">
            <span class="flex items-baseline justify-between gap-2">
              <span><span class="text-ink">{{ $t('aiBuild.research') }}</span> {{ $t('aiBuild.optional') }}</span>
              <span class="num text-[12px] font-medium" :class="researchLength >= PROMPT_LIMITS.research ? 'text-coral' : ''" aria-hidden="true" data-testid="ai-research-count">{{ researchLength.toLocaleString(locale) }}/{{ PROMPT_LIMITS.research.toLocaleString(locale) }}</span>
            </span>
          </label>
          <textarea
            id="ai-research" v-model="draft.research" rows="7" class="field min-h-40 resize-y" :maxlength="PROMPT_LIMITS.research"
            :class="ringOf('research')" :data-dictating="dictatingField === 'research'" aria-describedby="ai-research-hint"
            :placeholder="$t('aiBuild.researchPlaceholder')" data-testid="ai-research" @focus="target = 'research'"
          />
          <span id="ai-research-hint" class="text-[13px] text-muted">{{ $t('aiBuild.researchHint') }}</span>
        </div>

        <AiFiles :files="draft.files" :demo="mode === 'demo'" :busy="uploading" :error="filesError" @add="addFiles" @remove="removeFile" @download="downloadFile" />

        <div class="flex flex-col gap-1.5">
          <label for="ai-about" class="label">
            <span class="flex items-baseline justify-between gap-2">
              <span><span class="text-ink">{{ $t('aiBuild.aboutMe.label') }}</span> {{ $t('aiBuild.aboutMe.private') }}</span>
              <span class="num text-[12px] font-medium" :class="aboutLength >= PROMPT_LIMITS.about ? 'text-coral' : ''" aria-hidden="true" data-testid="ai-about-count">{{ aboutLength.toLocaleString(locale) }}/{{ PROMPT_LIMITS.about.toLocaleString(locale) }}</span>
            </span>
          </label>
          <textarea
            id="ai-about" v-model="about.text" rows="3" class="field" :maxlength="PROMPT_LIMITS.about" aria-describedby="ai-about-hint"
            :class="ringOf('aboutMe')" :data-dictating="dictatingField === 'aboutMe'"
            :placeholder="$t('aiBuild.aboutMe.placeholder')" data-testid="ai-about" @focus="target = 'aboutMe'" @blur="saveAbout"
          />
          <span id="ai-about-hint" class="text-[13px] text-muted" data-testid="ai-about-hint">
            <i18n-t keypath="aiBuild.aboutMe.hint" scope="global">
              <template #settings>
                <NuxtLink :to="localePath('/settings')" class="font-bold text-violet underline underline-offset-2">{{ $t('aiBuild.aboutMe.settingsLink') }}</NuxtLink>
              </template>
            </i18n-t>
          </span>
          <span v-if="aboutStatus" class="text-[13px] font-semibold" :class="aboutStatus === 'error' ? 'text-coral' : 'text-mint'" role="status" data-testid="ai-about-status" :data-state="aboutStatus">
            {{ aboutStatus === 'error' ? $t('aiBuild.aboutMe.error') : $t('aiBuild.aboutMe.saved') }}
          </span>
        </div>

        <AiDictation :demo="mode === 'demo'" :field-label="$t(`aiBuild.micField.${target}`)" @transcript="onTranscript" @busy="onDictationBusy" />
      </section>

      <!-- 2. Live preview -->
      <section class="flex flex-col gap-3 rounded-card bg-surface p-5 shadow-soft lg:sticky lg:top-4 lg:col-start-2 lg:row-span-3 lg:row-start-1" :aria-labelledby="previewHeadingId">
        <div class="flex items-center justify-between gap-2">
          <h2 :id="previewHeadingId" class="font-extrabold">{{ $t('aiBuild.preview') }}</h2>
          <span class="num text-[12px] text-muted" data-testid="ai-preview-size">{{ $t('aiBuild.previewSize', { count: promptLength.toLocaleString(locale) }) }}</span>
        </div>
        <div class="relative">
          <div
            id="ai-preview" role="region" tabindex="0" :aria-label="$t('aiBuild.preview')"
            class="overflow-y-auto rounded-2xl bg-surface-2 p-4 text-[13px] leading-relaxed whitespace-pre-wrap break-words"
            :class="previewOpen ? 'max-h-[70vh]' : 'max-h-64 lg:max-h-[70vh]'"
            data-testid="ai-preview"
          ><template v-for="(seg, i) in segments" :key="i"><mark v-if="seg.mark" class="rounded bg-violet-soft px-0.5 font-bold text-violet" :class="seg.placeholder ? 'italic' : ''">{{ seg.text }}</mark><template v-else>{{ seg.text }}</template></template></div>
          <div v-if="!previewOpen" class="pointer-events-none absolute inset-x-0 bottom-0 h-12 rounded-b-2xl bg-gradient-to-t from-surface-2 lg:hidden" aria-hidden="true" />
        </div>
        <button
          type="button" class="self-center rounded-full px-3 py-1.5 text-sm font-bold text-violet hover:bg-violet-soft lg:hidden"
          :aria-expanded="previewOpen" aria-controls="ai-preview" data-testid="ai-preview-toggle"
          @click="previewOpen = !previewOpen"
        >
          {{ previewOpen ? $t('aiBuild.previewLess') : $t('aiBuild.previewMore') }}
        </button>
      </section>

      <!-- 3. Copy / open -->
      <section class="@container flex flex-col gap-3 rounded-card bg-surface p-5 shadow-soft lg:col-start-1 lg:row-start-2" :aria-label="$t('aiBuild.sendTitle')">
        <h2 class="font-extrabold">{{ $t('aiBuild.sendTitle') }}</h2>
        <!-- One row, never wrapping (B1): on a narrow card Copy becomes an icon, then Claude/ChatGPT drop "Open in". -->
        <div class="flex flex-nowrap items-stretch gap-2" data-testid="ai-send-row">
          <button
            type="button"
            class="inline-flex shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-full bg-violet px-3.5 py-2.5 text-sm font-bold text-on-color transition-[filter,transform] hover:brightness-105 active:scale-[.98] disabled:opacity-50 @min-[30rem]:px-4"
            :disabled="!ready" :aria-label="copied ? $t('aiBuild.copied') : $t('aiBuild.copy')" :title="$t('aiBuild.copy')"
            data-testid="ai-copy" :data-copied="copied" @click="copyPrompt"
          >
            <svg v-if="copied" viewBox="0 0 24 24" class="size-[18px] shrink-0" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m5 12 5 5 9-10" /></svg>
            <svg v-else viewBox="0 0 24 24" class="size-[18px] shrink-0" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="9" width="11" height="11" rx="2.5" /><path d="M5 15V6a2 2 0 0 1 2-2h9" /></svg>
            <span class="hidden @min-[30rem]:inline" data-testid="ai-copy-label" aria-hidden="true">{{ copied ? $t('aiBuild.copied') : $t('aiBuild.copy') }}</span>
          </button>
          <template v-for="ai in AI_ORDER" :key="ai">
            <a
              v-if="ready"
              :href="links[ai].url" target="_blank" rel="noopener noreferrer"
              class="inline-flex min-w-0 flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-full bg-ink px-3 py-2.5 text-sm font-bold text-surface transition-[filter,transform] hover:brightness-110 active:scale-[.98]"
              :aria-label="$t(`aiBuild.open.${ai}`)" :title="$t(`aiBuild.open.${ai}`)"
              :data-testid="`ai-open-${ai}`" :data-prefilled="links[ai].prefilled"
              @click="onOpen(ai)"
            >
              <span class="hidden @min-[22rem]:inline" aria-hidden="true" data-testid="ai-open-label">{{ $t(`aiBuild.open.${ai}`) }}</span>
              <span class="@min-[22rem]:hidden" aria-hidden="true" data-testid="ai-open-label-short">{{ $t(`aiBuild.openShort.${ai}`) }}</span>
              <span aria-hidden="true">↗</span>
            </a>
            <button
              v-else type="button" disabled
              class="inline-flex min-w-0 flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-full bg-ink px-3 py-2.5 text-sm font-bold text-surface opacity-50"
              :aria-label="$t(`aiBuild.open.${ai}`)" :data-testid="`ai-open-${ai}`"
            >
              <span class="hidden @min-[22rem]:inline" aria-hidden="true" data-testid="ai-open-label">{{ $t(`aiBuild.open.${ai}`) }}</span>
              <span class="@min-[22rem]:hidden" aria-hidden="true" data-testid="ai-open-label-short">{{ $t(`aiBuild.openShort.${ai}`) }}</span>
            </button>
          </template>
        </div>

        <label class="flex items-start gap-2.5 text-sm" data-testid="ai-inline-label">
          <input v-model="inlineResearch" type="checkbox" class="mt-0.5 size-4 accent-[var(--violet)]" data-testid="ai-inline">
          <span class="flex flex-col">
            <span class="font-semibold">{{ $t('aiBuild.inline.label') }}</span>
            <span class="text-[13px] text-muted">{{ connected?.length ? $t('aiBuild.inline.hintConnected') : $t('aiBuild.inline.hintNotConnected') }}</span>
          </span>
        </label>

        <div v-if="inlineResearch && draft.files.length" class="flex flex-col gap-2 rounded-2xl bg-sun-soft p-3" data-testid="ai-attach-list">
          <b class="text-sm font-extrabold">{{ $t('aiBuild.attach.title') }}</b>
          <p class="text-[13px]">{{ $t('aiBuild.attach.body') }}</p>
          <ul class="flex flex-col gap-1">
            <li v-for="f in draft.files" :key="f.id">
              <button type="button" class="text-left text-sm font-bold text-ink underline underline-offset-2" :data-testid="`ai-attach-${f.id}`" @click="downloadFile(f.id)">
                ↓ {{ f.name }}
              </button>
            </li>
          </ul>
        </div>

        <p v-if="!ready" class="text-[13px] text-muted" data-testid="ai-need-goal">{{ $t('aiBuild.needGoal') }}</p>
        <p v-else-if="pasteHint" class="rounded-xl bg-mint-soft px-3 py-2 text-sm font-semibold text-mint" data-testid="ai-paste-hint" :data-kind="pasteHint">
          {{ $t(pasteHint === 'prefilled' ? 'aiBuild.pasteHintPrefilled' : 'aiBuild.pasteHint') }}
        </p>
        <p v-else-if="tooLong" class="text-[13px] text-muted" data-testid="ai-too-long">{{ $t('aiBuild.tooLong') }}</p>
        <p v-else class="text-[13px] text-muted">{{ $t('aiBuild.anyAi') }}</p>
        <p v-if="copyFailed" class="rounded-xl bg-coral-soft px-3 py-2 text-sm font-semibold text-coral" role="alert" data-testid="ai-copy-failed">{{ $t('aiBuild.copyFailed') }}</p>
        <p v-if="saveState" class="text-[13px] font-semibold" :class="saveState === 'error' ? 'text-coral' : 'text-mint'" data-testid="ai-save-status" :data-state="saveState">
          {{ saveState === 'error' ? $t('aiBuild.saved.error') : $t('aiBuild.saved.ok') }}
        </p>
        <span class="sr-only" role="status">{{ copied ? $t('aiBuild.copiedLong') : '' }}</span>
      </section>

      <!-- 4. Connection hint -->
      <section v-if="connected === null" class="h-28 animate-pulse rounded-card bg-surface-2 lg:col-start-1 lg:row-start-3" aria-hidden="true" />
      <section v-else-if="connected.length" class="flex gap-3 rounded-card bg-mint-soft p-5 lg:col-start-1 lg:row-start-3" data-testid="ai-connected">
        <span class="grid size-9 shrink-0 place-items-center rounded-full bg-mint text-on-color" aria-hidden="true">✓</span>
        <div class="flex flex-col gap-1">
          <h2 class="font-extrabold">{{ $t('aiBuild.connectedTitle', { names: connectedNames }) }}</h2>
          <p class="text-sm">{{ $t('aiBuild.connectedBody') }}</p>
        </div>
      </section>
      <section v-else class="flex flex-col gap-3 rounded-card bg-sky-soft p-5 lg:col-start-1 lg:row-start-3" data-testid="ai-not-connected">
        <div class="flex gap-3">
          <span class="grid size-9 shrink-0 place-items-center rounded-full bg-sky text-on-color" aria-hidden="true">
            <svg viewBox="0 0 24 24" class="size-[18px]" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 7V3M15 7V3M6 7h12v4a6 6 0 0 1-12 0zM12 17v4" /></svg>
          </span>
          <div class="flex flex-col gap-1">
            <h2 class="font-extrabold">{{ $t('aiBuild.notConnectedTitle') }}</h2>
            <p class="text-sm">{{ $t('aiBuild.notConnectedBody') }}</p>
          </div>
        </div>
        <div class="flex flex-wrap items-center gap-2">
          <code class="min-w-0 flex-1 rounded-xl bg-surface px-3 py-2 text-sm break-all" data-testid="ai-mcp-url">{{ mcpUrl }}</code>
          <UiBtn size="sm" variant="ink" data-testid="ai-copy-mcp" @click="copyMcp">{{ mcpCopied ? $t('settings.ai.copied') : $t('settings.ai.copy') }}</UiBtn>
        </div>
        <p class="text-sm">
          <i18n-t keypath="aiBuild.notConnectedSettings" scope="global">
            <template #settings>
              <NuxtLink :to="localePath({ path: '/settings', query: { tab: 'ai' } })" class="font-bold text-sky underline underline-offset-2" data-testid="ai-settings-link">{{ $t('aiBuild.settingsLink') }}</NuxtLink>
            </template>
          </i18n-t>
        </p>
        <p class="text-sm">
          <i18n-t keypath="aiBuild.notConnectedPaste" scope="global">
            <template #paste>
              <NuxtLink :to="localePath(`/tracks/new?start=paste&build=${draft.id}`)" class="font-bold text-sky underline underline-offset-2" data-testid="ai-paste-link">{{ $t('editor.start.paste') }}</NuxtLink>
            </template>
          </i18n-t>
        </p>
        <p v-if="mode === 'demo'" class="rounded-xl bg-sun-soft px-3 py-2 text-[13px] font-semibold" data-testid="ai-demo">{{ $t('settings.ai.demo') }}</p>
        <span class="sr-only" role="status">{{ mcpCopied ? $t('settings.ai.copied') : '' }}</span>
      </section>
    </div>
  </div>
</template>

<script setup lang="ts">
import type { AiBuild } from '~~/shared/types/domain'
import { buildFileIssue } from '~~/shared/utils/ai-build'
import {
  PROMPT_LIMITS, aiLink, buildTrailPrompt, cleanAnswer, mcpUrlFor, type AiTarget, type PromptLocale,
} from '~~/shared/utils/build-trail-prompt'
import { RepoError } from '~/repositories/types'
import { appendTranscript } from '~/utils/voice'

// Same loader as the demo seed (useRepo): prompts live outside shared/, whose files Nuxt leaves to the server bundler, which cannot load ?raw.
const promptFiles = import.meta.glob('~~/prompts/build-trail.*.md', { query: '?raw', import: 'default', eager: true }) as Record<string, string>
const promptFile = (lang: PromptLocale) => Object.entries(promptFiles).find(([path]) => path.endsWith(`build-trail.${lang}.md`))![1]
const TEMPLATES: Record<PromptLocale, string> = { 'en': promptFile('en'), 'pt-BR': promptFile('pt-BR') }
const AI_ORDER: AiTarget[] = ['claude', 'chatgpt']

const { t, locale } = useI18n()
const localePath = useLocalePath()
const route = useRoute()
const config = useRuntimeConfig()
const { mode } = useSession()
const repo = useRepo()
useHead({ title: () => t('aiBuild.title') })

// Kept in shared state so switching language (a new route) keeps the draft; sign-out empties both (B20).
const draft = useState(AI_BUILD_DRAFT, emptyAiBuildDraft)
const about = useState(AI_ABOUT_ME, emptyAiAboutMe)
const goalLength = computed(() => [...draft.value.goal].length)
const researchLength = computed(() => [...draft.value.research].length)
const aboutLength = computed(() => [...about.value.text].length)

const promptLocale = computed<PromptLocale>(() => (locale.value === 'pt-BR' ? 'pt-BR' : 'en'))
const siteUrl = computed(() => config.public.siteUrl)
const mcpUrl = computed(() => mcpUrlFor(siteUrl.value))
const ready = computed(() => !!cleanAnswer(draft.value.goal, PROMPT_LIMITS.goal))

// ---- connected AI apps (the same source as Settings › Connected AI apps) ----
/** null while loading; names of the apps with access. */
const connected = ref<string[] | null>(null)
const connectedNames = computed(() => (connected.value ?? []).map(n => n || t('settings.ai.unnamed')).join(', '))

/** B7 (revised 2026-12-11, B35): research and the file list go in the prompt by default, connected or not; untick for a short prompt. */
const inlineResearch = computed({
  get: () => draft.value.inlineResearch ?? true,
  set: (v: boolean) => (draft.value.inlineResearch = v),
})

const goalPlaceholder = computed(() => `[${t('aiBuild.previewGoal')}]`)
const goalValue = computed(() => cleanAnswer(draft.value.goal, PROMPT_LIMITS.goal))
const aboutValue = computed(() => cleanAnswer(about.value.text, PROMPT_LIMITS.about))
const researchValue = computed(() => (inlineResearch.value ? cleanAnswer(draft.value.research, PROMPT_LIMITS.research) : ''))

const promptInput = (goal: string) => ({
  goal,
  about: about.value.text,
  locale: promptLocale.value,
  siteUrl: siteUrl.value,
  buildId: draft.value.id,
  research: researchValue.value,
  files: inlineResearch.value ? draft.value.files.map(f => f.name) : [],
})
/** What gets copied and sent: only once there is a goal. */
const prompt = computed(() => buildTrailPrompt(TEMPLATES[promptLocale.value], promptInput(draft.value.goal)))
/** What the preview shows: the same, with a placeholder where the goal goes until one is typed. */
const previewText = computed(() => buildTrailPrompt(TEMPLATES[promptLocale.value], promptInput(goalValue.value || goalPlaceholder.value)))
const promptLength = computed(() => [...previewText.value].length)

/** The preview split so the person's own words stand out. */
const segments = computed(() => {
  const text = previewText.value
  const marks = [
    { value: goalValue.value || goalPlaceholder.value, placeholder: !goalValue.value },
    { value: aboutValue.value, placeholder: false },
    { value: researchValue.value, placeholder: false },
  ].filter(m => m.value)
  const out: { text: string, mark: boolean, placeholder: boolean }[] = []
  let rest = text
  for (const m of marks) {
    const at = rest.indexOf(`\n${m.value}\n`)
    if (at === -1) continue
    out.push({ text: rest.slice(0, at + 1), mark: false, placeholder: false })
    out.push({ text: m.value, mark: true, placeholder: m.placeholder })
    rest = rest.slice(at + 1 + m.value.length)
  }
  out.push({ text: rest, mark: false, placeholder: false })
  return out
})

const links = computed(() => Object.fromEntries(AI_ORDER.map(ai => [ai, aiLink(ai, prompt.value)])) as Record<AiTarget, ReturnType<typeof aiLink>>)
const tooLong = computed(() => AI_ORDER.some(ai => !links.value[ai].prefilled))

const previewOpen = ref(false)
const previewHeadingId = useId()

// ---- the saved build (B5, B6) ----
const loadError = ref(false)
const linked = ref<Pick<AiBuild, 'trackId' | 'trackPath'> | null>(null)
const saveState = ref<'saved' | 'error' | ''>('')

function newId(): string {
  return crypto.randomUUID()
}

function fillFrom(b: AiBuild) {
  draft.value = { ...emptyAiBuildDraft(), id: b.id, goal: b.goal, research: b.research, files: b.files }
  linked.value = b.trackId ? { trackId: b.trackId, trackPath: b.trackPath } : null
}

/** Opening ?build=<id> (from "Continue"): everything filled from the saved build. */
async function openBuild(id: string) {
  loadError.value = false
  try {
    const b = await repo.getBuild(id)
    if (!b) throw new RepoError('not_found')
    fillFrom(b)
  }
  catch {
    loadError.value = true
  }
}

async function saveBuild(): Promise<boolean> {
  if (!draft.value.id) draft.value.id = newId()
  try {
    await repo.saveBuild({ id: draft.value.id, goal: draft.value.goal, research: draft.value.research })
    saveState.value = 'saved'
    return true
  }
  catch {
    saveState.value = 'error'
    return false
  }
}
watch(() => [draft.value.goal, draft.value.research], () => (saveState.value = ''))

// ---- "About me" (B3, B18, B19) ----
const aboutStatus = ref<'saved' | 'error' | ''>('')
async function loadAbout() {
  if (about.value.loaded) return
  try {
    const text = await repo.aboutMe()
    // A text typed before the profile answered wins; otherwise the profile's.
    about.value = { loaded: true, text: about.value.text || text, saved: text }
  }
  catch {
    about.value = { ...about.value, loaded: true }
  }
  // B19: the first version's per-build "about" moves into "About me" once.
  const legacy = draft.value.about?.trim()
  if (legacy) {
    if (!about.value.text.trim()) about.value.text = legacy
    const { about: _gone, ...rest } = draft.value
    draft.value = rest
  }
}
async function saveAbout() {
  const text = about.value.text.trim()
  if (!about.value.loaded || text === about.value.saved) return
  try {
    await repo.setAboutMe(text)
    about.value.saved = text
    aboutStatus.value = 'saved'
  }
  catch {
    aboutStatus.value = 'error'
  }
}
watch(() => about.value.text, () => (aboutStatus.value = ''))

// ---- files (B2, B8, B21, B22) ----
const uploading = ref(false)
const filesError = ref('')
async function addFiles(picked: File[]) {
  filesError.value = ''
  uploading.value = true
  try {
    if (!(await saveBuild())) {
      filesError.value = t('aiBuild.files.error.upload')
      return
    }
    for (const file of picked) {
      const issue = buildFileIssue(file, draft.value.files.length)
      if (issue) {
        filesError.value = t(`aiBuild.files.error.${issue}`, { name: file.name })
        continue
      }
      try {
        draft.value.files = [...draft.value.files, await repo.addBuildFile(draft.value.id, file)]
      }
      catch (e) {
        const code = e instanceof RepoError && e.code === 'invalid' && ['type', 'size', 'count', 'empty'].includes(e.message) ? e.message : 'upload'
        filesError.value = t(`aiBuild.files.error.${code}`, { name: file.name })
      }
    }
  }
  finally {
    uploading.value = false
  }
}
async function removeFile(id: string) {
  filesError.value = ''
  try {
    await repo.removeBuildFile(id)
    draft.value.files = draft.value.files.filter(f => f.id !== id)
  }
  catch {
    filesError.value = t('aiBuild.files.error.remove')
  }
}
async function downloadFile(id: string) {
  filesError.value = ''
  try {
    window.open(await repo.buildFileUrl(id), '_blank', 'noopener')
  }
  catch {
    filesError.value = t('aiBuild.files.error.download')
  }
}

// ---- copy ----
const copied = ref(false)
const copyFailed = ref(false)
/** After an Open button: 'prefilled' = the link carries the prompt, but it is on the clipboard too. */
const pasteHint = ref<'prefilled' | 'paste' | ''>('')
let copiedTimer: ReturnType<typeof setTimeout> | undefined

/** Clipboard API, then the old execCommand route (http, older browsers, blocked permission). */
async function writeClipboard(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text)
    return true
  }
  catch {
    const area = document.createElement('textarea')
    area.value = text
    area.setAttribute('readonly', '')
    area.style.position = 'fixed'
    area.style.opacity = '0'
    document.body.appendChild(area)
    area.select()
    let ok = false
    try {
      ok = document.execCommand('copy')
    }
    catch {
      ok = false
    }
    area.remove()
    return ok
  }
}

/** Copies first (the clipboard needs the click), then saves the build and "About me" in the background (B6). */
async function copyPrompt(): Promise<boolean> {
  if (!ready.value) return false
  const ok = await writeClipboard(prompt.value)
  copyFailed.value = !ok
  copied.value = ok
  clearTimeout(copiedTimer)
  if (ok) copiedTimer = setTimeout(() => (copied.value = false), 2500)
  void saveBuild()
  void saveAbout()
  return ok
}

/**
 * Every Open button also copies the prompt: a native app or a sign-in screen can drop `?q=`, and a
 * prompt too long for a link has to be pasted anyway.
 */
function onOpen(ai: AiTarget) {
  const prefilled = links.value[ai].prefilled
  copyPrompt().then((ok) => {
    pasteHint.value = ok ? (prefilled ? 'prefilled' : 'paste') : ''
  })
}
watch(prompt, () => (pasteHint.value = ''))

const mcpCopied = ref(false)
let mcpTimer: ReturnType<typeof setTimeout> | undefined
async function copyMcp() {
  if (await writeClipboard(mcpUrl.value)) {
    mcpCopied.value = true
    clearTimeout(mcpTimer)
    mcpTimer = setTimeout(() => (mcpCopied.value = false), 2000)
  }
}

// ---- dictation (B4, B23): into the field focused last; the words land where recording started ----
type Field = 'goal' | 'research' | 'aboutMe'
const target = ref<Field>('goal')
const dictatingField = ref<Field | null>(null)
const ringOf = (f: Field) => (dictatingField.value === f ? 'ring-2 ring-violet' : '')
function onDictationBusy(busy: boolean) {
  if (busy) dictatingField.value ??= target.value
  else dictatingField.value = null
}
function onTranscript(text: string) {
  const field = dictatingField.value ?? target.value
  if (field === 'goal') draft.value.goal = appendTranscript(draft.value.goal, text, PROMPT_LIMITS.goal)
  else if (field === 'research') draft.value.research = appendTranscript(draft.value.research, text, PROMPT_LIMITS.research)
  else about.value.text = appendTranscript(about.value.text, text, PROMPT_LIMITS.about)
}

onMounted(async () => {
  const id = typeof route.query.build === 'string' ? route.query.build : ''
  if (id && id !== draft.value.id) await openBuild(id)
  else if (draft.value.id) {
    // The draft in memory: show its link when it is ?build=<id>; a build that already became a
    // trail is done, so a plain visit starts a new one.
    const b = await repo.getBuild(draft.value.id).catch(() => null)
    if (b?.trackId && !id) draft.value = { ...emptyAiBuildDraft(), inlineResearch: draft.value.inlineResearch }
    else if (b?.trackId) linked.value = { trackId: b.trackId, trackPath: b.trackPath }
  }
  if (!draft.value.id) draft.value.id = newId()
  void loadAbout()
  if (mode === 'demo') {
    connected.value = []
    return
  }
  try {
    const { data, error } = await useSupabaseClient().auth.oauth.listGrants()
    if (error) throw error
    connected.value = (data ?? []).map(g => g.client.name ?? '')
  }
  catch {
    // Unknown: show how to connect, which is right either way.
    connected.value = []
  }
})

onBeforeUnmount(() => {
  clearTimeout(copiedTimer)
  clearTimeout(mcpTimer)
})
</script>
