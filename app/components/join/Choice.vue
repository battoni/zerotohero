<template>
  <UiSheet :open="open" :title="heading" @close="emit('close')">
    <div class="flex flex-col gap-4" data-testid="join-choice" :data-kind="kind" :data-friends="options?.friends ? 'true' : 'false'">
      <!-- The trail, as its header shows it. -->
      <div class="relative flex items-center gap-3 overflow-hidden rounded-[20px] p-4 text-white" :class="`cover-${trail.color}`" data-testid="join-trail">
        <span class="absolute -right-8 -top-10 size-32 rounded-full bg-white/12" aria-hidden="true" />
        <span class="relative grid size-14 shrink-0 place-items-center rounded-2xl bg-white/20 text-3xl" aria-hidden="true">
          {{ trail.emoji }}
          <span class="absolute -bottom-1.5 -right-1.5 rounded-full ring-3 ring-white/40"><UiAvatar :profile="trail.owner" :size="26" /></span>
        </span>
        <div class="relative flex min-w-0 flex-1 flex-col">
          <span class="text-[13px] font-semibold opacity-90">{{ $t('track.by', { name: ownerName }) }} · @{{ trail.owner.handle }}</span>
          <b class="text-lg font-extrabold leading-tight">{{ trail.title }}</b>
          <span v-if="trail.goal" class="line-clamp-2 text-[13px] opacity-90">{{ trail.goal }}</span>
        </div>
        <span class="num relative hidden shrink-0 text-[13px] font-semibold opacity-90 sm:block">{{ $t('public.progress', { done: trail.done, total: trail.total }) }}</span>
      </div>

      <p class="text-sm text-muted">{{ $t(key('lede')) }}</p>

      <fieldset class="flex flex-col gap-2.5" :disabled="busy">
        <legend class="sr-only">{{ $t(key('legend')) }}</legend>
        <label
          v-for="card in JOIN_CARDS"
          :key="card"
          class="join-card relative flex cursor-pointer items-start gap-3 rounded-[18px] border-2 p-3.5 transition-colors sm:p-4"
          :class="picked === card ? 'border-violet bg-violet-soft' : 'border-line bg-surface hover:bg-surface-2'"
          :data-testid="`join-card-${card}`"
          :data-picked="picked === card"
          :data-state="stateOf(card) ?? undefined"
        >
          <input v-model="picked" type="radio" name="join-choice" :value="card" class="peer sr-only" :data-testid="`join-radio-${card}`">
          <span class="grid size-11 shrink-0 place-items-center rounded-2xl text-xl" :class="tone[card]" aria-hidden="true">{{ icon[card] }}</span>
          <span class="flex min-w-0 flex-1 flex-col gap-0.5">
            <span class="flex flex-wrap items-center gap-x-2 gap-y-1">
              <b class="font-extrabold">{{ $t(`join.cards.${card}.title`) }}</b>
              <span v-if="stateOf(card)" class="rounded-full bg-mint-soft px-2 py-0.5 text-[12px] font-bold text-mint" :data-testid="`join-state-${card}`">
                {{ $t(stateKey(stateOf(card)!), { name: ownerName }) }}
              </span>
            </span>
            <span class="text-[13px] leading-snug text-muted">{{ $t(key(`cards.${card}.body`), { name: ownerName }) }}</span>
            <span v-if="card === 'template' && kind === 'course' && hidden > 0" class="mt-1 text-[12px] font-semibold text-muted" data-testid="join-hidden-note">
              {{ $t('join.course.hiddenNote', { count: hidden }, hidden) }}
            </span>
            <span v-if="card === 'collaborate' && !options?.collaborator" class="mt-1 text-[12px] font-semibold text-muted">
              {{ options?.friends ? $t('join.ownerDecides', { name: ownerName }) : $t('join.ownerDecidesFriends', { name: ownerName }) }}
            </span>
          </span>
          <!-- Custom radio: a ring that fills when picked. -->
          <span
            class="mt-1 grid size-6 shrink-0 place-items-center rounded-full border-2 transition-colors peer-focus-visible:outline-3 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-violet"
            :class="picked === card ? 'border-violet bg-violet' : 'border-line bg-surface'"
            aria-hidden="true"
          >
            <svg v-if="picked === card" viewBox="0 0 16 16" class="join-tick size-3.5 text-white" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M3.5 8.5l3 3 6-7" /></svg>
          </span>
        </label>
      </fieldset>

      <p v-if="error" class="rounded-xl bg-coral-soft px-4 py-3 text-sm font-semibold text-coral" role="alert" :data-reason="errorReason ?? undefined" data-testid="join-error">{{ error }}</p>

      <!-- Stays in reach on a phone while the cards scroll. -->
      <div class="sticky -bottom-5 z-10 -mx-5 -mb-5 flex flex-col-reverse gap-2 border-t border-line bg-surface px-5 pb-5 pt-3 sm:static sm:m-0 sm:flex-row sm:items-center sm:justify-between sm:border-0 sm:p-0">
        <UiBtn variant="ghost" :disabled="busy" data-testid="join-look" @click="emit('look')">{{ $t('join.look') }}</UiBtn>
        <div class="flex flex-col gap-2 sm:flex-row sm:items-center">
          <UiBtn v-if="picked === 'collaborate' && options?.requested" variant="ghost" :disabled="busy" data-testid="join-withdraw" @click="emit('withdraw')">{{ $t('join.withdraw') }}</UiBtn>
          <UiBtn variant="primary" size="lg" :disabled="!picked || busy || blocked" data-testid="join-confirm" @click="picked && emit('choose', picked)">
            {{ confirmLabel }}
          </UiBtn>
        </div>
      </div>
    </div>
  </UiSheet>
