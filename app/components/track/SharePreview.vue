<template>
  <section class="flex flex-col gap-2" :aria-label="$t('editor.sharePreview')" data-testid="editor-share-preview">
    <span class="text-[13px] font-bold text-muted">{{ $t('editor.sharePreview') }}</span>
    <!-- A chat bubble with the card, the way WhatsApp draws a shared link. -->
    <div class="rounded-[20px] bg-surface-2 p-3">
      <div class="ml-auto w-full max-w-[340px] rounded-2xl rounded-tr-md bg-mint-soft p-1.5 shadow-soft">
        <div class="overflow-hidden rounded-xl bg-surface">
          <!-- Stand-in for /og/track/<id>.png: same cover, emoji, title and progress. -->
          <div class="relative flex aspect-[1200/630] flex-col justify-between overflow-hidden p-3.5 text-white" :class="`cover-${color}`" aria-hidden="true">
            <span class="absolute -bottom-16 -right-8 size-36 rounded-full bg-white/12" />
            <span class="relative text-3xl leading-none">{{ emoji || '🎯' }}</span>
            <div class="relative flex flex-col gap-1.5">
              <b class="line-clamp-2 text-[17px] font-black leading-tight">{{ title || $t('editor.namePlaceholder') }}</b>
              <div class="flex items-center gap-2">
                <span class="h-1.5 flex-1 overflow-hidden rounded-full bg-white/25"><span class="block h-full rounded-full bg-white" :style="{ width: `${pct}%` }" /></span>
                <span class="num text-[11px] font-semibold">{{ pct }}%</span>
              </div>
            </div>
          </div>
          <div class="flex flex-col gap-0.5 px-3 py-2">
            <b class="line-clamp-2 text-[14px] font-bold leading-snug text-ink" data-testid="editor-share-preview-title">{{ meta.title }}</b>
            <p class="line-clamp-3 text-[13px] leading-snug text-muted" data-testid="editor-share-preview-text">{{ meta.description }}</p>
            <span class="truncate text-[12px] text-muted" data-testid="editor-share-preview-domain">{{ host }}</span>
          </div>
        </div>
      </div>
    </div>
    <p v-if="visibility !== 'public'" class="rounded-xl bg-sun-soft px-3 py-2 text-[13px] font-semibold text-sun" data-testid="editor-share-private-note">
      {{ $t('editor.sharePrivateNote') }}
    </p>
  </section>
</template>

<script setup lang="ts">
import type { PublicTrackData } from '~~/shared/types/domain'
import type { TrackColor, TrackVisibility } from '~~/shared/utils/track-list'
import { percent } from '~~/shared/utils/progress'
import type { Translate } from '~/utils/preview-meta'

const props = defineProps<{
  title: string
  emoji: string
  color: TrackColor
  goal: string
  shareText: string
  visibility: TrackVisibility
  done: number
  total: number
  handle: string
}>()

const { t, locale } = useI18n()
const siteUrl = String(useRuntimeConfig().public.siteUrl)
const translate: Translate = (key, named = {}, plural) => (plural === undefined ? t(key, named) : t(key, named, plural))

const host = computed(() => {
  try {
    return new URL(siteUrl).host
  }
  catch {
    return siteUrl
  }
})
const pct = computed(() => percent(props.done, props.total))

// The same function that writes the real og: tags, so the preview cannot drift from them.
const meta = computed(() => {
  const track: PublicTrackData = {
    id: 'preview',
    slug: 'preview',
    title: props.title.trim() || t('editor.namePlaceholder'),
    goal: props.goal || null,
    shareText: props.shareText || null,
    emoji: props.emoji.trim() || '🎯',
    color: props.color,
    owner: { handle: props.handle, displayName: null, avatarUrl: null },
    done: props.done,
    total: props.total,
    phases: [],
  }
  return previewMeta({ kind: 'track', track }, { t: translate, siteUrl, locale: locale.value })
})
</script>
