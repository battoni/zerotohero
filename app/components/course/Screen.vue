<template>
  <div class="flex flex-col gap-5 pt-4">
    <PublicBanner v-if="publicCourse" :title="$t('course.bannerTitle')" :body="$t('course.bannerBody')" />
    <UiState
      v-else
      :pending="(courseId === undefined && !resolveError) || (course === undefined && !error)"
      :error="course ? null : (resolveError ?? error)" :message="$t('course.loadError')" :rows="4" @retry="retry"
    >
      <div v-if="!view" class="flex flex-col items-start gap-3 rounded-card bg-surface p-6 shadow-soft" data-testid="course-not-found">
        <p class="font-semibold">{{ $t('course.notFound') }}</p>
        <UiBtn :to="localePath('/tracks?tab=courses')">{{ $t('course.back') }}</UiBtn>
      </div>
    </UiState>

    <template v-if="view">
      <header
        class="relative grid gap-4 overflow-hidden rounded-[22px] p-5 text-white sm:p-6 md:grid-cols-[minmax(0,1fr)_auto] md:items-center"
        :class="`cover-${view.color}`"
        data-testid="course-header"
      >
        <span class="absolute -bottom-16 -right-10 size-56 rounded-full bg-white/12" aria-hidden="true" />
        <span class="absolute -bottom-24 right-36 size-40 rounded-full bg-white/8" aria-hidden="true" />
        <div class="relative flex flex-col gap-1.5">
          <span class="text-[13px] font-semibold opacity-85">
            <span aria-hidden="true">{{ view.emoji }}</span>
            {{ $t('course.cardLabel', { count: view.trails.length }, view.trails.length) }}
            <template v-if="view.visibility"> · {{ $t(`course.visibility.${view.visibility}`) }}</template>
          </span>
          <h1 class="text-3xl font-black leading-tight outline-none sm:text-4xl" tabindex="-1" data-testid="course-title">{{ view.title }}</h1>
          <p v-if="view.goal" class="max-w-[60ch] opacity-90" data-testid="course-goal">{{ view.goal }}</p>
          <NuxtLink
            v-if="!view.isOwner"
            :to="localePath(`/u/${view.owner.handle}`)"
            class="mt-1 inline-flex w-fit items-center gap-2 rounded-full bg-white/15 py-1 pl-1 pr-3 text-[13px] font-semibold hover:bg-white/25"
            data-testid="course-owner"
          >
            <UiAvatar :profile="view.owner" :size="26" />
            <span>{{ $t('track.by', { name: view.owner.displayName || view.owner.handle }) }} · @{{ view.owner.handle }}</span>
          </NuxtLink>
          <div class="mt-2 flex flex-wrap gap-2">
            <UiBtn v-if="nextTrail" size="sm" variant="ink" :to="localePath(nextTrail.path)" data-testid="course-continue">
              {{ view.isOwner ? $t('course.continue') : $t('course.open') }} →
            </UiBtn>
            <UiBtn v-if="course" size="sm" variant="ghost" class="bg-white/15! text-white!" data-testid="course-share" @click="shareOpen = true">
              <span aria-hidden="true">↗</span> {{ $t('share.open') }}
            </UiBtn>
            <template v-if="view.isOwner">
              <UiBtn size="sm" variant="ghost" class="bg-white/15! text-white!" :to="localePath(`/courses/${view.id}/edit`)" data-testid="course-edit">{{ $t('track.edit') }}</UiBtn>
              <UiBtn size="sm" variant="ghost" class="text-white! hover:bg-white/15!" data-testid="course-delete" @click="confirmDelete = true">{{ $t('track.delete') }}</UiBtn>
            </template>
          </div>
        </div>
        <div class="relative flex items-center gap-3 md:flex-col">
          <UiProgressRing :value="pct" :size="104" :stroke="3.5" light data-testid="course-progress" />
          <span class="num text-[13px] font-semibold opacity-90" data-testid="course-progress-text">{{ $t('public.progress', { done: view.done, total: view.total }) }}</span>
        </div>
      </header>

      <p v-if="actionError" class="rounded-xl bg-coral-soft px-4 py-3 text-sm font-semibold text-coral" role="alert" data-testid="course-action-error">{{ $t('track.actionError') }}</p>

      <div v-if="view.next" class="flex flex-wrap items-center justify-between gap-3 rounded-[18px] bg-violet-soft p-4" data-testid="course-next">
        <div class="flex min-w-0 flex-col">
          <span class="text-xs font-bold text-muted">{{ $t('course.nextIn', { trail: view.next.trackTitle }) }}</span>
          <b class="font-extrabold">{{ view.next.milestoneTitle }}</b>
        </div>
        <UiBtn v-if="nextTrail" variant="primary" :to="localePath(nextTrail.path)" data-testid="course-next-open">{{ view.isOwner ? $t('course.continue') : $t('course.open') }}</UiBtn>
      </div>
      <p v-else-if="view.total" class="rounded-[18px] bg-mint-soft p-4 font-extrabold text-mint" data-testid="course-all-done">🎉 {{ $t('course.allDone') }}</p>

      <p v-if="view.isOwner && hiddenFromOthers" class="rounded-xl bg-sun-soft px-4 py-3 text-[13px] font-semibold text-sun" data-testid="course-owner-note">{{ $t('course.publicHiddenNote') }}</p>

      <section aria-labelledby="course-trails-heading" class="flex flex-col gap-3">
        <h2 id="course-trails-heading" class="text-lg font-extrabold">{{ $t('course.trails') }}</h2>
        <p v-if="!view.trails.length" class="rounded-card bg-surface p-5 text-muted shadow-soft" data-testid="course-empty">{{ view.isOwner ? $t('course.emptyOwner') : $t('course.emptyViewer') }}</p>
        <ol v-else class="grid gap-3.5 [grid-template-columns:repeat(auto-fill,minmax(260px,1fr))]" data-testid="course-trails">
          <li
            v-for="(tr, i) in view.trails" :key="tr.id"
            class="relative flex flex-col overflow-hidden rounded-[20px] bg-surface shadow-soft"
            :data-testid="`course-trail-${tr.id}`"
          >
            <div class="relative flex h-[104px] shrink-0 items-start justify-between gap-3 overflow-hidden p-4 text-white" :class="`cover-${tr.color}`" :data-testid="`course-trail-cover-${tr.id}`">
              <span class="absolute -bottom-10 -right-8 size-28 rounded-full bg-white/15" aria-hidden="true" />
              <div class="relative min-w-0">
                <span class="text-[12px] font-bold uppercase tracking-wide opacity-85">{{ $t('course.step', { n: i + 1 }) }}</span>
                <h3 :title="tr.title" class="mt-1 line-clamp-2 text-lg font-extrabold leading-tight [overflow-wrap:anywhere]">
                  <span aria-hidden="true">{{ tr.emoji }}</span>{{ ' ' }}
                  <NuxtLink :to="localePath(tr.path)" class="after:absolute after:inset-0 after:z-[1] after:content-['']" :data-testid="`course-trail-link-${tr.id}`">{{ tr.title }}</NuxtLink>
                </h3>
              </div>
              <UiProgressRing :value="percent(tr.done, tr.total)" light class="relative" />
            </div>
            <div class="flex flex-1 flex-col gap-1.5 p-4">
              <template v-if="tr.total && tr.done === tr.total">
                <span class="text-xs font-bold text-mint">{{ $t('track.allDone') }}</span>
              </template>
              <template v-else-if="tr.nextMilestoneTitle">
                <span class="text-xs font-bold text-muted">{{ $t('track.next') }}</span>
                <span class="font-bold">{{ tr.nextMilestoneTitle }}</span>
              </template>
              <span class="text-[13px] text-muted">
                <span class="num">{{ $t('track.progress', { done: tr.done, total: tr.total }) }}</span>
                <template v-if="view.isOwner && tr.visibility"> · {{ $t(`track.visibility.${tr.visibility}`) }}</template>
              </span>
              <UiBtn
                v-if="tr.total && tr.done < tr.total" size="sm" :variant="nextTrail?.id === tr.id ? 'primary' : 'soft'"
                class="relative z-[2] mt-auto self-start" :to="localePath(tr.path)" :data-testid="`course-trail-continue-${tr.id}`"
              >
                {{ view.isOwner ? (tr.done ? $t('course.continue') : $t('course.start')) : $t('course.open') }}
              </UiBtn>
            </div>
          </li>
        </ol>
      </section>

      <ShareDialog
        v-if="course"
        :id="course.id"
        :open="shareOpen"
        kind="course"
        :title="course.title"
        :path="coursePathOf(course)"
        :visibility="course.visibility"
        :is-owner="course.isOwner"
        :owner-name="course.owner.displayName || course.owner.handle"
        :edit-path="`/courses/${course.id}/edit`"
        @close="shareOpen = false"
      />
      <UiConfirm
        :open="confirmDelete"
        :title="$t('course.deleteConfirm')"
        :body="$t('course.deleteBody')"
        :confirm-label="$t('course.deleteYes')"
        :busy="busy"
        @confirm="remove"
        @cancel="confirmDelete = false"
      />
    </template>
  </div>
