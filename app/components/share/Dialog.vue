<template>
  <UiSheet :open="open" :title="$t(kind === 'track' ? 'share.titleTrack' : 'share.titleCourse')" @close="emit('close')">
    <div class="flex flex-col gap-5" data-testid="share-dialog" :data-kind="kind">
      <section class="flex flex-col gap-2" :aria-labelledby="linkId">
        <h3 :id="linkId" class="text-sm font-extrabold">{{ $t('share.linkTitle') }}</h3>
        <div class="flex flex-wrap items-center gap-2">
          <label :for="urlId" class="sr-only">{{ $t('share.linkLabel') }}</label>
          <input :id="urlId" ref="urlInput" :value="url" readonly class="field min-w-0 flex-1 font-mono text-[13px]!" data-testid="share-url" @focus="selectUrl">
          <UiBtn variant="primary" size="sm" data-testid="share-copy" :data-copied="copied" @click="copy">
            {{ copied ? $t('share.copied') : $t('share.copy') }}
          </UiBtn>
          <UiBtn v-if="canNativeShare" variant="soft" size="sm" data-testid="share-native" @click="nativeShare">{{ $t('share.via') }}</UiBtn>
        </div>
        <p class="text-xs text-muted" role="status" aria-live="polite" data-testid="share-copy-status">
          {{ copyFailed ? $t('share.copyFailed') : copied ? $t('share.copiedLong') : '' }}
        </p>
      </section>

      <section class="flex flex-col gap-3" :aria-labelledby="friendsId">
        <h3 :id="friendsId" class="text-sm font-extrabold">{{ $t('share.friendsTitle') }}</h3>

        <p v-if="state.mode === 'ownerOnly'" class="rounded-2xl bg-surface-2 p-4 text-sm text-muted" data-testid="share-owner-only">
          {{ $t('share.ownerOnly', { name: ownerName }) }}
        </p>

        <div v-else-if="state.mode === 'private'" class="flex flex-col items-start gap-2 rounded-2xl bg-sun-soft p-4 text-sm" data-testid="share-private">
          <p class="font-semibold">{{ $t(kind === 'track' ? 'share.privateTrack' : 'share.privateCourse') }}</p>
          <UiBtn size="sm" variant="ink" :to="localePath(editPath)" data-testid="share-change-visibility" @click="emit('close')">{{ $t('share.changeVisibility') }}</UiBtn>
        </div>

        <UiState v-else :pending="targets === null && !loadError" :error="loadError" :rows="2" @retry="load">
          <div v-if="state.mode === 'none'" class="flex flex-col items-start gap-2 text-sm" data-testid="share-no-friends">
            <p class="text-muted">{{ $t('share.noFriends') }}</p>
            <UiBtn size="sm" variant="soft" :to="localePath('/friends')" @click="emit('close')">{{ $t('share.findFriends') }}</UiBtn>
          </div>
          <p v-else-if="state.mode === 'hidden'" class="rounded-2xl bg-surface-2 p-4 text-sm text-muted" data-testid="share-none-can-see">
            {{ $t('share.noneCanSee', { name: ownerName }) }}
          </p>
          <template v-else>
            <label :for="searchId" class="sr-only">{{ $t('share.searchLabel') }}</label>
            <input :id="searchId" v-model="query" type="search" class="field max-w-none!" :placeholder="$t('share.searchPlaceholder')" data-testid="share-search">
            <ul class="flex max-h-[260px] flex-col gap-1 overflow-y-auto" data-testid="share-friends">
              <li v-for="tg in shown" :key="tg.profile.id">
                <label class="flex cursor-pointer items-center gap-3 rounded-2xl px-2 py-2 hover:bg-surface-2" :data-testid="`share-friend-${tg.profile.handle}`">
                  <input v-model="picked" type="checkbox" :value="tg.profile.id" class="size-4 shrink-0 accent-violet" :data-testid="`share-pick-${tg.profile.handle}`">
                  <UiAvatar :profile="tg.profile" :size="32" />
                  <span class="flex min-w-0 flex-1 flex-col">
                    <span class="truncate text-sm font-semibold">{{ tg.profile.displayName || tg.profile.handle }}</span>
                    <span class="text-xs text-muted">@{{ tg.profile.handle }}</span>
                  </span>
                  <span v-if="tg.member" class="rounded-full bg-mint-soft px-2 py-0.5 text-[11px] font-bold text-mint" :data-testid="`share-member-${tg.profile.handle}`">{{ $t(kind === 'track' ? 'share.memberTrack' : 'share.memberCourse') }}</span>
                  <span v-else-if="tg.shared" class="rounded-full bg-surface-2 px-2 py-0.5 text-[11px] font-bold text-muted" :data-testid="`share-shared-${tg.profile.handle}`">{{ $t('share.alreadyShared') }}</span>
                </label>
              </li>
              <li v-if="!shown.length" class="px-2 py-3 text-sm text-muted">{{ $t('share.noMatch') }}</li>
            </ul>
            <p v-if="state.leftOut" class="text-xs text-muted" data-testid="share-left-out">{{ $t('share.leftOut', { count: state.leftOut, name: ownerName }, state.leftOut) }}</p>
            <label class="label">
              {{ $t('share.messageLabel') }}
              <textarea v-model="message" rows="2" class="field max-w-none! resize-y" :placeholder="$t('share.messagePlaceholder')" :aria-invalid="note.tooLong" data-testid="share-message" />
              <span class="num self-end text-xs font-semibold" :class="note.tooLong ? 'text-coral' : 'text-muted'">{{ [...message.trim()].length }}/{{ SHARE_LIMITS.message }}</span>
            </label>
            <div class="flex flex-wrap items-center gap-3">
              <UiBtn variant="primary" :disabled="!picked.length || note.tooLong || sending" data-testid="share-send" @click="send">
                {{ picked.length ? $t('share.sendTo', { count: picked.length }, picked.length) : $t('share.send') }}
              </UiBtn>
              <p class="text-sm font-semibold" :class="sendError ? 'text-coral' : 'text-mint'" role="status" aria-live="polite" data-testid="share-result">{{ result }}</p>
            </div>
          </template>
        </UiState>
      </section>
    </div>
  </UiSheet>
