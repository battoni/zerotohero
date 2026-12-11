<template>
  <!-- The completion sheet: evidence kind, link, time spent, then the celebration card. -->
  <div class="lp-ev relative sm:pb-16 lg:pr-10" aria-hidden="true">
    <div class="rounded-[28px] bg-surface p-5 shadow-soft ring-1 ring-line sm:p-6">
      <p class="text-[13px] font-bold text-muted">{{ $t('complete.title') }}</p>
      <p class="mt-1 text-xl font-black leading-snug">{{ $t('landing.card.m3') }}</p>

      <p class="mt-4 text-[13px] font-bold text-muted">{{ $t('complete.evidence') }}</p>
      <div class="mt-1.5 flex flex-wrap gap-1.5">
        <span
          v-for="k in kinds"
          :key="k"
          class="relative overflow-hidden rounded-full px-3 py-1.5 text-[13px] font-semibold"
          :class="k === 'link' ? 'lp-ev-pill text-on-color' : 'bg-surface-2 text-muted'"
        >
          <span v-if="k === 'link'" class="lp-ev-sel absolute inset-0 rounded-full bg-violet" />
          <span class="relative">{{ $t(`complete.kinds.${k}`) }}</span>
        </span>
      </div>

      <p class="mt-4 text-[13px] font-bold text-muted">{{ $t('complete.url') }}</p>
      <div class="field mt-1.5 flex items-center gap-2">
        <span class="lp-ev-url block truncate">https://{{ $t('landing.evidence.sampleUrl') }}</span>
        <span class="lp-caret h-4 w-0.5 shrink-0 bg-violet" />
      </div>

      <div class="mt-4 grid grid-cols-2 gap-3">
        <div>
          <p class="text-[13px] font-bold text-muted">{{ $t('complete.date') }}</p>
          <div class="field num mt-1.5">{{ formatDate('2026-12-09', locale) }}</div>
        </div>
        <div>
          <p class="truncate text-[13px] font-bold text-muted">{{ $t('landing.evidence.minutes') }}</p>
          <div class="field num mt-1.5">90</div>
        </div>
      </div>

      <span class="lp-ev-btn mt-5 inline-flex rounded-full bg-mint px-4 py-2.5 text-sm font-bold text-on-color">{{ $t('complete.submit') }}</span>
    </div>

    <div class="lp-ev-win relative z-[1] -mt-4 ml-auto w-[88%] sm:absolute sm:-bottom-2 sm:right-0 sm:mt-0 rounded-[24px] cover-mint p-5 text-white shadow-[0_24px_50px_-18px_rgba(10,110,79,.7)] sm:w-[62%] sm:p-6">
      <span class="relative grid size-14 place-items-center rounded-full bg-white/25">
        <svg viewBox="0 0 24 24" fill="none" class="size-7"><path d="M5 12.5l4.5 4.5L19 7" stroke="#fff" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" /></svg>
        <span class="lp-burst lp-burst--win">
          <i v-for="p in burst" :key="p.i" :style="{ background: p.color, '--x': `${p.x}px`, '--y': `${p.y}px` }" />
        </span>
      </span>
      <p class="mt-3 text-2xl font-black leading-tight">{{ $t('complete.celebrateTitle') }}</p>
      <p class="mt-1 text-sm text-white/90">{{ $t('complete.celebrateLeft', { count: 4 }, 4) }}</p>
    </div>
  </div>
</template>

<script setup lang="ts">
const { locale } = useI18n()
const kinds = ['link', 'note', 'file', 'certificate'] as const
const burst = landingBurst(16, 64)
</script>