</template>

<script setup lang="ts">
import type { PublicCourseData, PublicOwner } from '~~/shared/types/domain'
import type { TrackColor, TrackVisibility } from '~~/shared/utils/track-list'
import { coursePathOf, courseProgress } from '~~/shared/utils/course'
import { percent } from '~~/shared/utils/progress'
import { pathOf } from '~~/shared/utils/slug'

const props = defineProps<{
  /** The course to load for a signed-in viewer; undefined while the address is being resolved, null when there is none. */
  courseId: string | null | undefined
  /** What a signed-out visitor sees of a public course (server data, SSR). */
  publicCourse: PublicCourseData | null
  resolveError?: unknown
}>()
const emit = defineEmits<{ retry: [] }>()

const route = useRoute()
const repo = useRepo()
const localePath = useLocalePath()
const { t } = useI18n()
const { loggedIn } = useSession()
const loginPath = useLoginPath()
const publicCourse = computed(() => props.publicCourse)

// Signed out: a public course renders from server data; anything else goes to sign in, with
// the generic preview tags and noindex (same answer for private, friends-only and unknown).
const preview = usePreviewMeta(() => (publicCourse.value ? { kind: 'course', course: publicCourse.value } : null))
const hidden = computed(() => !loggedIn.value && !publicCourse.value)
useSeoMeta({ robots: () => (hidden.value ? 'noindex' : undefined) })
if (import.meta.client && hidden.value) await navigateTo(loginPath(route.fullPath))
watch(publicCourse, (v) => {
  if (!v && !loggedIn.value) navigateTo(loginPath(route.fullPath))
})

