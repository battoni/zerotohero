<template>
  <div class="grid grid-cols-[minmax(0,1fr)] gap-4 md:grid-cols-2 xl:grid-cols-3 xl:gap-5" aria-hidden="true">
    <!-- The bell: the badge goes up, the bell rings once, a new notification slides in on top. -->
    <div class="flex flex-col rounded-[28px] bg-surface p-4 shadow-soft ring-1 ring-line sm:p-5">
      <div class="flex items-center justify-between gap-3">
        <p class="text-[15px] font-extrabold">{{ $t('notifications.title') }}</p>
        <span class="relative grid size-10 place-items-center rounded-full bg-surface-2">
          <svg viewBox="0 0 24 24" fill="none" class="lp-nt-bell size-5" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9.5a6 6 0 0 1 12 0c0 4.5 1.8 6 1.8 6H4.2s1.8-1.5 1.8-6zM10 19a2.2 2.2 0 0 0 4 0" /></svg>
          <span class="absolute -right-1 -top-1 grid h-5 min-w-5 place-items-center rounded-full bg-coral px-1 text-[11px] font-black text-on-color ring-2 ring-surface">
            <span class="lp-stack"><span class="lp-stack-track lp-nt-count num"><span>3</span><span>4</span></span></span>
          </span>
        </span>
      </div>
      <ul class="mt-4 flex flex-col gap-2">
        <li v-for="(n, i) in items" :key="n.key" class="flex items-start gap-2.5 rounded-2xl p-2.5" :class="i === 0 ? 'lp-nt-new bg-violet-soft' : 'bg-surface-2'">
          <UiAvatar v-if="n.actor" :profile="n.actor" :size="30" />
          <span v-else class="grid size-[30px] shrink-0 place-items-center rounded-full bg-sun-soft text-sun">
            <svg viewBox="0 0 24 24" fill="none" class="size-4" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="13" r="7.5" /><path d="M12 9.5V13l2.5 1.5M9 3h6" /></svg>
          </span>
          <span class="min-w-0 flex-1 text-[13px] leading-snug">{{ n.text }}</span>
          <span v-if="i < 2" class="mt-1.5 size-2 shrink-0 rounded-full bg-violet" />
        </li>
      </ul>
    </div>

    <!-- Share: copy the link, or send it to two friends with a note. -->
    <div class="flex flex-col rounded-[28px] bg-surface p-4 shadow-soft ring-1 ring-line sm:p-5">
      <p class="text-[15px] font-extrabold">{{ $t('share.titleTrack') }}</p>
      <p class="mt-3 text-[12px] font-bold text-muted">{{ $t('share.linkTitle') }}</p>
      <div class="mt-1.5 flex items-center gap-2 rounded-2xl bg-surface-2 p-1.5 pl-3">
        <span class="min-w-0 flex-1 truncate text-[13px] font-semibold text-sky">{{ host }}/u/{{ $t('landing.card.handle') }}/{{ $t('landing.card.slug') }}</span>
        <span class="lp-nt-copy shrink-0 rounded-full bg-surface px-3 py-1.5 text-[12.5px] font-bold shadow-soft">
          <span class="lp-stack"><span class="lp-stack-track lp-nt-copied"><span>{{ $t('share.copy') }}</span><span class="text-mint">{{ $t('share.copied') }}</span></span></span>
        </span>
      </div>
      <p class="mt-4 text-[12px] font-bold text-muted">{{ $t('share.friendsTitle') }}</p>
      <ul class="mt-1.5 flex flex-col gap-1.5">
        <li v-for="(f, i) in friends" :key="f.profile.handle" class="flex items-center gap-2.5 rounded-xl px-1.5 py-1">
          <UiAvatar :profile="f.profile" :size="28" />
          <span class="flex-1 text-[14px] font-semibold">{{ f.profile.displayName }}</span>
          <span class="relative grid size-5 place-items-center rounded-md border-2" :class="f.picked ? 'border-violet' : 'border-ring'">
            <span v-if="f.picked" class="lp-nt-tick absolute inset-[-2px] grid place-items-center rounded-md bg-violet text-on-color" :style="{ '--i': i }">
              <svg viewBox="0 0 24 24" fill="none" class="size-3.5" stroke="currentColor" stroke-width="3.6" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7" /></svg>
            </span>
          </span>
        </li>
      </ul>
      <p class="mt-3 rounded-2xl bg-surface-2 px-3 py-2 text-[13px] text-muted">{{ $t('landing.card.message') }}</p>
      <div class="mt-auto flex flex-wrap items-center justify-between gap-2 pt-4">
        <span class="lp-nt-sent inline-flex items-center gap-1.5 text-[13px] font-bold text-mint">
          <svg viewBox="0 0 24 24" fill="none" class="size-4" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7" /></svg>
          {{ $t('share.sent', { count: 2 }, 2) }}
        </span>
        <span class="lp-nt-send ml-auto rounded-full bg-violet px-4 py-2 text-[13.5px] font-bold text-on-color">{{ $t('share.sendTo', { count: 2 }, 2) }}</span>
      </div>
    </div>

    <!-- The ideas & bug reports board: a vote goes up; a private bug report with a screenshot. -->
    <div class="flex flex-col rounded-[28px] bg-surface p-4 shadow-soft ring-1 ring-line sm:p-5 md:col-span-2 xl:col-span-1">
      <p class="text-[15px] font-extrabold">{{ $t('ideas.title') }}</p>
      <ul class="mt-4 flex flex-col gap-2.5">
        <li v-for="(idea, i) in ideas" :key="idea.key" class="flex items-center gap-3 rounded-2xl bg-surface-2 p-3">
          <span class="flex w-12 shrink-0 flex-col items-center rounded-xl py-1.5" :class="i === 0 ? 'lp-nt-vote bg-violet text-on-color' : 'bg-surface text-ink'">
            <svg viewBox="0 0 24 24" fill="none" class="size-4" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"><path d="M6 14l6-6 6 6" /></svg>
            <b class="num text-[13px]">
              <span v-if="i === 0" class="lp-stack"><span class="lp-stack-track lp-nt-votes"><span>{{ idea.votes - 1 }}</span><span>{{ idea.votes }}</span></span></span>
              <template v-else>{{ idea.votes }}</template>
            </b>
          </span>
          <span class="min-w-0 flex-1">
            <b class="block text-[14px] font-bold leading-snug">{{ $t(idea.key) }}</b>
            <span class="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px] text-muted">
              <span class="rounded-full px-2 py-0.5 font-bold" :class="idea.tone">{{ $t(`ideas.status.${idea.status}`) }}</span>
              {{ $t('ideas.comments', { count: idea.comments }, idea.comments) }}
            </span>
          </span>
        </li>
        <li class="lp-nt-bug flex items-center gap-3 rounded-2xl bg-surface-2 p-3">
          <span class="grid h-12 w-16 shrink-0 place-items-center overflow-hidden rounded-lg bg-surface ring-1 ring-line">
            <svg viewBox="0 0 64 48" class="size-full" fill="none">
              <rect x="6" y="8" width="52" height="6" rx="3" class="fill-surface-2" />
              <rect x="6" y="20" width="30" height="5" rx="2.5" class="fill-surface-2" />
              <rect x="6" y="31" width="40" height="9" rx="3" class="fill-coral" fill-opacity=".35" />
              <circle cx="49" cy="35.5" r="8" stroke="var(--coral)" stroke-width="2.5" />
            </svg>
          </span>
          <span class="min-w-0 flex-1">
            <b class="block text-[14px] font-bold leading-snug">{{ $t('landing.notify.bug') }}</b>
            <span class="mt-1 flex items-center gap-1.5 text-[12px] text-muted">
              <svg viewBox="0 0 24 24" fill="none" class="size-3.5" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><rect x="5" y="10.5" width="14" height="10" rx="2.5" /><path d="M8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5" /></svg>
              {{ $t('landing.notify.bugPrivate') }}
            </span>
          </span>
        </li>
      </ul>
    </div>
  </div>
