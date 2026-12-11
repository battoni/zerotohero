<template>
  <div class="lp-social grid gap-5 sm:grid-cols-2" aria-hidden="true">
    <!-- A public trail in Explore: used as a template, its counter goes up. -->
    <article class="lp-so-card relative flex flex-col overflow-hidden rounded-[24px] bg-surface shadow-soft ring-1 ring-line">
      <div class="cover-sky relative min-h-[120px] overflow-hidden p-5 text-white">
        <span class="absolute -bottom-12 -right-10 size-36 rounded-full bg-white/12" />
        <span class="relative text-3xl leading-none">☁️</span>
        <p class="relative mt-2.5 text-lg font-extrabold leading-tight">{{ $t('landing.social.exploreTitle') }}</p>
      </div>
      <div class="flex flex-1 flex-col gap-2 p-5">
        <span class="text-[13px] text-muted">{{ $t('explore.milestones', { count: 16 }, 16) }}</span>
        <div class="flex items-center justify-between gap-2">
          <span class="flex items-center gap-2 text-[13px] font-semibold">
            <UiAvatar :profile="{ handle: 'rafa', displayName: $t('landing.social.exploreOwner'), avatarUrl: null }" :size="24" />
            {{ $t('landing.social.exploreOwner') }}
          </span>
          <span class="text-[13px] text-muted">
            <span class="lp-stack"><span class="lp-stack-track lp-so-count"><span>{{ $t('explore.usedBy', { count: 23 }, 23) }}</span><span>{{ $t('explore.usedBy', { count: 24 }, 24) }}</span></span></span>
          </span>
        </div>
        <span class="lp-so-use mt-2 inline-flex self-start rounded-full bg-violet px-3.5 py-1.5 text-[13px] font-bold text-on-color">{{ $t('explore.use') }}</span>
      </div>
    </article>

    <!-- Friends' feed with a cheer, and a friends-only trail. -->
    <div class="flex flex-col gap-3 rounded-[24px] bg-surface p-5 shadow-soft ring-1 ring-line">
      <p class="text-[13px] font-bold text-muted">{{ $t('friends.feed') }}</p>
      <div class="lp-so-item flex gap-3 rounded-2xl bg-surface-2 p-3.5" style="--i: 0">
        <UiAvatar :profile="{ handle: 'ana', displayName: $t('landing.social.friendA'), avatarUrl: null }" :size="36" />
        <div class="min-w-0 flex-1">
          <p class="text-sm leading-snug"><b>{{ $t('landing.social.friendA') }}</b> {{ $t('friends.activity.milestone_completed', { milestone: $t('landing.social.friendAMilestone'), track: $t('landing.social.friendATrack') }) }}</p>
          <span class="relative mt-2 inline-flex items-center gap-1.5 overflow-hidden rounded-full px-3 py-1 text-[13px] font-bold text-on-color">
            <span class="lp-so-cheer absolute inset-0 rounded-full bg-coral" />
            <svg viewBox="0 0 24 24" class="lp-so-heart relative size-3.5" fill="currentColor"><path d="M12 20.5s-7.5-4.6-7.5-10.2A4.3 4.3 0 0 1 12 7.6a4.3 4.3 0 0 1 7.5 2.7c0 5.6-7.5 10.2-7.5 10.2z" /></svg>
            <span class="relative">{{ $t('friends.cheered') }}</span>
            <span class="num relative">· 3</span>
          </span>
        </div>
      </div>
      <div class="lp-so-item flex gap-3 rounded-2xl bg-surface-2 p-3.5" style="--i: 1">
        <UiAvatar :profile="{ handle: 'luiza', displayName: $t('landing.social.friendB'), avatarUrl: null }" :size="36" />
        <div class="min-w-0 flex-1">
          <p class="text-sm leading-snug"><b>{{ $t('landing.social.friendB') }}</b> {{ $t('friends.activity.track_started', { track: $t('landing.social.friendBTrack') }) }}</p>
          <span class="mt-2 inline-flex items-center gap-1.5 rounded-full bg-sun-soft px-2.5 py-0.5 text-xs font-bold text-sun">
            <svg viewBox="0 0 24 24" fill="none" class="size-3.5" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><circle cx="9" cy="9" r="3.5" /><circle cx="17" cy="10" r="2.5" /><path d="M3 19c.8-3 3.2-4.5 6-4.5s5.2 1.5 6 4.5M15.5 14.6c2.6-.3 4.6 1 5.5 3.9" /></svg>
            {{ $t('track.visibilityShort.friends') }}
          </span>
        </div>
      </div>
    </div>
  </div>
</template>
