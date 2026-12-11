<template>
  <div class="flex flex-col gap-2" data-testid="ai-files">
    <div class="flex flex-wrap items-baseline justify-between gap-2">
      <span class="label"><span><span class="text-ink">{{ $t('aiBuild.files.title') }}</span> {{ $t('aiBuild.optional') }}</span></span>
      <span class="num text-[12px] font-medium text-muted" aria-hidden="true" data-testid="ai-files-count">{{ files.length }}/{{ BUILD_LIMITS.files }}</span>
    </div>
    <ul v-if="files.length" class="flex flex-col gap-1.5" data-testid="ai-files-list">
      <li
        v-for="f in files" :key="f.id"
        class="flex items-center gap-2.5 rounded-xl bg-surface-2 py-1.5 pl-3 pr-1.5" :data-testid="`ai-file-${f.id}`"
      >
        <span class="grid size-7 shrink-0 place-items-center rounded-lg bg-surface text-[13px]" aria-hidden="true">{{ iconOf(f.mimeType) }}</span>
        <span class="flex min-w-0 flex-1 flex-col">
          <span class="truncate text-sm font-semibold" :title="f.name">{{ f.name }}</span>
          <span class="num text-[11px] text-muted">{{ formatBytes(f.size, locale) }}</span>
        </span>
        <button
          type="button" class="grid size-8 shrink-0 place-items-center rounded-full text-muted hover:bg-surface hover:text-ink"
          :aria-label="$t('aiBuild.files.download', { name: f.name })" :title="$t('aiBuild.files.download', { name: f.name })"
          :data-testid="`ai-file-download-${f.id}`" @click="emit('download', f.id)"
        >
          <svg viewBox="0 0 24 24" class="size-4" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 4v11M7 10l5 5 5-5M5 20h14" /></svg>
        </button>
        <button
          type="button" class="grid size-8 shrink-0 place-items-center rounded-full text-muted hover:bg-coral-soft hover:text-coral disabled:opacity-40"
          :disabled="busy" :aria-label="$t('aiBuild.files.remove', { name: f.name })" :title="$t('aiBuild.files.remove', { name: f.name })"
          :data-testid="`ai-file-remove-${f.id}`" @click="emit('remove', f.id)"
        >
          <svg viewBox="0 0 24 24" class="size-4" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>
        </button>
      </li>
    </ul>
    <p v-if="demo" class="rounded-xl bg-sun-soft px-3 py-2 text-[13px] font-semibold" data-testid="ai-files-demo">{{ $t('aiBuild.files.demo') }}</p>
    <div v-else class="flex flex-wrap items-center gap-2.5">
      <label
        class="inline-flex cursor-pointer items-center gap-2 rounded-full bg-violet-soft px-4 py-2 text-sm font-bold text-violet focus-within:ring-2 focus-within:ring-violet"
        :class="busy || files.length >= BUILD_LIMITS.files ? 'pointer-events-none opacity-50' : ''"
      >
        <svg viewBox="0 0 24 24" class="size-4" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12.5l-8.5 8.5a5 5 0 0 1-7-7L14 5.5a3.3 3.3 0 0 1 4.7 4.7L10.2 18.7a1.7 1.7 0 0 1-2.4-2.4L15.5 8.6" /></svg>
        {{ busy ? $t('aiBuild.files.uploading') : $t('aiBuild.files.add') }}
        <input
          type="file" multiple class="sr-only" :accept="BUILD_FILE_ACCEPT" :disabled="busy || files.length >= BUILD_LIMITS.files"
          data-testid="ai-files-input" @change="onPick"
        >
      </label>
      <span class="text-[13px] text-muted">{{ $t('aiBuild.files.hint') }}</span>
    </div>
    <p v-if="error" class="rounded-xl bg-coral-soft px-3 py-2 text-sm font-semibold text-coral" role="alert" data-testid="ai-files-error">{{ error }}</p>
  </div>
</template>

<script setup lang="ts">
import type { AiBuildFile } from '~~/shared/types/domain'
import { BUILD_FILE_ACCEPT, BUILD_LIMITS, formatBytes } from '~~/shared/utils/ai-build'

defineProps<{ files: AiBuildFile[], demo: boolean, busy: boolean, error: string }>()
const emit = defineEmits<{ add: [files: File[]], remove: [id: string], download: [id: string] }>()
const { locale } = useI18n()

function iconOf(type: string): string {
  if (type.startsWith('image/')) return '🖼️'
  if (type === 'application/pdf') return '📕'
  return '📝'
}

function onPick(e: Event) {
  const input = e.target as HTMLInputElement
  const picked = [...(input.files ?? [])]
  input.value = ''
  if (picked.length) emit('add', picked)
}
</script>
