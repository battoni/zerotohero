<template>
  <div class="flex max-w-2xl flex-col gap-5 pt-4">
    <h1 class="text-3xl font-black">{{ $t('settings.title') }}</h1>

    <section class="flex flex-col gap-3 rounded-card bg-surface p-5 shadow-soft">
      <h2 class="font-extrabold">{{ $t('settings.language') }}</h2>
      <div class="flex gap-2" role="radiogroup" :aria-label="$t('settings.language')">
        <button
          v-for="l in locales" :key="l.code" type="button" role="radio"
          class="rounded-full px-4 py-2 text-sm font-semibold"
          :class="l.code === locale ? 'bg-violet text-on-color' : 'bg-surface-2 text-muted'"
          :aria-checked="l.code === locale"
          :data-testid="`settings-locale-${l.code}`"
          @click="changeLocale(l.code as Locale)"
        >
          {{ l.name }}
        </button>
      </div>
    </section>

    <form class="flex flex-col gap-3 rounded-card bg-surface p-5 shadow-soft" novalidate @submit.prevent="saveProfile">
      <h2 class="font-extrabold">{{ $t('settings.profile') }}</h2>
      <div class="flex flex-col gap-1.5">
        <label class="label" for="settings-handle">{{ $t('welcome.handle') }}</label>
        <input
          id="settings-handle" v-model="handle" class="field" maxlength="20"
          :aria-invalid="handleError || undefined" :aria-describedby="handleError ? 'settings-handle-hint settings-error' : 'settings-handle-hint'"
          data-testid="settings-handle"
        >
        <span id="settings-handle-hint" class="text-[13px] font-medium text-muted">{{ $t('welcome.handleHint') }}</span>
      </div>
      <label class="label">
        {{ $t('welcome.name') }}
        <input id="settings-name" v-model="name" class="field" maxlength="60" data-testid="settings-name">
      </label>
      <div class="flex flex-col gap-1.5">
        <label class="label" for="settings-about">
          <span class="flex items-baseline justify-between gap-2">
            <span class="text-ink">{{ $t('settings.aboutMe') }}</span>
            <span class="num text-[12px] font-medium" aria-hidden="true" data-testid="settings-about-count">{{ [...aboutMe].length.toLocaleString(locale) }}/{{ BUILD_LIMITS.aboutMe.toLocaleString(locale) }}</span>
          </span>
        </label>
        <textarea
          id="settings-about" v-model="aboutMe" rows="4" class="field" :maxlength="BUILD_LIMITS.aboutMe"
          aria-describedby="settings-about-hint" :placeholder="$t('settings.aboutMePlaceholder')" data-testid="settings-about"
        />
        <span id="settings-about-hint" class="text-[13px] font-medium text-muted">{{ $t('settings.aboutMeHint') }}</span>
      </div>
      <p v-if="errorKey" id="settings-error" class="rounded-xl bg-coral-soft px-3 py-2 text-sm font-semibold text-coral" role="alert">{{ $t(errorKey) }}</p>
      <div class="flex items-center gap-3">
        <UiBtn type="submit" variant="primary" :disabled="saving" data-testid="settings-save">{{ $t('settings.save') }}</UiBtn>
        <span v-if="saved" class="text-sm font-bold text-mint" role="status">{{ $t('settings.saved') }}</span>
      </div>
    </form>

    <section v-if="mode === 'demo'" class="flex flex-col items-start gap-3 rounded-card bg-surface p-5 shadow-soft">
      <h2 class="font-extrabold">{{ $t('settings.demo') }}</h2>
      <p class="text-muted">{{ $t('settings.demoBody') }}</p>
      <div class="flex items-center gap-3">
        <UiBtn data-testid="settings-demo-reset" @click="confirmReset = true">{{ $t('settings.demoReset') }}</UiBtn>
        <span v-if="resetDone" class="text-sm font-bold text-mint" role="status">{{ $t('settings.demoResetDone') }}</span>
      </div>
      <div class="flex w-full flex-col gap-2 border-t border-line pt-3" role="group" aria-labelledby="demo-as-label" data-testid="settings-demo-as">
        <span id="demo-as-label" class="text-[13px] font-bold text-muted">{{ $t('settings.demoAs') }}</span>
        <p class="text-[13px] text-muted">{{ $t('settings.demoAsBody') }}</p>
        <div class="flex flex-wrap gap-2">
          <button
            v-for="p in DEMO_PERSONAS" :key="p.id" type="button"
            class="flex items-center gap-2 rounded-full py-1 pl-1 pr-3 text-sm font-bold"
            :class="me?.id === p.id ? 'bg-violet text-white' : 'bg-surface-2 hover:bg-violet-soft'"
            :aria-pressed="me?.id === p.id"
            :data-testid="`settings-demo-as-${p.handle}`"
            @click="switchPersona(p.id)"
          >
            <UiAvatar :profile="p" :size="26" />
            {{ p.displayName }}
          </button>
        </div>
      </div>
    </section>

    <SettingsAiApps />

    <section class="flex flex-col items-start gap-3 rounded-card bg-surface p-5 shadow-soft" data-testid="settings-ideas">
      <h2 class="font-extrabold">💡 {{ $t('settings.ideas.title') }}</h2>
      <p class="text-muted">{{ $t('settings.ideas.body') }}</p>
      <div class="flex flex-wrap gap-2">
        <UiBtn variant="primary" size="sm" :to="localePath('/ideas')" data-testid="settings-ideas-open">{{ $t('settings.ideas.open') }}</UiBtn>
        <UiBtn size="sm" :to="localePath({ path: '/ideas/new', query: { type: 'bug' } })" data-testid="settings-ideas-report">🐞 {{ $t('settings.ideas.report') }}</UiBtn>
      </div>
    </section>

    <section class="flex flex-col items-start gap-3 rounded-card bg-surface p-5 shadow-soft">
      <h2 class="font-extrabold">{{ $t('settings.account') }}</h2>
      <UiBtn variant="danger" data-testid="settings-signout" @click="leave">{{ $t('nav.signOut') }}</UiBtn>
    </section>

    <UiConfirm
      :open="confirmReset"
      :title="$t('settings.demoResetTitle')"
      :body="$t('settings.demoResetBody')"
      :confirm-label="$t('settings.demoResetYes')"
      @confirm="resetDemo"
      @cancel="confirmReset = false"
    />
  </div>
