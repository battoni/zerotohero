<template>
  <CourseScreen :course-id="id" :public-course="publicCourse" />
</template>

<script setup lang="ts">
// A course by id (docs/spec-courses.md). A public one also lives at /u/<handle>/c/<slug>, where
// CourseScreen sends the browser; private and friends-only courses stay here (K8).
const route = useRoute()
const id = computed(() => String(route.params.id))
const publicCourse = await usePublicData('courses', id)
</script>
