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
      <UiBtn variant="primary" :to="localePath('/tracks/new')" data-testid="home-new">+ {{ $t('home.newTrack') }}</UiBtn>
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
</template>

<script setup lang="ts">
import { completedThisWeek } from '~~/shared/utils/progress'

const repo = useRepo()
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
  const [tracks, feed, completedAt, shared, invites, builds] = await Promise.all([
    repo.listMyTracks(), repo.feed(), repo.myCompletionsSince(since),
    repo.listSharedTracks().catch(() => []), repo.myInvites().catch(() => []),
    // "In progress with AI" (docs/spec-ai-builds.md, B12): a failure only hides the section.
    repo.listBuilds().catch(() => []), loadMe(),
  ])
  return { tracks, feed, completedAt, shared, invites, builds }
}, { server: false })

const tracks = computed(() => data.value?.tracks ?? [])
const shared = computed(() => data.value?.shared ?? [])
const invites = computed(() => data.value?.invites ?? [])
const builds = computed(() => data.value?.builds ?? [])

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
const weekCount = computed(() => {
  return completedThisWeek(data.value?.completedAt ?? [], new Date())
})
const friendsMoving = computed(() => {
  const since = Date.now() - 7 * 86_400_000
  return (data.value?.feed ?? []).some(f => f.actor.id !== me.value?.id && new Date(f.createdAt).getTime() >= since)
})
</script>
