<template>
  <!-- A trail at work: two milestones get ticked, progress fills, the completion pops. Final state is the default. -->
  <div class="lp-hero-card relative mx-auto mb-6 w-full max-w-[520px] sm:mb-0" aria-hidden="true">
    <div class="overflow-hidden rounded-[28px] bg-surface shadow-soft ring-1 ring-line">
      <div class="cover-coral relative flex items-start justify-between gap-4 overflow-hidden p-5 text-white sm:p-6">
        <span class="absolute -bottom-14 -right-10 size-44 rounded-full bg-white/12" />
        <span class="absolute -top-16 right-24 size-28 rounded-full bg-white/8" />
        <div class="relative min-w-0">
          <span class="text-[34px] leading-none">🎸</span>
          <p class="mt-2.5 text-xl font-extrabold leading-tight sm:text-2xl">{{ $t('landing.card.title') }}</p>
          <p class="mt-1 text-sm text-white/85">{{ $t('landing.card.goal') }}</p>
        </div>
        <div class="relative size-[68px] shrink-0">
          <svg viewBox="0 0 36 36" class="size-full -rotate-90">
            <circle cx="18" cy="18" r="15" fill="none" stroke-width="3.5" class="stroke-white/30" />
            <circle cx="18" cy="18" r="15" fill="none" stroke-width="3.5" stroke-linecap="round" class="lp-h-ring stroke-white" pathLength="100" stroke-dasharray="100" />
          </svg>
          <b class="num absolute inset-0 grid place-items-center text-[15px] font-extrabold">
            <span class="lp-stack"><span class="lp-stack-track lp-h-steps"><span>50%</span><span>58%</span><span>67%</span></span></span>
          </b>
        </div>
      </div>

      <div class="p-5 pb-16 sm:p-6">
        <div class="flex items-center justify-between gap-3 text-[13px] font-bold text-muted">
          <span>{{ $t('landing.card.phase0') }}</span>
          <span class="num">5/5</span>
        </div>
        <span class="mt-1.5 block h-1.5 rounded-full bg-mint" />

        <div class="mt-5 flex items-center justify-between gap-3">
          <span class="text-[15px] font-extrabold">{{ $t('landing.card.phase1') }}</span>
          <span class="num text-xs font-bold text-muted">
            <span class="lp-stack"><span class="lp-stack-track lp-h-steps"><span>1/4</span><span>2/4</span><span>3/4</span></span></span>
          </span>
        </div>

        <ol class="mt-3 flex flex-col">
          <li v-for="(m, i) in rows" :key="m.key" class="relative grid grid-cols-[34px_minmax(0,1fr)] items-start gap-3 pb-3.5 last:pb-0">
            <span v-if="i < rows.length - 1" class="absolute bottom-0 left-[15.5px] top-[34px] w-[3px] overflow-hidden rounded bg-surface-2">
              <span class="lp-h-line block size-full origin-top bg-mint" :class="m.line" />
            </span>
            <span class="relative grid size-[34px] place-items-center rounded-full border-[3px] border-ring bg-surface">
              <span v-if="m.state !== 'open'" class="lp-h-fill absolute -inset-[3px] rounded-full bg-mint" :class="m.fill" />
              <svg v-if="m.state !== 'open'" viewBox="0 0 24 24" fill="none" class="relative size-4">
                <path d="M5 12.5l4.5 4.5L19 7" pathLength="24" stroke-dasharray="24" stroke="var(--on-color)" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round" class="lp-h-check" :class="m.check" />
              </svg>
              <span v-if="m.cur" class="lp-h-cur absolute -inset-[3px] rounded-full border-[3px] border-violet shadow-[0_0_0_5px_var(--violet-soft)]" :class="m.cur" />
              <span v-if="m.burst" class="lp-burst lp-burst--hero" :class="m.burst">
                <i v-for="p in burst" :key="p.i" :style="{ background: p.color, '--x': `${p.x}px`, '--y': `${p.y}px` }" />
              </span>
            </span>
            <span class="flex min-w-0 flex-col items-start gap-1 pt-1">
              <b class="lp-h-title relative font-bold" :class="[m.state === 'open' ? '' : 'text-muted', m.title]">
                {{ $t(m.key) }}
                <span v-if="m.state !== 'open'" class="lp-h-strike absolute inset-x-0 top-[55%] h-0.5 origin-left rounded bg-mint" :class="m.strike" />
              </b>
              <UiChip :tone="m.tone">{{ $t(m.tag) }}</UiChip>
            </span>
          </li>
        </ol>

        <div class="mt-5 rounded-2xl bg-surface-2 p-3.5">
          <div class="flex items-center justify-between gap-3 text-[13px] font-bold">
            <span class="num">
              <span class="lp-stack"><span class="lp-stack-track lp-h-steps"><span>{{ $t('track.progress', { done: 6, total: 12 }) }}</span><span>{{ $t('track.progress', { done: 7, total: 12 }) }}</span><span>{{ $t('track.progress', { done: 8, total: 12 }) }}</span></span></span>
            </span>
            <span class="text-muted">{{ $t('track.until', { date: formatDate('2027-03-31', locale, LONG) }) }}</span>
          </div>
          <span class="mt-2 block h-2 overflow-hidden rounded-full bg-surface">
            <span class="lp-h-bar block h-full w-full origin-left rounded-full bg-mint" />
          </span>
          <p class="mt-2.5 text-[13px] font-semibold text-muted">{{ $t('track.forecast', { date: formatDate('2027-03-14', locale, LONG) }) }}</p>
        </div>
      </div>
    </div>

    <div class="lp-h-toast absolute -bottom-6 right-3 flex max-w-[78%] items-center gap-3 rounded-[20px] cover-mint py-3 pl-3 pr-4 text-white shadow-[0_18px_40px_-14px_rgba(10,110,79,.6)] sm:-right-5">
      <span class="grid size-10 shrink-0 place-items-center rounded-full bg-white/25">
        <svg viewBox="0 0 24 24" fill="none" class="size-5"><path d="M5 12.5l4.5 4.5L19 7" stroke="#fff" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" /></svg>
      </span>
      <span class="min-w-0">
        <b class="block text-[15px] font-black leading-tight">{{ $t('complete.celebrateTitle') }}</b>
        <span class="block text-[13px] text-white/90">{{ $t('complete.celebrateLeft', { count: 4 }, 4) }}</span>
      </span>
    </div>
  </div>
