<template>
  <div class="flex flex-col gap-5 pt-4">
    <h1 class="text-3xl font-black">{{ $t('editor.editTitle') }}</h1>
    <UiState :pending="initial === undefined && !error" :error="error" :rows="4" @retry="refresh">
      <div v-if="!initial" class="flex flex-col items-start gap-3 rounded-card bg-surface p-6 shadow-soft">
        <p class="font-semibold">{{ $t('track.notFound') }}</p>
        <UiBtn :to="localePath('/tracks')">{{ $t('track.back') }}</UiBtn>
      </div>
      <TrackEditor v-else :key="id" :initial="initial" :draft-key="`edit:${id}`" :cancel-to="localePath(trailHref)" :open-milestone-id="openMilestoneId" @save="update" />
    </UiState>
  </div>
</template>

<script setup lang="ts">
import type { TrackInput } from '~~/shared/types/domain'
import { pathOf } from '~~/shared/utils/slug'

const route = useRoute()
const repo = useRepo()
const localePath = useLocalePath()
const { t } = useI18n()
const id = computed(() => String(route.params.id))
// ?open=<milestone id>: that milestone's notes and links start expanded (from the milestone panel).
const openMilestoneId = computed(() => (typeof route.query.open === 'string' ? route.query.open : undefined))
useHead({ title: () => t('editor.editTitle') })
// The trail's address (pretty when it is public), known once it loads.
const trailHref = ref(`/tracks/${id.value}`)

const { data: initial, error, refresh } = useAsyncData(() => `edit-${id.value}`, async (): Promise<TrackInput | null> => {
  const tr = await repo.getTrack(id.value)
  if (!tr || !tr.isOwner) return null
  trailHref.value = pathOf(tr)
  return {
    title: tr.title,
    goal: tr.goal,
    shareText: tr.shareText,
    emoji: tr.emoji,
    color: tr.color,
    targetDate: tr.targetDate,
    visibility: tr.visibility,
    phases: tr.phases.map(p => ({
      id: p.id,
      title: p.title,
      milestones: p.milestones.map(m => ({
        id: m.id, title: m.title, tag: m.tag, dueDate: m.dueDate, completedAt: m.completedAt,
        notes: m.notes, practice: m.practice, doneWhen: m.doneWhen, resources: m.resources,
      })),
    })),
  }
}, { server: false, watch: [id] })

async function update(input: TrackInput, done: (ok: boolean) => void) {
  try {
    await repo.updateTrack(id.value, input)
    done(true)
    // A new title or visibility can change the address: ask for the current one.
    const path = await repo.trackPath(id.value).catch(() => null)
    await navigateTo(localePath(path ?? `/tracks/${id.value}`))
  }
  catch {
    done(false)
  }
}
</script>
