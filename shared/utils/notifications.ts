// Pure rules of the notification center (docs/spec-notifications.md), shared by the bell,
// the /notifications page, the demo repository and the tests.
import type { AppNotification, NotificationKind } from '../types/domain'
import { trailPath } from './slug'
import { coursePath } from './course'
import { ideaPath } from './ideas'

/** Numbers of the feature, as in 20261211000500_notifications.sql. */
export const NOTIFICATION_LIMITS = {
  /** Items in the bell's panel. */
  panel: 8,
  /** Items per page on /notifications (the RPC caps at 50). */
  page: 20,
  /** The unread count stops here; the badge shows "99+" above 99. */
  unreadCap: 100,
  /** Seconds between refreshes while the tab is visible (N7). */
  pollSeconds: 60,
  /** Collapsing window for cheers, follows, copies and a collaborator's completions (N4). */
  collapseMinutes: 60,
  /** Distinct actors kept on a collapsed row. */
  actors: 50,
} as const

/** The kinds this version renders with their own text; anything else is generic. */
export const KNOWN_KINDS: readonly NotificationKind[] = [
  'friend_request', 'friend_accepted', 'kudos', 'track_followed', 'track_copied',
  'collab_invite', 'join_request', 'join_accepted', 'suggestion_received', 'suggestion_accepted',
  'suggestion_declined', 'collab_milestone', 'milestone_overdue', 'trail_stale',
  'track_shared', 'course_shared',
  'idea_status', 'idea_reply', 'idea_comment', 'bug_report',
  'course_followed', 'course_join_request', 'course_join_accepted',
]

/** The idea-board kinds (docs/spec-ideas.md, I4): they name an idea or a bug report. */
export const IDEA_KINDS: readonly NotificationKind[] = ['idea_status', 'idea_reply', 'idea_comment', 'bug_report']
/** Kinds about a course: they name and link the course (docs/spec-join.md, "Cursos"). */
export const COURSE_KINDS: readonly NotificationKind[] = ['course_shared', 'course_followed', 'course_join_request', 'course_join_accepted']

/** Kinds whose text names a milestone or suggestion, with a plain variant when it is hidden. */
const WITH_SUBJECT: readonly NotificationKind[] = ['kudos', 'suggestion_received', 'suggestion_accepted', 'suggestion_declined', 'collab_milestone', 'milestone_overdue']

/**
 * The i18n key under `notifications.kind` for an item: the kind, `<kind>Plain` when its
 * milestone or suggestion title is not available, `<kind>Many` for a count above one, or
 * `generic` for a kind this version does not know. An idea-board kind whose idea I can no longer
 * read becomes `<kind>Hidden` ("an idea", no title, N6).
 */
export function notificationKey(n: Pick<AppNotification, 'kind' | 'subject' | 'count'> & { idea?: AppNotification['idea'], hidden?: boolean }): string {
  if (!KNOWN_KINDS.includes(n.kind)) return 'generic'
  if (IDEA_KINDS.includes(n.kind)) {
    if (!n.idea) return `${n.kind}Hidden`
    return n.kind === 'idea_comment' && n.idea.type === 'bug' ? 'idea_commentBug' : n.kind
  }
  if (n.kind === 'collab_milestone' && n.count > 1) return 'collab_milestoneMany'
  if (WITH_SUBJECT.includes(n.kind) && !n.subject) return `${n.kind}Plain`
  return n.kind
}

/**
 * Where clicking an item goes, without the locale prefix; null when there is nowhere to go
 * (the trail is gone or I lost access to it, N6), and the click only marks it read.
 */
export function notificationLink(n: Pick<AppNotification, 'kind' | 'actor' | 'track' | 'course'> & { idea?: AppNotification['idea'] }): string | null {
  if (IDEA_KINDS.includes(n.kind)) return n.idea ? ideaPath(n.idea.id) : null
  switch (n.kind) {
    case 'friend_request':
      return '/friends'
    case 'friend_accepted':
      return n.actor ? `/u/${encodeURIComponent(n.actor.handle)}` : '/friends'
    case 'course_shared':
    case 'course_followed':
    case 'course_join_request':
    case 'course_join_accepted':
      // The owner decides a course request on the course page.
      return n.course ? coursePath(n.course) : null
    case 'collab_invite':
      // Invites are answered in "My trails" (C17); a pending invitee may not open the trail.
      return '/tracks'
    default:
      // A shared trail lands on its plain address: the shared-link choice screen opens as on
      // any first visit, never with a ?join= action (N22).
      if (!KNOWN_KINDS.includes(n.kind)) return null
      return n.track ? trailPath(n.track) : null
  }
}

/** "99+" above 99, the number otherwise; '' for none. */
export function badgeText(count: number): string {
  if (count <= 0) return ''
  return count > 99 ? '99+' : String(count)
}

/** The cursor for the page after `items`, or null when this page was the last. */
export function nextCursor(items: Pick<AppNotification, 'at' | 'id'>[], limit: number): { at: string, id: string } | null {
  if (items.length < limit) return null
  const last = items.at(-1)!
  return { at: last.at, id: last.id }
}
