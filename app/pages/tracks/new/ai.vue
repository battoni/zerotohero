<template>
  <div class="flex flex-col gap-5 pt-4" data-testid="ai-build">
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

    <div class="grid grid-cols-[minmax(0,1fr)] items-start gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
      <!-- On phones the wrapper dissolves (contents) so the preview can sit right after the questions. -->
      <div class="contents lg:flex lg:flex-col lg:gap-5">
        <!-- 1. The two questions -->
        <section class="order-1 flex flex-col gap-4 rounded-card bg-surface p-5 shadow-soft" :aria-label="$t('aiBuild.questions')">
          <div class="flex flex-col gap-1.5">
            <label for="ai-goal" class="label">
              <span class="flex items-baseline justify-between gap-2">
                <span><span class="text-ink">{{ $t('aiBuild.goal') }}</span></span>
                <span class="num text-[12px] font-medium" :class="goalLength >= PROMPT_LIMITS.goal ? 'text-coral' : ''" aria-hidden="true" data-testid="ai-goal-count">{{ goalLength }}/{{ PROMPT_LIMITS.goal }}</span>
              </span>
            </label>
            <textarea
              id="ai-goal" ref="goalEl" v-model="draft.goal" rows="3" class="field text-[15px]!" :maxlength="PROMPT_LIMITS.goal" required
              :class="listening && target === 'goal' ? 'ring-2 ring-violet' : ''"
              :placeholder="$t('aiBuild.goalPlaceholder')" data-testid="ai-goal" @focus="target = 'goal'"
            />
          </div>
          <div class="flex flex-col gap-1.5">
            <label for="ai-about" class="label">
              <span class="flex items-baseline justify-between gap-2">
                <span><span class="text-ink">{{ $t('aiBuild.about') }}</span> {{ $t('aiBuild.optional') }}</span>
                <span class="num text-[12px] font-medium" :class="aboutLength >= PROMPT_LIMITS.about ? 'text-coral' : ''" aria-hidden="true" data-testid="ai-about-count">{{ aboutLength }}/{{ PROMPT_LIMITS.about }}</span>
              </span>
            </label>
            <textarea
              id="ai-about" ref="aboutEl" v-model="draft.about" rows="3" class="field" :maxlength="PROMPT_LIMITS.about"
              :class="listening && target === 'about' ? 'ring-2 ring-violet' : ''"
              :placeholder="$t('aiBuild.aboutPlaceholder')" data-testid="ai-about" @focus="target = 'about'"
            />
          </div>

          <div v-if="speechSupported" class="flex flex-col gap-1.5">
            <div class="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                class="inline-flex items-center gap-2 rounded-full px-4 py-2 text-sm font-bold transition-[filter,transform] active:scale-[.98]"
                :class="listening ? 'bg-coral text-on-color' : 'bg-violet-soft text-violet'"
                :aria-pressed="listening"
                data-testid="ai-mic"
                @mousedown.prevent
                @click="toggleDictation"
              >
                <span class="relative grid size-4 place-items-center" aria-hidden="true">
                  <span v-if="listening" class="absolute inline-flex size-full animate-ping rounded-full bg-current opacity-50" />
                  <svg viewBox="0 0 24 24" class="relative size-4" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5 11a7 7 0 0 0 14 0M12 18v3" /></svg>
                </span>
                {{ listening ? $t('aiBuild.micStop') : $t('aiBuild.mic', { field: target === 'goal' ? $t('aiBuild.micGoal') : $t('aiBuild.micAbout') }) }}
              </button>
            </div>
            <p class="text-[13px]" :class="micError ? 'font-semibold text-coral' : 'text-muted'" role="status" data-testid="ai-mic-status">
              <template v-if="micError">{{ $t(`aiBuild.micError.${micError}`) }}</template>
              <template v-else-if="listening">{{ interim || $t('aiBuild.micListening') }}</template>
              <template v-else>{{ $t('aiBuild.micPrivacy') }}</template>
            </p>
          </div>
        </section>

        <!-- 3. Copy / open -->
        <section class="order-3 flex flex-col gap-3 rounded-card bg-surface p-5 shadow-soft" :aria-label="$t('aiBuild.sendTitle')">
          <h2 class="font-extrabold">{{ $t('aiBuild.sendTitle') }}</h2>
          <div class="grid gap-2.5 sm:grid-cols-3">
            <UiBtn variant="primary" :disabled="!ready" data-testid="ai-copy" @click="copyPrompt">
              {{ copied ? `✓ ${$t('aiBuild.copied')}` : $t('aiBuild.copy') }}
            </UiBtn>
            <template v-for="ai in AI_ORDER" :key="ai">
              <a
                v-if="ready"
                :href="links[ai].url" target="_blank" rel="noopener noreferrer"
                class="inline-flex items-center justify-center gap-2 rounded-full bg-ink px-4 py-2.5 text-sm font-bold text-surface transition-[filter,transform] hover:brightness-110 active:scale-[.98]"
                :data-testid="`ai-open-${ai}`" :data-prefilled="links[ai].prefilled"
                @click="onOpen(ai)"
              >
                {{ $t(`aiBuild.open.${ai}`) }} <span aria-hidden="true">↗</span>
              </a>
              <UiBtn v-else variant="ink" disabled :data-testid="`ai-open-${ai}`">{{ $t(`aiBuild.open.${ai}`) }}</UiBtn>
            </template>
          </div>
          <p v-if="!ready" class="text-[13px] text-muted" data-testid="ai-need-goal">{{ $t('aiBuild.needGoal') }}</p>
          <p v-else-if="pasteHint" class="rounded-xl bg-mint-soft px-3 py-2 text-sm font-semibold text-mint" data-testid="ai-paste-hint">{{ $t('aiBuild.pasteHint') }}</p>
          <p v-else-if="tooLong" class="text-[13px] text-muted" data-testid="ai-too-long">{{ $t('aiBuild.tooLong') }}</p>
          <p v-else class="text-[13px] text-muted">{{ $t('aiBuild.anyAi') }}</p>
          <p v-if="copyFailed" class="rounded-xl bg-coral-soft px-3 py-2 text-sm font-semibold text-coral" role="alert" data-testid="ai-copy-failed">{{ $t('aiBuild.copyFailed') }}</p>
          <span class="sr-only" role="status">{{ copied ? $t('aiBuild.copiedLong') : '' }}</span>
        </section>

        <!-- 4. Connection hint -->
        <section v-if="connected === null" class="order-4 h-28 animate-pulse rounded-card bg-surface-2" aria-hidden="true" />
        <section v-else-if="connected.length" class="order-4 flex gap-3 rounded-card bg-mint-soft p-5" data-testid="ai-connected">
          <span class="grid size-9 shrink-0 place-items-center rounded-full bg-mint text-on-color" aria-hidden="true">✓</span>
          <div class="flex flex-col gap-1">
            <h2 class="font-extrabold">{{ $t('aiBuild.connectedTitle', { names: connectedNames }) }}</h2>
            <p class="text-sm">{{ $t('aiBuild.connectedBody') }}</p>
          </div>
        </section>
        <section v-else class="order-4 flex flex-col gap-3 rounded-card bg-sky-soft p-5" data-testid="ai-not-connected">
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
                <NuxtLink :to="localePath('/settings')" class="font-bold text-sky underline underline-offset-2" data-testid="ai-settings-link">{{ $t('aiBuild.settingsLink') }}</NuxtLink>
              </template>
            </i18n-t>
          </p>
          <p class="text-sm">
            <i18n-t keypath="aiBuild.notConnectedPaste" scope="global">
              <template #paste>
                <NuxtLink :to="localePath('/tracks/new?start=paste')" class="font-bold text-sky underline underline-offset-2" data-testid="ai-paste-link">{{ $t('editor.start.paste') }}</NuxtLink>
              </template>
            </i18n-t>
          </p>
          <p v-if="mode === 'demo'" class="rounded-xl bg-sun-soft px-3 py-2 text-[13px] font-semibold" data-testid="ai-demo">{{ $t('settings.ai.demo') }}</p>
          <span class="sr-only" role="status">{{ mcpCopied ? $t('settings.ai.copied') : '' }}</span>
        </section>
      </div>

      <!-- 2. Live preview -->
      <section class="order-2 flex flex-col gap-3 rounded-card bg-surface p-5 shadow-soft lg:sticky lg:top-4" :aria-labelledby="previewHeadingId">
        <div class="flex items-center justify-between gap-2">
          <h2 :id="previewHeadingId" class="font-extrabold">{{ $t('aiBuild.preview') }}</h2>
          <span class="num text-[12px] text-muted" data-testid="ai-preview-size">{{ $t('aiBuild.previewSize', { count: promptLength.toLocaleString(locale) }) }}</span>
        </div>
        <div class="relative">
          <div
            id="ai-preview" tabindex="0" :aria-label="$t('aiBuild.preview')"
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
    </div>
  </div>
