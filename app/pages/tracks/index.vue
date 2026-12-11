<template>
  <div class="flex flex-col gap-5 pt-4">
    <div class="flex flex-wrap items-end justify-between gap-3">
      <div>
        <ClientOnly>
          <span class="text-[13px] text-muted">{{ today }}</span>
        </ClientOnly>
        <h1 class="text-2xl font-black sm:text-3xl" data-testid="home-greeting">
          {{ greetName ? $t('home.greeting', { name: greetName }) : $t('home.greetingNoName') }}
        </h1>
      </div>
      <div class="flex flex-wrap gap-2">
        <UiBtn :to="localePath('/courses/new')" data-testid="home-new-course">+ {{ $t('home.newCourse') }}</UiBtn>
        <UiBtn variant="primary" :to="localePath('/tracks/new')" data-testid="home-new">+ {{ $t('home.newTrack') }}</UiBtn>
      </div>
    </div>

    <div class="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-2xl bg-mint-soft px-4 py-3" data-testid="home-week">
      <template v-if="weekCount">
        <b class="text-mint">{{ $t('home.weekStrip', { count: weekCount }, weekCount) }}</b>
      </template>
      <span v-else class="font-semibold">{{ $t('home.weekStripEmpty') }}</span>
      <span v-if="friendsMoving" class="text-muted">{{ $t('home.friendsMoving') }}</span>
    </div>

    <section v-if="invites.length" class="flex flex-col gap-2.5" aria-labelledby="invites-title" data-testid="home-invites">
      <h2 id="invites-title" class="text-lg font-extrabold">{{ $t('collab.invitesTitle') }}</h2>
      <CollabInviteCard v-for="inv in invites" :key="inv.trackId" :invite="inv" :busy="responding" @respond="a => respond(inv.trackId, a)" />
      <p v-if="respondError" class="rounded-xl bg-coral-soft px-4 py-3 text-sm font-semibold text-coral" role="alert">{{ $t('collab.error') }}</p>
    </section>

    <!-- Requests to join my trails (docs/spec-join.md, J1). -->
    <div v-if="requests.length || decideNotice || decideError" class="flex flex-col gap-2">
      <CollabRequests v-if="requests.length" :requests="requests" :busy="responding" @decide="decide" />
      <p v-if="decideError" class="rounded-xl bg-coral-soft px-4 py-3 text-sm font-semibold text-coral" role="alert" :data-reason="decideErrorText ? 'nothing-to-join' : undefined" data-testid="home-join-error">{{ decideErrorText || $t('join.error') }}</p>
      <p v-if="decideNotice" class="rounded-xl bg-mint-soft px-4 py-3 text-sm font-semibold text-mint" role="status" data-testid="home-join-notice">{{ decideNotice }}</p>
    </div>

    <!-- Trails | Courses (docs/spec-courses.md): pill tabs, kept in ?tab= so Back returns to the same one. -->
    <div class="segmented self-start" role="tablist" :aria-label="$t('home.tabsLabel')" data-testid="home-tabs" @keydown="onTabKey">
      <button
        v-for="tb in TABS" :id="`home-tab-${tb}`" :key="tb" :ref="el => (tabEls[tb] = el as HTMLButtonElement | null)"
        type="button" role="tab" :aria-selected="tab === tb" :aria-controls="`home-panel-${tb}`" :tabindex="tab === tb ? 0 : -1"
        class="rounded-full px-4 text-sm font-bold transition-colors"
        :class="tab === tb ? 'bg-ink text-surface shadow-soft' : 'text-muted hover:text-ink'"
        :data-testid="`home-tab-${tb}`"
        @click="selectTab(tb)"
      >
        {{ $t(`home.tabs.${tb}`) }}
        <span v-if="tb === 'courses' && courses?.length" class="num ml-1 text-[12px] opacity-80">{{ courses.length }}</span>
      </button>
    </div>

    <div v-show="tab === 'courses'" id="home-panel-courses" role="tabpanel" aria-labelledby="home-tab-courses" data-testid="home-panel-courses">
      <UiState :pending="courses === undefined && !coursesError" :error="coursesError" :message="$t('course.loadError')" @retry="refreshCourses">
        <div class="grid gap-3.5 [grid-template-columns:repeat(auto-fill,minmax(240px,1fr))]" data-testid="home-courses">
          <CourseCard v-for="c in courses" :key="c.id" :course="c" />
          <NuxtLink
            :to="localePath('/courses/new')"
            class="grid min-h-[190px] place-items-center rounded-[20px] border-2 border-dashed border-line p-4 text-center font-bold text-muted hover:bg-surface"
            data-testid="home-courses-new"
          >
            <div>
              <span class="block text-4xl text-violet">+</span>
              {{ $t('home.newCourse') }}<br>
              <span class="text-[13px] font-medium">{{ $t('home.newCourseHint') }}</span>
            </div>
          </NuxtLink>
        </div>
        <p v-if="!courses?.length" class="mt-4 text-muted" data-testid="courses-empty">{{ $t('course.empty') }}</p>
      </UiState>
      <!-- Courses I follow, with the owner's progress (docs/spec-join.md, CJ-c). -->
      <section v-if="following?.length" class="mt-6 flex flex-col gap-3" aria-labelledby="following-courses-title" data-testid="home-following-courses">
        <h2 id="following-courses-title" class="flex items-center gap-2 text-lg font-extrabold"><span aria-hidden="true">👀</span> {{ $t('home.followingCourses') }}</h2>
        <div class="grid gap-3.5 [grid-template-columns:repeat(auto-fill,minmax(240px,1fr))]">
          <CourseCard v-for="c in following" :key="c.id" :course="c" show-owner />
        </div>
      </section>
    </div>

    <div v-show="tab === 'trails'" id="home-panel-trails" role="tabpanel" aria-labelledby="home-tab-trails" data-testid="home-panel-trails">
    <UiState :pending="data === undefined && !error" :error="error" @retry="refresh">
      <AiBuilds :builds="builds" class="mb-6" @changed="refresh" />
      <div class="grid gap-3.5 [grid-template-columns:repeat(auto-fill,minmax(240px,1fr))]" data-testid="home-tracks">
        <TrackCard v-for="tr in tracks" :key="tr.id" :track="tr" />
        <NuxtLink
          :to="localePath('/tracks/new')"
          class="grid min-h-[190px] place-items-center rounded-[20px] border-2 border-dashed border-line p-4 text-center font-bold text-muted hover:bg-surface"
        >
          <div>
            <span class="block text-4xl text-violet">+</span>
            {{ $t('home.newTrack') }}<br>
            <span class="text-[13px] font-medium">{{ $t('home.newTrackHint') }}</span>
          </div>
        </NuxtLink>
      </div>
      <div v-if="!tracks?.length" class="mt-4 flex flex-wrap items-center gap-3 text-muted" data-testid="tracks-empty">
        <span>{{ $t('home.empty') }}</span>
        <UiBtn size="sm" variant="primary" :to="localePath('/tracks/new/ai')" data-testid="tracks-empty-ai">✨ {{ $t('home.emptyAi') }}</UiBtn>
        <UiBtn size="sm" :to="localePath('/explore')">{{ $t('home.emptyCta') }}</UiBtn>
      </div>

      <section v-if="shared.length" class="mt-6 flex flex-col gap-3" aria-labelledby="shared-title" data-testid="home-shared">
        <h2 id="shared-title" class="flex items-center gap-2 text-lg font-extrabold"><span aria-hidden="true">🤝</span> {{ $t('collab.sharedWithMe') }}</h2>
        <div class="grid gap-3.5 [grid-template-columns:repeat(auto-fill,minmax(240px,1fr))]">
          <TrackCard v-for="tr in shared" :key="tr.id" :track="tr" />
        </div>
      </section>
    </UiState>
    </div>
  </div>
