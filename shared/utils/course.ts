// Courses (docs/spec-courses.md): limits, slug base, address and combined progress. Pure,
// shared by the app, the demo repository, the server and the MCP tools.
import type { CourseProgress, PublicProfileCourse } from '../types/domain'
import { slugify } from './slug'
import type { TrackColor, TrackVisibility } from './track-list'

/** Same numbers as the checks and triggers of 20261211000200_courses.sql. */
export const COURSE_LIMITS = {
  title: 80,
  goal: 280,
  /** Trails per course (K7). */
  trails: 30,
  /** Courses per account (K7). */
  courses: 50,
} as const

export const COURSE_DEFAULT_EMOJI = '📚'
/** Slug of a course title with nothing usable in it (public.course_slug_base). */
export const COURSE_SLUG_FALLBACK = 'curso'

/** The slug a course title starts from: slugify, with 'curso' instead of 'trilha' for an empty one. */
export function courseSlugBase(title: string): string {
  return slugify(`x ${title}`) === 'x' ? COURSE_SLUG_FALLBACK : slugify(title)
}

/**
 * The address of a course, without the locale prefix. Only a public course gets
 * /u/<handle>/c/<slug> (K8, as U5 for trails); any other keeps /courses/<id>.
 */
export function coursePath(c: { id: string, slug: string, visibility: TrackVisibility, ownerHandle: string }): string {
  return c.visibility === 'public'
    ? `/u/${encodeURIComponent(c.ownerHandle)}/c/${encodeURIComponent(c.slug)}`
    : `/courses/${encodeURIComponent(c.id)}`
}

/** coursePath of a course as the screens hold it. */
export function coursePathOf(c: { id: string, slug: string, visibility: TrackVisibility, owner: { handle: string } }): string {
  return coursePath({ id: c.id, slug: c.slug, visibility: c.visibility, ownerHandle: c.owner.handle })
}

export interface ProgressTrail {
  id: string
  title: string
  done: number
  total: number
  nextMilestoneTitle: string | null
}

/**
 * Combined progress of the trails given (the ones the viewer sees, in course order, K3):
 * every milestone of every trail, and the next milestone of the first unfinished trail.
 * A trail with no milestones is neither finished nor next.
 */
export function courseProgress(trails: readonly ProgressTrail[]): CourseProgress {
  const done = trails.reduce((n, t) => n + t.done, 0)
  const total = trails.reduce((n, t) => n + t.total, 0)
  const open = trails.find(t => t.total > 0 && t.done < t.total)
  return {
    done,
    total,
    next: open ? { trackId: open.id, trackTitle: open.title, milestoneTitle: open.nextMilestoneTitle } : null,
  }
}

/** Moves the item at `from` one step up (-1) or down (+1); out of range leaves the list as is. */
export function moveItem<T>(list: readonly T[], from: number, step: -1 | 1): T[] {
  const to = from + step
  const copy = [...list]
  if (from < 0 || from >= copy.length || to < 0 || to >= copy.length) return copy
  const item = copy[from]!
  copy[from] = copy[to]!
  copy[to] = item
  return copy
}

/** Trails whose title or goal contains every word of the query (case and accents ignored). */
export function matchesQuery(t: { title: string, goal?: string | null }, query: string): boolean {
  const fold = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
  const words = fold(query).split(/\s+/).filter(Boolean)
  const hay = fold(`${t.title} ${t.goal ?? ''}`)
  return words.every(w => hay.includes(w))
}

/**
 * Whether a failed save lost its address to another of the owner's public courses: a 23505
 * (the repositories call it handle_taken) can only be two tabs publishing courses with the same
 * title at the same moment (K22). The form says so instead of a generic "try again"; saving
 * again picks the next free address.
 */
export function isCourseSlugConflict(error: unknown): boolean {
  return (error as { code?: unknown } | null | undefined)?.code === 'handle_taken'
}

/**
 * The public courses of a public profile (K23), in the order given, each with the trails the
 * visitor sees (links from course_trails(), already only public trails) and their progress.
 */
export function shapeProfileCourses(
  courses: readonly { id: string, slug: string, title: string, emoji: string, color: TrackColor }[],
  links: readonly { course_id: string, track_id: string }[],
  progress: readonly { track_id: string, total: number, done: number }[],
): PublicProfileCourse[] {
  return courses.map((c) => {
    const ids = links.filter(l => l.course_id === c.id).map(l => l.track_id)
    const rows = ids.map(id => progress.find(p => p.track_id === id))
    return {
      id: c.id,
      slug: c.slug,
      title: c.title,
      emoji: c.emoji,
      color: c.color,
      trailCount: ids.length,
      done: rows.reduce((n, p) => n + (p?.done ?? 0), 0),
      total: rows.reduce((n, p) => n + (p?.total ?? 0), 0),
    }
  })
}