</template>

<script setup lang="ts">
import type { JoinChoice, JoinOptions, Profile } from '~~/shared/types/domain'
import type { TrackColor } from '~~/shared/utils/track-list'
import { JOIN_CARDS, initialCard } from '~~/shared/utils/join'

type Card = Exclude<JoinChoice, 'look'>

const props = defineProps<{
  open: boolean
  trail: { title: string, emoji: string, color: TrackColor, goal: string | null, owner: Pick<Profile, 'handle' | 'displayName' | 'avatarUrl'>, done: number, total: number }
  /** The signed-in viewer's ways in; null for a signed-out visitor. */
  options: JoinOptions | null
  /** A signed-out visitor: each card signs in first. */
  visitor?: boolean
  busy?: boolean
  error?: string | null
  /** A test-facing tag for the error, when it has a known reason (CJ13: `nothing-to-join`). */
  errorReason?: string | null
  /** The card picked when it opens, over the remembered one (a `?join=` waiting for a confirm, J19). */
  preselect?: Card | null
  /** A trail (the default) or a course (docs/spec-join.md, "Cursos"): only the texts change. */
  kind?: 'trail' | 'course'
}>()
const emit = defineEmits<{ choose: [card: Card], look: [], withdraw: [], close: [] }>()
const { t } = useI18n()

const kind = computed(() => props.kind ?? 'trail')
/** The course texts live under join.course; everything else is shared. */
const key = (path: string) => (kind.value === 'course' ? `join.course.${path}` : `join.${path}`)
/** Trails of a course the viewer cannot see: the template card says how many (CJ-a). */
const hidden = computed(() => (props.options && 'hidden' in props.options ? Number(props.options.hidden) : 0))

const ownerName = computed(() => props.trail.owner.displayName || props.trail.owner.handle)
// "<Name> shared a trail with you" for a friend; the generic line for anyone else (J9).
const heading = computed(() => (props.options?.friends ? t(key('titleFriend'), { name: ownerName.value }) : t(key('titleOther'), { name: ownerName.value })))

const picked = ref<Card | null>(null)
watch(() => [props.open, props.options, props.preselect] as const, ([open]) => {
  if (open) picked.value = props.preselect ?? initialCard(props.options)
}, { immediate: true })

const icon = { follow: '👀', template: '📄', collaborate: '🤝' } as const
const tone = { follow: 'bg-sky-soft', template: 'bg-sun-soft', collaborate: 'bg-mint-soft' } as const

/** What the viewer already does on this trail, shown on the card (J3). */
function stateOf(card: Card): string | null {
  const o = props.options
  if (!o) return null
  if (card === 'follow') return o.following ? 'following' : null
  if (card === 'template') return o.copyId ? 'copied' : null
  if (kind.value === 'course' && o.collaborator) return 'collaborator'
  if (o.invited) return 'invited'
  if (o.requested) return 'requested'
  if (o.full) return kind.value === 'course' ? 'courseFull' : 'full'
  return null
}
const stateKey = (state: string) => {
  if (state === 'collaborator') return 'join.course.state.collaborator'
  if (state === 'courseFull') return 'join.course.confirm.full'
  return `join.state.${state}`
}

/** Nothing to confirm: the request is out already, or the trail is full. */
const blocked = computed(() => picked.value === 'collaborate' && !!props.options && !props.options.invited
  && (props.options.requested || props.options.full || (kind.value === 'course' && props.options.collaborator)))

const confirmLabel = computed(() => {
  const card = picked.value
  if (!card) return t('join.pick')
  if (props.visitor) return t(`join.signIn.${card}`)
  const o = props.options
  if (card === 'follow') return o?.following ? t('join.confirm.keepFollowing') : t('join.confirm.follow')
  if (card === 'template') return o?.copyId ? t('join.confirm.openCopy') : t('join.confirm.template')
  if (o?.invited) return t('join.confirm.acceptInvite')
  if (kind.value === 'course' && o?.collaborator) return t('join.course.confirm.collaborator')
  if (o?.requested) return t('join.confirm.requested')
  if (o?.full) return t(kind.value === 'course' ? 'join.course.confirm.full' : 'join.confirm.full')
  return t('join.confirm.collaborate')
})
</script>

<style scoped>
.join-tick { animation: join-tick .28s cubic-bezier(.2, .8, .2, 1) both; }
@keyframes join-tick {
  from { opacity: 0; transform: scale(.4); }
}
@media (prefers-reduced-motion: reduce) {
  .join-tick { animation: none; }
  .join-card { transition: none; }
}
</style>
