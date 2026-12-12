<template>
  <!-- A course: its trails stack in order and the combined ring fills. Illustrative content. -->
  <div class="lp-course rounded-[28px] bg-surface p-4 shadow-soft ring-1 ring-line sm:p-6" aria-hidden="true">
    <div class="cover-violet relative overflow-hidden rounded-[22px] p-5 text-white sm:p-6">
      <span class="absolute -bottom-16 -right-12 size-48 rounded-full bg-white/12" />
      <div class="relative flex items-start justify-between gap-4">
        <div class="min-w-0">
          <span class="inline-flex items-center gap-1.5 rounded-full bg-white/20 px-2.5 py-1 text-xs font-bold">
            <svg viewBox="0 0 24 24" fill="none" class="size-3.5" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7l8-4 8 4-8 4-8-4zM4 12l8 4 8-4M4 17l8 4 8-4" /></svg>
            {{ $t('landing.courses.kind', { count: trails.length }, trails.length) }}
          </span>
          <p class="mt-3 flex items-center gap-2.5 text-xl font-black leading-tight sm:text-2xl">
            <span class="text-3xl leading-none">🧭</span>
            {{ $t('landing.courses.sample') }}
          </p>
          <p class="lp-co-next mt-2 text-sm font-semibold text-white/90">{{ $t('landing.courses.next', { milestone: $t('landing.card.m4') }) }}</p>
        </div>
        <div class="relative size-[76px] shrink-0 sm:size-[88px]">
          <svg viewBox="0 0 36 36" class="size-full -rotate-90">
            <circle cx="18" cy="18" r="15" fill="none" stroke-width="3.4" class="stroke-white/25" />
            <circle cx="18" cy="18" r="15" fill="none" stroke-width="3.4" stroke-linecap="round" class="lp-co-ring stroke-white" pathLength="100" stroke-dasharray="100" :style="{ strokeDashoffset: 100 - pct }" />
          </svg>
          <b class="num absolute inset-0 grid place-items-center text-lg font-extrabold">{{ pct }}%</b>
        </div>
      </div>
      <p class="relative mt-4 text-[13px] font-semibold text-white/85">{{ $t('public.progress', { done, total }) }}</p>
    </div>

    <ol class="mt-4 flex flex-col gap-2.5">
      <li v-for="(tr, i) in trails" :key="tr.key" class="lp-co-row flex items-center gap-3 rounded-2xl bg-surface-2 p-3 sm:p-3.5" :style="{ '--i': i }">
        <span class="grid size-11 shrink-0 place-items-center rounded-xl text-xl" :class="`cover-${tr.color}`">{{ tr.emoji }}</span>
        <div class="min-w-0 flex-1">
          <div class="flex items-baseline justify-between gap-3">
            <p class="min-w-0 truncate text-[15px] font-extrabold">
              <span class="mr-1.5 text-xs font-bold text-muted">{{ $t('landing.courses.trailN', { n: i + 1 }) }}</span>{{ $t(tr.key) }}
            </p>
            <span class="num shrink-0 text-xs font-bold text-muted">{{ tr.done }}/{{ tr.total }}</span>
          </div>
          <span class="mt-2 block h-2 overflow-hidden rounded-full bg-surface">
            <span class="lp-co-bar block h-full origin-left rounded-full bg-mint" :style="{ width: `${(tr.done / tr.total) * 100}%`, '--i': i }" />
          </span>
        </div>
      </li>
    </ol>

    <div class="mt-4 flex flex-wrap items-center gap-2 text-[13px] font-bold">
      <span class="mr-1 text-muted">{{ $t('landing.courses.othersCan') }}</span>
      <span v-for="(k, i) in joins" :key="k" class="lp-co-join rounded-full bg-violet-soft px-3 py-1 text-violet" :style="{ '--i': i }">{{ $t(k) }}</span>
    </div>
  </div>
</template>

<script setup lang="ts">
import { percent } from '~~/shared/utils/progress'

// The guitar trail carries on from the hero (8 of 12); the next milestone is its next one (K3).
const trails = [
  { key: 'landing.card.title', emoji: '🎸', color: 'coral', done: 8, total: 12 },
  { key: 'landing.courses.trail2', emoji: '🎼', color: 'sky', done: 3, total: 10 },
  { key: 'landing.courses.trail3', emoji: '🎤', color: 'sun', done: 0, total: 8 },
] as const
const done = trails.reduce((n, t) => n + t.done, 0)
const total = trails.reduce((n, t) => n + t.total, 0)
const pct = percent(done, total)
const joins = ['join.cards.follow.title', 'join.cards.template.title', 'join.confirm.collaborate'] as const
</script>

