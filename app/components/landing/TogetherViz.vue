<template>
  <div class="flex flex-col gap-4" aria-hidden="true">
    <!-- The shared-link choice screen: three cards, "Collaborate" picked, the request sent. -->
    <div class="rounded-[28px] bg-surface p-4 shadow-soft ring-1 ring-line sm:p-6">
      <p class="flex items-center gap-2.5 text-[15px] font-bold">
        <UiAvatar :profile="ana" :size="28" />
        <span>{{ $t('join.titleFriend', { name: $t('landing.people.ana') }) }}</span>
      </p>
      <div class="mt-4 grid gap-2.5 sm:grid-cols-3">
        <div
          v-for="(c, i) in cards"
          :key="c.key"
          class="lp-tg-card relative flex items-start gap-3 rounded-2xl p-3.5 ring-1 sm:flex-col sm:gap-2.5"
          :class="c.picked ? 'lp-tg-picked bg-violet-soft ring-violet' : 'bg-surface-2 ring-line'"
          :style="{ '--i': i }"
        >
          <span class="relative grid size-5 shrink-0 place-items-center rounded-full border-2" :class="c.picked ? 'border-violet' : 'border-ring'">
            <span v-if="c.picked" class="lp-tg-dot size-2.5 rounded-full bg-violet" />
          </span>
          <span class="min-w-0">
            <b class="block text-[15px] font-extrabold">{{ $t(`join.cards.${c.key}.title`) }}</b>
            <span class="mt-0.5 block text-[13px] leading-snug text-muted">{{ $t(`landing.together.${c.key}`) }}</span>
          </span>
        </div>
      </div>
      <div class="mt-4 flex justify-end">
        <span class="lp-tg-ask inline-flex items-center gap-2 rounded-full bg-violet px-4 py-2 text-[14px] font-bold text-on-color">
          {{ $t('join.confirm.collaborate') }}
          <svg viewBox="0 0 24 24" fill="none" class="size-4" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h14M13 6l6 6-6 6" /></svg>
        </span>
      </div>
    </div>

    <!-- Then the same trail, together: each person's own progress, a suggestion accepted, a cheer. -->
    <div class="lp-tg-together rounded-[28px] bg-surface p-4 shadow-soft ring-1 ring-line sm:p-6">
      <div class="flex items-center justify-between gap-3">
        <p class="flex min-w-0 items-center gap-2.5 text-[15px] font-extrabold">
          <span class="grid size-9 shrink-0 place-items-center rounded-xl cover-coral text-lg">🦀</span>
          <span class="truncate">{{ $t('landing.card.title') }}</span>
        </p>
        <span class="shrink-0 rounded-full bg-mint-soft px-2.5 py-0.5 text-xs font-bold text-mint">{{ $t('collab.together') }}</span>
      </div>
      <div class="mt-4 flex flex-col gap-3.5">
        <div v-for="(m, mi) in members" :key="m.key" class="flex items-center gap-3">
          <UiAvatar :profile="m.profile" :size="32" />
          <div class="min-w-0 flex-1">
            <div class="flex items-baseline justify-between gap-3 text-[13px] font-bold">
              <span>{{ $t(m.key) }}</span>
              <span class="num text-muted">{{ m.done }}/{{ TOTAL }}</span>
            </div>
            <div class="mt-1.5 flex gap-1">
              <span v-for="s in TOTAL" :key="s" class="relative h-2.5 flex-1 overflow-hidden rounded-full bg-surface-2">
                <span v-if="s <= m.done" class="lp-tg-seg absolute inset-0 origin-left rounded-full" :class="m.tone" :style="{ '--i': s * 2 + mi }" />
              </span>
            </div>
          </div>
        </div>
      </div>
      <div class="mt-4 flex flex-col gap-2.5 sm:flex-row sm:items-stretch">
        <div class="lp-tg-sugg flex min-w-0 flex-1 items-center gap-2.5 rounded-2xl bg-surface-2 p-3">
          <span class="grid size-7 shrink-0 place-items-center rounded-full bg-sky-soft text-sky">
            <svg viewBox="0 0 24 24" fill="none" class="size-4" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"><path d="M12 5v14M5 12h14" /></svg>
          </span>
          <span class="min-w-0 flex-1 text-[13px] leading-snug">
            <span class="text-muted">{{ $t('landing.together.suggested', { name: $t('landing.people.ana') }) }}</span>
            <b class="block font-bold">{{ $t('landing.together.suggestion') }}</b>
          </span>
          <span class="lp-tg-ok shrink-0 rounded-full bg-mint px-2.5 py-1 text-xs font-bold text-on-color">{{ $t('collab.status.accepted') }}</span>
        </div>
        <span class="relative inline-flex shrink-0 items-center gap-1.5 self-start overflow-hidden rounded-full px-3.5 py-2 text-[13px] font-bold text-on-color sm:self-center">
          <span class="lp-tg-cheer absolute inset-0 rounded-full bg-coral" />
          <svg viewBox="0 0 24 24" class="lp-tg-heart relative size-3.5" fill="currentColor"><path d="M12 20.5s-7.5-4.6-7.5-10.2A4.3 4.3 0 0 1 12 7.6a4.3 4.3 0 0 1 7.5 2.7c0 5.6-7.5 10.2-7.5 10.2z" /></svg>
          <span class="relative">{{ $t('friends.cheered') }}</span>
        </span>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
const { t } = useI18n()
const TOTAL = 12
const ana = computed(() => ({ handle: 'ana', displayName: t('landing.people.ana'), avatarUrl: null }))
const cards = [
  { key: 'follow', picked: false },
  { key: 'template', picked: false },
  { key: 'collaborate', picked: true },
] as const
const members = computed(() => [
  { key: 'landing.people.ana', profile: ana.value, done: 7, tone: 'bg-coral' },
  { key: 'landing.people.you', profile: { handle: 'you', displayName: t('landing.people.you'), avatarUrl: null }, done: 5, tone: 'bg-violet' },
])
</script>
