<template>
  <div class="grid gap-5 lg:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)] lg:gap-6">
    <!-- An AI client calling the MCP tools; illustrative conversation. -->
    <div class="lp-term overflow-hidden rounded-[24px] bg-[#0B0918] ring-1 ring-white/10" aria-hidden="true">
      <div class="flex items-center gap-2 border-b border-white/10 px-4 py-3">
        <span class="size-2.5 rounded-full bg-[#FF8266]" />
        <span class="size-2.5 rounded-full bg-[#FFBC3B]" />
        <span class="size-2.5 rounded-full bg-[#34D399]" />
        <span class="ml-2 font-mono text-[12px] text-white/50">mcp · zerotohero</span>
      </div>
      <div class="flex flex-col gap-3.5 p-4 text-[13.5px] leading-relaxed sm:p-5">
        <p class="lp-term-line break-all font-mono text-[12.5px] text-white/60" style="--i: 0"><span class="text-[#34D399]">$</span> {{ command }}</p>
        <template v-for="(s, i) in steps" :key="s.tool">
          <p class="lp-term-line text-white" :style="{ '--i': i * 2 + 1 }"><span class="mr-2 font-black text-[#9D8AFF]">›</span>{{ $t(s.ask) }}</p>
          <div class="lp-term-line flex flex-wrap items-center gap-x-2.5 gap-y-1.5 pl-4" :style="{ '--i': i * 2 + 2 }">
            <span class="rounded-md bg-[#29224F] px-2 py-0.5 font-mono text-[12px] font-medium text-[#C9BFFF]">{{ s.tool }}</span>
            <span class="text-white/80">{{ s.res }}</span>
            <svg viewBox="0 0 24 24" fill="none" class="size-4 text-[#34D399]" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7" /></svg>
          </div>
        </template>
        <span class="lp-caret ml-4 h-4 w-2 bg-white/70" />
      </div>
    </div>

    <div class="rounded-[24px] bg-white/[.06] p-5 ring-1 ring-white/10 sm:p-6" data-testid="landing-ai-tools">
      <h3 class="text-base font-extrabold text-white">{{ $t('landing.ai.canTitle') }}</h3>
      <ul class="mt-4 flex flex-col gap-3">
        <li v-for="k in can" :key="k" class="lp-term-line flex items-start gap-3 text-[15px] text-white/90" :style="{ '--i': 1 + can.indexOf(k) * 0.6 }">
          <span class="mt-0.5 grid size-6 shrink-0 place-items-center rounded-full bg-[#34D399]/20 text-[#34D399]">
            <svg viewBox="0 0 24 24" fill="none" class="size-3.5" stroke="currentColor" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7" /></svg>
          </span>
          {{ $t(`landing.ai.can.${k}`) }}
        </li>
        <li class="lp-term-line mt-1 flex items-start gap-3 border-t border-white/10 pt-4 text-[15px]" style="--i: 4.5">
          <span class="mt-0.5 grid size-6 shrink-0 place-items-center rounded-full bg-[#FF8266]/20 text-[#FF8266]">
            <svg viewBox="0 0 24 24" fill="none" class="size-3.5" stroke="currentColor" stroke-width="3.4" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>
          </span>
          <span>
            <b class="font-bold text-white line-through decoration-[#FF8266] decoration-2">{{ $t('landing.ai.cannot') }}</b>
            <span class="block text-[13px] text-white/65">{{ $t('landing.ai.cannotNote') }}</span>
          </span>
        </li>
      </ul>
    </div>
  </div>
</template>

<script setup lang="ts">
const { t, locale } = useI18n()
const siteUrl = String(useRuntimeConfig().public.siteUrl).replace(/\/+$/, '')
// Same line the settings screen gives (Settings › AI apps).
const command = `claude mcp add --transport http zerotohero ${siteUrl}/mcp`
const can = ['read', 'create', 'update', 'complete', 'review'] as const
const steps = computed(() => [
  { ask: 'landing.ai.ask1', tool: 'create_trail', res: t('landing.ai.res1') },
  { ask: 'landing.ai.ask2', tool: 'complete_milestone', res: t('landing.ai.res2') },
  { ask: 'landing.ai.ask3', tool: 'get_trail', res: t('landing.ai.res3', { date: formatDate('2027-03-14', locale.value, LONG) }) },
])
</script>