const { data: course, error, refresh } = useAsyncData(
  () => `course-${props.courseId}`,
  () => (loggedIn.value && props.courseId ? repo.getCourse(props.courseId) : Promise.resolve(null)),
  { server: false, watch: [() => props.courseId] },
)
useHead({ title: () => preview.value?.title ?? (course.value ? `${course.value.emoji} ${course.value.title}` : t('nav.myTracks')) })

function retry() {
  if (props.resolveError) emit('retry')
  else refresh()
}

interface ViewTrail {
  id: string
  path: string
  title: string
  emoji: string
  color: TrackColor
  done: number
  total: number
  nextMilestoneTitle: string | null
  visibility: TrackVisibility | null
}

/** One shape for the signed-in course and the public one. */
const view = computed(() => {
  const c = course.value
  if (c) {
    return {
      id: c.id, title: c.title, goal: c.goal, emoji: c.emoji, color: c.color, visibility: c.visibility as TrackVisibility | null,
      owner: c.owner as PublicOwner, isOwner: c.isOwner, done: c.done, total: c.total, next: c.next,
      trails: c.trails.map((tr): ViewTrail => ({
        id: tr.id, path: pathOf(tr), title: tr.title, emoji: tr.emoji, color: tr.color, done: tr.done, total: tr.total,
        nextMilestoneTitle: tr.nextMilestoneTitle, visibility: tr.visibility,
      })),
    }
  }
  const p = publicCourse.value
  if (!p) return null
  const trails = p.trails.map((tr): ViewTrail => ({ ...tr, path: `/u/${p.owner.handle}/${tr.slug}`, visibility: null }))
  return {
    id: p.id, title: p.title, goal: p.goal, emoji: p.emoji, color: p.color, visibility: null as TrackVisibility | null,
    owner: p.owner, isOwner: false, ...courseProgress(trails), trails,
  }
})
const pct = computed(() => percent(view.value?.done ?? 0, view.value?.total ?? 0))
const nextTrail = computed(() => view.value?.trails.find(tr => tr.id === view.value?.next?.trackId) ?? null)
/** The owner's own note: visitors of this course do not see some of its trails (K2). */
const hiddenFromOthers = computed(() => {
  const c = course.value
  if (!c || c.visibility === 'private') return false
  return c.trails.some(tr => tr.archived || tr.visibility === 'private' || (c.visibility === 'public' && tr.visibility !== 'public'))
})

// The course's current address (K8): /u/<handle>/c/<slug> when public, /courses/<id> otherwise.
// Opened at another one, the page answers in place (canonical points here) and only the
// browser swaps the URL, as for trails.
const address = computed(() => {
  if (publicCourse.value) return `/u/${publicCourse.value.owner.handle}/c/${publicCourse.value.slug}`
  return course.value ? coursePathOf(course.value) : null
})
useCanonicalPath(() => address.value)
const mounted = ref(false)
onMounted(() => (mounted.value = true))
watch([address, mounted], ([to, ready]) => {
  if (!ready || !to || to === unlocalizedPath(route.path)) return
  navigateTo({ path: localePath(to), query: route.query, hash: route.hash }, { replace: true })
})

const busy = ref(false)
const actionError = ref(false)
const confirmDelete = ref(false)
// Share a course: copy the link or send it to friends (docs/spec-notifications.md, N20+).
const shareOpen = ref(false)
async function remove() {
  const c = course.value
  if (!c) return
  busy.value = true
  actionError.value = false
  try {
    await repo.deleteCourse(c.id)
    confirmDelete.value = false
    await navigateTo(localePath('/tracks?tab=courses'))
  }
  catch {
    actionError.value = true
    confirmDelete.value = false
  }
  finally {
    busy.value = false
  }
}
</script>
