<template>
  <section class="flex flex-col gap-3 rounded-[18px] bg-surface p-4 shadow-soft" aria-labelledby="collab-owner-title" data-testid="collab-owner">
    <div class="flex items-center justify-between gap-3">
      <h2 id="collab-owner-title" class="flex items-center gap-2 font-extrabold">
        <span aria-hidden="true">🤝</span> {{ $t('collab.title') }}
      </h2>
      <button
        type="button" role="switch" :aria-checked="on" :aria-label="$t('collab.toggle')"
        class="relative h-7 w-12 shrink-0 rounded-full transition-colors"
        :class="on ? 'bg-mint' : 'bg-surface-2 ring-1 ring-line'"
        :disabled="busy"
        data-testid="collab-toggle"
        @click="toggle"
      >
        <span class="absolute top-1 size-5 rounded-full bg-white shadow transition-[left]" :class="on ? 'left-6' : 'left-1'" aria-hidden="true" />
      </button>
    </div>

    <p v-if="!on" class="text-[13px] text-muted" data-testid="collab-off">{{ $t('collab.offBody') }}</p>

    <template v-else>
      <ul class="flex flex-col gap-2" data-testid="collab-members">
        <li v-for="m in collaborators" :key="m.profile.id" class="flex items-center gap-2.5" :data-testid="`collab-member-${m.profile.handle}`" :data-status="m.status">
          <UiAvatar :profile="m.profile" />
          <span class="flex min-w-0 flex-1 flex-col leading-tight">
            <NuxtLink :to="localePath(`/u/${m.profile.handle}`)" class="truncate text-sm font-bold hover:underline">{{ m.profile.displayName || m.profile.handle }}</NuxtLink>
            <span v-if="m.status === 'pending'" class="text-xs font-semibold text-sun">{{ $t('collab.statusPending') }}</span>
            <span v-else class="num text-xs text-muted">{{ $t('track.progress', { done: m.done, total: m.total }) }}</span>
          </span>
          <UiIconBtn :label="$t('collab.remove', { name: m.profile.displayName || m.profile.handle })" :disabled="busy" :data-testid="`collab-remove-${m.profile.handle}`" @click="pendingRemove = m">✕</UiIconBtn>
        </li>
      </ul>
      <div class="flex flex-wrap items-center justify-between gap-2">
        <UiBtn size="sm" variant="primary" :disabled="busy || collaborators.length >= COLLAB_LIMITS.members" data-testid="collab-invite-open" @click="openPicker">+ {{ $t('collab.invite') }}</UiBtn>
        <span class="num text-xs text-muted">{{ $t('collab.memberCount', { count: collaborators.length, max: COLLAB_LIMITS.members }) }}</span>
      </div>
    </template>

    <UiSheet :open="pickerOpen" :title="$t('collab.inviteTitle')" @close="pickerOpen = false">
      <div class="flex flex-col gap-3" data-testid="collab-picker">
        <p class="text-sm text-muted">{{ $t('collab.inviteBody') }}</p>
        <p v-if="friends === null" class="text-sm text-muted">{{ $t('common.loading') }}</p>
        <template v-else>
          <p v-if="!friends.length" class="flex flex-wrap items-center gap-2 text-sm text-muted" data-testid="collab-no-friends">
            {{ $t('collab.noFriends') }}
            <UiBtn size="sm" :to="localePath('/friends')">{{ $t('collab.findFriends') }}</UiBtn>
          </p>
          <ul class="flex flex-col gap-2">
            <li v-for="f in friends" :key="f.id" class="flex items-center gap-2.5 rounded-2xl bg-surface-2 p-2.5">
              <UiAvatar :profile="f" :size="36" />
              <span class="flex min-w-0 flex-1 flex-col leading-tight">
                <span class="truncate font-bold">{{ f.displayName || f.handle }}</span>
                <span class="text-xs text-muted">@{{ f.handle }}</span>
              </span>
              <span v-if="inTrail(f.id)" class="text-xs font-bold text-mint">{{ $t('collab.invited') }}</span>
              <UiBtn v-else size="sm" variant="primary" :disabled="busy" :data-testid="`collab-invite-${f.handle}`" @click="invite(f.id)">{{ $t('collab.inviteOne') }}</UiBtn>
            </li>
          </ul>
        </template>
        <p v-if="pickerError" class="rounded-xl bg-coral-soft px-3 py-2 text-sm font-semibold text-coral" role="alert">{{ $t('collab.error') }}</p>
      </div>
    </UiSheet>

    <UiConfirm
      :open="!!pendingRemove"
      :title="$t('collab.removeTitle', { name: pendingRemove?.profile.displayName || pendingRemove?.profile.handle || '' })"
      :body="$t('collab.removeBody')"
      :confirm-label="$t('collab.removeYes')"
      :busy="busy"
      @confirm="remove"
      @cancel="pendingRemove = null"
    />
    <UiConfirm
      :open="confirmEnd"
      :title="$t('collab.endTitle')"
      :body="$t('collab.endBody')"
      :confirm-label="$t('collab.endYes')"
      :busy="busy"
      @confirm="end"
      @cancel="confirmEnd = false"
    />
  </section>
</template>

<script setup lang="ts">
import type { CollabMember, Collaboration, Profile } from '~~/shared/types/domain'
import { COLLAB_LIMITS } from '~~/shared/utils/collab'

const props = defineProps<{ trackId: string, collab: Collaboration | null }>()
const emit = defineEmits<{ changed: [], error: [] }>()
const repo = useRepo()
const localePath = useLocalePath()

const opened = ref(false)
const busy = ref(false)
const pickerOpen = ref(false)
const pickerError = ref(false)
const friends = ref<Profile[] | null>(null)
const pendingRemove = ref<CollabMember | null>(null)
const confirmEnd = ref(false)

const collaborators = computed(() => (props.collab?.members ?? []).filter(m => m.role === 'collaborator'))
// On while someone is invited or in (C3); the switch alone opens the section.
const on = computed(() => opened.value || collaborators.value.length > 0)
const inTrail = (id: string) => collaborators.value.some(m => m.profile.id === id)

function toggle() {
  if (!on.value) {
    opened.value = true
    openPicker()
  }
  else if (collaborators.value.length) confirmEnd.value = true
  else opened.value = false
}

async function openPicker() {
  pickerOpen.value = true
  pickerError.value = false
  friends.value = null
  try {
    friends.value = (await repo.friends()).friends
  }
  catch {
    friends.value = []
    pickerError.value = true
  }
}

async function run(fn: () => Promise<void>) {
  busy.value = true
  try {
    await fn()
    emit('changed')
  }
  catch {
    emit('error')
  }
  finally {
    busy.value = false
  }
}

async function invite(userId: string) {
  pickerError.value = false
  busy.value = true
  try {
    await repo.inviteCollaborator(props.trackId, userId)
    emit('changed')
  }
  catch {
    pickerError.value = true
  }
  finally {
    busy.value = false
  }
}

function remove() {
  const m = pendingRemove.value
  if (!m) return
  return run(async () => {
    await repo.removeCollaborator(props.trackId, m.profile.id)
    pendingRemove.value = null
  })
}

function end() {
  return run(async () => {
    await repo.endCollaboration(props.trackId)
    confirmEnd.value = false
    opened.value = false
  })
}
</script>
