<template>
  <!-- The list format the parser reads, typed line by line, then the trail it becomes. -->
  <div class="lp-paste grid items-stretch gap-4 lg:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] lg:gap-5" aria-hidden="true">
    <div class="flex flex-col overflow-hidden rounded-[24px] bg-surface shadow-soft ring-1 ring-line">
      <div class="flex items-center justify-between gap-3 border-b border-line px-5 py-3">
        <span class="text-[13px] font-bold text-muted">{{ $t('editor.pasteLabel') }}</span>
        <span class="num rounded-full bg-surface-2 px-2.5 py-0.5 text-[11px] font-bold text-muted">.md</span>
      </div>
      <pre class="flex-1 overflow-hidden px-5 py-4 font-mono text-[12.5px] leading-[1.95] sm:text-[13px]"><span
        v-for="(line, i) in lines"
        :key="i"
        class="lp-type block whitespace-pre-wrap [overflow-wrap:normal] pl-[2ch] -indent-[2ch]"
        :style="{ '--i': i }"
      ><span v-for="(part, j) in line" :key="j" :class="part.c">{{ part.t }}</span></span></pre>
    </div>

    <div class="flex items-center justify-center">
      <span class="lp-apply inline-flex items-center gap-2 rounded-full bg-violet px-4 py-2.5 text-sm font-bold text-on-color shadow-soft">
        {{ $t('editor.pasteApply') }}
        <svg viewBox="0 0 24 24" fill="none" class="size-4 rotate-90 lg:rotate-0" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h14M13 6l6 6-6 6" /></svg>
      </span>
    </div>

    <div class="overflow-hidden rounded-[24px] bg-surface shadow-soft ring-1 ring-line">
      <div class="lp-out cover-coral relative overflow-hidden px-5 py-4 text-white" style="--i: 0">
        <span class="absolute -bottom-10 -right-8 size-28 rounded-full bg-white/12" />
        <p class="relative text-lg font-extrabold leading-tight"><span class="mr-1.5">🦀</span>{{ $t('landing.card.title') }}</p>
        <p class="relative mt-0.5 text-[13px] text-white/85">{{ $t('landing.card.goal') }}</p>
      </div>
      <div class="flex flex-col gap-1 px-5 py-4">
        <template v-for="(row, i) in out" :key="i">
          <p v-if="row.phase" class="lp-out pb-1 pt-2 text-sm font-extrabold first:pt-0" :style="{ '--i': i + 1 }">{{ row.phase }}</p>
          <div v-else class="lp-out grid grid-cols-[26px_minmax(0,1fr)_auto] items-center gap-2.5 py-1" :style="{ '--i': i + 1 }">
            <span class="grid size-[26px] place-items-center rounded-full border-[3px]" :class="row.done ? 'border-mint bg-mint' : 'border-ring bg-surface'">
              <svg v-if="row.done" viewBox="0 0 24 24" fill="none" class="size-3"><path d="M5 12.5l4.5 4.5L19 7" stroke="var(--on-color)" stroke-width="4" stroke-linecap="round" stroke-linejoin="round" /></svg>
            </span>
            <span class="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
              <b class="text-sm font-bold" :class="row.done ? 'text-muted line-through decoration-mint decoration-2' : ''">{{ row.title }}</b>
              <UiChip :tone="row.tone">{{ row.tag }}</UiChip>
            </span>
            <span v-if="row.due" class="num whitespace-nowrap text-xs text-muted">{{ $t('track.due', { date: formatDate(row.due, locale) }) }}</span>
          </div>
        </template>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import type { Tone } from '~/utils/format'

const { t, locale } = useI18n()

type Part = { t: string, c?: string }
const MARK = 'text-violet font-bold'
const TAG = 'text-coral'
const DATE = 'text-sky'
const DONE = 'text-mint font-bold'

// The real list syntax (editor.pasteHint): markers are syntax, the words come from i18n.
const lines = computed<Part[][]>(() => [
  [{ t: '# ', c: MARK }, { t: t('landing.card.title') }],
  [{ t: '> ', c: MARK }, { t: t('landing.card.goal'), c: 'text-muted' }],
  [{ t: 'emoji: 🦀 | color: coral', c: 'text-muted' }],
  [{ t: '## ', c: MARK }, { t: t('landing.card.phase0') }],
  [{ t: '- [x] ', c: DONE }, { t: t('landing.card.m0') }, { t: ` #${t('landing.card.tagStudy')}`, c: TAG }],
  [{ t: '## ', c: MARK }, { t: t('landing.card.phase1') }],
  [{ t: '- [x] ', c: DONE }, { t: t('landing.card.m1') }, { t: ` #${t('landing.card.tagStudy')}`, c: TAG }],
  [{ t: '- [ ] ', c: MARK }, { t: t('landing.card.m3') }, { t: ` #${t('landing.card.tagPractice')}`, c: TAG }, { t: ' @2027-01-20', c: DATE }],
  [{ t: '- [ ] ', c: MARK }, { t: t('landing.card.m4') }, { t: ` #${t('landing.card.tagProject')}`, c: TAG }, { t: ' @2027-02-10', c: DATE }],
])

type Row = { phase?: string, title?: string, tag?: string, tone?: Tone, done?: boolean, due?: string }
const out = computed<Row[]>(() => [
  { phase: t('landing.card.phase0') },
  { title: t('landing.card.m0'), tag: t('landing.card.tagStudy'), tone: 'violet', done: true },
  { phase: t('landing.card.phase1') },
  { title: t('landing.card.m1'), tag: t('landing.card.tagStudy'), tone: 'violet', done: true },
  { title: t('landing.card.m3'), tag: t('landing.card.tagPractice'), tone: 'sky', due: '2027-01-20' },
  { title: t('landing.card.m4'), tag: t('landing.card.tagProject'), tone: 'coral', due: '2027-02-10' },
])
</script>
