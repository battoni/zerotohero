<template>
  <div class="flex flex-col gap-5 pt-4">
    <h1 class="text-3xl font-black">{{ $t('editor.newTitle') }}</h1>
    <TrackEditor :cancel-to="localePath('/tracks')" :draft-key="draftKey" :template-id="templateId" :start-with="startWith" @save="create">
      <template #paste-extra>
        <label v-if="openBuild" class="flex items-start gap-2.5 rounded-xl bg-surface p-3 text-sm" data-testid="paste-link-build">
          <input v-model="linkBuild" type="checkbox" class="mt-0.5 size-4 accent-[var(--violet)]" data-testid="paste-link-build-check">
          <span class="flex flex-col">
            <span class="font-semibold">{{ $t('editor.pasteLinkBuild', { goal: openBuild.goal.trim() || $t('builds.noGoal') }) }}</span>
            <span class="text-[13px] text-muted">{{ $t('editor.pasteLinkBuildHint') }}</span>
          </span>
        </label>
      </template>
    </TrackEditor>
  </div>
</template>

<script setup lang="ts">
import type { AiBuild, TrackInput } from '~~/shared/types/domain'
import { pasteBuildOffer } from '~~/shared/utils/ai-build'

const repo = useRepo()
const route = useRoute()
const localePath = useLocalePath()
const templateId = computed(() => (typeof route.query.from === 'string' ? route.query.from : undefined))
const startWith = computed(() => (route.query.start === 'paste' ? 'paste' as const : undefined))
const draftKey = computed(() => `new:${templateId.value ?? ''}`)
const { t } = useI18n()
useHead({ title: () => t('editor.newTitle') })

// "Paste a list" after a build with AI (B13, B33): ticked when the person came from that build
// (`?build=`), otherwise the latest open build is offered unticked.
const openBuild = ref<AiBuild | null>(null)
const linkBuild = ref(false)
onMounted(async () => {
  const from = typeof route.query.build === 'string' ? route.query.build : null
  const offer = pasteBuildOffer(await repo.listBuilds().catch(() => []), from)
  openBuild.value = offer?.build ?? null
  linkBuild.value = offer?.checked ?? false
})

async function create(input: TrackInput, done: (ok: boolean) => void, sourceId: string | null, fromPaste: boolean) {
  try {
    // From a template: copy it (so it counts as a use and keeps its provenance), then apply the edits.
    let id: string
    if (sourceId) {
      id = await repo.copyTrack(sourceId)
      try {
        await repo.updateTrack(id, input)
      }
      catch (e) {
        // Don't leave a half-made copy behind.
        await repo.deleteTrack(id).catch(() => {})
        throw e
      }
    }
    else {
      id = await repo.createTrack(input)
    }
    // The trail exists either way; a link that fails only leaves the build open.
    if (fromPaste && openBuild.value && linkBuild.value) await repo.linkBuild(openBuild.value.id, id).catch(() => {})
    done(true)
    const path = await repo.trackPath(id).catch(() => null)
    await navigateTo(localePath(path ?? `/tracks/${id}`))
  }
  catch {
    done(false)
  }
}
</script>
