<template>
  <article class="invite-card relative flex flex-col gap-3 overflow-hidden rounded-[22px] p-4 text-white sm:flex-row sm:items-center sm:p-5" :class="`cover-${invite.color}`" :data-testid="`invite-${invite.trackId}`">
    <span class="absolute -right-8 -top-10 size-36 rounded-full bg-white/12" aria-hidden="true" />
    <div class="relative flex min-w-0 flex-1 items-center gap-3">
      <span class="relative grid size-14 shrink-0 place-items-center rounded-2xl bg-white/20 text-3xl" aria-hidden="true">
        {{ invite.emoji }}
        <span class="absolute -bottom-1.5 -right-1.5 rounded-full ring-3 ring-white/40"><UiAvatar :profile="invite.owner" :size="26" /></span>
      </span>
      <div class="flex min-w-0 flex-col">
        <span class="text-[13px] font-semibold opacity-90">{{ $t('collab.inviteCard', { name: invite.owner.displayName || invite.owner.handle }) }}</span>
        <h3 class="truncate text-lg font-extrabold leading-tight">{{ invite.title }}</h3>
      </div>
    </div>
    <div class="relative flex gap-2">
      <UiBtn size="sm" variant="ink" :disabled="busy" :data-testid="`invite-accept-${invite.trackId}`" @click="emit('respond', true)">{{ $t('collab.acceptInvite') }}</UiBtn>
      <UiBtn size="sm" variant="ghost" class="text-white! hover:bg-white/15!" :disabled="busy" :data-testid="`invite-decline-${invite.trackId}`" @click="emit('respond', false)">{{ $t('collab.declineInvite') }}</UiBtn>
    </div>
  </article>
</template>

<script setup lang="ts">
import type { CollabInvite } from '~~/shared/types/domain'

defineProps<{ invite: CollabInvite, busy: boolean }>()
const emit = defineEmits<{ respond: [accept: boolean] }>()
</script>

<style scoped>
.invite-card { animation: invite-in .5s cubic-bezier(.2, .8, .2, 1) both; }
@keyframes invite-in {
  from { opacity: 0; transform: translateY(8px) scale(.98); }
}
@media (prefers-reduced-motion: reduce) {
  .invite-card { animation: none; }
}
</style>
