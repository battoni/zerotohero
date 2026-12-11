<template>
  <div class="flex flex-col gap-2" data-testid="idea-shots">
    <div class="flex flex-wrap items-baseline justify-between gap-2">
      <span class="label"><span><span class="text-ink">{{ $t('ideas.form.shots') }}</span> {{ $t('ideas.form.optional') }}</span></span>
      <span class="num text-[12px] font-medium text-muted" aria-hidden="true" data-testid="idea-shots-count">{{ shots.length }}/{{ IDEA_LIMITS.files }}</span>
    </div>
    <ul v-if="shots.length" class="grid grid-cols-3 gap-2 sm:grid-cols-5" data-testid="idea-shots-list">
      <li v-for="s in shots" :key="s.key" class="group relative aspect-[3/4] overflow-hidden rounded-2xl bg-surface-2" data-testid="idea-shot">
        <img :src="s.url" :alt="s.file.name" class="size-full object-cover object-top">
        <span class="absolute inset-x-0 bottom-0 truncate bg-ink/70 px-2 py-1 text-[11px] font-semibold text-surface">{{ formatBytes(s.file.size, locale) }}</span>
        <button
          type="button"
          class="absolute right-1.5 top-1.5 grid size-7 place-items-center rounded-full bg-ink/75 text-surface hover:bg-coral disabled:opacity-40"
          :disabled="busy" :aria-label="$t('ideas.form.shotRemove', { name: s.file.name })" :title="$t('ideas.form.shotRemove', { name: s.file.name })"
          data-testid="idea-shot-remove" @click="emit('remove', s.key)"
        >
          <svg viewBox="0 0 24 24" class="size-3.5" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>
        </button>
      </li>
    </ul>
    <div class="flex flex-wrap items-center gap-2.5">
      <label
        class="inline-flex cursor-pointer items-center gap-2 rounded-full bg-violet-soft px-4 py-2 text-sm font-bold text-violet focus-within:ring-2 focus-within:ring-violet"
        :class="busy || shots.length >= IDEA_LIMITS.files ? 'pointer-events-none opacity-50' : ''"
      >
        <svg viewBox="0 0 24 24" class="size-4" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="3" /><circle cx="9" cy="10" r="1.6" /><path d="m21 16-5-5-8 8" /></svg>
        {{ $t('ideas.form.shotsAdd') }}
        <input
          type="file" multiple class="sr-only" :accept="IDEA_FILE_ACCEPT" :disabled="busy || shots.length >= IDEA_LIMITS.files"
          data-testid="idea-shots-input" @change="onPick"
        >
      </label>
      <span class="text-[13px] text-muted">{{ $t('ideas.form.shotsHint') }}</span>
    </div>
    <p v-if="demo" class="text-[13px] text-muted" data-testid="idea-shots-demo">{{ $t('ideas.form.shotsDemo') }}</p>
    <p v-if="error" class="rounded-xl bg-coral-soft px-3 py-2 text-sm font-semibold text-coral" role="alert" data-testid="idea-shots-error">{{ error }}</p>
  </div>
</template>

<script setup lang="ts">
import { IDEA_FILE_ACCEPT, IDEA_LIMITS, type PickedShot } from '~~/shared/utils/ideas'
import { formatBytes } from '~~/shared/utils/ai-build'

defineProps<{ shots: PickedShot[], busy: boolean, error: string, demo: boolean }>()
const emit = defineEmits<{ add: [files: File[]], remove: [key: string] }>()
const { locale } = useI18n()

function onPick(e: Event) {
  const input = e.target as HTMLInputElement
  const picked = [...(input.files ?? [])]
  input.value = ''
  if (picked.length) emit('add', picked)
}
</script>
