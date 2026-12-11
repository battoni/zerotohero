<template>
  <div ref="root" class="relative">
    <button
      ref="button"
      type="button"
      class="relative grid size-10 place-items-center rounded-full text-ink hover:bg-surface"
      :class="{ 'bg-surface shadow-sm': open }"
      :aria-label="$t('notifications.bellLabel', { count: unread }, unread)"
      :aria-expanded="open"
      aria-haspopup="dialog"
      :aria-controls="panelId"
      data-testid="nav-bell"
      @click="toggle"
    >
      <svg :key="ring" viewBox="0 0 24 24" class="size-[22px]" :class="{ 'bell-ring': ring > 0 }" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <path d="M6 8a6 6 0 1 1 12 0c0 7 3 9 3 9H3s3-2 3-9" />
        <path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
      </svg>
      <span
        v-if="unread"
        class="num absolute -right-0.5 -top-0.5 grid h-5 min-w-5 place-items-center rounded-full bg-coral px-1 text-[11px] font-extrabold leading-5 text-white ring-2 ring-bg"
        aria-hidden="true"
        data-testid="nav-bell-badge"
      >{{ badgeText(unread) }}</span>
    </button>

    <div v-if="open" class="fixed inset-0 z-40 bg-black/30 sm:hidden" aria-hidden="true" @click="close()" />
    <div
      v-if="open"
      :id="panelId"
      ref="panel"
      role="dialog"
      :aria-labelledby="titleId"
      :aria-modal="sheet ? 'true' : undefined"
      class="fixed inset-x-0 bottom-0 z-50 flex max-h-[80vh] flex-col rounded-t-[28px] bg-surface text-ink shadow-soft sm:absolute sm:inset-x-auto sm:bottom-auto sm:right-0 sm:top-full sm:mt-2 sm:max-h-[min(560px,80vh)] sm:w-[400px] sm:rounded-[24px]"
      data-testid="notif-panel"
      @keydown.esc.stop.prevent="close()"
      @keydown.tab="trapFocus"
    >
      <div class="flex items-center justify-between gap-3 px-5 pb-2 pt-4">
        <h2 :id="titleId" ref="heading" tabindex="-1" class="text-lg font-black outline-none">{{ $t('notifications.title') }}</h2>
        <UiBtn v-if="items?.some(i => !i.read)" size="sm" variant="ghost" data-testid="notif-mark-all" @click="markAll">{{ $t('notifications.markAll') }}</UiBtn>
      </div>
      <div class="min-h-0 flex-1 overflow-y-auto px-2 pb-2">
        <UiState :pending="items === null && !error" :error="error" :rows="3" @retry="load">
          <p v-if="!items?.length" class="px-3 py-8 text-center text-sm text-muted" data-testid="notif-empty">{{ $t('notifications.empty') }}</p>
          <ul v-else class="flex flex-col gap-0.5" data-testid="notif-list">
            <li v-for="n in items" :key="n.id">
              <NotifItem :item="n" @select="select" />
            </li>
          </ul>
        </UiState>
      </div>
      <div class="border-t border-[var(--soft-line)] px-5 py-3 text-center">
        <NuxtLink :to="localePath('/notifications')" class="text-sm font-bold text-violet hover:underline" data-testid="notif-see-all" @click="close(false)">{{ $t('notifications.seeAll') }}</NuxtLink>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import type { AppNotification } from '~~/shared/types/domain'
import { NOTIFICATION_LIMITS, badgeText, notificationLink } from '~~/shared/utils/notifications'

const { unread, refresh } = useNotifications()
const localePath = useLocalePath()
const route = useRoute()
const panelId = useId()
const titleId = useId()
const root = ref<HTMLElement | null>(null)
const button = ref<HTMLButtonElement | null>(null)
const heading = ref<HTMLElement | null>(null)
const panel = ref<HTMLElement | null>(null)
const open = ref(false)
const items = ref<AppNotification[] | null>(null)
const error = ref<unknown>(null)
// Bumped when the count goes up: re-keys the icon so the ring plays once (motion-safe only).
const ring = ref(0)

watch(unread, (now, before) => {
  if (now > before) ring.value += 1
})

async function load() {
  error.value = null
  try {
    items.value = await useRepo().notifications({ limit: NOTIFICATION_LIMITS.panel })
  }
  catch (e) {
    error.value = e
  }
}

// On a phone the panel is a modal sheet over a dimmed page (N11): aria-modal, and Tab stays
// inside it. On a computer it is a popover, and Tab may leave it.
const SHEET_QUERY = '(max-width: 639.98px)'
const sheet = ref(false)
const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])'

function trapFocus(e: KeyboardEvent) {
  if (!sheet.value || !panel.value) return
  const items = [...panel.value.querySelectorAll<HTMLElement>(FOCUSABLE)]
  if (!items.length) return
  const first = items[0]!
  const last = items.at(-1)!
  const active = document.activeElement
  if (e.shiftKey && (active === first || !panel.value.contains(active) || active === heading.value)) {
    e.preventDefault()
    last.focus()
  }
  else if (!e.shiftKey && active === last) {
    e.preventDefault()
    first.focus()
  }
}

function toggle() {
  if (open.value) close()
  else {
    sheet.value = typeof window.matchMedia === 'function' && window.matchMedia(SHEET_QUERY).matches
    open.value = true
    items.value = null
    load()
    nextTick(() => heading.value?.focus())
  }
}

function close(returnFocus = true) {
  if (!open.value) return
  open.value = false
  if (returnFocus) nextTick(() => button.value?.focus())
}

// An item with a link navigates (focus goes with the page); one without (a hidden trail, a
// reserved kind) only marks read, so focus returns to the bell.
async function select(n: AppNotification) {
  close(!notificationLink(n))
  if (n.read) return
  n.read = true
  await useRepo().markNotificationsRead([n.id]).catch(() => {})
  refresh()
}

async function markAll() {
  for (const n of items.value ?? []) n.read = true
  await useRepo().markNotificationsRead().catch(() => {})
  refresh()
}

// Clicking outside the panel (desktop popover) closes it, as does leaving the page.
function onPointer(e: PointerEvent) {
  if (open.value && root.value && !root.value.contains(e.target as Node)) close(false)
}
onMounted(() => document.addEventListener('pointerdown', onPointer))
onBeforeUnmount(() => document.removeEventListener('pointerdown', onPointer))
watch(() => route.fullPath, () => close(false))
</script>
