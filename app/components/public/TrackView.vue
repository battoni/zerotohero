<template>
  <div class="flex flex-col gap-5 pt-4" data-testid="public-track">
    <PublicBanner :title="$t('public.bannerTitle')" :body="$t('public.bannerBody')" :template-id="track.id" />

    <header
      class="relative grid gap-4 overflow-hidden rounded-[22px] p-5 text-white sm:p-6 md:grid-cols-[minmax(0,1fr)_auto] md:items-center"
      :class="`cover-${track.color}`"
      data-testid="public-track-header"
    >
      <span class="absolute -bottom-16 -right-10 size-56 rounded-full bg-white/12" aria-hidden="true" />
      <div class="relative flex flex-col gap-1.5">
        <span class="text-3xl" aria-hidden="true">{{ track.emoji }}</span>
        <h1 class="text-3xl font-black leading-tight sm:text-4xl" data-testid="public-track-title">{{ track.title }}</h1>
        <p v-if="track.goal" class="max-w-[60ch] opacity-90" data-testid="public-track-goal">{{ track.goal }}</p>
        <NuxtLink
          :to="localePath(`/u/${track.owner.handle}`)"
          class="mt-2 inline-flex w-fit items-center gap-2 rounded-full bg-white/15 py-1 pl-1 pr-3 text-[13px] font-semibold hover:bg-white/25"
          data-testid="public-track-owner"
        >
          <UiAvatar :profile="track.owner" :size="26" />
          <span>{{ $t('track.by', { name: track.owner.displayName || track.owner.handle }) }} · @{{ track.owner.handle }}</span>
        </NuxtLink>
        <UiBtn size="sm" variant="ink" class="mt-2 self-start" data-testid="public-join-open" @click="joinOpen = true">
          <span aria-hidden="true">✦</span> {{ $t('join.open') }}
        </UiBtn>
      </div>
      <div class="relative flex items-center gap-3 md:flex-col">
        <UiProgressRing :value="percent(track.done, track.total)" :size="104" :stroke="3.5" light data-testid="public-track-progress" />
        <span class="num text-[13px] font-semibold opacity-90">{{ $t('public.progress', { done: track.done, total: track.total }) }}</span>
      </div>
    </header>

    <section class="rounded-card bg-surface p-5 shadow-soft">
      <TrackTrail :phases="track.phases" :editable="false" :bursts="{}" @open="openDetail" />
    </section>

    <TrackMilestoneDetail :open="detailOpen" :milestone="detailMilestone" :editable="false" @close="detailOpen = false" />

    <JoinChoice
      :open="joinOpen"
      :trail="track"
      :options="null"
      visitor
      @choose="choose"
      @look="look"
      @close="look"
    />
  </div>
</template>

<script setup lang="ts">
import type { JoinChoice, Milestone, PublicTrackData } from '~~/shared/types/domain'
import { percent } from '~~/shared/utils/progress'
import { joinReturnPath, markPendingJoin, visitorChoiceKey } from '~~/shared/utils/join'

const props = defineProps<{ track: PublicTrackData }>()
const localePath = useLocalePath()
const loginPath = useLoginPath()

// The shared-link choice screen for a signed-out visitor (docs/spec-join.md, J2): opens on the
// first visit in this browser; a card signs in first and comes back with that choice done.
const joinOpen = ref(false)
const stored = () => {
  try {
    return globalThis.localStorage?.getItem(visitorChoiceKey(props.track.id)) ?? null
  }
  catch {
    return null
  }
}
const store = (choice: JoinChoice) => {
  try {
    globalThis.localStorage?.setItem(visitorChoiceKey(props.track.id), choice)
  }
  catch {
    // Private mode: the screen just opens again next time.
  }
}
onMounted(() => {
  if (!stored()) joinOpen.value = true
})

function choose(card: Exclude<JoinChoice, 'look'>) {
  store(card)
  // The proof the trail page asks for before doing `?join=` by itself (J19).
  markPendingJoin(props.track.id, card)
  return navigateTo(loginPath(joinReturnPath(`/u/${props.track.owner.handle}/${props.track.slug}`, card)))
}

function look() {
  if (!joinOpen.value) return
  joinOpen.value = false
  if (!stored()) store('look')
}

const detailOpen = ref(false)
const detailId = ref<string | null>(null)
const detailMilestone = computed(() => props.track.phases.flatMap(p => p.milestones).find(m => m.id === detailId.value) ?? null)

function openDetail(m: Milestone) {
  detailId.value = m.id
  detailOpen.value = true
}
</script>
