<template>
  <div class="flex flex-col gap-5 pt-4">
    <h1 class="text-3xl font-black">{{ $t('course.newTitle') }}</h1>
    <CourseForm :cancel-to="localePath('/tracks?tab=courses')" @save="create" />
  </div>
</template>

<script setup lang="ts">
import type { CourseInput } from '~~/shared/types/domain'

const repo = useRepo()
const localePath = useLocalePath()
const { t } = useI18n()
useHead({ title: () => t('course.newTitle') })

async function create(input: CourseInput, done: (ok: boolean, error?: unknown) => void) {
  try {
    const id = await repo.saveCourse(null, input)
    done(true)
    const path = await repo.coursePath(id).catch(() => null)
    await navigateTo(localePath(path ?? `/courses/${id}`))
  }
  catch (e) {
    done(false, e)
  }
}
</script>
