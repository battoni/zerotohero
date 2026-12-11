<template>
  <div class="lp">
    <section class="lp-hero relative grid items-center gap-14 pb-24 pt-6 sm:pt-10 lg:grid-cols-[minmax(0,1.08fr)_minmax(0,1fr)] lg:gap-12 lg:pb-32 lg:pt-16" data-testid="landing-hero" aria-labelledby="landing-title">
      <svg class="lp-hero-path pointer-events-none absolute -top-10 right-0 -z-10 hidden h-[640px] w-[60%] lg:block" viewBox="0 0 600 640" fill="none" aria-hidden="true">
        <path d="M560 620 C 470 560, 520 470, 420 430 S 250 380, 300 260 S 180 90, 60 30" stroke="var(--surface-2)" stroke-width="22" stroke-linecap="round" stroke-dasharray="1 44" />
      </svg>
      <div class="relative">
        <h1 id="landing-title" class="lp-h1" data-testid="landing-title">{{ $t('landing.title') }}</h1>
        <p class="lp-rise mt-6 text-lg leading-relaxed text-muted sm:text-xl" style="--d: 80ms">{{ $t('landing.lede') }}</p>
        <div class="lp-rise mt-8 flex flex-wrap gap-3" style="--d: 160ms">
          <UiBtn variant="primary" size="lg" :to="localePath(loggedIn ? '/tracks' : '/login')" class="shadow-[0_14px_30px_-12px_var(--violet)]" data-testid="landing-cta">
            {{ loggedIn ? $t('landing.ctaSignedIn') : $t('landing.cta') }}
            <svg viewBox="0 0 24 24" fill="none" class="size-4" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6" /></svg>
          </UiBtn>
          <UiBtn v-if="mode === 'demo' && !loggedIn" size="lg" data-testid="landing-demo" @click="demo">{{ $t('landing.demo') }}</UiBtn>
        </div>
        <ul class="lp-rise mt-8 flex flex-wrap gap-x-5 gap-y-2 text-sm font-semibold text-muted" style="--d: 240ms" data-testid="landing-facts">
          <li v-for="f in facts" :key="f" class="flex items-center gap-2">
            <svg viewBox="0 0 24 24" fill="none" class="size-4 text-mint" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7" /></svg>
            {{ $t(`landing.facts.${f}`) }}
          </li>
        </ul>
      </div>
      <LandingHeroCard />
    </section>

    <LandingSection testid="landing-trail" :title="$t('landing.trail.title')" :body="$t('landing.trail.body')">
      <LandingTrailViz />
    </LandingSection>

    <LandingSection testid="landing-paste" layout="stack" :title="$t('landing.paste.title')" :body="$t('landing.paste.body')">
      <LandingPasteViz />
    </LandingSection>

    <LandingSection testid="landing-evidence" layout="flip" :title="$t('landing.evidence.title')" :body="$t('landing.evidence.body')">
      <LandingEvidenceViz />
    </LandingSection>

    <LandingSection testid="landing-courses" :title="$t('landing.courses.title')" :body="$t('landing.courses.body')">
      <LandingCoursesViz />
    </LandingSection>

    <LandingSection testid="landing-ai" layout="night" :title="$t('landing.ai.title')" :body="$t('landing.ai.body')">
      <LandingAiViz />
    </LandingSection>

    <LandingSection testid="landing-together" layout="flip" :title="$t('landing.together.title')" :body="$t('landing.together.body')">
      <LandingTogetherViz />
    </LandingSection>

    <LandingSection testid="landing-notify" layout="stack" :title="$t('landing.notify.title')" :body="$t('landing.notify.body')">
      <LandingNotifyViz />
    </LandingSection>

    <LandingSection v-if="showcase.length" testid="landing-showcase" layout="stack" :title="$t('landing.showcase.title')" :body="$t('landing.showcase.body')">
      <div class="-mx-4 flex snap-x snap-mandatory scroll-px-4 gap-4 overflow-x-auto px-4 pb-3 sm:mx-0 sm:grid sm:grid-cols-2 sm:overflow-visible sm:px-0 sm:pb-0 lg:grid-cols-3">
        <LandingShowcaseCard v-for="it in showcase" :key="`${it.kind}-${it.id}`" :item="it" />
      </div>
    </LandingSection>

    <LandingSection testid="landing-extras" layout="stack" :title="$t('landing.extras.title')">
      <ul class="flex flex-wrap gap-3">
        <li v-for="(x, i) in extras" :key="x.key" class="lp-chip flex items-center gap-3 rounded-full bg-surface py-2.5 pl-2.5 pr-5 text-[15px] font-bold shadow-soft ring-1 ring-line" :style="{ '--i': i }">
          <span class="grid size-9 place-items-center rounded-full" :class="x.tone" aria-hidden="true">
            <svg viewBox="0 0 24 24" fill="none" class="size-[18px]" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path :d="x.icon" /></svg>
          </span>
          {{ $t(x.key) }}
        </li>
      </ul>
    </LandingSection>

    <LandingSection testid="landing-final" layout="stack" current>
      <template #default="{ headingId }">
        <div class="lp-final relative overflow-hidden rounded-[28px] cover-violet px-6 py-12 text-white sm:px-12 sm:py-16 lg:px-16 lg:py-20">
          <svg class="pointer-events-none absolute -right-10 -top-6 h-[120%] w-[70%] opacity-90" viewBox="0 0 520 420" fill="none" aria-hidden="true">
            <path d="M20 400 C 140 400, 120 290, 230 280 S 360 170, 420 120 S 480 40, 500 20" stroke="rgba(255,255,255,.14)" stroke-width="18" stroke-linecap="round" />
            <path class="lp-final-path" d="M20 400 C 140 400, 120 290, 230 280 S 360 170, 420 120" pathLength="100" stroke-dasharray="100" stroke="rgba(255,255,255,.4)" stroke-width="18" stroke-linecap="round" />
            <circle cx="230" cy="280" r="15" fill="#fff" fill-opacity=".9" />
            <circle cx="420" cy="120" r="19" fill="none" stroke="#fff" stroke-width="6" />
            <circle class="lp-final-pulse" cx="420" cy="120" r="19" fill="none" stroke="#fff" stroke-width="3" />
            <circle cx="500" cy="20" r="22" fill="var(--sun-soft)" fill-opacity=".3" />
          </svg>
          <span class="relative inline-flex items-center gap-2 rounded-full bg-white/15 px-3 py-1 text-[13px] font-bold">
            <span class="size-2 rounded-full bg-white" aria-hidden="true" />
            {{ $t('landing.hereLabel') }}
          </span>
          <h2 :id="headingId" class="lp-h2 relative mt-5 max-w-[16ch] text-white">{{ $t('landing.final.title') }}</h2>
          <p class="relative mt-4 max-w-[46ch] text-lg text-white/90">{{ $t('landing.final.body') }}</p>
          <div class="relative mt-8 flex flex-wrap gap-3">
            <UiBtn variant="ink" size="lg" :to="localePath(loggedIn ? '/tracks' : '/login')" data-testid="landing-final-cta">
              {{ loggedIn ? $t('landing.ctaSignedIn') : $t('landing.cta') }}
              <svg viewBox="0 0 24 24" fill="none" class="size-4" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6" /></svg>
            </UiBtn>
            <UiBtn v-if="mode === 'demo' && !loggedIn" size="lg" class="bg-white/15! text-white!" data-testid="landing-final-demo" @click="demo">{{ $t('landing.demo') }}</UiBtn>
          </div>
        </div>
      </template>
    </LandingSection>
  </div>