</template>

<script setup lang="ts">
import { DEMO_PERSONAS } from '~/repositories/demo'
import type { Locale } from '~~/shared/types/domain'
import { RepoError } from '~/repositories/types'
import { BUILD_LIMITS } from '~~/shared/utils/ai-build'

const repo = useRepo()
const { mode, me, loadMe, signOut } = useSession()
const { locale, locales, setLocale, t } = useI18n()
const localePath = useLocalePath()
useHead({ title: () => t('settings.title') })

const handle = ref('')
const name = ref('')
// The private "About me" (docs/spec-ai-builds.md, B3): its own owner-only table, saved with the profile.
const aboutState = useState(AI_ABOUT_ME, emptyAiAboutMe)
const aboutMe = ref('')
const errorKey = ref('')
const handleError = computed(() => errorKey.value === 'welcome.errorHandle' || errorKey.value === 'welcome.errorTaken')
const saving = ref(false)
const saved = ref(false)
const resetDone = ref(false)
const confirmReset = ref(false)

function fillFrom(p: { handle: string, displayName: string | null } | null) {
  handle.value = p?.handle ?? ''
  name.value = p?.displayName ?? ''
}

onMounted(async () => {
  fillFrom(await loadMe())
  await loadAbout()
})
watch([handle, name, aboutMe], () => (saved.value = false))

async function loadAbout() {
  try {
    const text = await repo.aboutMe()
    aboutMe.value = text
    aboutState.value = { loaded: true, text, saved: text }
  }
  catch {
    // Shown empty; saving still works.
  }
}

async function changeLocale(code: Locale) {
  await setLocale(code)
  try {
    me.value = await repo.updateProfile({ locale: code })
  }
  catch {
    // The cookie already holds the choice; the profile catches up next time.
  }
}

async function saveProfile() {
  errorKey.value = ''
  saved.value = false
  const h = handle.value.trim().toLowerCase()
  if (!/^[a-z0-9_]{3,20}$/.test(h)) {
    errorKey.value = 'welcome.errorHandle'
    document.getElementById('settings-handle')?.focus()
    return
  }
  saving.value = true
  try {
    me.value = await repo.updateProfile({ handle: h, displayName: name.value })
    fillFrom(me.value)
    const text = aboutMe.value.trim()
    if (text !== aboutState.value.saved) {
      try {
        await repo.setAboutMe(text)
        aboutState.value = { loaded: true, text, saved: text }
        aboutMe.value = text
      }
      catch {
        errorKey.value = 'settings.aboutMeError'
        return
      }
    }
    await nextTick()
    saved.value = true
  }
  catch (e) {
    errorKey.value = e instanceof RepoError && e.code === 'handle_taken' ? 'welcome.errorTaken' : 'welcome.errorSave'
  }
  finally {
    saving.value = false
  }
}

async function resetDemo() {
  confirmReset.value = false
  useDemoRepo().reset()
  fillFrom(await loadMe(true))
  clearNuxtData()
  resetDone.value = true
}

// Demo only: see a collaborative trail from the other side (docs/spec-ai-trails.md, C20).
async function switchPersona(id: string) {
  useDemoRepo().switchUser(id)
  fillFrom(await loadMe(true))
  await loadAbout()
  clearNuxtData()
  useCollabBadges().refresh()
}

async function leave() {
  await signOut()
  await navigateTo(localePath('/'))
}
</script>
