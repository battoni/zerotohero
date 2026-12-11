// The landing page's strip of real public trails (docs/spec-landing.md). Pure: the
// server shapes rows read with the anonymous client, demo mode shapes its seed trails.
import type { PublicShowcaseTrail, TrackSummary } from '../types/domain'
import type { TrackColor } from './track-list'

export const SHOWCASE_LIMIT = 6

interface TrackRow { id: string, owner_id: string, slug: string, title: string, emoji: string, color: TrackColor, copies_count: number }
interface ProfileRow { id: string, handle: string, display_name: string | null, avatar_url: string | null }
interface ProgressRow { track_id: string | null, total: number | null, done: number | null }

/**
 * Joins tracks (already ordered) with their owner and progress. Drops trails with no
 * milestones or whose owner is missing, keeps the order, cuts at `limit`.
 */
export function shapeShowcase(tracks: TrackRow[], profiles: ProfileRow[], progress: ProgressRow[], limit = SHOWCASE_LIMIT): PublicShowcaseTrail[] {
  const out: PublicShowcaseTrail[] = []
  for (const t of tracks) {
    const owner = profiles.find(p => p.id === t.owner_id)
    const pr = progress.find(p => p.track_id === t.id)
    const total = pr?.total ?? 0
    if (!owner || total <= 0) continue
    out.push({
      id: t.id,
      slug: t.slug,
      title: t.title,
      emoji: t.emoji,
      color: t.color,
      copiesCount: t.copies_count,
      done: pr?.done ?? 0,
      total,
      owner: { handle: owner.handle, displayName: owner.display_name, avatarUrl: owner.avatar_url },
    })
    if (out.length >= limit) break
  }
  return out
}

/** Demo mode: public trails from the seed, not the demo user's own, most copied first. */
export function showcaseFromSummaries(list: TrackSummary[], meId: string | null, limit = SHOWCASE_LIMIT): PublicShowcaseTrail[] {
  return list
    .filter(t => t.visibility === 'public' && !t.archived && t.ownerId !== meId && t.total > 0)
    .sort((a, b) => b.copiesCount - a.copiesCount || a.title.localeCompare(b.title))
    .slice(0, limit)
    .map(t => ({
      id: t.id,
      slug: t.slug,
      title: t.title,
      emoji: t.emoji,
      color: t.color,
      copiesCount: t.copiesCount,
      done: t.done,
      total: t.total,
      owner: { handle: t.owner.handle, displayName: t.owner.displayName, avatarUrl: t.owner.avatarUrl },
    }))
}