</template>

<script setup lang="ts">
import tplEn from '~~/shared/prompts/build-trail.en.md?raw'
import tplPt from '~~/shared/prompts/build-trail.pt-BR.md?raw'
import {
  PROMPT_LIMITS, aiLink, buildTrailPrompt, cleanAnswer, mcpUrlFor, type AiTarget, type PromptLocale,
} from '~~/shared/utils/build-trail-prompt'

const TEMPLATES: Record<PromptLocale, string> = { 'en': tplEn, 'pt-BR': tplPt }
const AI_ORDER: AiTarget[] = ['claude', 'chatgpt']

const { t, locale } = useI18n()
const localePath = useLocalePath()
const config = useRuntimeConfig()
const { mode } = useSession()
useHead({ title: () => t('aiBuild.title') })

// Kept in shared state so switching language (a new route) keeps the answers.
const draft = useState('ai-build-draft', () => ({ goal: '', about: '' }))
const goalLength = computed(() => [...draft.value.goal].length)
const aboutLength = computed(() => [...draft.value.about].length)

const promptLocale = computed<PromptLocale>(() => (locale.value === 'pt-BR' ? 'pt-BR' : 'en'))
const siteUrl = computed(() => config.public.siteUrl)
const mcpUrl = computed(() => mcpUrlFor(siteUrl.value))
const ready = computed(() => !!cleanAnswer(draft.value.goal, PROMPT_LIMITS.goal))

