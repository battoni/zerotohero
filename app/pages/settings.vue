<template>
  <div class="flex flex-col gap-5 pt-4">
    <h1 class="text-3xl font-black">{{ $t('settings.title') }}</h1>

    <!-- One section at a time, chosen by the tabs and kept in the URL (?tab=…); see docs/spec-mvp.md, Ajustes. -->
    <div class="grid gap-5 lg:grid-cols-[232px_minmax(0,1fr)] lg:items-start lg:gap-8">
      <div class="min-w-0 lg:sticky lg:top-6">
        <div
          ref="tablist"
          role="tablist"
          :aria-label="$t('settings.nav.label')"
          :aria-orientation="vertical ? 'vertical' : undefined"
          class="flex h-[var(--control-h)] w-fit max-w-full gap-1 overflow-x-auto rounded-full bg-surface-2 p-1 lg:h-auto lg:w-full lg:flex-col lg:overflow-visible lg:rounded-card lg:bg-surface lg:p-2 lg:shadow-soft"
          data-testid="settings-nav"
          @keydown="onKeydown"
        >
          <button
            v-for="item in tabs"
            :id="`settings-tab-${item}`"
            :key="item"
            type="button"
            role="tab"
            class="flex shrink-0 items-center gap-2 whitespace-nowrap rounded-full px-4 text-[13px] font-semibold text-muted transition-colors hover:text-ink focus-visible:outline-offset-[-3px] lg:rounded-xl lg:px-3 lg:py-2.5 lg:text-sm"
            :class="item === tab ? 'bg-surface text-ink! shadow-sm lg:bg-violet-soft lg:text-violet! lg:shadow-none' : 'lg:hover:bg-surface-2'"
            :aria-selected="item === tab"
            :aria-controls="`settings-panel-${item}`"
            :tabindex="item === tab ? 0 : -1"
            :data-testid="`settings-nav-${item}`"
            @click="select(item)"
          >
            <svg viewBox="0 0 24 24" class="size-[18px] shrink-0" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <template v-if="item === 'profile'">
                <circle cx="12" cy="8" r="4" />
                <path d="M4 21a8 8 0 0 1 16 0" />
              </template>
              <template v-else-if="item === 'account'">
                <rect x="3" y="5" width="18" height="14" rx="3" />
                <circle cx="9" cy="12" r="2" />
                <path d="M14 10h4M14 14h3" />
              </template>
              <template v-else-if="item === 'ai'">
                <path d="M11 3l1.8 4.7 4.7 1.8-4.7 1.8L11 16l-1.8-4.7L4.5 9.5l4.7-1.8z" />
                <path d="M18.5 14l.8 2.2 2.2.8-2.2.8-.8 2.2-.8-2.2-2.2-.8 2.2-.8z" />
              </template>
              <template v-else>
                <circle cx="12" cy="12" r="9" />
                <path d="M10 8.5v7l6-3.5z" />
              </template>
            </svg>
            {{ $t(`settings.nav.${item}`) }}
          </button>
        </div>
      </div>

      <div class="min-w-0">
        <div
          v-show="tab === 'profile'"
          id="settings-panel-profile"
          role="tabpanel"
          aria-labelledby="settings-tab-profile"
          data-testid="settings-panel-profile"
        >
          <form class="flex flex-col gap-4 rounded-card bg-surface p-5 shadow-soft lg:p-6" novalidate @submit.prevent="saveProfile">
            <h2 class="font-extrabold">{{ $t('settings.profile') }}</h2>
            <div class="grid gap-4 lg:grid-cols-2 lg:gap-6">
              <div class="flex flex-col gap-3">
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
              </div>
              <div class="flex flex-col gap-1.5">
                <label class="label max-w-[550px]" for="settings-about">
                  <span class="flex items-baseline justify-between gap-2">
                    <span class="text-ink">{{ $t('settings.aboutMe') }}</span>
                    <span class="num text-[12px] font-medium" aria-hidden="true" data-testid="settings-about-count">{{ [...aboutMe].length.toLocaleString(locale) }}/{{ BUILD_LIMITS.aboutMe.toLocaleString(locale) }}</span>
                  </span>
                </label>
                <textarea
                  id="settings-about" v-model="aboutMe" rows="5" class="field" :maxlength="BUILD_LIMITS.aboutMe"
                  aria-describedby="settings-about-hint" :placeholder="$t('settings.aboutMePlaceholder')" data-testid="settings-about"
                />
                <span id="settings-about-hint" class="max-w-[550px] text-[13px] font-medium text-muted">{{ $t('settings.aboutMeHint') }}</span>
              </div>
            </div>
            <p v-if="errorKey" id="settings-error" class="rounded-xl bg-coral-soft px-3 py-2 text-sm font-semibold text-coral" role="alert">{{ $t(errorKey) }}</p>
            <div class="flex items-center gap-3">
              <UiBtn type="submit" variant="primary" :disabled="saving" data-testid="settings-save">{{ $t('settings.save') }}</UiBtn>
              <span v-if="saved" class="text-sm font-bold text-mint" role="status">{{ $t('settings.saved') }}</span>
            </div>
          </form>
        </div>

        <div
          v-show="tab === 'account'"
          id="settings-panel-account"
          role="tabpanel"
          aria-labelledby="settings-tab-account"
          class="grid gap-5 lg:grid-cols-2 lg:items-start"
          data-testid="settings-panel-account"
        >
          <section class="flex flex-col gap-3 rounded-card bg-surface p-5 shadow-soft lg:p-6">
            <h2 class="font-extrabold">{{ $t('settings.language') }}</h2>
            <p class="text-sm text-muted">{{ $t('settings.languageBody') }}</p>
            <div class="flex flex-wrap gap-2" role="radiogroup" :aria-label="$t('settings.language')">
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

          <section class="flex flex-col items-start gap-3 rounded-card bg-surface p-5 shadow-soft lg:p-6">
            <h2 class="font-extrabold">{{ $t('settings.account') }}</h2>
            <p class="text-sm text-muted">{{ $t('settings.accountBody') }}</p>
            <UiBtn variant="danger" data-testid="settings-signout" @click="leave">{{ $t('nav.signOut') }}</UiBtn>
          </section>
        </div>

        <div
          v-show="tab === 'ai'"
          id="settings-panel-ai"
          role="tabpanel"
          aria-labelledby="settings-tab-ai"
          data-testid="settings-panel-ai"
        >
          <SettingsAiApps />
        </div>

        <div
          v-if="mode === 'demo'"
          v-show="tab === 'demo'"
          id="settings-panel-demo"
          role="tabpanel"
          aria-labelledby="settings-tab-demo"
          class="grid gap-5 lg:grid-cols-2 lg:items-start"
          data-testid="settings-panel-demo"
        >
          <section class="flex flex-col items-start gap-3 rounded-card bg-surface p-5 shadow-soft lg:p-6">
            <h2 class="font-extrabold">{{ $t('settings.demo') }}</h2>
            <p class="text-sm text-muted">{{ $t('settings.demoBody') }}</p>
            <div class="flex items-center gap-3">
              <UiBtn data-testid="settings-demo-reset" @click="confirmReset = true">{{ $t('settings.demoReset') }}</UiBtn>
              <span v-if="resetDone" class="text-sm font-bold text-mint" role="status">{{ $t('settings.demoResetDone') }}</span>
            </div>
          </section>
          <section class="flex flex-col gap-3 rounded-card bg-surface p-5 shadow-soft lg:p-6" aria-labelledby="demo-as-label" data-testid="settings-demo-as">
            <h2 id="demo-as-label" class="font-extrabold">{{ $t('settings.demoAs') }}</h2>
            <p class="text-sm text-muted">{{ $t('settings.demoAsBody') }}</p>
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
          </section>
        </div>
      </div>
    </div>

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

