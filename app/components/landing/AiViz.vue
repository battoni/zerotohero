<template>
  <div class="flex flex-col gap-5 lg:gap-6">
    <div class="grid grid-cols-[minmax(0,1fr)] gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)] lg:gap-6" aria-hidden="true">
      <!-- "Build with AI": the goal (typed or dictated), research, files and the three buttons on one row. -->
      <div class="flex flex-col">
        <div class="lp-build flex flex-1 flex-col gap-4 rounded-[24px] bg-[#1E1940] p-4 ring-1 ring-white/10 sm:p-5">
          <p class="text-sm font-extrabold text-white">{{ $t('aiBuild.title') }}</p>
          <div>
            <p class="text-[12px] font-bold text-white/60">{{ $t('aiBuild.goal') }}</p>
            <div class="mt-1.5 flex items-center gap-2 rounded-2xl bg-white/[.07] p-2 pl-3.5 ring-1 ring-white/10">
              <span class="lp-ai-goal min-w-0 flex-1 truncate text-[14px] font-semibold text-white">{{ $t('landing.ai.goal') }}</span>
              <span class="flex h-8 shrink-0 items-center gap-[3px] rounded-full bg-[#9D8AFF]/25 px-2.5 text-[#C9BFFF]">
                <svg viewBox="0 0 24 24" fill="none" class="size-4" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21" /></svg>
                <i v-for="b in 5" :key="b" class="lp-ai-wave block w-[3px] rounded-full bg-current" :style="{ height: `${[8, 14, 10, 16, 7][b - 1]}px`, '--i': b }" />
              </span>
            </div>
          </div>
          <div>
            <p class="text-[12px] font-bold text-white/60">{{ $t('aiBuild.research') }}</p>
            <p class="lp-ai-research mt-1.5 rounded-2xl bg-white/[.07] px-3.5 py-2.5 text-[13px] leading-snug text-white/80 ring-1 ring-white/10">{{ $t('landing.ai.research') }}</p>
          </div>
          <div class="flex flex-wrap gap-2">
            <span v-for="(f, i) in files" :key="f.key" class="lp-ai-file inline-flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1 text-[12.5px] font-semibold text-white/90" :style="{ '--i': i }">
              <svg viewBox="0 0 24 24" fill="none" class="size-3.5" :class="f.tone" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" /><path d="M14 3v5h5" /></svg>
              {{ $t(f.key) }}
            </span>
          </div>
          <!-- Always one row (B1): Copy shrinks to its icon when narrow; Claude and ChatGPT keep their names. -->
          <div class="mt-auto flex flex-nowrap items-center gap-2 pt-1">
            <span class="inline-flex h-10 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full bg-white/10 px-3 text-[13px] font-bold text-white sm:px-3.5">
              <svg viewBox="0 0 24 24" fill="none" class="size-4" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><rect x="8" y="8" width="12" height="12" rx="2.5" /><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2" /></svg>
              <span class="hidden sm:inline">{{ $t('aiBuild.copy') }}</span>
            </span>
            <span class="lp-ai-open inline-flex h-10 min-w-0 items-center whitespace-nowrap rounded-full bg-[#B5583A] px-3.5 text-[13px] font-bold text-white">{{ $t('aiBuild.openShort.claude') }}</span>
            <span class="inline-flex h-10 min-w-0 items-center whitespace-nowrap rounded-full bg-white px-3.5 text-[13px] font-bold text-[#15122A]">{{ $t('aiBuild.openShort.chatgpt') }}</span>
          </div>
        </div>
        <p class="mt-2.5 px-1 text-[13px] text-white/70">{{ $t('landing.ai.pathPaste') }}</p>
      </div>

      <!-- A connected AI calling the MCP tools; illustrative conversation. -->
      <div class="flex flex-col">
        <div class="lp-term flex-1 overflow-hidden rounded-[24px] bg-[#0B0918] ring-1 ring-white/10">
          <div class="flex items-center gap-2 border-b border-white/10 px-4 py-3">
            <span class="size-2.5 rounded-full bg-[#FF8266]" />
            <span class="size-2.5 rounded-full bg-[#FFBC3B]" />
            <span class="size-2.5 rounded-full bg-[#34D399]" />
            <span class="ml-2 font-mono text-[12px] text-white/50">mcp · zerotohero</span>
          </div>
          <div class="flex flex-col gap-3 p-4 text-[13.5px] leading-relaxed sm:p-5">
            <p class="lp-term-line break-all font-mono text-[12.5px] text-white/60" style="--i: 0"><span class="text-[#34D399]">$</span> {{ command }}</p>
            <template v-for="(s, i) in steps" :key="s.tool">
              <p v-if="s.ask" class="lp-term-line text-white" :style="{ '--i': i * 1.6 + 1 }"><span class="mr-2 font-black text-[#9D8AFF]">›</span>{{ s.ask }}</p>
              <div class="lp-term-line flex flex-wrap items-center gap-x-2.5 gap-y-1.5 pl-4" :style="{ '--i': i * 1.6 + 1.8 }">
                <span class="rounded-md bg-[#29224F] px-2 py-0.5 font-mono text-[12px] font-medium text-[#C9BFFF]">{{ s.tool }}</span>
                <span class="text-white/80">{{ s.res }}</span>
                <svg viewBox="0 0 24 24" fill="none" class="size-4 text-[#34D399]" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7" /></svg>
              </div>
            </template>
            <span class="lp-caret ml-4 h-4 w-2 bg-white/70" />
          </div>
        </div>
        <p class="mt-2.5 px-1 text-[13px] text-white/70">{{ $t('landing.ai.pathMcp') }}</p>
      </div>
    </div>

    <div class="rounded-[24px] bg-white/[.06] p-5 ring-1 ring-white/10 sm:p-6" data-testid="landing-ai-tools">
      <h3 class="text-base font-extrabold text-white">{{ $t('landing.ai.canTitle') }}</h3>
      <ul class="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <li v-for="(k, i) in can" :key="k" class="lp-term-line flex items-start gap-3 text-[15px] text-white/90" :style="{ '--i': 2 + i * 0.5 }">
          <span class="mt-0.5 grid size-6 shrink-0 place-items-center rounded-full bg-[#34D399]/20 text-[#34D399]">
            <svg viewBox="0 0 24 24" fill="none" class="size-3.5" stroke="currentColor" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7" /></svg>
          </span>
          {{ $t(`landing.ai.can.${k}`) }}
        </li>
        <li class="lp-term-line flex items-start gap-3 text-[15px]" style="--i: 4.5">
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
const { t } = useI18n()
const siteUrl = String(useRuntimeConfig().public.siteUrl).replace(/\/+$/, '')
// Same line the settings screen gives (Settings › AI apps).
const command = `claude mcp add --transport http zerotohero ${siteUrl}/mcp`
const can = ['read', 'create', 'update', 'complete', 'review'] as const
const files = [
  { key: 'landing.ai.file1', tone: 'text-[#FF8266]' },
  { key: 'landing.ai.file2', tone: 'text-[#7CC4FF]' },
] as const
const steps = computed(() => [
  { ask: t('landing.ai.ask1'), tool: 'get_build', res: t('landing.ai.resBuild') },
  { ask: '', tool: 'create_trail', res: t('landing.ai.res1') },
  { ask: t('landing.ai.askCourse'), tool: 'create_course', res: t('landing.ai.resCourse', { course: t('landing.courses.sample') }) },
  { ask: t('landing.ai.ask2'), tool: 'complete_milestone', res: t('landing.ai.res2') },
])
</script>
