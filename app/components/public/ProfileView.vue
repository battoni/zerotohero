<template>
  <div class="flex flex-col gap-5 pt-4" data-testid="public-profile">
    <PublicBanner :title="$t('public.profileBannerTitle')" :body="$t('public.profileBannerBody')" />

    <section class="flex flex-col gap-4 rounded-card bg-surface p-5 shadow-soft">
      <div class="flex flex-wrap items-center gap-3">
        <UiAvatar :profile="data.profile" :size="56" />
        <div class="flex min-w-0 flex-1 flex-col">
          <h1 class="text-2xl font-black" data-testid="public-profile-name">{{ data.profile.displayName || data.profile.handle }}</h1>
          <span class="text-[13px] text-muted">@{{ data.profile.handle }}</span>
        </div>
      </div>

      <h2 v-if="data.tracks.length" class="font-extrabold">{{ $t('public.trails') }}</h2>
      <div v-if="data.tracks.length" class="grid gap-2.5 md:grid-cols-2" data-testid="public-profile-tracks">
        <NuxtLink
          v-for="tr in data.tracks" :key="tr.id"
          :to="localePath(`/u/${data.profile.handle}/${tr.slug}`)"
          class="flex min-w-0 items-center gap-3 rounded-2xl bg-surface-2 p-2.5 hover:brightness-[.98]"
          :data-testid="`public-profile-track-${tr.id}`"
        >
          <span class="grid size-11 shrink-0 place-items-center rounded-xl text-xl" :class="`cover-${tr.color}`" aria-hidden="true">{{ tr.emoji }}</span>
          <span class="flex min-w-0 flex-1 flex-col">
            <span class="truncate font-bold">{{ tr.title }}</span>
            <span class="num text-xs text-muted">{{ $t('public.progress', { done: tr.done, total: tr.total }) }}</span>
          </span>
          <UiProgressRing :value="percent(tr.done, tr.total)" :size="44" />
        </NuxtLink>
      </div>

      <!-- Public courses (docs/spec-courses.md, K23): only their public trails count. -->
      <template v-if="data.courses.length">
        <h2 class="font-extrabold">{{ $t('public.courses') }}</h2>
        <div class="grid gap-2.5 md:grid-cols-2" data-testid="public-profile-courses">
          <NuxtLink
            v-for="c in data.courses" :key="c.id"
            :to="localePath(`/u/${data.profile.handle}/c/${c.slug}`)"
            class="flex min-w-0 items-center gap-3 rounded-2xl bg-surface-2 p-2.5 hover:brightness-[.98]"
            :data-testid="`public-profile-course-${c.id}`"
          >
            <span class="grid size-11 shrink-0 place-items-center rounded-xl text-xl" :class="`cover-${c.color}`" aria-hidden="true">{{ c.emoji }}</span>
            <span class="flex min-w-0 flex-1 flex-col">
              <span class="truncate font-bold">{{ c.title }}</span>
              <span class="num text-xs text-muted">{{ $t('public.courseTrails', { count: c.trailCount }, c.trailCount) }} · {{ $t('public.progress', { done: c.done, total: c.total }) }}</span>
            </span>
            <UiProgressRing :value="percent(c.done, c.total)" :size="44" />
          </NuxtLink>
        </div>
      </template>
    </section>
  </div>
</template>

<script setup lang="ts">
import type { PublicProfileData } from '~~/shared/types/domain'
import { percent } from '~~/shared/utils/progress'

defineProps<{ data: PublicProfileData }>()
const localePath = useLocalePath()
</script>
