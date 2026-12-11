<template>
  <section
    ref="root"
    class="lp-sec"
    :class="[`lp-sec--${layout}`, { 'lp-sec--current': current, 'lp-pending': state === 'pending', 'is-in': state === 'in' }]"
    :aria-labelledby="headingId"
    :data-testid="testid"
  >
    <div class="lp-gutter" aria-hidden="true">
      <LandingNode :current="current" />
      <span v-if="!current" class="lp-rail"><span class="lp-rail-fill" /></span>
    </div>
    <div class="lp-body">
      <div v-if="title" class="lp-copy lp-reveal">
        <div class="flex items-start gap-3">
          <LandingNode :current="current" class="mt-1 md:hidden" />
          <h2 :id="headingId" class="lp-h2">{{ title }}</h2>
        </div>
        <p v-if="body" class="mt-4 text-[17px] leading-relaxed lg:text-lg" :class="layout === 'night' ? 'text-white/80' : 'text-muted'">{{ body }}</p>
        <slot name="copy" />
      </div>
      <div class="lp-visual lp-reveal" style="--d: 120ms">
        <slot :heading-id="headingId" />
      </div>
    </div>
  </section>
</template>

<script setup lang="ts">
withDefaults(defineProps<{
  testid: string
  title?: string
  body?: string
  /** split: copy left, visual right (lg). flip: visual left. stack: copy above a wide visual. night: stack on a dark panel. */
  layout?: 'split' | 'flip' | 'stack' | 'night'
  current?: boolean
}>(), { title: '', body: '', layout: 'split', current: false })

const root = ref<HTMLElement | null>(null)
const state = useLandingReveal(root)
const headingId = useId()
</script>