</template>

<script setup lang="ts">
import type { JoinRequest } from '~~/shared/types/domain'
import { completedThisWeek } from '~~/shared/utils/progress'
import { isNothingToJoin } from '~/repositories/types'

const repo = useRepo()
const route = useRoute()
const router = useRouter()
const { me, loadMe } = useSession()
const localePath = useLocalePath()
const { t, locale } = useI18n()
useHead({ title: () => t('nav.myTracks') })

// Filled after mount: the profile loads in the browser, so the server renders without it.
const mounted = ref(false)
onMounted(() => (mounted.value = true))
const greetName = computed(() => (mounted.value ? me.value?.displayName || me.value?.handle || '' : ''))
const today = computed(() => formatDate(new Date(), locale.value, { weekday: 'long', day: 'numeric', month: 'long' }))

const { data, error, refresh } = useAsyncData('home', async () => {
  // The feed is capped, so this week's count comes from my own completions.
  const since = new Date(Date.now() - 7 * 86_400_000)
  const [tracks, feed, completedAt, shared, invites, builds, requests, courseRequests] = await Promise.all([
    repo.listMyTracks(), repo.feed(), repo.myCompletionsSince(since),
    repo.listSharedTracks().catch(() => []), repo.myInvites().catch(() => []),
    // "In progress with AI" (docs/spec-ai-builds.md, B12): a failure only hides the section.
    repo.listBuilds().catch(() => []),
    // Requests to join (docs/spec-join.md): a failure only hides the section.
    repo.incomingJoinRequests().catch(() => []),
    // Requests on my courses (docs/spec-join.md, CJ-b) sit in the same queue.
    repo.incomingCourseJoinRequests().catch(() => []), loadMe(),
  ])
  return { tracks, feed, completedAt, shared, invites, builds, requests, courseRequests }
}, { server: false })