</template>

<script setup lang="ts">
import type { Tone } from '~/utils/format'

const { locale } = useI18n()
const burst = landingBurst(12, 34)

interface Row {
  key: string
  tag: string
  tone: Tone
  state: 'done' | 'tick' | 'open'
  fill?: string
  check?: string
  title?: string
  strike?: string
  cur?: string
  burst?: string
  line?: string
}

// Milestone rows of the current phase; classes pick each row's part of the timeline.
const rows: Row[] = [
  { key: 'landing.card.m1', tag: 'landing.card.tagStudy', tone: 'violet', state: 'done' },
  { key: 'landing.card.m2', tag: 'landing.card.tagStudy', tone: 'violet', state: 'tick', fill: 'lp-t1-fill', check: 'lp-t1-check', title: 'lp-t1-title', strike: 'lp-t1-strike', cur: 'lp-t1-cur', burst: 'lp-t1-burst', line: 'lp-t1-line' },
  { key: 'landing.card.m3', tag: 'landing.card.tagPractice', tone: 'sky', state: 'tick', fill: 'lp-t2-fill', check: 'lp-t2-check', title: 'lp-t2-title', strike: 'lp-t2-strike', cur: 'lp-t2-cur', burst: 'lp-t2-burst', line: 'lp-t2-line' },
  { key: 'landing.card.m4', tag: 'landing.card.tagProject', tone: 'coral', state: 'open', cur: 'lp-t3-cur' },
]
</script>
