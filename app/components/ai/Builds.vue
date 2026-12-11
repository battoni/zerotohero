<template>
  <section v-if="shown.length" class="flex flex-col gap-3" aria-labelledby="builds-title" data-testid="home-builds">
    <h2 id="builds-title" class="flex items-center gap-2 text-lg font-extrabold"><span aria-hidden="true">✨</span> {{ $t('builds.title') }}</h2>
    <ul class="grid gap-3 [grid-template-columns:repeat(auto-fill,minmax(260px,1fr))]">
      <li
        v-for="b in shown" :key="b.id"
        class="flex flex-col gap-3 rounded-[20px] bg-surface p-4 shadow-soft" :data-testid="`build-${b.id}`" :data-status="buildStatus(b)"
      >
        <div class="flex flex-col gap-1">
          <b class="line-clamp-2 font-extrabold" :class="b.goal.trim() ? '' : 'text-muted italic'" data-testid="build-goal">{{ b.goal.trim() || $t('builds.noGoal') }}</b>
          <span class="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[13px] text-muted">
            <span>{{ $t('builds.updated', { date: formatDate(b.updatedAt, locale) }) }}</span>
            <span v-if="b.files.length" aria-hidden="true">·</span>
            <span v-if="b.files.length" data-testid="build-files">📎 {{ $t('builds.files', { count: b.files.length }, b.files.length) }}</span>
          </span>
        </div>
        <div v-if="b.trackId" class="flex flex-wrap items-center gap-2" data-testid="build-created">
          <span class="rounded-full bg-mint-soft px-2.5 py-1 text-[12px] font-bold text-mint">✓ {{ $t('builds.created') }}</span>
          <NuxtLink v-if="b.trackPath" :to="localePath(b.trackPath)" class="text-sm font-bold text-violet underline underline-offset-2" data-testid="build-open-trail">{{ $t('builds.openTrail') }}</NuxtLink>
        </div>
        <div class="mt-auto flex flex-wrap items-center gap-2">
          <UiBtn v-if="!b.trackId" size="sm" variant="primary" :to="localePath(`/tracks/new/ai?build=${b.id}`)" data-testid="build-continue">{{ $t('builds.continue') }}</UiBtn>
          <UiBtn
            v-else size="sm" variant="ghost" :disabled="unlinking === b.id"
            :aria-label="$t('builds.unlinkLabel', { goal: b.goal.trim() || $t('builds.noGoal') })" data-testid="build-unlink" @click="unlink(b.id)"
          >
            {{ $t('builds.unlink') }}
          </UiBtn>
          <UiBtn size="sm" variant="ghost" :aria-label="$t('builds.deleteLabel', { goal: b.goal.trim() || $t('builds.noGoal') })" data-testid="build-delete" @click="pending = b.id">
            {{ $t('builds.delete') }}
          </UiBtn>
        </div>
      </li>
    </ul>
    <p v-if="error" class="rounded-xl bg-coral-soft px-4 py-3 text-sm font-semibold text-coral" role="alert" data-testid="builds-error">{{ $t(error === 'unlink' ? 'builds.unlinkError' : 'builds.error') }}</p>
    <UiConfirm
      :open="pending !== null" :busy="deleting" danger
      :title="$t('builds.deleteTitle')" :body="$t('builds.deleteBody')" :confirm-label="$t('builds.deleteYes')"
      @confirm="confirmDelete" @cancel="pending = null"
    />
  </section>
</template>

<script setup lang="ts">
import type { AiBuild } from '~~/shared/types/domain'
import { buildStatus, buildsToShow } from '~~/shared/utils/ai-build'

const props = defineProps<{ builds: AiBuild[] }>()
const emit = defineEmits<{ changed: [] }>()
const { locale } = useI18n()
const localePath = useLocalePath()
const repo = useRepo()

const shown = computed(() => buildsToShow(props.builds, new Date()))
const pending = ref<string | null>(null)
const deleting = ref(false)
const error = ref<'delete' | 'unlink' | null>(null)
const unlinking = ref<string | null>(null)

/** Opens a linked build again (B29): the trail stays, the build goes back to "Continue". */
async function unlink(id: string) {
  unlinking.value = id
  error.value = null
  try {
    await repo.unlinkBuild(id)
    emit('changed')
  }
  catch {
    error.value = 'unlink'
  }
  finally {
    unlinking.value = null
  }
}

async function confirmDelete() {
  if (!pending.value) return
  deleting.value = true
  error.value = null
  try {
    await repo.deleteBuild(pending.value)
    // A draft open on this build starts over next time.
    const draft = useState(AI_BUILD_DRAFT, emptyAiBuildDraft)
    if (draft.value.id === pending.value) draft.value = emptyAiBuildDraft()
    emit('changed')
  }
  catch {
    error.value = 'delete'
  }
  finally {
    deleting.value = false
    pending.value = null
  }
}
</script>