// Courses load on their own: a failure there never hides the trails.
const { data: courses, error: coursesError, refresh: refreshCourses } = useAsyncData('home-courses', () => repo.listMyCourses(), { server: false })
// Courses I follow (CJ-c): a failure only hides the section.
const { data: following } = useAsyncData('home-following-courses', () => repo.listFollowedCourses().catch(() => []), { server: false })

const TABS = ['trails', 'courses'] as const
type Tab = typeof TABS[number]
const tab = computed<Tab>(() => (route.query.tab === 'courses' ? 'courses' : 'trails'))
const tabEls: Partial<Record<Tab, HTMLButtonElement | null>> = {}
function selectTab(tb: Tab) {
  router.replace({ query: { ...route.query, tab: tb === 'trails' ? undefined : tb } })
}
// Arrow keys move between the tabs (WAI-ARIA tabs pattern).
function onTabKey(e: KeyboardEvent) {
  if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return
  e.preventDefault()
  const i = TABS.indexOf(tab.value)
  const next = e.key === 'Home' ? TABS[0] : e.key === 'End' ? TABS[TABS.length - 1]! : TABS[(i + (e.key === 'ArrowRight' ? 1 : TABS.length - 1)) % TABS.length]!
  selectTab(next)
  nextTick(() => tabEls[next]?.focus())
}

const tracks = computed(() => data.value?.tracks ?? [])
const shared = computed(() => data.value?.shared ?? [])
const invites = computed(() => data.value?.invites ?? [])
const builds = computed(() => data.value?.builds ?? [])
type RequestRow = JoinRequest & { trackId?: string, trackTitle?: string, trackEmoji?: string, courseId?: string, courseTitle?: string, courseEmoji?: string }
const requests = computed<RequestRow[]>(() => [...(data.value?.requests ?? []), ...(data.value?.courseRequests ?? [])]
  .sort((a, b) => a.askedAt.localeCompare(b.askedAt)))

// Invites to collaborate (docs/spec-ai-trails.md, C17): accept opens the trail.
const collabBadges = useCollabBadges()
const responding = ref(false)
const respondError = ref(false)
async function respond(trackId: string, accept: boolean) {
  responding.value = true
  respondError.value = false
  try {
    await repo.respondInvite(trackId, accept)
    collabBadges.refresh()
    if (accept) await navigateTo(localePath(`/tracks/${trackId}`))
    else await refresh()
  }
  catch {
    respondError.value = true
  }
  finally {
    responding.value = false
  }
}
// Accept or decline a request to join one of my trails, right here (J11).
const decideNotice = ref('')
const decideError = ref(false)
const decideErrorText = ref('')
async function decide(r: RequestRow, accept: boolean) {
  if (!r.trackId && !r.courseId) return
  responding.value = true
  decideError.value = false
  decideNotice.value = ''
  try {
    const name = r.profile.displayName || r.profile.handle
    if (r.courseId) {
      // A course request: one decision, every trail of the course (CJ-b).
      const joined = await repo.decideCourseJoinRequest(r.courseId, r.profile.id, accept)
      decideNotice.value = accept ? t('join.course.requests.acceptedNotice', { name, count: joined }, joined) : t('join.requests.declinedNotice', { name })
    }
    else {
      await repo.decideJoinRequest(r.trackId!, r.profile.id, accept)
      decideNotice.value = t(accept ? 'join.requests.acceptedNotice' : 'join.requests.declinedNotice', { name })
    }
    collabBadges.refresh()
    await refresh()
  }
  catch (e) {
    decideErrorText.value = isNothingToJoin(e) ? t('join.course.requests.nothingToJoin') : ''
    decideError.value = true
  }
  finally {
    responding.value = false
  }
}
const weekCount = computed(() => {
  return completedThisWeek(data.value?.completedAt ?? [], new Date())
})
const friendsMoving = computed(() => {
  const since = Date.now() - 7 * 86_400_000
  return (data.value?.feed ?? []).some(f => f.actor.id !== me.value?.id && new Date(f.createdAt).getTime() >= since)
})
</script>
