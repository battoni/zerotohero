<template>
  <component
    :is="link ? NuxtLink : 'button'"
    :to="link ? localePath(link) : undefined"
    :type="link ? undefined : 'button'"
    class="flex w-full items-start gap-3 rounded-2xl px-3 py-2.5 text-left text-sm transition-colors hover:bg-surface-2 focus-visible:bg-surface-2"
    :class="{ 'bg-violet-soft/60': !item.read }"
    :data-testid="`notif-${item.id}`"
    :data-kind="item.kind"
    :data-read="item.read"
    @click="emit('select', item)"
  >
    <UiAvatar v-if="item.actor" :profile="item.actor" :size="36" />
    <span v-else class="grid size-9 shrink-0 place-items-center rounded-full bg-sun-soft text-base" aria-hidden="true">{{ icon }}</span>
    <span class="flex min-w-0 flex-1 flex-col gap-0.5">
      <i18n-t :keypath="`notifications.kind.${key}`" scope="global" tag="span" class="leading-snug" :plural="item.count">
        <template #actor><b>{{ actorText }}</b></template>
        <template #track><span class="font-semibold" data-testid="notif-track">{{ trackText }}</span></template>
        <template #subject><span class="font-semibold">“{{ item.subject }}”</span></template>
        <template #count>{{ item.count }}</template>
        <template #status><span class="font-semibold">{{ item.idea ? $t(`ideas.status.${item.idea.status}`) : '' }}</span></template>
      </i18n-t>
      <span v-if="item.message" class="line-clamp-3 text-[13px] italic text-muted" data-testid="notif-message">“{{ item.message }}”</span>
      <span class="text-xs text-muted"><time :datetime="item.at">{{ relativeTime(item.at, locale) }}</time></span>
    </span>
    <span v-if="!item.read" class="mt-1.5 size-2.5 shrink-0 rounded-full bg-coral" data-testid="notif-unread-dot">
      <span class="sr-only">{{ $t('notifications.unread') }}</span>
    </span>
  </component>
</template>

<script setup lang="ts">
import type { AppNotification } from '~~/shared/types/domain'
import { COURSE_KINDS, notificationKey, notificationLink } from '~~/shared/utils/notifications'
import { NuxtLink } from '#components'

const props = defineProps<{ item: AppNotification }>()
const emit = defineEmits<{ select: [item: AppNotification] }>()
const localePath = useLocalePath()
const { t, locale } = useI18n()

const key = computed(() => notificationKey(props.item))
const link = computed(() => notificationLink(props.item))
const icon = computed(() => ({ milestone_overdue: '⏰', trail_stale: '🌱', idea_status: '💡', idea_reply: '💡' } as Record<string, string>)[props.item.kind] ?? '🔔')
const actorText = computed(() => {
  const a = props.item.actor
  if (!a) return ''
  const name = a.displayName || a.handle
  const others = props.item.actorCount - 1
  return others > 0 ? t('notifications.actorOthers', { name, count: others }, others) : name
})
const trackText = computed(() => {
  // An idea or bug report (docs/spec-ideas.md): its title only while I can read it (N6).
  if (props.item.idea) return `${props.item.idea.type === 'bug' ? '🐞' : '💡'} ${props.item.idea.title}`
  const place = props.item.track ?? props.item.course
  if (place) return `${place.emoji} ${place.title}`
  return COURSE_KINDS.includes(props.item.kind) ? t('notifications.aCourse') : t('notifications.aTrail')
})
</script>
