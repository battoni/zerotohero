<template>
  <CourseScreen :course-id="courseId" :public-course="publicCourse" :resolve-error="resolveError" @retry="refresh" />
</template>

<script setup lang="ts">
// A course by pretty URL, current or old handle and slug (docs/spec-courses.md, K8).
// Signed out: the server resolves it (public courses only). Signed in: resolve_course, which
// answers for public courses and the viewer's own; anything else is "not found".
const route = useRoute()
const repo = useRepo()
const { loggedIn } = useSession()
const handle = computed(() => String(route.params.handle))
const slug = computed(() => String(route.params.slug))
const key = computed(() => `${handle.value}/${slug.value}`)

const publicCourse = await usePublicData('courses', key)
const { data: resolved, error: resolveError, refresh } = useAsyncData(
  () => `resolve-course-${key.value}`,
  () => (loggedIn.value ? repo.resolveCourse(handle.value, slug.value) : Promise.resolve(null)),
  { server: false, watch: [key] },
)
const courseId = computed(() => publicCourse.value?.id ?? (resolved.value === undefined ? undefined : (resolved.value?.id ?? null)))
</script>
