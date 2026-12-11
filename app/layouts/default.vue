<template>
  <div class="min-h-screen px-4 pb-16 lg:px-8">
    <header class="mx-auto flex max-w-[1360px] flex-wrap items-center justify-between gap-x-2 gap-y-3 py-4 sm:gap-3">
      <div class="flex items-center gap-2">
        <NuxtLink :to="localePath(loggedIn ? '/tracks' : '/')" data-testid="nav-home">
          <UiAppLogo />
        </NuxtLink>
        <span v-if="mode === 'demo' && loggedIn" class="rounded-full bg-sun-soft px-2 py-0.5 text-[11px] font-bold uppercase tracking-wider text-sun" data-testid="demo-badge">{{ $t('nav.demoBadge') }}</span>
      </div>
      <!-- The tabs get their own row below lg (inline they pushed the right group onto a second line
           between ~640 and 800px) and never wrap: on the narrowest phones they tighten, then scroll. -->
      <nav v-if="loggedIn" class="no-scrollbar order-3 flex w-full justify-between gap-0 overflow-x-auto min-[360px]:gap-0.5 rounded-full bg-surface-2 p-1 min-[400px]:justify-center min-[400px]:gap-1 lg:order-none lg:w-auto" data-testid="nav-main">
        <NuxtLink
          v-for="item in items"
          :key="item.to"
          :to="localePath(item.to)"
          class="shrink-0 whitespace-nowrap rounded-full px-1.5 py-1.5 text-[12px] min-[360px]:px-2 font-semibold text-muted hover:text-ink min-[400px]:px-3.5 min-[400px]:text-[13px]"
          active-class="bg-surface text-ink! shadow-sm"
          :data-testid="`nav-${item.id}`"
        >
          {{ $t(item.label) }}
          <ClientOnly>
            <span
              v-if="item.id === 'tracks' && collabTotal"
              class="num ml-1 inline-grid min-w-5 place-items-center rounded-full bg-coral px-1.5 text-[11px] font-extrabold leading-5 text-white"
              data-testid="nav-collab-badge"
            >
              <span class="sr-only">{{ $t('collab.navBadge', { count: collabTotal }, collabTotal) }}</span><span aria-hidden="true">{{ collabTotal }}</span>
            </span>
          </ClientOnly>
        </NuxtLink>
      </nav>
      <div class="flex items-center gap-1 sm:gap-2">
        <NuxtLink
          v-for="l in otherLocales"
          :key="l.code"
          :to="switchLocalePath(l.code)"
          :lang="l.language"
          class="rounded-full px-2 py-1.5 text-[13px] font-semibold text-muted hover:bg-surface sm:px-3"
          data-testid="locale-switch"
        >
          <!-- On a phone the short code (EN/PT) leaves room for the lamp and the bell; the full name stays for screen readers. -->
          <span class="sm:hidden" aria-hidden="true">{{ l.code.split('-')[0]!.toUpperCase() }}</span>
          <span class="max-sm:sr-only">{{ l.name }}</span>
        </NuxtLink>
        <!-- Ideas & bugs beside the bell (docs/spec-ideas.md, I29): same button, a lamp. -->
        <ClientOnly>
          <NuxtLink
            v-if="loggedIn"
            :to="localePath('/ideas')"
            class="grid size-10 place-items-center rounded-full text-ink hover:bg-surface"
            :class="{ 'bg-surface shadow-sm': onIdeas }"
            :aria-label="$t('ideas.navLink')"
            :title="$t('ideas.navLink')"
            :aria-current="onIdeas ? 'page' : undefined"
            data-testid="header-ideas"
          >
            <svg viewBox="0 0 24 24" class="size-[22px]" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="M15 14c.2-1 .7-1.7 1.5-2.5 1-.9 1.5-2.2 1.5-3.5A6 6 0 0 0 6 8c0 1 .2 2.2 1.5 3.5.7.7 1.3 1.5 1.5 2.5" />
              <path d="M9 18h6" />
              <path d="M10 22h4" />
            </svg>
          </NuxtLink>
        </ClientOnly>
        <ClientOnly>
          <NotifBell v-if="loggedIn" />
        </ClientOnly>
        <ClientOnly>
          <NuxtLink v-if="loggedIn && me" :to="localePath(`/u/${me.handle}`)" :aria-label="$t('nav.profile')" data-testid="nav-profile">
            <UiAvatar :profile="me" />
          </NuxtLink>
        </ClientOnly>
      </div>
    </header>
    <main class="mx-auto max-w-[1360px]">
      <slot />
    </main>
    <footer class="mx-auto mt-16 flex max-w-[1360px] flex-wrap justify-center gap-4 text-[13px] font-semibold text-muted" data-testid="footer">
      <NuxtLink v-if="loggedIn" :to="localePath('/ideas')" class="hover:text-ink" data-testid="footer-ideas">💡 {{ $t('ideas.navLink') }}</NuxtLink>
      <NuxtLink :to="localePath('/privacidade')" class="hover:text-ink" data-testid="footer-privacy">{{ $t('legal.privacy.title') }}</NuxtLink>
      <NuxtLink :to="localePath('/termos')" class="hover:text-ink" data-testid="footer-terms">{{ $t('legal.terms.title') }}</NuxtLink>
      <!-- Studio signature, as on the other Battoni Dev sites: the mark goes inside the link. -->
      <a href="https://battoni.dev" target="_blank" rel="noopener" class="inline-flex items-center gap-[7px] hover:text-ink" data-testid="footer-battoni">
        <UiBattoniMark class="h-[1.05em] w-[0.875em] shrink-0 text-[#c0e021]" />
        <span>{{ $t('footer.engineered') }}</span>
      </a>
    </footer>
  </div>
