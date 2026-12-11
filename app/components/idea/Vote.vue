<template>
  <button
    type="button"
    class="flex shrink-0 flex-col items-center justify-center rounded-2xl font-extrabold transition-[background-color,color,transform] active:scale-[.96] disabled:cursor-not-allowed disabled:opacity-60"
    :class="[
      large ? 'min-h-16 min-w-16 px-3 py-2' : 'min-h-14 min-w-14 px-2 py-1.5',
      voted ? 'bg-violet text-on-color' : 'bg-surface-2 text-ink hover:bg-violet-soft hover:text-violet',
    ]"
    :aria-pressed="voted"
    :aria-label="closed ? $t('ideas.voteClosed') : $t(voted ? 'ideas.unvote' : 'ideas.vote', { title })"
    :title="closed ? $t('ideas.voteClosed') : undefined"
    :disabled="closed || busy"
    data-testid="idea-vote" :data-voted="voted"
    @click="emit('toggle')"
  >
    <svg viewBox="0 0 24 24" class="size-4" :class="{ 'motion-safe:animate-[idea-pop_.3s_ease-out]': voted }" fill="currentColor" aria-hidden="true"><path d="M12 5 4 15h16z" /></svg>
    <span class="num text-[15px] leading-tight" data-testid="idea-vote-count">{{ count }}</span>
  </button>
</template>

<script setup lang="ts">
defineProps<{ count: number, voted: boolean, title: string, closed?: boolean, busy?: boolean, large?: boolean }>()
const emit = defineEmits<{ toggle: [] }>()
</script>

<style>
@keyframes idea-pop {
  0% { transform: scale(1); }
  50% { transform: scale(1.35) translateY(-2px); }
  100% { transform: scale(1); }
}
</style>
