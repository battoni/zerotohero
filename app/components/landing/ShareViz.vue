<template>
  <!-- A chat: the pretty link is sent and unfolds into the trail's preview card; below, the public profile. -->
  <div class="lp-share flex flex-col gap-4" aria-hidden="true">
    <div class="rounded-[28px] bg-surface-2 p-4 shadow-soft ring-1 ring-line sm:p-6">
      <div class="lp-sh-bubble ml-auto w-full max-w-[400px] rounded-[22px] rounded-br-md bg-surface p-2 shadow-soft">
        <div class="lp-sh-card overflow-hidden rounded-[16px] bg-surface-2">
          <div class="cover-coral relative flex aspect-[1.91/1] flex-col justify-between overflow-hidden p-4 text-white sm:p-5">
            <span class="absolute -bottom-14 -right-10 size-44 rounded-full bg-white/12" />
            <span class="relative text-4xl leading-none">🦀</span>
            <div class="relative">
              <p class="text-xl font-black leading-tight sm:text-2xl">{{ $t('landing.card.title') }}</p>
              <div class="mt-3 flex items-center gap-3">
                <span class="h-2 flex-1 overflow-hidden rounded-full bg-white/30"><span class="block h-full w-2/3 rounded-full bg-white" /></span>
                <b class="num text-sm">67%</b>
              </div>
              <div class="mt-2 flex items-center justify-between text-[12px] font-semibold text-white/85">
                <span>{{ '@' }}{{ $t('landing.card.handle') }}</span>
                <span>{{ $t('app.name') }}</span>
              </div>
            </div>
          </div>
          <div class="px-3.5 py-3">
            <p class="text-sm font-bold leading-snug">🦀 {{ $t('landing.card.title') }}</p>
            <p class="mt-0.5 text-[13px] leading-snug text-muted">{{ $t('landing.card.shareText') }}</p>
            <p class="mt-1 text-[12px] text-muted">{{ host }}</p>
          </div>
        </div>
        <p class="lp-sh-url px-2 pt-2.5 text-[13px] font-semibold break-all text-sky">https://{{ host }}/u/<span class="text-violet">{{ $t('landing.card.handle') }}</span>/<span class="text-coral">{{ $t('landing.card.slug') }}</span></p>
        <p class="px-2 pb-1 pt-1 text-sm">{{ $t('landing.card.message') }}</p>
      </div>
      <div class="lp-sh-reply mt-3 flex max-w-[340px] items-end gap-2">
        <UiAvatar :profile="{ handle: 'ana', displayName: $t('landing.social.friendA'), avatarUrl: null }" :size="28" />
        <p class="rounded-[18px] rounded-bl-md bg-surface px-3.5 py-2 text-sm shadow-soft">{{ $t('landing.card.reply') }}</p>
      </div>
    </div>

    <div class="lp-sh-profile flex items-center gap-3.5 rounded-[22px] bg-surface p-4 shadow-soft ring-1 ring-line">
      <UiAvatar :profile="{ handle: $t('landing.card.handle'), displayName: null, avatarUrl: null }" :size="44" />
      <div class="min-w-0 flex-1">
        <p class="truncate text-[15px] font-extrabold">/u/{{ $t('landing.card.handle') }}</p>
        <p class="text-[13px] text-muted">{{ $t('meta.profileDescription', { count: 3 }, 3) }}</p>
      </div>
      <div class="flex -space-x-2">
        <span class="grid size-9 place-items-center rounded-xl cover-coral text-lg ring-2 ring-surface">🦀</span>
        <span class="grid size-9 place-items-center rounded-xl cover-violet text-lg ring-2 ring-surface">🧠</span>
        <span class="grid size-9 place-items-center rounded-xl cover-mint text-lg ring-2 ring-surface">🎸</span>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
const host = siteHost(String(useRuntimeConfig().public.siteUrl))
</script>