</template>

<script setup lang="ts">
import type { PublicShowcaseItem } from '~~/shared/types/domain'
import { mixShowcase, showcaseFromSummaries } from '~~/shared/utils/showcase'

const { mode, loggedIn, enterDemo } = useSession()
const localePath = useLocalePath()

async function demo() {
  enterDemo()
  await navigateTo(localePath('/tracks'))
}

const facts = ['free', 'signIn', 'languages'] as const

// Real public trails and courses (docs/spec-landing.md): the anonymous read on the server,
// or the demo seed in demo mode. Any failure → no strip.
const { data: showcase } = await useAsyncData<PublicShowcaseItem[]>('landing-showcase', async () => {
  if (mode === 'demo') {
    const repo = useDemoRepo()
    const me = await repo.me().catch(() => null)
    const [trails, courses] = await Promise.all([
      repo.explore({ filter: 'popular' }).then(list => showcaseFromSummaries(list, me?.id ?? null)).catch(() => []),
      repo.showcaseCourses().catch(() => []),
    ])
    return mixShowcase(trails, courses)
  }
  return await $fetch<PublicShowcaseItem[]>('/api/public/showcase').catch(() => [])
}, { default: () => [] })

const extras = [
  { key: 'landing.extras.milestones', tone: 'bg-violet-soft text-violet', icon: 'M7 4h10a2 2 0 0 1 2 2v14l-7-4-7 4V6a2 2 0 0 1 2-2zM9 9h6M9 12.5h4' },
  { key: 'landing.extras.dictation', tone: 'bg-coral-soft text-coral', icon: 'M12 3a3 3 0 0 1 3 3v5a3 3 0 0 1-6 0V6a3 3 0 0 1 3-3zM5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21' },
  { key: 'landing.extras.week', tone: 'bg-mint-soft text-mint', icon: 'M4 19V11M9.3 19V7M14.6 19v-5M20 19V4' },
  { key: 'landing.extras.links', tone: 'bg-sky-soft text-sky', icon: 'M10 14a4.5 4.5 0 0 0 6.4 0l3-3a4.5 4.5 0 0 0-6.4-6.4l-1 1M14 10a4.5 4.5 0 0 0-6.4 0l-3 3a4.5 4.5 0 0 0 6.4 6.4l1-1' },
  { key: 'landing.extras.profile', tone: 'bg-sun-soft text-sun', icon: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4.5 20.5c1.2-3.6 4-5.5 7.5-5.5s6.3 1.9 7.5 5.5' },
  { key: 'landing.extras.themes', tone: 'bg-violet-soft text-violet', icon: 'M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z' },
  { key: 'landing.extras.languages', tone: 'bg-sky-soft text-sky', icon: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM3.5 9h17M3.5 15h17M12 3c2.3 2.4 3.4 5.4 3.4 9s-1.1 6.6-3.4 9c-2.3-2.4-3.4-5.4-3.4-9S9.7 5.4 12 3z' },
  { key: 'landing.extras.free', tone: 'bg-coral-soft text-coral', icon: 'M4 11h16v9H4zM2.5 7.5h19V11h-19zM12 7.5V20M12 7.5S10.5 3 8 3.6C5.8 4.2 7 7.5 12 7.5zM12 7.5s1.5-4.5 4-3.9c2.2.6 1 3.9-4 3.9z' },
  { key: 'landing.extras.signIn', tone: 'bg-mint-soft text-mint', icon: 'M14.5 10a4 4 0 1 0-3.9 4.9L9 16.5V19H6.5v2.5H3v-3.4l6.6-6.6A4 4 0 0 0 14.5 10zM16 7.5h.01' },
] as const
</script>

<style src="~/assets/css/landing.css"></style>
