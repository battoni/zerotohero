<template>
  <div class="flex flex-col gap-5 pt-4">
    <div class="flex flex-wrap items-center justify-between gap-3">
      <h1 class="text-3xl font-black">{{ $t('notifications.title') }}</h1>
      <UiBtn v-if="items?.some(i => !i.read)" size="sm" variant="soft" :disabled="busy" data-testid="notif-page-mark-all" @click="markAll">{{ $t('notifications.markAll') }}</UiBtn>
    </div>
    <div class="flex w-fit gap-1 rounded-full bg-surface-2 p-1" role="group" :aria-label="$t('notifications.filterLabel')" data-testid="notif-filter">
      <button
        v-for="f in filters"
        :key="f"
        type="button"
        class="rounded-full px-3.5 py-1.5 text-[13px] font-semibold text-muted hover:text-ink"
        :class="{ 'bg-surface text-ink! shadow-sm': filter === f }"
        :aria-pressed="filter === f"
        :data-testid="`notif-filter-${f}`"
        @click="setFilter(f)"
      >
        {{ $t(`notifications.filter.${f}`) }}
      </button>
    </div>
    <section class="flex flex-col gap-2 rounded-card bg-surface p-3 shadow-soft sm:p-4">
      <UiState :pending="items === null && !error" :error="error" @retry="reload">
        <p v-if="!items?.length" class="px-3 py-10 text-center text-muted" data-testid="notif-page-empty">
          {{ filter === 'unread' ? $t('notifications.emptyUnread') : $t('notifications.empty') }}
        </p>
        <ul v-else class="flex flex-col gap-0.5" data-testid="notif-page-list">
          <li v-for="n in items" :key="n.id">
            <NotifItem :item="n" @select="select" />
          </li>
        </ul>
        <UiBtn v-if="cursor" variant="soft" size="sm" class="self-center" :disabled="busy" data-testid="notif-more" @click="more">
          {{ $t('notifications.more') }}
        </UiBtn>
      </UiState>
    </section>
  </div>
</template>

<script setup lang="ts">
import type { AppNotification, NotificationCursor } from '~~/shared/types/domain'
import { NOTIFICATION_LIMITS, nextCursor } from '~~/shared/utils/notifications'

type Filter = 'unread' | 'all'
const filters: Filter[] = ['all', 'unread']
const { t } = useI18n()
useHead({ title: () => t('notifications.title') })
const { refresh: refreshCount } = useNotifications()

const filter = ref<Filter>('all')
const items = ref<AppNotification[] | null>(null)
const cursor = ref<NotificationCursor | null>(null)
const error = ref<unknown>(null)
const busy = ref(false)
let seq = 0

async function fetchPage(before: NotificationCursor | null) {
  const limit = NOTIFICATION_LIMITS.page
  const page = await useRepo().notifications({ unreadOnly: filter.value === 'unread', before, limit })
  return { page, next: nextCursor(page, limit) }
}

async function reload() {
  const mine = ++seq
  error.value = null
  items.value = null
  cursor.value = null
  try {
    const { page, next } = await fetchPage(null)
    if (mine !== seq) return
    items.value = page
    cursor.value = next
  }
  catch (e) {
    if (mine === seq) error.value = e
  }
}

async function more() {
  if (busy.value || !cursor.value) return
  busy.value = true
  const mine = seq
  try {
    const { page, next } = await fetchPage(cursor.value)
    if (mine !== seq) return
    items.value = [...(items.value ?? []), ...page]
    cursor.value = next
  }
  catch (e) {
    error.value = e
  }
  finally {
    busy.value = false
  }
}

function setFilter(f: Filter) {
  if (filter.value === f) return
  filter.value = f
  reload()
}

async function select(n: AppNotification) {
  if (n.read) return
  n.read = true
  await useRepo().markNotificationsRead([n.id]).catch(() => {})
  refreshCount()
}

async function markAll() {
  busy.value = true
  try {
    await useRepo().markNotificationsRead()
    for (const n of items.value ?? []) n.read = true
    refreshCount()
  }
  catch {
    // The list stays as it was; the next refresh shows the truth.
  }
  finally {
    busy.value = false
  }
}

onMounted(reload)
</script>
