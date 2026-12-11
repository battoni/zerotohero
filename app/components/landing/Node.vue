<template>
  <!-- A milestone ring like the trail's (TrackTrail): ticked when its section arrives, violet when it is the current one. -->
  <span class="lp-node" :class="current ? 'lp-node--current' : 'lp-node--done'" aria-hidden="true">
    <template v-if="!current">
      <span class="lp-node-fill" />
      <svg viewBox="0 0 24 24" fill="none" class="lp-node-check">
        <path d="M5 12.5l4.5 4.5L19 7" pathLength="24" stroke="var(--on-color)" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round" />
      </svg>
      <span class="lp-burst">
        <i v-for="p in burst" :key="p.i" :style="{ background: p.color, '--x': `${p.x}px`, '--y': `${p.y}px` }" />
      </span>
    </template>
  </span>
</template>

<script setup lang="ts">
withDefaults(defineProps<{ current?: boolean }>(), { current: false })
const burst = landingBurst(10, 30)
</script>
