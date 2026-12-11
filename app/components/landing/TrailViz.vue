<template>
  <!-- Phases as segments, the target date, the forecast and 20 weeks of pace. -->
  <div class="lp-trail rounded-[28px] bg-surface p-5 shadow-soft ring-1 ring-line sm:p-7" aria-hidden="true">
    <div class="flex items-start justify-between gap-4">
      <div class="min-w-0">
        <div class="flex items-center gap-2.5">
          <span class="grid size-11 shrink-0 place-items-center rounded-2xl cover-coral text-2xl">🦀</span>
          <p class="text-lg font-extrabold leading-tight">{{ $t('landing.card.title') }}</p>
        </div>
        <div class="mt-3 flex flex-wrap gap-1.5">
          <UiChip tone="violet">{{ $t('landing.card.tagStudy') }}</UiChip>
          <UiChip tone="sky">{{ $t('landing.card.tagPractice') }}</UiChip>
          <UiChip tone="coral">{{ $t('landing.card.tagProject') }}</UiChip>
        </div>
      </div>
      <div class="relative size-[84px] shrink-0">
        <svg viewBox="0 0 36 36" class="size-full -rotate-90">
          <circle cx="18" cy="18" r="15" fill="none" stroke-width="3.2" class="stroke-surface-2" />
          <circle cx="18" cy="18" r="15" fill="none" stroke-width="3.2" stroke-linecap="round" class="lp-tr-ring stroke-mint" pathLength="100" stroke-dasharray="100" />
        </svg>
        <b class="num absolute inset-0 grid place-items-center text-lg font-extrabold">67%</b>
      </div>
    </div>

    <div class="mt-6 flex flex-col gap-4">
      <div v-for="(p, pi) in phases" :key="p.key">
        <div class="flex items-center justify-between gap-3 text-sm font-bold">
          <span>{{ $t(p.key) }}</span>
          <span class="num text-xs text-muted">{{ p.done }}/{{ p.total }}</span>
        </div>
        <div class="mt-2 flex gap-1.5">
          <span v-for="s in p.total" :key="s" class="relative h-3 flex-1 overflow-hidden rounded-full bg-surface-2">
            <span
              v-if="s <= p.done"
              class="lp-tr-seg absolute inset-0 origin-left rounded-full bg-mint"
              :style="{ '--i': offsets[pi]! + s }"
            />
            <span v-else-if="pi === 1 && s === p.done + 1" class="absolute inset-0 rounded-full ring-2 ring-inset ring-violet" />
          </span>
        </div>
      </div>
    </div>

    <div class="lp-tr-forecast mt-6 flex items-center gap-3 rounded-2xl bg-violet-soft p-3.5 text-violet">
      <svg viewBox="0 0 24 24" fill="none" class="size-6 shrink-0" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
        <rect x="3.5" y="5" width="17" height="15" rx="3" /><path d="M8 3v4M16 3v4M3.5 10h17" /><path d="M9 14.5l2 2 4-4" />
      </svg>
      <span class="text-sm font-bold">{{ $t('track.forecast', { date: formatDate('2027-03-14', locale, LONG) }) }}</span>
    </div>

    <div class="mt-6">
      <div class="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <span class="text-[13px] font-bold text-muted">{{ $t('profile.heatmap') }}</span>
        <span class="text-[13px] font-semibold text-mint">{{ $t('home.weekStrip', { count: 3 }, 3) }}</span>
      </div>
      <div class="mt-2.5 grid grid-cols-[repeat(20,minmax(0,1fr))] gap-1">
        <span
          v-for="(lvl, w) in heat"
          :key="w"
          class="lp-tr-heat aspect-square rounded-[4px]"
          :class="heatClass[lvl]"
          :style="{ '--i': w }"
        />
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
const { locale } = useI18n()
const phases = [
  { key: 'landing.card.phase0', done: 5, total: 5 },
  { key: 'landing.card.phase1', done: 3, total: 4 },
  { key: 'landing.card.phase2', done: 0, total: 3 },
]
const offsets = [0, 5, 9]
// Twenty weeks of an illustrative pace, ending with the current week.
const heat = [0, 0, 1, 0, 1, 1, 0, 2, 1, 0, 2, 2, 1, 3, 2, 1, 2, 3, 2, 3] as const
const heatClass = ['bg-surface-2', 'bg-mint/30', 'bg-mint/60', 'bg-mint']
</script>