</template>

<script setup lang="ts">
const { t } = useI18n()
const host = siteHost(String(useRuntimeConfig().public.siteUrl))
const person = (handle: string) => ({ handle, displayName: t(`landing.people.${handle}`), avatarUrl: null })
const track = computed(() => t('landing.card.title'))
// Newest first; the first one arrives as the section plays. Texts are the bell's own.
const items = computed(() => [
  { key: 'join', actor: person('rafa'), text: t('notifications.kind.join_request', { actor: t('landing.people.rafa'), track: track.value }) },
  { key: 'kudos', actor: person('ana'), text: t('notifications.kind.kudosPlain', { actor: t('landing.people.ana'), track: track.value }) },
  { key: 'friend', actor: person('lu'), text: t('notifications.kind.friend_accepted', { actor: t('landing.people.lu') }) },
  { key: 'overdue', actor: null, text: t('notifications.kind.milestone_overdue', { subject: t('landing.card.m4'), track: track.value }) },
])
const friends = computed(() => [
  { profile: person('ana'), picked: true },
  { profile: person('rafa'), picked: true },
  { profile: person('lu'), picked: false },
])
const ideas = [
  { key: 'landing.notify.idea1', votes: 42, status: 'planned', tone: 'bg-violet-soft text-violet', comments: 6 },
  { key: 'landing.notify.idea2', votes: 17, status: 'under_review', tone: 'bg-sky-soft text-sky', comments: 3 },
] as const
</script>
