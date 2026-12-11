<template>
  <PublicTrackView v-if="publicTrack" :track="publicTrack" />
  <div v-else class="flex flex-col gap-5 pt-4">
    <UiState :pending="(trackId === undefined && !resolveError) || (track === undefined && !error)" :error="track ? null : (resolveError ?? error)" :message="$t('track.loadError')" :rows="4" @retry="retry">
      <div v-if="!track" class="flex flex-col items-start gap-3 rounded-card bg-surface p-6 shadow-soft" data-testid="track-not-found">
        <p class="font-semibold">{{ $t('track.notFound') }}</p>
        <UiBtn :to="localePath('/tracks')">{{ $t('track.back') }}</UiBtn>
      </div>

      <template v-else>
        <header
          class="relative grid gap-4 overflow-hidden rounded-[22px] p-5 text-white sm:p-6 md:grid-cols-[minmax(0,1fr)_auto] md:items-center"
          :class="`cover-${track.color}`"
          data-testid="track-header"
        >
          <span class="absolute -bottom-16 -right-10 size-56 rounded-full bg-white/12" aria-hidden="true" />
          <div class="relative flex flex-col gap-1.5">
            <span class="text-[13px] font-semibold opacity-85">
              <span aria-hidden="true">{{ track.emoji }}</span>
              {{ $t(`track.visibilityShort.${track.visibility}`) }}
              <template v-if="track.copiesCount"> · {{ $t('track.copiedTimes', { count: track.copiesCount }, track.copiesCount) }}</template>
              <template v-if="!track.isOwner"> · {{ $t('track.by', { name: track.owner.displayName || track.owner.handle }) }}</template>
            </span>
            <span v-if="track.isCollaborator" class="inline-flex items-center gap-1.5 self-start rounded-full bg-white/20 px-2.5 py-0.5 text-[12px] font-bold" data-testid="track-shared-badge">
              <span aria-hidden="true">🤝</span> {{ $t('collab.sharedBadge') }}
            </span>
            <h1 class="text-3xl font-black leading-tight outline-none sm:text-4xl" tabindex="-1" data-testid="track-title">{{ track.title }}</h1>
            <p v-if="track.goal" class="max-w-[60ch] opacity-90">{{ track.goal }}</p>
            <p v-if="forecastText" class="text-[13px] font-semibold opacity-90" data-testid="track-forecast">{{ forecastText }}</p>
            <div class="mt-2 flex flex-wrap gap-2">
              <template v-if="track.isOwner">
                <UiBtn size="sm" variant="ink" :to="localePath(`/tracks/${track.id}/edit`)" data-testid="track-edit">{{ $t('track.edit') }}</UiBtn>
                <UiBtn size="sm" variant="ghost" class="text-white! hover:bg-white/15!" data-testid="track-delete" @click="confirmDelete = true">{{ $t('track.delete') }}</UiBtn>
              </template>
              <template v-else>
                <UiBtn size="sm" variant="ink" :to="localePath(`/tracks/new?from=${track.id}`)" data-testid="track-copy">{{ $t('track.useTemplate') }}</UiBtn>
                <UiBtn v-if="!track.isCollaborator" size="sm" variant="ghost" class="bg-white/15! text-white!" :disabled="busy" :data-on="track.isFollowing" data-testid="track-follow" @click="toggleFollow">
                  {{ track.isFollowing ? $t('track.following') : $t('track.follow') }}
                </UiBtn>
                <UiBtn v-if="canJoin" size="sm" variant="ghost" class="bg-white/15! text-white!" :disabled="!joinOpts" data-testid="track-join-open" @click="openJoin()">
                  <span aria-hidden="true">✦</span> {{ $t('join.open') }}
                </UiBtn>
              </template>
              <UiBtn size="sm" variant="ghost" class="bg-white/15! text-white!" data-testid="track-share" @click="shareOpen = true">
                <span aria-hidden="true">↗</span> {{ $t('share.open') }}
              </UiBtn>
            </div>
          </div>
          <UiProgressRing :value="pct" :size="104" :stroke="3.5" light class="relative" data-testid="track-progress" />
        </header>

        <div v-if="removed" class="flex flex-wrap items-center gap-3 rounded-xl bg-coral-soft px-4 py-3 text-sm font-semibold text-coral" role="alert" data-testid="collab-removed">
          <span>{{ $t('collab.removedNotice', { name: track.owner.displayName || track.owner.handle }) }}</span>
          <UiBtn size="sm" variant="danger" :to="localePath('/tracks')">{{ $t('track.back') }}</UiBtn>
        </div>
        <p v-else-if="actionError" class="rounded-xl bg-coral-soft px-4 py-3 text-sm font-semibold text-coral" role="alert" data-testid="track-action-error">{{ $t('track.actionError') }}</p>
        <p v-if="notice" class="rounded-xl bg-mint-soft px-4 py-3 text-sm font-semibold text-mint" role="status" data-testid="track-notice">{{ notice }}</p>

        <CollabTogether v-if="showTogether" :members="collab!.members" :me-id="me?.id" />
        <CollabRequests v-if="track.isOwner && collab?.requests.length" :requests="collab.requests" :busy="busy" @decide="decideRequest" />
        <CollabQueue
          v-if="track.isOwner && collab && pendingSuggestions.length"
          :suggestions="collab.suggestions"
          :phases="track.phases"
          :busy="busy"
          @accept="acceptSuggestion"
          @edit="editSuggestion"
          @reject="rejectSuggestion"
        />

        <div class="grid gap-5 lg:grid-cols-[minmax(0,1fr)_320px]">
          <section class="rounded-card bg-surface p-5 shadow-soft">
            <TrackTrail
              :phases="track.phases"
              :editable="tracksProgress"
              :suggestable="track.isCollaborator"
              :bursts="bursts"
              @toggle="onToggle"
              @open="openDetail"
              @suggest="p => openSuggest('add_milestone', { phaseId: p.id })"
            />
          </section>

          <aside class="flex flex-col gap-3.5">
            <div class="flex flex-col gap-2.5 rounded-[18px] bg-violet-soft p-4" data-testid="track-next">
              <span class="text-xs font-bold text-muted">{{ track.done === track.total && track.total ? $t('track.allDone') : $t('track.next') }}</span>
              <h2 v-if="next" class="font-extrabold">{{ next.title }}</h2>
              <UiBtn v-if="next && tracksProgress" variant="primary" data-testid="track-complete-next" @click="openSheet(next)">{{ $t('track.completeWithEvidence') }}</UiBtn>
            </div>

            <div v-if="collabError && tracksProgress" data-testid="collab-load-error">
              <UiState :pending="false" :error="collabError" :message="$t('collab.loadError')" @retry="refreshCollabData()" />
            </div>
            <CollabOwnerPanel v-else-if="track.isOwner" :track-id="track.id" :collab="collab ?? null" @changed="refreshCollab" @error="actionError = true" />
            <CollabMemberPanel
              v-else-if="track.isCollaborator && collab && !removed"
              :track-id="track.id"
              :collab="collab"
              :phases="track.phases"
              :me-id="me?.id"
              @suggest="k => openSuggest(k)"
              @changed="refreshCollab"
              @left="onLeft"
              @error="failed"
            />

            <div class="flex flex-col gap-2.5 rounded-[18px] bg-surface p-4 shadow-soft" data-testid="track-followers">
              <h2 class="font-extrabold">{{ $t('track.followers') }}</h2>
              <div v-if="track.followers.length" class="flex flex-wrap items-center gap-2">
                <div class="flex">
                  <NuxtLink v-for="f in track.followers.slice(0, 6)" :key="f.id" :to="localePath(`/u/${f.handle}`)" class="-ml-1.5 rounded-full ring-2 ring-surface first:ml-0" :aria-label="f.displayName || f.handle">
                    <UiAvatar :profile="f" />
                  </NuxtLink>
                </div>
                <span class="text-[13px] text-muted">{{ track.followers.map(f => f.displayName || f.handle).join(', ') }}</span>
              </div>
              <p v-else class="text-[13px] text-muted">{{ track.visibility === 'public' ? $t('track.noFollowersPublic') : $t('track.noFollowers') }}</p>
            </div>

            <div class="flex flex-col gap-2.5 rounded-[18px] bg-surface p-4 shadow-soft" data-testid="track-evidence">
              <h2 class="font-extrabold">{{ $t('track.evidence') }}</h2>
              <p v-if="!track.recentEvidence.length" class="text-[13px] text-muted">{{ $t('track.noEvidence') }}</p>
              <div v-for="e in track.recentEvidence" :key="e.id" class="flex items-start gap-2.5 text-sm">
                <span class="grid size-9 shrink-0 place-items-center rounded-[10px] font-extrabold" :class="evidenceTone[e.kind]" aria-hidden="true">{{ evidenceIcon[e.kind] }}</span>
                <div class="flex min-w-0 flex-col">
                  <span class="text-xs font-bold text-muted">{{ e.milestoneTitle }}</span>
                  <a v-if="e.url" :href="e.url" target="_blank" rel="noopener noreferrer" class="truncate font-semibold text-violet underline-offset-2 hover:underline">{{ e.url.replace(/^https?:\/\//, '') }}</a>
                  <a v-else-if="e.hasFile" :href="`/api/evidence/${e.id}/file`" target="_blank" rel="noopener" class="truncate font-semibold text-violet underline-offset-2 hover:underline" :data-testid="`evidence-file-${e.id}`">{{ e.fileName }}</a>
                  <span v-else-if="e.fileName" class="truncate font-semibold">{{ e.fileName }}</span>
                  <span v-if="e.body" class="line-clamp-2">“{{ e.body }}”</span>
                  <span v-if="e.learned" class="line-clamp-2 italic text-muted">{{ e.learned }}</span>
                </div>
              </div>
            </div>
          </aside>
        </div>

        <TrackMilestoneDetail
          :open="detailOpen"
          :milestone="detailMilestone"
          :editable="tracksProgress"
          :edit-to="track.isOwner && detailMilestone ? localePath(`/tracks/${track.id}/edit?open=${detailMilestone.id}`) : undefined"
          :suggestable="track.isCollaborator"
          @close="detailOpen = false"
          @complete="completeFromDetail"
          @suggest="suggestFromDetail"
        />

        <TrackCompleteSheet
          :open="sheetOpen"
          :milestone="sheetMilestone"
          :remaining-after="remainingAfter"
          :no-files="track.isCollaborator"
          @close="sheetOpen = false"
          @submit="completeFromSheet"
        />

        <CollabSuggestSheet
          :open="suggestOpen"
          :kind="suggestKind"
          :mode="decidingId ? 'decide' : 'suggest'"
          :phases="track.phases"
          :phase-id="suggestPhaseId"
          :milestone="suggestMilestone"
          :initial="suggestInitial"
          :owner-name="track.owner.displayName || track.owner.handle"
          @close="suggestOpen = false"
          @submit="submitSuggestion"
        />

        <ShareDialog
          :id="track.id"
          :open="shareOpen"
          kind="track"
          :title="track.title"
          :path="pathOf(track)"
          :visibility="track.visibility"
          :is-owner="track.isOwner"
          :owner-name="track.owner.displayName || track.owner.handle"
          :edit-path="`/tracks/${track.id}/edit`"
          @close="shareOpen = false"
        />
        <JoinChoice
          v-if="canJoin"
          :open="joinOpen"
          :trail="{ title: track.title, emoji: track.emoji, color: track.color, goal: track.goal, owner: track.owner, done: track.done, total: track.total }"
          :options="joinOpts ?? null"
          :busy="joinBusy"
          :error="joinError"
          :preselect="joinPreselect"
          @choose="runJoin"
          @look="runJoin('look')"
          @withdraw="withdrawRequest"
          @close="onJoinClose"
        />

        <UiConfirm
          :open="confirmDelete"
          :title="$t('track.deleteConfirm')"
          :confirm-label="$t('track.deleteYes')"
          :busy="busy"
          @confirm="remove"
          @cancel="confirmDelete = false"
        />
        <UiConfirm
          :open="!!pendingReopen"
          :title="$t('track.reopenTitle')"
          :body="$t('track.reopenBody')"
          :confirm-label="$t('track.reopenYes')"
          @confirm="confirmReopen"
          @cancel="pendingReopen = null"
        />
      </template>
    </UiState>
  </div>
</template>

<script setup lang="ts">
import type { CompleteInput, JoinChoice, JoinRequest, Milestone, PublicTrackData, Suggestion, SuggestionInput, SuggestionKind, SuggestionPayload, TrackDetail } from '~~/shared/types/domain'
import { forecastFinish, percent } from '~~/shared/utils/progress'
import { joinFromQuery, opensByItself, takePendingJoin } from '~~/shared/utils/join'
import { pathOf } from '~~/shared/utils/slug'
import { RepoError } from '~/repositories/types'

const props = defineProps<{
  /** The trail to load for a signed-in viewer; undefined while the address is still being resolved, null when there is none. */
  trackId: string | null | undefined
  /** What a signed-out visitor sees of a public trail (server data, SSR). */
  publicTrack: PublicTrackData | null
  /** Resolving the address failed (network). */
  resolveError?: unknown
}>()
const emit = defineEmits<{ retry: [] }>()

const route = useRoute()
const repo = useRepo()
const localePath = useLocalePath()
const { t, locale } = useI18n()
const id = computed(() => props.trackId ?? null)
const publicTrack = computed(() => props.publicTrack)
const { loggedIn, me } = useSession()
const collabBadges = useCollabBadges()
const loginPath = useLoginPath()

// Signed out: a public trail renders read-only from server data; anything else goes to sign in.
const preview = usePreviewMeta(() => (publicTrack.value ? { kind: 'track', track: publicTrack.value } : null))
// Not public to a visitor: the server answers 200 with the generic tags (preview robots such as
// WhatsApp do not follow redirects) and noindex; the browser then goes to sign in. Private, missing
// and archived get the same answer.
const hidden = computed(() => !loggedIn.value && !publicTrack.value)
useSeoMeta({ robots: () => (hidden.value ? 'noindex' : undefined) })
if (import.meta.client && hidden.value) await navigateTo(loginPath(route.fullPath))
watch(publicTrack, (v) => {
  if (!v && !loggedIn.value) navigateTo(loginPath(route.fullPath))
})

const { data: track, error, refresh } = useAsyncData(
  () => `track-${id.value}`,
  () => (loggedIn.value && id.value ? repo.getTrack(id.value) : Promise.resolve(null)),
  { server: false, watch: [id], deep: true },
)
useHead({ title: () => preview.value?.title ?? track.value?.title ?? t('nav.myTracks') })

// Collaborative trails (docs/spec-ai-trails.md, feature 3): null for anyone not in the trail.
// A failed load is an error with a retry for members (never "no collaboration").
const { data: collab, error: collabError, refresh: refreshCollabData } = useAsyncData(
  () => `collab-${id.value}`,
  () => (loggedIn.value && id.value ? repo.collaboration(id.value) : Promise.resolve(null)),
  { server: false, watch: [id] },
)
/** This collaborator was removed (or left in another tab) while the page was open. */
const removed = ref(false)
watch(id, () => (removed.value = false))
/** The viewer tracks progress here: the owner's own, or a collaborator's own (D4). */
const tracksProgress = computed(() => !!track.value && (track.value.isOwner || track.value.isCollaborator))
const showTogether = computed(() => (collab.value?.members.filter(m => m.status === 'accepted').length ?? 0) > 1)
const pendingSuggestions = computed(() => collab.value?.suggestions.filter(s => s.status === 'pending') ?? [])

async function refreshCollab() {
  await Promise.all([refreshCollabData(), refresh()])
  collabBadges.refresh()
}

function retry() {
  if (props.resolveError) emit('retry')
  else refresh()
}

// The trail's current address (docs/spec-pretty-urls.md): /u/<handle>/<slug> when public,
// /tracks/<id> otherwise. Opened at another one (/tracks/<id> of a public trail, an old slug
// or handle), the page answers in place, with canonical and og:url pointing here, and only
// the browser swaps the URL: preview robots do not follow redirects.
const address = computed(() => {
  if (publicTrack.value) return `/u/${publicTrack.value.owner.handle}/${publicTrack.value.slug}`
  return track.value ? pathOf(track.value) : null
})
useCanonicalPath(() => address.value)
const mounted = ref(false)
onMounted(() => {
  mounted.value = true
})
watch([address, mounted], ([to, ready]) => {
  if (!ready || !to || to === unlocalizedPath(route.path)) return
  navigateTo({ path: localePath(to), query: queryWithoutJoin(), hash: route.hash }, { replace: true })
})

// Warm the link preview: a public trail's card is drawn on first request, and a cold one can be
// too slow for WhatsApp. Asking for it here (once per trail per tab) puts it in Vercel's edge
// cache and wakes the server before the link is pasted anywhere.
const dataMode = useDataMode()
// A signed-out visitor only ever gets public trails; a signed-in one sees the visibility.
const warmId = computed(() => {
  if (track.value) return track.value.visibility === 'public' && !track.value.archived ? track.value.id : null
  return publicTrack.value?.id ?? null
})
watch([warmId, mounted], ([tid, ready]) => {
  if (ready && tid && dataMode === 'supabase') warmPreview(tid)
}, { immediate: true })

const bursts = reactive<Record<string, number>>({})
const busy = ref(false)
const actionError = ref(false)
const notice = ref('')
let noticeTimer: ReturnType<typeof setTimeout> | undefined
function say(text: string) {
  notice.value = text
  clearTimeout(noticeTimer)
  noticeTimer = setTimeout(() => (notice.value = ''), 5000)
}
onBeforeUnmount(() => clearTimeout(noticeTimer))
const confirmDelete = ref(false)
// Share a trail: copy the link or send it to friends (docs/spec-notifications.md, N20+).
const shareOpen = ref(false)
const pendingReopen = ref<Milestone | null>(null)
const sheetOpen = ref(false)
const sheetMilestone = ref<Milestone | null>(null)

const all = computed(() => track.value?.phases.flatMap(p => p.milestones) ?? [])
const next = computed(() => all.value.find(m => !m.completedAt) ?? null)
const pct = computed(() => percent(track.value?.done ?? 0, track.value?.total ?? 0))
const remainingAfter = computed(() => Math.max(0, all.value.filter(m => !m.completedAt).length - 1))

const forecastText = computed(() => {
  const tr = track.value
  if (!tr) return ''
  const eta = forecastFinish(all.value.map(m => ({ completed_at: m.completedAt })), new Date())
  if (!eta) return ''
  const date = formatDate(eta, locale.value, { day: 'numeric', month: 'long' })
  const late = tr.targetDate && eta.getTime() > new Date(`${tr.targetDate}T23:59:59`).getTime()
  return t(late ? 'track.forecastLate' : 'track.forecast', { date })
})

const evidenceIcon = { link: '🔗', note: '✎', file: '📎', certificate: '🏅' } as const
const evidenceTone = { link: 'bg-sky-soft text-sky', note: 'bg-sun-soft text-sun', file: 'bg-violet-soft text-violet', certificate: 'bg-mint-soft text-mint' } as const

function recount(tr: TrackDetail) {
  const ms = tr.phases.flatMap(p => p.milestones)
  tr.done = ms.filter(m => m.completedAt).length
  tr.nextMilestoneTitle = ms.find(m => !m.completedAt)?.title ?? null
}

function onToggle(m: Milestone) {
  // Reopening deletes evidence and time spent: ask first when there is something to lose.
  if (m.completedAt && (m.evidenceCount > 0 || m.timeSpentMinutes)) {
    pendingReopen.value = m
    return
  }
  return applyToggle(m)
}

function confirmReopen() {
  const m = pendingReopen.value
  pendingReopen.value = null
  if (m) applyToggle(m)
}

async function applyToggle(m: Milestone) {
  const tr = track.value
  if (!tr || busy.value) return
  const target = tr.phases.flatMap(p => p.milestones).find(x => x.id === m.id)
  if (!target) return
  actionError.value = false
  const wasDone = !!target.completedAt
  const prev = target.completedAt
  busy.value = true
  // Optimistic update, rolled back on failure.
  target.completedAt = wasDone ? null : new Date().toISOString()
  recount(tr)
  if (!wasDone) bursts[m.id] = (bursts[m.id] ?? 0) + 1
  try {
    if (tr.isCollaborator) {
      if (wasDone) await repo.reopenSharedMilestone(m.id)
      else await repo.completeSharedMilestone(m.id)
    }
    else if (wasDone) await repo.reopenMilestone(m.id)
    else await repo.completeMilestone(m.id)
  }
  catch (e) {
    target.completedAt = prev
    recount(tr)
    failed(e)
    busy.value = false
    return
  }
  // The write went through; a failed reload is not a failed toggle. Stay busy until it settles.
  await refresh()
  if (tr.isCollaborator || collab.value) refreshCollabData()
  busy.value = false
}

const detailOpen = ref(false)
const detailId = ref<string | null>(null)
// Follows reloads (a completion refreshes the trail), so the panel shows the current state.
const detailMilestone = computed(() => all.value.find(m => m.id === detailId.value) ?? null)

function openDetail(m: Milestone) {
  detailId.value = m.id
  detailOpen.value = true
}

// From the panel to the completion sheet: one dialog at a time.
function completeFromDetail(m: Milestone) {
  detailOpen.value = false
  nextTick(() => openSheet(m))
}

function openSheet(m: Milestone) {
  sheetMilestone.value = m
  sheetOpen.value = true
}

async function completeFromSheet(input: CompleteInput, done: (ok: boolean) => void) {
  const m = sheetMilestone.value
  if (!m) return done(false)
  try {
    if (track.value?.isCollaborator) await repo.completeSharedMilestone(m.id, input)
    else await repo.completeMilestone(m.id, input)
    bursts[m.id] = (bursts[m.id] ?? 0) + 1
    done(true)
    await refresh()
    if (collab.value) refreshCollabData()
  }
  catch (e) {
    done(false)
    if (failed(e, false)) sheetOpen.value = false
  }
}

// ---- Suggestions: a collaborator proposes; the owner accepts, edits then accepts, or rejects ----
const suggestOpen = ref(false)
const suggestKind = ref<SuggestionKind>('add_milestone')
const suggestPhaseId = ref<string | null>(null)
const suggestMilestone = ref<Milestone | null>(null)
const suggestInitial = ref<SuggestionPayload | null>(null)
const decidingId = ref<string | null>(null)

function openSuggest(kind: SuggestionKind, opts: { phaseId?: string | null, milestone?: Milestone | null, initial?: SuggestionPayload | null, deciding?: string | null } = {}) {
  suggestKind.value = kind
  suggestPhaseId.value = opts.phaseId ?? null
  suggestMilestone.value = opts.milestone ?? null
  suggestInitial.value = opts.initial ?? null
  decidingId.value = opts.deciding ?? null
  suggestOpen.value = true
}

function suggestFromDetail(m: Milestone) {
  detailOpen.value = false
  nextTick(() => openSuggest('edit_milestone', { milestone: m }))
}

async function submitSuggestion(input: SuggestionInput, done: (ok: boolean) => void) {
  const tr = track.value
  if (!tr) return done(false)
  try {
    if (decidingId.value) {
      await repo.decideSuggestion(decidingId.value, true, input.payload)
      say(t('collab.acceptedNotice'))
    }
    else {
      await repo.suggestChange(tr.id, input)
      say(t('collab.sent', { name: tr.owner.displayName || tr.owner.handle }))
    }
    done(true)
    suggestOpen.value = false
    await refreshCollab()
  }
  catch (e) {
    done(false)
    if (failed(e, false)) suggestOpen.value = false
  }
}

function acceptSuggestion(s: Suggestion) {
  return guarded(async () => {
    await repo.decideSuggestion(s.id, true)
    await refreshCollab()
    say(t('collab.acceptedNotice'))
  })
}

function editSuggestion(s: Suggestion) {
  const m = track.value?.phases.flatMap(p => p.milestones).find(x => x.id === s.milestoneId) ?? null
  openSuggest(s.kind, { phaseId: s.phaseId, milestone: m, initial: s.payload, deciding: s.id })
}

function rejectSuggestion(s: Suggestion) {
  return guarded(async () => {
    await repo.decideSuggestion(s.id, false)
    await refreshCollab()
    say(t('collab.rejectedNotice'))
  })
}

async function onLeft() {
  collabBadges.refresh()
  await navigateTo(localePath('/tracks'))
}

/**
 * A collaborator's write answered "not found": they are no longer in the trail (removed,
 * or left in another tab). Says so instead of a generic error. Otherwise flags the
 * generic error unless `generic` is false (a sheet shows its own). True when removed.
 */
function failed(e: unknown, generic = true): boolean {
  if (track.value?.isCollaborator && e instanceof RepoError && e.code === 'not_found') {
    removed.value = true
    actionError.value = false
    collabBadges.refresh()
    return true
  }
  if (generic) actionError.value = true
  return false
}

async function guarded(fn: () => Promise<void>) {
  busy.value = true
  actionError.value = false
  try {
    await fn()
  }
  catch (e) {
    failed(e)
  }
  finally {
    busy.value = false
  }
}

// ---- The shared-link choice screen (docs/spec-join.md) ----
// Someone else's trail, and not in it yet: follow, use as template, or ask to collaborate.
const { data: joinOpts, refresh: refreshJoin } = useAsyncData(
  () => `join-${id.value}`,
  () => (loggedIn.value && id.value ? repo.joinOptions(id.value) : Promise.resolve(null)),
  { server: false, watch: [id] },
)
const canJoin = computed(() => !!track.value && !track.value.isOwner && !track.value.isCollaborator)
const joinOpen = ref(false)
const joinBusy = ref(false)
const joinError = ref<string | null>(null)
/** A card from `?join=` waiting for the person to confirm it (J19). */
const joinPreselect = ref<Exclude<JoinChoice, 'look'> | null>(null)
/** The first load of this trail was handled: opened by itself, or a choice from sign-in done. */
let joinHandled = false
watch(id, () => {
  joinHandled = false
  joinOpen.value = false
})

function queryWithoutJoin() {
  const { join: _join, ...rest } = route.query
  return rest
}

// Opens by itself on the first visit only (J2). A choice carried through sign-in (?join=) is
// done by itself only when this tab's visitor dialog left the matching one-time marker (J19):
// anyone can put ?join= in a link, so without the marker it only opens the screen with that
// card picked, and the person confirms. An invite is never accepted from a URL, and a request
// already out (or a full trail) opens the screen instead of saying "sent" again.
watch([track, joinOpts], ([tr, opts]) => {
  if (joinHandled || !tr || opts === undefined) return
  joinHandled = true
  const marked = takePendingJoin(tr.id)
  const carried = joinFromQuery(route.query.join)
  if (carried) {
    navigateTo({ path: route.path, query: queryWithoutJoin(), hash: route.hash }, { replace: true })
    if (!canJoin.value || !opts) return
    const waitsForConfirm = carried === 'collaborate' && (opts.invited || opts.requested || opts.full)
    // After hydration: a refresh while hydrating returns the cached data, so the page would
    // not show what was just done.
    if (marked === carried && !waitsForConfirm) onNuxtReady(() => runJoin(carried))
    else openJoin(carried)
    return
  }
  if (canJoin.value && opensByItself(opts)) openJoin()
}, { immediate: true })

function openJoin(preselect: Exclude<JoinChoice, 'look'> | null = null) {
  joinError.value = null
  joinPreselect.value = preselect
  joinOpen.value = true
}

/** Closing without choosing counts as "just look around" the first time (J10). */
function onJoinClose() {
  if (!joinOpen.value) return
  joinOpen.value = false
  joinPreselect.value = null
  const tr = track.value
  if (tr && !joinOpts.value?.choice) repo.setJoinChoice(tr.id, 'look').then(() => refreshJoin()).catch(() => {})
}

async function runJoin(card: JoinChoice) {
  const tr = track.value
  const o = joinOpts.value
  if (card === 'look' && !o) {
    joinOpen.value = false
    return
  }
  if (!tr || !o || joinBusy.value) return
  const name = tr.owner.displayName || tr.owner.handle
  // The way in went through; the remembered choice only stops the screen from opening again.
  const remember = (c: JoinChoice) => repo.setJoinChoice(tr.id, c).catch(() => {})
  if (card === 'collaborate' && !o.invited && (o.requested || o.full)) {
    // Nothing to send: the screen shows "request sent" or "full" (J24).
    openJoin()
    return
  }
  joinBusy.value = true
  joinError.value = null
  joinPreselect.value = null
  try {
    if (card === 'look') {
      if (!o.choice) await remember('look')
      joinOpen.value = false
      await refreshJoin()
    }
    else if (card === 'follow') {
      if (!o.following) await repo.setFollowing(tr.id, true)
      await remember('follow')
      joinOpen.value = false
      await Promise.all([refresh(), refreshJoin()])
      say(t('join.done.follow', { name }))
    }
    else if (card === 'template') {
      // A copy I already have opens instead of a second one.
      const copy = o.copyId ?? await repo.copyTrack(tr.id)
      await remember('template')
      joinOpen.value = false
      const path = await repo.trackPath(copy).catch(() => null)
      await navigateTo(localePath(path ?? `/tracks/${copy}`))
    }
    else if (o.invited) {
      await repo.respondInvite(tr.id, true)
      await remember('collaborate')
      joinOpen.value = false
      await refreshCollab()
      say(t('join.done.joined', { name }))
    }
    else {
      await repo.askToJoin(tr.id)
      await remember('collaborate')
      joinOpen.value = false
      await refreshJoin()
      say(t('join.done.requested', { name }))
    }
  }
  catch (e) {
    joinError.value = e instanceof RepoError && e.code === 'invalid' ? t('join.limitError') : t('join.error')
    joinOpen.value = true
  }
  finally {
    joinBusy.value = false
  }
}

async function withdrawRequest() {
  const tr = track.value
  if (!tr || joinBusy.value) return
  joinBusy.value = true
  joinError.value = null
  try {
    await repo.withdrawJoinRequest(tr.id)
    await refreshJoin()
  }
  catch {
    joinError.value = t('join.error')
  }
  finally {
    joinBusy.value = false
  }
}

/** Owner: accept (membership, and friendship when needed) or decline, silently (J1, J5). */
function decideRequest(r: JoinRequest, accept: boolean) {
  const tr = track.value
  if (!tr) return
  const name = r.profile.displayName || r.profile.handle
  return guarded(async () => {
    await repo.decideJoinRequest(tr.id, r.profile.id, accept)
    await refreshCollab()
    say(t(accept ? 'join.requests.acceptedNotice' : 'join.requests.declinedNotice', { name }))
  })
}

function toggleFollow() {
  const tr = track.value
  if (!tr) return
  return guarded(async () => {
    await repo.setFollowing(tr.id, !tr.isFollowing)
    await refresh()
  })
}

function remove() {
  const tr = track.value
  if (!tr) return
  return guarded(async () => {
    await repo.deleteTrack(tr.id)
    confirmDelete.value = false
    await navigateTo(localePath('/tracks'))
  })
}
</script>