const goalPlaceholder = computed(() => `[${t('aiBuild.previewGoal')}]`)
const goalValue = computed(() => cleanAnswer(draft.value.goal, PROMPT_LIMITS.goal))
const aboutValue = computed(() => cleanAnswer(draft.value.about, PROMPT_LIMITS.about))

/** What gets copied and sent: only once there is a goal. */
const prompt = computed(() => buildTrailPrompt(TEMPLATES[promptLocale.value], {
  goal: draft.value.goal, about: draft.value.about, locale: promptLocale.value, siteUrl: siteUrl.value,
}))
/** What the preview shows: the same, with a placeholder where the goal goes until one is typed. */
const previewText = computed(() => buildTrailPrompt(TEMPLATES[promptLocale.value], {
  goal: goalValue.value || goalPlaceholder.value, about: draft.value.about, locale: promptLocale.value, siteUrl: siteUrl.value,
}))
const promptLength = computed(() => [...previewText.value].length)

/** The preview split so the person's own words stand out. */
const segments = computed(() => {
  const text = previewText.value
  const marks = [
    { value: goalValue.value || goalPlaceholder.value, placeholder: !goalValue.value },
    { value: aboutValue.value, placeholder: false },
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

// ---- copy ----
const copied = ref(false)
const copyFailed = ref(false)
const pasteHint = ref(false)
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

async function copyPrompt(): Promise<boolean> {
  if (!ready.value) return false
  const ok = await writeClipboard(prompt.value)
  copyFailed.value = !ok
  copied.value = ok
  clearTimeout(copiedTimer)
  if (ok) copiedTimer = setTimeout(() => (copied.value = false), 2500)
  return ok
}

/** Too long for a link: the button opens the site, and the prompt goes to the clipboard to paste. */
function onOpen(ai: AiTarget) {
  if (links.value[ai].prefilled) return
  copyPrompt().then((ok) => {
    pasteHint.value = ok
  })
}
watch(prompt, () => (pasteHint.value = false))

const mcpCopied = ref(false)
let mcpTimer: ReturnType<typeof setTimeout> | undefined
async function copyMcp() {
  if (await writeClipboard(mcpUrl.value)) {
    mcpCopied.value = true
    clearTimeout(mcpTimer)
    mcpTimer = setTimeout(() => (mcpCopied.value = false), 2000)
  }
}

// ---- connected AI apps (the same source as Settings › Connected AI apps) ----
/** null while loading; names of the apps with access. */
const connected = ref<string[] | null>(null)
const connectedNames = computed(() => (connected.value ?? []).map(n => n || t('settings.ai.unnamed')).join(', '))
onMounted(async () => {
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

// ---- dictation (Web Speech API; the audio goes only to the browser's own speech service) ----
interface SpeechResultLike { isFinal: boolean, 0: { transcript: string } }
interface SpeechEventLike { resultIndex: number, results: ArrayLike<SpeechResultLike> }
interface Recognition {
  lang: string
  continuous: boolean
  interimResults: boolean
  start: () => void
  stop: () => void
  abort: () => void
  onresult: ((e: SpeechEventLike) => void) | null
  onerror: ((e: { error: string }) => void) | null
  onend: (() => void) | null
}
type RecognitionCtor = new () => Recognition

type MicError = 'denied' | 'noSpeech' | 'network' | 'generic'

const speechSupported = ref(false)
const listening = ref(false)
const interim = ref('')
const micError = ref<MicError | ''>('')
const target = ref<'goal' | 'about'>('goal')
const goalEl = ref<HTMLTextAreaElement | null>(null)
const aboutEl = ref<HTMLTextAreaElement | null>(null)
let recognition: Recognition | null = null

function speechCtor(): RecognitionCtor | null {
  const w = window as unknown as { SpeechRecognition?: RecognitionCtor, webkitSpeechRecognition?: RecognitionCtor }
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null
}
onMounted(() => {
  speechSupported.value = !!speechCtor()
})

function append(field: 'goal' | 'about', words: string) {
  const current = draft.value[field]
  const joined = current && !/\s$/.test(current) ? `${current} ${words.trim()}` : `${current}${words.trim()}`
  draft.value[field] = [...joined].slice(0, PROMPT_LIMITS[field]).join('')
}

function toggleDictation() {
  if (listening.value) {
    recognition?.stop()
    return
  }
  const Ctor = speechCtor()
  if (!Ctor) return
  micError.value = ''
  interim.value = ''
  const field = target.value
  ;(field === 'goal' ? goalEl : aboutEl).value?.focus()
  const rec = new Ctor()
  rec.lang = promptLocale.value === 'pt-BR' ? 'pt-BR' : 'en-US'
  rec.continuous = true
  rec.interimResults = true
  rec.onresult = (e) => {
    let pending = ''
    for (let i = e.resultIndex; i < e.results.length; i++) {
      const r = e.results[i]!
      if (r.isFinal) append(field, r[0].transcript)
      else pending += r[0].transcript
    }
    interim.value = pending.trim()
  }
  rec.onerror = (e) => {
    micError.value = e.error === 'not-allowed' || e.error === 'service-not-allowed'
      ? 'denied'
      : e.error === 'no-speech' ? 'noSpeech' : e.error === 'network' ? 'network' : e.error === 'aborted' ? '' : 'generic'
  }
  rec.onend = () => {
    listening.value = false
    interim.value = ''
    recognition = null
  }
  try {
    rec.start()
    recognition = rec
    listening.value = true
  }
  catch {
    micError.value = 'generic'
  }
}

onBeforeUnmount(() => {
  recognition?.abort()
  clearTimeout(copiedTimer)
  clearTimeout(mcpTimer)
})
</script>
