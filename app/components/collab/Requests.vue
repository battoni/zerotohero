<template>
  <section class="flex flex-col gap-2.5 rounded-[22px] bg-surface p-4 shadow-soft sm:p-5" aria-labelledby="join-requests-title" data-testid="join-requests">
    <div class="flex flex-wrap items-baseline justify-between gap-2">
      <h2 id="join-requests-title" class="flex items-center gap-2 text-lg font-extrabold">
        <span aria-hidden="true">🙋</span> {{ $t('join.requests.title') }}
      </h2>
      <span class="num text-xs font-bold text-muted">{{ $t('join.requests.count', { count: requests.length }, requests.length) }}</span>
    </div>
    <ul class="flex flex-col gap-2">
      <li
        v-for="r in requests"
        :key="`${r.trackId ?? ''}:${r.profile.id}`"
        class="join-request flex flex-col gap-2.5 rounded-2xl bg-surface-2 p-3 sm:flex-row sm:items-center"
        :data-testid="`join-request-${r.profile.handle}`"
      >
        <div class="flex min-w-0 flex-1 items-center gap-2.5">
          <UiAvatar :profile="r.profile" :size="40" />
          <span class="flex min-w-0 flex-col leading-tight">
            <span class="text-sm">
              <NuxtLink :to="localePath(`/u/${r.profile.handle}`)" class="font-bold hover:underline">{{ r.profile.displayName || r.profile.handle }}</NuxtLink>
              <template v-if="r.trackTitle">
                {{ ` ${$t('join.requests.asksOn')} ` }}
                <NuxtLink :to="localePath(`/tracks/${r.trackId}`)" class="font-bold hover:underline" :data-testid="`join-request-trail-${r.profile.handle}`">
                  <span aria-hidden="true">{{ r.trackEmoji }}</span> {{ r.trackTitle }}
                </NuxtLink>
              </template>
              <template v-else>{{ ` ${$t('join.requests.asks')}` }}</template>
            </span>
            <span class="text-xs text-muted">
              @{{ r.profile.handle }} · {{ r.friends ? $t('join.requests.friend') : $t('join.requests.notFriend') }}
            </span>
          </span>
        </div>
        <div class="flex gap-2">
          <UiBtn size="sm" variant="primary" :disabled="busy" :data-testid="`join-accept-${r.profile.handle}`" @click="emit('decide', r, true)">{{ $t('join.requests.accept') }}</UiBtn>
          <UiBtn size="sm" :disabled="busy" :data-testid="`join-decline-${r.profile.handle}`" @click="emit('decide', r, false)">{{ $t('join.requests.decline') }}</UiBtn>
        </div>
      </li>
    </ul>
    <p class="text-[12px] text-muted">{{ $t('join.requests.hint') }}</p>
  </section>
</template>

<script setup lang="ts">
import type { JoinRequest } from '~~/shared/types/domain'

type Row = JoinRequest & { trackId?: string, trackTitle?: string, trackEmoji?: string }

defineProps<{ requests: Row[], busy: boolean }>()
const emit = defineEmits<{ decide: [request: Row, accept: boolean] }>()
const localePath = useLocalePath()
</script>

<style scoped>
.join-request { animation: join-request-in .4s cubic-bezier(.2, .8, .2, 1) both; }
@keyframes join-request-in {
  from { opacity: 0; transform: translateY(6px); }
}
@media (prefers-reduced-motion: reduce) {
  .join-request { animation: none; }
}
</style>
