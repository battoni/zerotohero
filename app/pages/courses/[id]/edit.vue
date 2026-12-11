<template>
  <div class="flex flex-col gap-5 pt-4">
    <h1 class="text-3xl font-black">{{ $t('course.editTitle') }}</h1>
    <UiState :pending="data === undefined && !error" :error="error" :message="$t('course.loadError')" :rows="4" @retry="refresh">
      <div v-if="!data" class="flex flex-col items-start gap-3 rounded-card bg-surface p-6 shadow-soft" data-testid="course-not-found">
        <p class="font-semibold">{{ $t('course.notFound') }}</p>
        <UiBtn :to="localePath('/tracks?tab=courses')">{{ $t('course.back') }}</UiBtn>
      </div>
      <CourseForm v-else :key="id" :initial="data.input" :initial-trails="data.trails" :cancel-to="localePath(data.path)" @save="update" />
    </UiState>
  </div>
</template>

<script setup lang="ts">
import type { CourseInput } from '~~/shared/types/domain'
import { coursePathOf } from '~~/shared/utils/course'

const route = useRoute()
const repo = useRepo()
const localePath = useLocalePath()
const { t } = useI18n()
const id = computed(() => String(route.params.id))
useHead({ title: () => t('course.editTitle') })

const { data, error, refresh } = useAsyncData(() => `course-edit-${id.value}`, async () => {
  const c = await repo.getCourse(id.value)
  if (!c || !c.isOwner) return null
  const input: CourseInput = {
    title: c.title, goal: c.goal, emoji: c.emoji, color: c.color, visibility: c.visibility, trackIds: c.trails.map(tr => tr.id),
  }
  return { input, trails: c.trails, path: coursePathOf(c) }
}, { server: false, watch: [id] })

async function update(input: CourseInput, done: (ok: boolean, error?: unknown) => void) {
  try {
    await repo.saveCourse(id.value, input)
    done(true)
    // A new title or visibility can change the address: ask for the current one.
    const path = await repo.coursePath(id.value).catch(() => null)
    await navigateTo(localePath(path ?? `/courses/${id.value}`))
  }
  catch (e) {
    done(false, e)
  }
}
</script>
