// Link preview tags (docs/spec-previews.md "Meta tags"): what WhatsApp, Slack, X and
// LinkedIn read from the server-rendered HTML. Pure, so it is unit-tested.
import type { PublicCourseData, PublicProfileData, PublicTrackData } from '~~/shared/types/domain'
import { percent } from '~~/shared/utils/progress'

export type Translate = (key: string, named?: Record<string, unknown>, plural?: number) => string

export type PreviewSubject =
  | { kind: 'track', track: PublicTrackData }
  | { kind: 'profile', profile: PublicProfileData }
  | { kind: 'course', course: PublicCourseData }
  | { kind: 'generic' }

export interface PreviewMeta {
  title: string
  description: string
  /** Absolute URL of a 1200×630 PNG. */
  image: string
  imageAlt: string
  type: 'article' | 'profile' | 'website'
}

export const OG_IMAGE_WIDTH = 1200
export const OG_IMAGE_HEIGHT = 630
export const DESCRIPTION_MAX = 200

/** Collapses whitespace and cuts to `max` characters (code points), ending with an ellipsis. */
export function clipText(text: string, max = DESCRIPTION_MAX): string {
  const flat = text.replace(/\s+/g, ' ').trim()
  const chars = [...flat]
  return chars.length <= max ? flat : `${chars.slice(0, max - 1).join('').trimEnd()}…`
}

/** The owner's share text, else the goal, else today's progress line (docs/spec-previews.md, "Texto do cartão"). */
export function trackDescription(tr: Pick<PublicTrackData, 'shareText' | 'goal' | 'done' | 'total' | 'owner'>, t: Translate): string {
  return clipText(tr.shareText?.trim() || tr.goal?.trim() || t('meta.trackByline', { done: tr.done, total: tr.total, handle: `@${tr.owner.handle}` }))
}

export function previewMeta(subject: PreviewSubject, ctx: { t: Translate, siteUrl: string, locale: string }): PreviewMeta {
  const { t } = ctx
  const site = ctx.siteUrl.replace(/\/+$/, '')
  const pt = ctx.locale === 'pt-BR'

  if (subject.kind === 'track') {
    const tr = subject.track
    return {
      title: `${tr.emoji} ${tr.title}`,
      description: trackDescription(tr, t),
      image: `${site}/og/track/${encodeURIComponent(tr.id)}.png`,
      imageAlt: t('meta.trackImageAlt', { title: tr.title, pct: percent(tr.done, tr.total) }),
      type: 'article',
    }
  }

  if (subject.kind === 'course') {
    // Counts only the public trails a visitor sees (docs/spec-courses.md, K2).
    const c = subject.course
    return {
      title: `${c.emoji} ${c.title}`,
      description: clipText(c.goal?.trim() || t('meta.courseByline', { count: c.trails.length, done: c.done, total: c.total, handle: `@${c.owner.handle}` }, c.trails.length)),
      image: `${site}/og/course/${encodeURIComponent(c.id)}.png${pt ? '?lang=pt-BR' : ''}`,
      imageAlt: t('meta.courseImageAlt', { title: c.title, pct: percent(c.done, c.total) }),
      type: 'article',
    }
  }

  if (subject.kind === 'profile') {
    const { profile, tracks } = subject.profile
    const name = profile.displayName || profile.handle
    return {
      title: `${name} (@${profile.handle})`,
      description: clipText(t('meta.profileDescription', { count: tracks.length }, tracks.length)),
      image: `${site}/og/user/${encodeURIComponent(profile.handle)}.png${pt ? '?lang=pt-BR' : ''}`,
      imageAlt: t('meta.profileImageAlt', { name }),
      type: 'profile',
    }
  }

  return {
    title: `Zero to Hero · ${t('meta.slogan')}`,
    description: clipText(t('meta.ogDescription')),
    image: `${site}/og-default${pt ? '.pt-BR' : ''}.png`,
    imageAlt: t('meta.imageAlt'),
    type: 'website',
  }
}

/** The useSeoMeta input for a preview. og:url, og:locale and canonical come from useLocaleHead in app.vue. */
export function seoTags(m: PreviewMeta) {
  return {
    description: m.description,
    ogTitle: m.title,
    ogDescription: m.description,
    ogType: m.type,
    ogImage: m.image,
    ogImageType: 'image/png' as const,
    ogImageWidth: OG_IMAGE_WIDTH,
    ogImageHeight: OG_IMAGE_HEIGHT,
    ogImageAlt: m.imageAlt,
    twitterCard: 'summary_large_image' as const,
    twitterTitle: m.title,
    twitterDescription: m.description,
    twitterImage: m.image,
    twitterImageAlt: m.imageAlt,
  }
}
