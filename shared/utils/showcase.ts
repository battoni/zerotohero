// The landing page's strip of real public trails and courses (docs/spec-landing.md). Pure:
// the server shapes rows read with the anonymous client, demo mode shapes its seed data.
import type { PublicShowcaseCourse, PublicShowcaseItem, PublicShowcaseTrail, TrackSummary } from '../types/domain'
import type { TrackColor } from './track-list'

export const SHOWCASE_LIMIT = 6
/** At most this many courses, unless there are not enough trails to fill the strip. */
export const SHOWCASE_COURSES = 2

interface TrackRow { id: string, owner_id: string, slug: string, title: string, emoji: string, color: TrackColor, copies_count: number }
interface CourseRow { id: string, owner_id: string, slug: string, title: string, emoji: string, color: TrackColor }
interface ProfileRow { id: string, handle: string, display_name: string | null, avatar_url: string | null }
interface ProgressRow { track_id: string | null, total: number | null, done: number | null }
interface LinkRow { course_id: string, track_id: string }

const ownerOf = (p: ProfileRow) => ({ handle: p.handle, displayName: p.display_name, avatarUrl: p.avatar_url })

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
      kind: 'trail',
      id: t.id,
      slug: t.slug,
      title: t.title,
      emoji: t.emoji,
      color: t.color,
      copiesCount: t.copies_count,
      done: pr?.done ?? 0,
      total,
      owner: ownerOf(owner),
    })
    if (out.length >= limit) break
  }
  return out
}

/**
 * Joins courses (already ordered) with their owner and the trails a visitor sees in them
 * (`links`, from course_trails() called anonymously: public, non-archived trails only).
 * Only counts and progress come from those trails, never a title. Drops courses whose
 * visible trails have no milestones, or whose owner is missing.
 */
export function shapeShowcaseCourses(courses: CourseRow[], links: LinkRow[], profiles: ProfileRow[], progress: ProgressRow[], limit = SHOWCASE_LIMIT): PublicShowcaseCourse[] {
  const out: PublicShowcaseCourse[] = []
  for (const c of courses) {
    const owner = profiles.find(p => p.id === c.owner_id)
    const ids = [...new Set(links.filter(l => l.course_id === c.id).map(l => l.track_id))]
    const rows = ids.map(id => progress.find(p => p.track_id === id))
    const total = rows.reduce((n, p) => n + (p?.total ?? 0), 0)
    if (!owner || total <= 0) continue
    out.push({
      kind: 'course',
      id: c.id,
      slug: c.slug,
      title: c.title,
      emoji: c.emoji,
      color: c.color,
      trailCount: ids.length,
      done: rows.reduce((n, p) => n + (p?.done ?? 0), 0),
      total,
      owner: ownerOf(owner),
    })
    if (out.length >= limit) break
  }
  return out
}

/**
 * The strip: up to `limit` items, at most SHOWCASE_COURSES courses (more only when trails run
 * short), trails and courses alternating from a trail, each list in its own order.
 */
export function mixShowcase(trails: PublicShowcaseTrail[], courses: PublicShowcaseCourse[], limit = SHOWCASE_LIMIT): PublicShowcaseItem[] {
  const nc = Math.min(courses.length, limit, Math.max(SHOWCASE_COURSES, limit - trails.length))
  const nt = Math.min(trails.length, limit - nc)
  const t = trails.slice(0, nt)
  const c = courses.slice(0, nc)
  const out: PublicShowcaseItem[] = []
  for (let i = 0; out.length < nt + nc; i++) {
    if (i < t.length) out.push(t[i]!)
    if (i < c.length) out.push(c[i]!)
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
      kind: 'trail' as const,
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
