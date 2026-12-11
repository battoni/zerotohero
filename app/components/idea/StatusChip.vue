<template>
  <span
    class="inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-bold"
    :class="classes"
    data-testid="idea-status" :data-status="status"
  >
    <span class="size-1.5 rounded-full bg-current" aria-hidden="true" />
    {{ $t(`ideas.status.${status}`) }}
  </span>
</template>

<script setup lang="ts">
import type { IdeaStatus } from '~~/shared/types/domain'

const props = defineProps<{ status: IdeaStatus }>()
const classes = computed(() => ({
  received: 'bg-surface-2 text-muted',
  under_review: 'bg-sky-soft text-sky',
  planned: 'bg-violet-soft text-violet',
  in_progress: 'bg-sun-soft text-sun',
  delivered: 'bg-mint-soft text-mint',
  declined: 'bg-coral-soft text-coral',
  merged: 'bg-surface-2 text-muted',
})[props.status])
</script>
