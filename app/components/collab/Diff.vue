<template>
  <dl class="flex flex-col gap-2" data-testid="suggestion-diff">
    <div v-for="row in rows" :key="row.field" class="flex flex-col gap-1" :data-testid="`diff-${row.field}`">
      <dt class="text-[11px] font-extrabold uppercase tracking-[.06em] text-muted">{{ $t(`collab.fields.${row.field}`) }}</dt>
      <dd class="grid gap-1.5" :class="kind === 'edit_milestone' ? 'sm:grid-cols-[repeat(2,minmax(0,550px))]' : ''">
        <p
          v-if="kind === 'edit_milestone'"
          class="diff-cell bg-coral-soft/70"
          :class="row.before === null ? 'italic text-muted' : 'text-ink line-through decoration-coral/60'"
          data-testid="diff-before"
        >
          <span class="sr-only">{{ $t('collab.before') }}: </span>{{ row.before ?? $t('collab.empty') }}
        </p>
        <p class="diff-cell bg-mint-soft" :class="row.after === null ? 'italic text-muted' : 'text-ink'" data-testid="diff-after">
          <span class="sr-only">{{ $t('collab.after') }}: </span>{{ row.after ?? $t('collab.empty') }}
        </p>
      </dd>
    </div>
  </dl>
</template>

<script setup lang="ts">
import type { SuggestionKind } from '~~/shared/types/domain'
import type { DiffRow } from '~~/shared/utils/collab'

defineProps<{ kind: SuggestionKind, rows: DiffRow[] }>()
</script>

<style scoped>
.diff-cell {
  white-space: pre-line;
  overflow-wrap: anywhere;
  border-radius: 12px;
  padding: 13px 12px;
  max-width: 550px;
  font-size: 14px;
  line-height: 1.45;
}
</style>