</template>

<script setup lang="ts">
import { NOTIFICATION_LIMITS } from '~~/shared/utils/notifications'

const { mode, loggedIn, me, loadMe } = useSession()
const localePath = useLocalePath()
const switchLocalePath = useSwitchLocalePath()
const { locale, locales } = useI18n()

const items = [
  { id: 'tracks', to: '/tracks', label: 'nav.myTracks' },
  { id: 'explore', to: '/explore', label: 'nav.explore' },
  { id: 'friends', to: '/friends', label: 'nav.friends' },
  { id: 'settings', to: '/settings', label: 'nav.settings' },
]

const otherLocales = computed(() => locales.value.filter(l => l.code !== locale.value))

// Invites and suggestions waiting on me (docs/spec-ai-trails.md, C16) and the bell's unread
// count (docs/spec-notifications.md, N7), refreshed together: on navigation, when the window
// gets focus again, and every 60 s while the tab is visible.
const { total: collabTotal, refresh: refreshBadges, clear: clearBadges } = useCollabBadges()
const { refresh: refreshNotifications, clear: clearNotifications } = useNotifications()
const route = useRoute()
const onIdeas = computed(() => {
  const base = localePath('/ideas')
  return route.path === base || route.path.startsWith(`${base}/`)
})

function refreshCounters() {
  if (!loggedIn.value) return
  refreshBadges()
  refreshNotifications()
}

let poll: ReturnType<typeof setInterval> | undefined
function onVisible() {
  if (document.visibilityState === 'visible') refreshCounters()
}
onMounted(() => {
  if (loggedIn.value) {
    loadMe().catch(() => {})
    refreshCounters()
  }
  window.addEventListener('focus', refreshCounters)
  document.addEventListener('visibilitychange', onVisible)
  poll = setInterval(() => {
    if (document.visibilityState === 'visible') refreshCounters()
  }, NOTIFICATION_LIMITS.pollSeconds * 1000)
})
onBeforeUnmount(() => {
  window.removeEventListener('focus', refreshCounters)
  document.removeEventListener('visibilitychange', onVisible)
  clearInterval(poll)
})
watch(loggedIn, (v) => {
  if (v) {
    loadMe().catch(() => {})
    refreshCounters()
  }
  else {
    clearBadges()
    clearNotifications()
  }
})
watch(() => route.path, refreshCounters)
</script>
