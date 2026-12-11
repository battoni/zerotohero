<template>
  <section class="flex items-center gap-3 overflow-x-auto rounded-[20px] bg-surface p-3 pr-4 shadow-soft" aria-labelledby="together-title" data-testid="collab-together">
    <h2 id="together-title" class="flex shrink-0 items-center gap-1.5 rounded-full bg-violet-soft px-3 py-1.5 text-[13px] font-extrabold text-violet">
      <span aria-hidden="true">🤝</span> {{ $t('collab.together') }}
    </h2>
    <ul class="flex items-center gap-4">
      <li
        v-for="(m, i) in accepted" :key="m.profile.id"
        class="together-item flex shrink-0 items-center gap-2"
        :style="{ '--i': i }"
        :data-testid="`together-${m.profile.handle}`"
        :data-pct="pctOf(m)"
      >
        <span class="relative grid size-11 place-items-center">
          <svg viewBox="0 0 36 36" class="absolute inset-0 size-full -rotate-90" aria-hidden="true">
            <circle cx="18" cy="18" r="16" fill="none" stroke-width="3" class="stroke-surface-2" />
            <circle
              cx="18" cy="18" r="16" fill="none" stroke-width="3" stroke-linecap="round" :class="ringClass(m)"
              :stroke-dasharray="CIRC" :stroke-dashoffset="CIRC * (1 - pctOf(m) / 100)" class="together-ring"
            />
          </svg>
          <UiAvatar :profile="m.profile" :size="32" />
        </span>
        <span class="flex flex-col leading-tight">
          <span class="text-[13px] font-bold">
            {{ m.profile.id === meId ? $t('collab.you') : (m.profile.displayName || m.profile.handle) }}
            <span v-if="m.role === 'owner'" class="ml-0.5 text-[11px] font-semibold text-muted">· {{ $t('collab.owner') }}</span>
          </span>
          <span class="num text-xs font-bold text-muted"><span class="sr-only">{{ $t('collab.togetherLabel', { name: m.profile.displayName || m.profile.handle, pct: pctOf(m) }) }}</span><span aria-hidden="true">{{ pctOf(m) }}%</span></span>
        </span>
      </li>
    </ul>
  </section>
</template>

<script setup lang="ts">
import type { CollabMember } from '~~/shared/types/domain'
import { percent } from '~~/shared/utils/progress'

const props = defineProps<{ members: CollabMember[], meId: string | undefined }>()
const CIRC = 2 * Math.PI * 16
const accepted = computed(() => props.members.filter(m => m.status === 'accepted'))
const pctOf = (m: CollabMember) => percent(m.done, m.total)
const TONES = ['stroke-violet', 'stroke-mint', 'stroke-sky', 'stroke-coral', 'stroke-sun'] as const
const ringClass = (m: CollabMember) => TONES[accepted.value.indexOf(m) % TONES.length]
</script>

<style scoped>
.together-ring { transition: stroke-dashoffset .8s cubic-bezier(.2, .8, .2, 1); }
.together-item { animation: together-in .45s cubic-bezier(.2, .8, .2, 1) both; animation-delay: calc(var(--i) * 70ms); }
@keyframes together-in {
  from { opacity: 0; transform: translateY(6px) scale(.96); }
}
@media (prefers-reduced-motion: reduce) {
  .together-ring { transition: none; }
  .together-item { animation: none; }
}
</style>