// Sections as tabs, one panel at a time, kept in the URL: /settings is Profile, /settings?tab=ai
// and so on, so links, reload and back/forward land on the same tab (docs/spec-mvp.md, Ajustes).
type SettingsTab = 'profile' | 'account' | 'ai' | 'demo'
const route = useRoute()
const router = useRouter()
const tabs = computed<SettingsTab[]>(() => (mode === 'demo' ? ['profile', 'account', 'ai', 'demo'] : ['profile', 'account', 'ai']))
const tab = computed<SettingsTab>(() => {
  const q = route.query.tab
  return typeof q === 'string' && (tabs.value as string[]).includes(q) ? q as SettingsTab : 'profile'
})
const tablist = ref<HTMLElement | null>(null)
// The bar is vertical beside the panels on a computer and a scrolling row above them below
// 1024px; the attribute follows after mount, so the server HTML never disagrees with it.
const vertical = ref(false)
let wide: MediaQueryList | undefined
const onWide = () => (vertical.value = !!wide?.matches)

function select(next: SettingsTab, how: 'push' | 'replace' = 'push') {
  if (next === tab.value) return
  const query = { ...route.query }
  if (next === 'profile') delete query.tab
  else query.tab = next
  router[how]({ query })
}

// Arrows (either axis, since the bar turns), Home and End move and open the tab (automatic
// activation); arrows replace the history entry so Back does not walk through every tab.
function onKeydown(e: KeyboardEvent) {
  const list = tabs.value
  const i = list.indexOf(tab.value)
  const next = {
    ArrowRight: list[(i + 1) % list.length],
    ArrowDown: list[(i + 1) % list.length],
    ArrowLeft: list[(i - 1 + list.length) % list.length],
    ArrowUp: list[(i - 1 + list.length) % list.length],
    Home: list[0],
    End: list.at(-1),
  }[e.key]
  if (!next) return
  e.preventDefault()
  select(next, 'replace')
  nextTick(() => document.getElementById(`settings-tab-${next}`)?.focus())
}

// Centers the chosen pill in the scrolling row (nothing to do in the sidebar). Scrolls the row
// only, never the page.
function revealTab(smooth: boolean) {
  const list = tablist.value
  const el = list?.querySelector<HTMLElement>('[aria-selected="true"]')
  if (!list || !el || list.scrollWidth <= list.clientWidth) return
  const left = list.scrollLeft + el.getBoundingClientRect().left - list.getBoundingClientRect().left - (list.clientWidth - el.offsetWidth) / 2
  const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
  list.scrollTo?.({ left, behavior: smooth && !reduce ? 'smooth' : 'auto' })
}
watch(tab, () => nextTick(() => revealTab(true)))
onMounted(() => {
  wide = window.matchMedia?.('(min-width: 1024px)')
  onWide()
  wide?.addEventListener('change', onWide)
  revealTab(false)
})
onBeforeUnmount(() => wide?.removeEventListener('change', onWide))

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