</template>

<script setup lang="ts">
import type { ShareKind, ShareTarget } from '~~/shared/types/domain'
import type { TrackVisibility } from '~~/shared/utils/track-list'
import { SHARE_LIMITS, filterTargets, sendState, shareMessage, shareUrl } from '~~/shared/utils/share'
import { RepoError } from '~/repositories/types'

const props = defineProps<{
  open: boolean
  kind: ShareKind
  id: string
  title: string
  /** The item's current address, without the locale prefix (trailPath / coursePath). */
  path: string
  visibility: TrackVisibility
  isOwner: boolean
  ownerName: string
  /** Where the owner changes who can see it. */
  editPath: string
}>()
const emit = defineEmits<{ close: [] }>()

const { t } = useI18n()
const localePath = useLocalePath()
const linkId = useId()
const friendsId = useId()
const urlId = useId()
const searchId = useId()
const urlInput = ref<HTMLInputElement | null>(null)

const url = computed(() => (import.meta.client ? shareUrl(window.location.origin, localePath(props.path)) : ''))
const canNativeShare = ref(false)
const copied = ref(false)
const copyFailed = ref(false)
let copiedTimer: ReturnType<typeof setTimeout> | undefined

const targets = ref<ShareTarget[] | null>(null)
const loadError = ref<unknown>(null)
const query = ref('')
const picked = ref<string[]>([])
const message = ref('')
const sending = ref(false)
const result = ref('')
const sendError = ref(false)

const state = computed(() => sendState(props.visibility, targets.value ?? [], props.isOwner))
const shown = computed(() => filterTargets(state.value.pickable, query.value))
const note = computed(() => shareMessage(message.value))

async function load() {
  loadError.value = null
  try {
    targets.value = await useRepo().shareTargets(props.kind, props.id)
  }
  catch (e) {
    loadError.value = e
  }
}

watch(() => props.open, (open) => {
  if (!open) return
  canNativeShare.value = typeof navigator !== 'undefined' && typeof navigator.share === 'function'
  copied.value = false
  copyFailed.value = false
  query.value = ''
  picked.value = []
  message.value = ''
  result.value = ''
  sendError.value = false
  targets.value = null
  // Only a list that can show friends asks for them (N26: a non-owner of something that is not
  // public gets none).
  if (state.value.mode !== 'private' && state.value.mode !== 'ownerOnly') load()
}, { immediate: true })

function selectUrl() {
  urlInput.value?.select()
}

async function copy() {
  copyFailed.value = false
  try {
    await navigator.clipboard.writeText(url.value)
    copied.value = true
    clearTimeout(copiedTimer)
    copiedTimer = setTimeout(() => (copied.value = false), 2500)
  }
  catch {
    // No clipboard permission: select the address so the person can copy it by hand.
    copyFailed.value = true
    selectUrl()
  }
}

async function nativeShare() {
  try {
    await navigator.share({ title: props.title, url: url.value })
  }
  catch {
    // Cancelled by the person, or the platform refused: nothing to do.
  }
}

async function send() {
  if (!picked.value.length || note.value.tooLong || sending.value) return
  sending.value = true
  sendError.value = false
  result.value = ''
  try {
    const count = picked.value.length
    const told = await useRepo().shareWithFriends(props.kind, props.id, [...picked.value], note.value.value)
    result.value = told === count
      ? t('share.sent', { count: told }, told)
      : t('share.sentSome', { count: told, total: count }, told)
    picked.value = []
    message.value = ''
    await load()
  }
  catch (e) {
    sendError.value = true
    result.value = e instanceof RepoError && e.message.includes('hour') ? t('share.tooMany') : t('share.sendError')
  }
  finally {
    sending.value = false
  }
}

onBeforeUnmount(() => clearTimeout(copiedTimer))
</script>
