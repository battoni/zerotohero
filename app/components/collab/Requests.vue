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
        :key="`${r.courseId ? `c:${r.courseId}` : (r.trackId ?? '')}:${r.profile.id}`"
        class="join-request flex flex-col gap-2.5 rounded-2xl bg-surface-2 p-3 sm:flex-row sm:items-center"
        :data-testid="`${prefix(r)}join-request-${r.profile.handle}`"
      >
        <div class="flex min-w-0 flex-1 items-center gap-2.5">
          <UiAvatar :profile="r.profile" :size="40" />
          <span class="flex min-w-0 flex-col leading-tight">
            <span class="text-sm">
              <NuxtLink :to="localePath(`/u/${r.profile.handle}`)" class="font-bold hover:underline">{{ r.profile.displayName || r.profile.handle }}</NuxtLink>
              <template v-if="r.courseTitle">
                {{ ` ${$t('join.course.requests.asksOn')} ` }}
                <NuxtLink :to="localePath(`/courses/${r.courseId}`)" class="font-bold hover:underline" :data-testid="`course-join-request-course-${r.profile.handle}`">
                  <span aria-hidden="true">{{ r.courseEmoji }}</span> {{ r.courseTitle }}
                </NuxtLink>
              </template>
              <template v-else-if="r.trackTitle">
                {{ ` ${$t('join.requests.asksOn')} ` }}
                <NuxtLink :to="localePath(`/tracks/${r.trackId}`)" class="font-bold hover:underline" :data-testid="`join-request-trail-${r.profile.handle}`">
                  <span aria-hidden="true">{{ r.trackEmoji }}</span> {{ r.trackTitle }}
                </NuxtLink>
              </template>
              <template v-else>{{ ` ${$t(kind === 'course' ? 'join.course.requests.asks' : 'join.requests.asks')}` }}</template>
            </span>
            <span class="text-xs text-muted">
              @{{ r.profile.handle }} · {{ r.friends ? $t('join.requests.friend') : $t('join.requests.notFriend') }}
            </span>
            <!-- A course approval opens every trail, the private ones too: said on the row (CJ19). -->
            <span
              v-if="r.courseId && r.trails !== undefined"
              class="mt-1 text-xs font-semibold"
              :data-trails="r.trails"
              :data-private="r.privateTrails ?? 0"
              :data-testid="`course-join-access-${r.profile.handle}`"
            >{{ access(r) }}</span>
          </span>
        </div>
        <div v-if="r.courseId && confirming === key(r)" class="flex flex-col gap-2 sm:items-end" :data-testid="`course-join-confirming-${r.profile.handle}`">
          <span class="text-xs font-bold">{{ $t('join.course.requests.confirm', { name: r.profile.displayName || r.profile.handle }) }}</span>
          <!-- Approving also makes them a friend, who sees every Friends-only trail and course (owner decision, J25). -->
          <span v-if="!r.friends" class="text-xs text-muted" :data-testid="`course-join-confirm-friend-${r.profile.handle}`">{{ $t('join.course.requests.confirmFriend') }}</span>
          <div class="flex gap-2">
            <UiBtn size="sm" variant="primary" :disabled="busy" :data-testid="`course-join-confirm-${r.profile.handle}`" @click="confirming = null; emit('decide', r, true)">{{ $t('join.course.requests.confirmYes') }}</UiBtn>
            <UiBtn size="sm" :disabled="busy" :data-testid="`course-join-cancel-${r.profile.handle}`" @click="confirming = null">{{ $t('join.course.requests.confirmNo') }}</UiBtn>
          </div>
        </div>
        <div v-else class="flex gap-2">
          <UiBtn size="sm" variant="primary" :disabled="busy" :data-testid="`${prefix(r)}join-accept-${r.profile.handle}`" @click="accept(r)">{{ $t('join.requests.accept') }}</UiBtn>
          <UiBtn size="sm" :disabled="busy" :data-testid="`${prefix(r)}join-decline-${r.profile.handle}`" @click="emit('decide', r, false)">{{ $t('join.requests.decline') }}</UiBtn>
        </div>
      </li>
    </ul>
    <p class="text-[12px] text-muted">{{ $t('join.requests.hint') }}</p>
    <p v-if="kind === 'course' || requests.some(r => r.courseId)" class="text-[12px] text-muted" data-testid="course-join-hint">{{ $t('join.course.requests.hint') }}</p>
  </section>
</template>

<script setup lang="ts">
import type { JoinRequest } from '~~/shared/types/domain'

type Row = JoinRequest & {
  trackId?: string, trackTitle?: string, trackEmoji?: string
  courseId?: string, courseTitle?: string, courseEmoji?: string, trails?: number, privateTrails?: number
}

/** `kind`: the page the list sits on, a trail (default) or a course (docs/spec-join.md, "Cursos"). */
const props = defineProps<{ requests: Row[], busy: boolean, kind?: 'trail' | 'course' }>()
/** Course requests get their own test ids: one person may ask on a trail and on a course. */
const prefix = (r: Row) => (r.courseId || props.kind === 'course' ? 'course-' : '')
const emit = defineEmits<{ decide: [request: Row, accept: boolean] }>()
const localePath = useLocalePath()
const { t } = useI18n()

const key = (r: Row) => `${r.courseId ?? r.trackId ?? ''}:${r.profile.id}`
/** The course row waiting for "Yes, accept": a course approval asks once more (CJ19). */
const confirming = ref<string | null>(null)
function accept(r: Row) {
  if (r.courseId) confirming.value = key(r)
  else emit('decide', r, true)
}
function access(r: Row) {
  const n = r.trails ?? 0
  const priv = r.privateTrails ?? 0
  const head = t('join.course.requests.access', { count: n }, n)
  return priv ? `${head}, ${t('join.course.requests.accessPrivate', { count: priv }, priv)}.` : `${head}.`
}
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
