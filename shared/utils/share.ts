// Pure rules of the Share dialog (docs/spec-notifications.md, N20+), shared by the dialog, the
// demo repository and the tests. The same numbers live in 20261211000600_share.sql.
import type { ShareTarget } from '../types/domain'
import type { TrackVisibility } from './track-list'

export const SHARE_LIMITS = {
  /** Characters of the optional note. */
  message: 280,
  /** Friends in one send. */
  perSend: 50,
  /** Friends told per sender in an hour. */
  perHour: 50,
  /** The same sender, item and friend within this many hours tells nothing new. */
  dedupeHours: 24,
} as const

/** The absolute address to copy: the origin plus the item's current path (locale included). */
export function shareUrl(origin: string, path: string): string {
  return `${origin.replace(/\/+$/, '')}${path.startsWith('/') ? path : `/${path}`}`
}

/**
 * What the "Send to friends" half of the dialog shows:
 *   * `private`: "Only me" — nobody else can see it; the owner gets a link to change that.
 *   * `none`: no friends yet.
 *   * `hidden`: friends, but none of them can see it (friends-only shared by a non-owner).
 *   * `list`: the friends who can see it, and how many were left out.
 */
export function sendState(visibility: TrackVisibility, targets: readonly ShareTarget[]): { mode: 'private' | 'none' | 'hidden' | 'list', pickable: ShareTarget[], leftOut: number } {
  if (visibility === 'private') return { mode: 'private', pickable: [], leftOut: 0 }
  const pickable = targets.filter(t => t.canSee)
  const leftOut = targets.length - pickable.length
  if (!targets.length) return { mode: 'none', pickable, leftOut }
  if (!pickable.length) return { mode: 'hidden', pickable, leftOut }
  return { mode: 'list', pickable, leftOut }
}

/** Friends whose name or handle contains the query (case and accents ignored, "@" optional). */
export function filterTargets(targets: readonly ShareTarget[], query: string): ShareTarget[] {
  const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
  const q = norm(query.trim().replace(/^@/, ''))
  if (!q) return [...targets]
  return targets.filter(t => norm(t.profile.handle).includes(q) || norm(t.profile.displayName ?? '').includes(q))
}

/** The note as it is sent: trimmed, null when empty; issue when too long. */
export function shareMessage(text: string): { value: string | null, tooLong: boolean } {
  const value = text.trim() || null
  return { value, tooLong: !!value && [...value].length > SHARE_LIMITS.message }
}
