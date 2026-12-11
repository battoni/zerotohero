// In-memory repository for demo mode. Mirrors the Supabase rules (visibility,
// ownership, activities, kudos) so the product behaves the same without a backend.
// Pure: no Nuxt imports, so unit tests can load it directly.
import { LIMITS, contentIssues, normalizeNotes, parseTrackList, type Resource } from '~~/shared/utils/track-list'
import { slugify, trailPath, uniqueSlug } from '~~/shared/utils/slug'
import { COURSE_DEFAULT_EMOJI, COURSE_LIMITS, courseProgress, coursePath, courseSlugBase } from '~~/shared/utils/course'
import { BUILD_LIMITS } from '~~/shared/utils/ai-build'
import { COLLAB_LIMITS, normalizeSuggestion, overlayOwnProgress, suggestionIssue } from '~~/shared/utils/collab'
import { JOIN_LIMITS, isJoinChoice } from '~~/shared/utils/join'
import { NOTIFICATION_LIMITS } from '~~/shared/utils/notifications'
import { SHARE_LIMITS } from '~~/shared/utils/share'
import { IDEA_LIMITS, IDEA_PAGE, compareIdeas, ideaFileIssue, ideaFileType, ideaInputIssue, isIdeaArea, matchesSearch, matchesStatus, sortIdeas } from '~~/shared/utils/ideas'
import type {
  AiBuild, AppNotification, IdeaArea, IdeaAttachment, IdeaComment, IdeaDetail, IdeaStatus, IdeaSummary, IdeaType, CollabMember, NotificationKind, ShareKind, CollabStatus, CourseDetail, JoinChoice, JoinRequest, CourseInput, Evidence, FeedItem, FriendState, Friends, Locale, Milestone, MilestoneInput, Phase, Profile,
  ProfileDetail, PublicShowcaseCourse, Suggestion, SuggestionKind, SuggestionPayload, SuggestionStatus, Track, TrackDetail, TrackInput, TrackSummary,
} from '~~/shared/types/domain'
import { NOTHING_TO_JOIN, RepoError, type DataRepository } from './types'

interface Friendship { requesterId: string, addresseeId: string, status: 'pending' | 'accepted' }
interface Activity { id: string, type: FeedItem['type'], actorId: string, trackId: string, milestoneId: string | null, createdAt: string }
interface StoredTrack extends Track { phases: Phase[] }
interface Collaborator { trackId: string, userId: string, invitedBy: string, status: CollabStatus, createdAt: string }
interface StoredSuggestion {
  id: string
  trackId: string
  kind: SuggestionKind
  authorId: string
  phaseId: string | null
  milestoneId: string | null
  payload: SuggestionPayload
  appliedPayload: SuggestionPayload | null
  message: string | null
  status: SuggestionStatus
  decidedBy: string | null
  decidedAt: string | null
  createdAt: string
}
/** As join_requests (docs/spec-join.md): one row per trail and person; accepting deletes it. */
interface DemoJoinRequest {
  trackId: string
  userId: string
  status: 'pending' | 'declined'
  askedAt: string
  decidedAt: string | null
  withdrawnAt: string | null
}
/** A row of public.notifications (docs/spec-notifications.md); titles are read live. */
interface DemoNotification {
  id: string
  recipientId: string
  kind: NotificationKind
  /** Distinct actors, newest first; empty for the nudges. */
  actorIds: string[]
  trackId: string | null
  /** A shared course (20261211000600); optional so a state saved before it loads as is. */
  courseId?: string | null
  milestoneId: string | null
  activityId: string | null
  suggestionId: string | null
  groupKey: string
  /** The sender's note on a share. */
  message?: string | null
  /** An idea or bug report (docs/spec-ideas.md), and the status an idea_status announced. */
  ideaId?: string | null
  ideaStatus?: IdeaStatus | null
  count: number
  createdAt: string
  updatedAt: string
  readAt: string | null
}
/** As public.ideas, idea_comments and idea_attachments (docs/spec-ideas.md). */
interface DemoIdea {
  id: string
  authorId: string | null
  type: IdeaType
  title: string
  description: string
  area: IdeaArea | null
  status: IdeaStatus
  adminNote: string | null
  mergedInto: string | null
  hiddenAt: string | null
  statusChangedAt: string | null
  deliveredAt: string | null
  createdAt: string
}
interface DemoIdeaComment { id: string, ideaId: string, authorId: string | null, body: string, official: boolean, hiddenAt: string | null, createdAt: string }
/** url: a static file for the seed; uploads live only for the session (createObjectURL), so null after a reload. */
interface DemoIdeaAttachment { id: string, ideaId: string, uploaderId: string, mimeType: string, size: number, url: string | null, createdAt: string }
interface CollabProgress {
  trackId: string
  milestoneId: string
  userId: string
  completedAt: string
  timeSpentMinutes: number | null
  evidenceKind: 'link' | 'note' | null
  evidenceUrl: string | null
  evidenceBody: string | null
  learned: string | null
}

export interface DemoState {
  version: typeof DEMO_STATE_VERSION
  meId: string
  profiles: Profile[]
  tracks: StoredTrack[]
  evidences: Evidence[]
  friendships: Friendship[]
  follows: { userId: string, trackId: string }[]
  activities: Activity[]
  kudos: { activityId: string, userId: string }[]
  /** Previous slugs and handles, as track_slugs_old / profile_handles_old. */
  slugHistory: { ownerId: string, slug: string, trackId: string }[]
  handleHistory: { handle: string, profileId: string }[]
  /** Collaborative trails (docs/spec-ai-trails.md, feature 3), as the three tables. */
  collaborators: Collaborator[]
  suggestions: StoredSuggestion[]
  collabProgress: CollabProgress[]
  /**
   * "Build with AI", second round (docs/spec-ai-builds.md, B16). Optional, so a state saved
   * before them loads as is (no DEMO_STATE_VERSION bump): they start empty.
   */
  aboutMe?: Record<string, string>
  builds?: DemoBuild[]
  /** Courses (docs/spec-courses.md), as courses + course_tracks, and course_slugs_old. */
  courses: DemoCourse[]
  courseSlugHistory: { ownerId: string, slug: string, courseId: string }[]
  /** The shared-link choice screen (docs/spec-join.md), as join_requests and join_choices. */
  joinRequests: DemoJoinRequest[]
  joinChoices: { userId: string, trackId: string, choice: JoinChoice, chosenAt: string }[]
  /** The notification center (docs/spec-notifications.md), as public.notifications. */
  notifications: DemoNotification[]
  /** Shares (20261211000600): dedupe and the hourly limit. Optional: older state starts empty. */
  shares?: { senderId: string, recipientId: string, kind: ShareKind, itemId: string, createdAt: string }[]
  /** As public.notification_retractions (20261211000700, N28): an undo remembered for the window. Optional: older state starts empty. */
  retractions?: { actorId: string, row: DemoNotification, retractedAt: string }[]
  /** Ideas & bug reports (docs/spec-ideas.md): app_admins and the four tables. */
  admins: string[]
  ideas: DemoIdea[]
  ideaVotes: { ideaId: string, userId: string, createdAt: string }[]
  ideaComments: DemoIdeaComment[]
  ideaAttachments: DemoIdeaAttachment[]
  /** As public.idea_rate_log (I21): what the throttles count, deletes or not. Optional: older state starts empty. */
  ideaRateLog?: { userId: string, kind: 'idea' | 'comment' | 'upload', at: string }[]
  /** The course choice screen (20261211000900), as course_follows, course_follow_trails, course_join_requests and course_join_choices. */
  courseFollows: { userId: string, courseId: string, createdAt: string }[]
  courseFollowTrails: { userId: string, courseId: string, trackId: string, followed: boolean }[]
  courseJoinRequests: DemoCourseJoinRequest[]
  /** Every course ask, for the daily cap (CJ17); pruned after a day. */
  courseJoinAsks: { userId: string, courseId: string, askedAt: string }[]
  courseJoinChoices: { userId: string, courseId: string, choice: JoinChoice, chosenAt: string }[]
}

/** As course_join_requests (CJ-b): one row per course and person; approving deletes it. */
interface DemoCourseJoinRequest {
  courseId: string
  userId: string
  status: 'pending' | 'declined'
  askedAt: string
  decidedAt: string | null
  withdrawnAt: string | null
}

interface DemoCourse {
  id: string
  ownerId: string
  title: string
  goal: string | null
  emoji: string
  color: Track['color']
  visibility: Track['visibility']
  slug: string
  createdAt: string
  updatedAt: string
  /** The trails, in order (course_tracks.position). */
  trackIds: string[]
  /** The course this one was copied from (copy_course). */
  sourceCourseId?: string | null
}

interface DemoBuild { id: string, userId: string, goal: string, research: string, trackId: string | null, linkedAt: string | null, createdAt: string, updatedAt: string }

export interface DemoStorage {
  load(): DemoState | null
  save(state: DemoState): void
}

export const DEMO_ME = 'u-alex'

const PEOPLE: Profile[] = [
  { id: DEMO_ME, handle: 'alex', displayName: 'Alex', avatarUrl: null, locale: 'en', onboarded: true },
  { id: 'u-ana', handle: 'ana', displayName: 'Ana', avatarUrl: null, locale: 'pt-BR', onboarded: true },
  { id: 'u-rafa', handle: 'rafa', displayName: 'Rafa', avatarUrl: null, locale: 'pt-BR', onboarded: true },
  { id: 'u-luiza', handle: 'luiza', displayName: 'Lu', avatarUrl: null, locale: 'en', onboarded: true },
  { id: 'u-bruno', handle: 'bruno', displayName: 'Bruno', avatarUrl: null, locale: 'pt-BR', onboarded: true },
  { id: 'u-carla', handle: 'carla', displayName: 'Carla', avatarUrl: null, locale: 'en', onboarded: true },
]

/** Who "See the demo as" offers: Alex and the three friends in the seeded collaborations. */
export const DEMO_PERSONAS: Profile[] = PEOPLE.filter(p => ['alex', 'ana', 'luiza', 'rafa'].includes(p.handle))

const DAY = 86_400_000
/** Bump whenever the stored shape or its rules change: older browser state is then re-seeded. */
export const DEMO_STATE_VERSION = 11

let seq = 0
function newId(prefix: string): string {
  seq += 1
  const rnd = typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `${Date.now().toString(36)}${seq}`
  return `${prefix}-${rnd}`
}

function clone<T>(v: T): T {
  return JSON.parse(JSON.stringify(v)) as T
}

/** Builds the initial demo world from the seed markdown files, with dates shifted so the latest one is "yesterday". */
/** Public and not archived: the trails that have a pretty URL and compete for a slug. */
function exposed(t: { visibility: StoredTrack['visibility'], archived: boolean }): boolean {
  return t.visibility === 'public' && !t.archived
}

export function buildDemoState(files: Record<string, string>, now: Date): DemoState {
  const state: DemoState = {
    version: DEMO_STATE_VERSION,
    meId: DEMO_ME,
    profiles: clone(PEOPLE),
    tracks: [],
    evidences: [],
    friendships: [
      { requesterId: 'u-ana', addresseeId: DEMO_ME, status: 'accepted' },
      { requesterId: DEMO_ME, addresseeId: 'u-rafa', status: 'accepted' },
      { requesterId: 'u-luiza', addresseeId: DEMO_ME, status: 'accepted' },
      { requesterId: 'u-bruno', addresseeId: DEMO_ME, status: 'pending' },
    ],
    follows: [],
    activities: [],
    kudos: [],
    slugHistory: [],
    handleHistory: [],
    collaborators: [],
    suggestions: [],
    collabProgress: [],
    courses: [],
    courseSlugHistory: [],
    joinRequests: [],
    joinChoices: [],
    notifications: [],
    admins: [],
    ideas: [],
    ideaVotes: [],
    ideaComments: [],
    ideaAttachments: [],
    courseFollows: [],
    courseFollowTrails: [],
    courseJoinRequests: [],
    courseJoinAsks: [],
    courseJoinChoices: [],
  }

  const parsed = Object.entries(files)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([path, text]) => {
      const file = path.split('/').pop() ?? path
      const handle = file.split('.')[0]!
      return { handle, slug: file.replace(/\.md$/, ''), track: parseTrackList(text, { now: null }).track }
    })

  const allDates = parsed.flatMap(p => p.track.phases.flatMap(ph => ph.milestones.map(m => m.date).filter((d): d is string => !!d)))
  const latest = allDates.length ? Math.max(...allDates.map(d => Date.parse(`${d}T00:00:00Z`))) : now.getTime()
  const shift = now.getTime() - DAY - latest

  for (const { handle, slug, track } of parsed) {
    const owner = state.profiles.find(p => p.handle === handle)
    if (!owner) continue
    const trackId = `t-${slug}`
    const phases: Phase[] = track.phases.map((ph, pi) => ({
      id: `${trackId}-p${pi}`,
      title: ph.title ?? 'General',
      position: pi,
      milestones: ph.milestones.map((m, mi) => {
        const shifted = m.date ? new Date(Date.parse(`${m.date}T15:00:00Z`) + shift).toISOString() : null
        return {
          id: `${trackId}-p${pi}-m${mi}`,
          phaseId: `${trackId}-p${pi}`,
          title: m.title,
          tag: m.tag,
          position: mi,
          dueDate: m.done ? null : m.date,
          completedAt: m.done ? (shifted ?? new Date(now.getTime() - 3 * DAY).toISOString()) : null,
          timeSpentMinutes: m.done ? 60 : null,
          evidenceCount: 0,
          notes: m.notes ?? null,
          practice: m.practice ?? null,
          doneWhen: m.doneWhen ?? null,
          resources: m.resources ?? [],
        }
      }),
    }))
    state.tracks.push({
      id: trackId,
      ownerId: owner.id,
      title: track.title ?? slug,
      goal: track.goal,
      shareText: null,
      emoji: track.emoji ?? '🎯',
      color: track.color ?? 'violet',
      targetDate: track.due,
      visibility: track.visibility ?? 'private',
      sourceTrackId: null,
      copiesCount: { 'ana': 21, 'rafa': 12, 'luiza': 7, 'alex': 4 }[handle] ?? 0,
      createdAt: new Date(now.getTime() - 150 * DAY).toISOString(),
      // Same rule as the backfill: only public trails compete for a slug.
      slug: uniqueSlug(slugify(track.title ?? slug), s => (track.visibility ?? 'private') === 'public'
        && state.tracks.some(t => t.ownerId === owner.id && t.slug === s && exposed(t))),
      archived: false,
      phases,
    })
  }

  // Activities from the seeded completions.
  for (const t of state.tracks) {
    const done = t.phases.flatMap(p => p.milestones).filter(m => m.completedAt).sort((a, b) => a.completedAt!.localeCompare(b.completedAt!))
    if (done.length) state.activities.push({ id: `a-${t.id}-start`, type: 'track_started', actorId: t.ownerId, trackId: t.id, milestoneId: null, createdAt: done[0]!.completedAt! })
    for (const m of done) state.activities.push({ id: `a-${m.id}`, type: 'milestone_completed', actorId: t.ownerId, trackId: t.id, milestoneId: m.id, createdAt: m.completedAt! })
    const all = t.phases.flatMap(p => p.milestones)
    if (all.length && done.length === all.length) {
      state.activities.push({ id: `a-${t.id}-done`, type: 'track_completed', actorId: t.ownerId, trackId: t.id, milestoneId: null, createdAt: done[done.length - 1]!.completedAt! })
    }
  }

  // Follows and a few cheers so the social screens are not empty.
  const mine = state.tracks.find(t => t.ownerId === DEMO_ME && t.visibility === 'public')
  if (mine) {
    for (const u of ['u-ana', 'u-rafa', 'u-luiza']) {
      state.follows.push({ userId: u, trackId: mine.id })
      state.activities.push({ id: `a-follow-${u}`, type: 'track_followed', actorId: u, trackId: mine.id, milestoneId: null, createdAt: new Date(now.getTime() - 4 * DAY).toISOString() })
    }
  }
  const rafaDone = state.activities.find(a => a.type === 'track_completed' && a.actorId === 'u-rafa')
  if (rafaDone) for (const u of [DEMO_ME, 'u-ana', 'u-luiza']) state.kudos.push({ activityId: rafaDone.id, userId: u })
  const myLatest = state.activities.filter(a => a.actorId === DEMO_ME && a.type === 'milestone_completed').at(-1)
  if (myLatest) state.kudos.push({ activityId: myLatest.id, userId: 'u-ana' })

  // A note on the portfolio spec so the trail shows evidence.
  const spec = mine?.phases.flatMap(p => p.milestones).find(m => m.completedAt && m.tag === 'spec')
  if (spec) {
    state.evidences.push({
      id: 'e-spec', milestoneId: spec.id, kind: 'note', url: null, fileName: null, hasFile: false,
      body: 'One page per project: goal, users, three screens, what is out of scope.',
      learned: 'Writing the edge cases first changed the data model.', createdAt: spec.completedAt!,
    })
  }

  seedCollaboration(state, now)
  seedCourses(state, now)
  seedJoinRequests(state, now)
  seedNotifications(state, now)
  seedIdeas(state, now)
  return state
}

/** The seeded bug report's screenshot (public/demo/bug-screenshot.jpg). */
export const DEMO_BUG_SCREENSHOT = '/demo/bug-screenshot.jpg'

/**
 * The ideas board (docs/spec-ideas.md, I13): Alex runs it (app_admins), so the admin tools show.
 * Six ideas across the statuses, one merged duplicate, and Ana's bug report with a screenshot,
 * whose notification is Alex's sixth unread one; Lu's comment on Alex's own idea is read.
 */
function seedIdeas(state: DemoState, now: Date) {
  const ago = (days: number) => new Date(now.getTime() - days * DAY).toISOString()
  state.admins = [DEMO_ME]
  const idea = (id: string, authorId: string, days: number, title: string, description: string, extra: Partial<DemoIdea> = {}, voters: string[] = []) => {
    state.ideas.push({
      id, authorId, type: 'idea', title, description, area: null, status: 'received', adminNote: null, mergedInto: null, hiddenAt: null,
      statusChangedAt: null, deliveredAt: null, createdAt: ago(days), ...extra,
    })
    for (const [k, u] of voters.entries()) state.ideaVotes.push({ ideaId: id, userId: u, createdAt: ago(days - 0.1 * (k + 1)) })
  }
  const comment = (ideaId: string, authorId: string, days: number, body: string, official = false) => {
    state.ideaComments.push({ id: `ic-${state.ideaComments.length + 1}`, ideaId, authorId, body, official, hiddenAt: null, createdAt: ago(days) })
  }
  idea('i-weekly', 'u-ana', 12, 'A weekly email with my progress', 'Every Sunday evening, a short email with the milestones I finished and the next one on each trail. It would keep me going on the weeks I forget to open the app.', {
    area: 'notifications', status: 'planned', adminNote: 'Planned once the notification center settles: it already knows what to say.', statusChangedAt: ago(3),
  }, ['u-rafa', 'u-luiza', 'u-bruno', 'u-carla', DEMO_ME])
  comment('i-weekly', 'u-rafa', 10, 'Yes please. Sunday evening is perfect.')
  comment('i-weekly', DEMO_ME, 3, 'Planned. It will reuse the bell: same events, one summary a week, and you can turn it off.', true)
  idea('i-streaks', 'u-bruno', 30, 'Streaks for days in a row', 'Show how many days in a row I finished something. A small flame next to my avatar would be enough.', {
    area: 'trails', status: 'delivered', adminNote: 'Shipped: the trail page shows your streak.', statusChangedAt: ago(8), deliveredAt: ago(8),
  }, ['u-ana', 'u-rafa', 'u-luiza', 'u-carla'])
  comment('i-streaks', 'u-luiza', 7, 'Love the flame!')
  idea('i-notion', 'u-luiza', 6, 'Import a trail from a Notion page', 'My study plans live in Notion. Pasting the page link and getting phases and milestones would save me an evening.', {
    area: 'ai', status: 'under_review', statusChangedAt: ago(2),
  }, ['u-ana', 'u-rafa', DEMO_ME])
  idea('i-pomodoro', 'u-rafa', 2, 'A focus timer inside a milestone', 'A 25-minute timer on the milestone, and the time I spent goes into "time spent" when I finish it.', { area: 'trails' }, ['u-luiza', 'u-carla'])
  idea('i-pin', DEMO_ME, 4, 'Pin a trail to the top of My trails', 'The trail I am on this month should stay first, whatever I touched last.', { area: 'trails', status: 'in_progress', statusChangedAt: ago(1) }, ['u-ana'])
  comment('i-pin', 'u-luiza', 1.5, 'Same here: my main trail keeps sinking under the side ones.')
  idea('i-certificate', 'u-carla', 20, 'A printable certificate when I finish a trail', 'Something to show at work, with the trail and the date.', {
    area: 'other', status: 'declined', adminNote: 'Not for now: a certificate from us would not mean much. Your evidence on each milestone is the real proof.', statusChangedAt: ago(15),
  }, ['u-bruno'])
  idea('i-weekly-dup', 'u-bruno', 5, 'Email me a summary every week', 'Like a newsletter of my own progress.', {
    area: 'notifications', status: 'merged', mergedInto: 'i-weekly', statusChangedAt: ago(4),
  })
  state.ideas.push({
    id: 'i-bug-bell', authorId: 'u-ana', type: 'bug', title: 'The bell still says 1 after I read everything',
    description: 'On my phone, after "Mark all as read", the red badge keeps showing 1 until I reload the page. Screenshot attached.',
    area: 'notifications', status: 'received', adminNote: null, mergedInto: null, hiddenAt: null, statusChangedAt: null, deliveredAt: null, createdAt: ago(0.15),
  })
  state.ideaAttachments.push({ id: 'ia-bell', ideaId: 'i-bug-bell', uploaderId: 'u-ana', mimeType: 'image/jpeg', size: 48_000, url: DEMO_BUG_SCREENSHOT, createdAt: ago(0.15) })
  comment('i-bug-bell', 'u-ana', 0.14, 'It happens on Safari, not on Chrome.')
  const n = (kind: NotificationKind, actor: string, ideaId: string, group: string, days: number, read: boolean) => state.notifications.push({
    id: `n-seed-${state.notifications.length + 1}`, recipientId: DEMO_ME, kind, actorIds: [actor], trackId: null, milestoneId: null, activityId: null,
    suggestionId: null, ideaId, groupKey: group, count: 1, createdAt: ago(days), updatedAt: ago(days), readAt: read ? ago(days * 0.9) : null,
  })
  n('bug_report', 'u-ana', 'i-bug-bell', 'bug:i-bug-bell', 0.15, false)
  n('idea_comment', 'u-luiza', 'i-pin', 'comment:i-pin', 1.5, true)
}

/**
 * A handful of notifications for Alex (docs/spec-notifications.md, N12), each matching what
 * the rest of the seed already holds: five unread (Bruno's friend request and request to join,
 * Rafa's invite, Ana's suggestion, Lu and Ana cheering) and a few read ones below.
 */
function seedNotifications(state: DemoState, now: Date) {
  const ago = (days: number) => new Date(now.getTime() - days * DAY).toISOString()
  const add = (n: Omit<DemoNotification, 'id' | 'createdAt' | 'updatedAt' | 'readAt' | 'count' | 'recipientId' | 'milestoneId' | 'activityId' | 'suggestionId'> & Partial<DemoNotification>, days: number, read = false) => {
    state.notifications.push({
      id: `n-seed-${state.notifications.length + 1}`, recipientId: DEMO_ME, milestoneId: null, activityId: null, suggestionId: null, count: 1,
      createdAt: ago(days), updatedAt: ago(days), readAt: read ? ago(days * 0.9) : null, ...n,
    })
  }
  const portfolio = state.tracks.find(t => t.id === 't-alex.first-portfolio')
  const aws = state.tracks.find(t => t.id === 't-rafa.aws-developer-8-weeks')
  const vue = state.tracks.find(t => t.id === 't-luiza.vue-zero-to-senior')
  const myLatest = state.activities.filter(a => a.actorId === DEMO_ME && a.type === 'milestone_completed').at(-1)
  if (myLatest) {
    // Ana's cheer is in the base seed; Lu cheers too, an hour later: one row, two people (N4).
    state.kudos.push({ activityId: myLatest.id, userId: 'u-luiza' })
    add({ kind: 'kudos', actorIds: ['u-luiza', 'u-ana'], trackId: myLatest.trackId, milestoneId: myLatest.milestoneId, activityId: myLatest.id, groupKey: `kudos:${myLatest.id}` }, 0.05)
  }
  if (portfolio && state.joinRequests.some(r => r.userId === 'u-bruno')) {
    add({ kind: 'join_request', actorIds: ['u-bruno'], trackId: portfolio.id, groupKey: `join:${portfolio.id}:u-bruno` }, 0.1)
  }

  if (aws) add({ kind: 'collab_invite', actorIds: ['u-rafa'], trackId: aws.id, groupKey: `invite:${aws.id}` }, 0.2)
  if (portfolio && state.suggestions.some(x => x.id === 's-demo-api')) {
    add({ kind: 'suggestion_received', actorIds: ['u-ana'], trackId: portfolio.id, suggestionId: 's-demo-api', groupKey: 'suggestion:s-demo-api' }, 0.5)
  }
  add({ kind: 'friend_request', actorIds: ['u-bruno'], trackId: null, groupKey: 'friend:u-bruno' }, 0.8)
  if (portfolio && state.suggestions.some(x => x.id === 's-demo-deploy')) {
    add({ kind: 'suggestion_received', actorIds: ['u-ana'], trackId: portfolio.id, suggestionId: 's-demo-deploy', groupKey: 'suggestion:s-demo-deploy' }, 1, true)
  }
  if (vue && state.suggestions.some(x => x.id === 's-demo-declined')) {
    add({ kind: 'suggestion_declined', actorIds: ['u-luiza'], trackId: vue.id, suggestionId: 's-demo-declined', groupKey: 'decided:s-demo-declined' }, 4, true)
  }
  if (portfolio) {
    const done = state.collabProgress.filter(r => r.trackId === portfolio.id && r.userId === 'u-ana').sort((a, b) => a.completedAt.localeCompare(b.completedAt))
    if (done.length) {
      add({ kind: 'collab_milestone', actorIds: ['u-ana'], trackId: portfolio.id, milestoneId: done.at(-1)!.milestoneId, groupKey: `collab_done:${portfolio.id}:u-ana`, count: done.length }, 5, true)
    }
  }
  const followed = state.follows.filter(f => state.tracks.find(t => t.id === f.trackId)?.ownerId === DEMO_ME)
  if (followed.length) {
    add({ kind: 'track_followed', actorIds: followed.map(f => f.userId).reverse(), trackId: followed[0]!.trackId, groupKey: `follow:${followed[0]!.trackId}` }, 4, true)
  }
}

/**
 * One public course for Alex (docs/spec-courses.md, K15): his friends-only Python trail, then
 * his public portfolio. A visitor sees the course with the portfolio only (K2). And one for Lu,
 * so the landing page's showcase has someone else's course to show.
 */
function seedCourses(state: DemoState, now: Date) {
  const trackIds = ['t-alex.python-foundations', 't-alex.first-portfolio'].filter(id => state.tracks.some(t => t.id === id))
  if (!trackIds.length) return
  const at = new Date(now.getTime() - 20 * DAY).toISOString()
  const title = 'Become a developer'
  state.courses.push({
    id: 'c-alex.become-a-developer', ownerId: DEMO_ME, title, goal: 'From my first Python script to a portfolio I can show in interviews.',
    emoji: '🧭', color: 'sky', visibility: 'public', slug: courseSlugBase(title), createdAt: at, updatedAt: at, trackIds,
  })
  // Lu's public course, for the landing page's showcase in demo mode (docs/spec-landing.md).
  if (state.tracks.some(t => t.id === 't-luiza.vue-zero-to-senior')) {
    const luTitle = 'Frontend, the long game'
    const luAt = new Date(now.getTime() - 9 * DAY).toISOString()
    state.courses.push({
      id: 'c-luiza.frontend-the-long-game', ownerId: 'u-luiza', title: luTitle, goal: 'From Vue components to owning the architecture of a real app.',
      emoji: '🧱', color: 'violet', visibility: 'public', slug: courseSlugBase(luTitle), createdAt: luAt, updatedAt: luAt, trackIds: ['t-luiza.vue-zero-to-senior'],
    })
  }
}

/**
 * A request to join for the owner's queue (docs/spec-join.md, J12): Bruno, who is not Alex's
 * friend yet (his friend request is still pending), asks to collaborate on Alex's portfolio.
 */
function seedJoinRequests(state: DemoState, now: Date) {
  if (!state.tracks.some(t => t.id === 't-alex.first-portfolio')) return
  state.joinRequests.push({
    trackId: 't-alex.first-portfolio', userId: 'u-bruno', status: 'pending',
    askedAt: new Date(now.getTime() - 0.1 * DAY).toISOString(), decidedAt: null, withdrawnAt: null,
  })
}

/**
 * A collaborative world for the demo (decision C20): Ana studies Alex's portfolio trail
 * with him (her own progress, two suggestions waiting), Alex studies Lu's Vue trail
 * (his progress, one suggestion waiting, one declined) and Rafa invites Alex to his.
 */
function seedCollaboration(state: DemoState, now: Date) {
  const ago = (days: number) => new Date(now.getTime() - days * DAY).toISOString()
  const track = (id: string) => state.tracks.find(t => t.id === id)
  const portfolio = track('t-alex.first-portfolio')
  const vue = track('t-luiza.vue-zero-to-senior')
  const aws = track('t-rafa.aws-developer-8-weeks')
  const progress = (t: StoredTrack, userId: string, count: number, startDaysAgo: number, evidence?: Partial<CollabProgress>) => {
    const ms = t.phases.flatMap(p => p.milestones).slice(0, count)
    ms.forEach((m, i) => {
      const at = ago(startDaysAgo - i)
      state.collabProgress.push({
        trackId: t.id, milestoneId: m.id, userId, completedAt: at, timeSpentMinutes: 45,
        evidenceKind: null, evidenceUrl: null, evidenceBody: null, learned: null,
        ...(i === count - 1 ? evidence : {}),
      })
      state.activities.push({ id: `a-cp-${m.id}-${userId}`, type: 'milestone_completed', actorId: userId, trackId: t.id, milestoneId: m.id, createdAt: at })
    })
  }

  if (portfolio) {
    state.collaborators.push({ trackId: portfolio.id, userId: 'u-ana', invitedBy: DEMO_ME, status: 'accepted', createdAt: ago(9) })
    progress(portfolio, 'u-ana', 2, 6, { evidenceKind: 'note', evidenceBody: 'Mine: a reading log, a budget app and a bot for my study group.', learned: 'Small projects are easier to explain in an interview.' })
    const build = portfolio.phases.find(p => p.title === 'Build')
    const api = build?.milestones.find(m => m.title.startsWith('Project two'))
    if (build) {
      state.suggestions.push({
        id: 's-demo-deploy', trackId: portfolio.id, kind: 'add_milestone', authorId: 'u-ana', phaseId: build.id, milestoneId: null,
        payload: {
          title: 'Deploy every project with CI', tag: 'project',
          notes: 'A live link beats a screenshot. Set up **one pipeline** and reuse it for the three projects.',
          practice: 'Make a push to main run the tests and publish the site.',
          doneWhen: 'Each project has a public URL that updates on every push.',
          resources: [{ title: 'GitHub Actions quickstart', url: 'https://docs.github.com/en/actions/writing-workflows/quickstart', kind: 'docs', cost: 'free' }],
        },
        appliedPayload: null, message: 'Recruiters always ask how you ship. This answers it.', status: 'pending', decidedBy: null, decidedAt: null, createdAt: ago(1),
      })
    }
    if (api) {
      state.suggestions.push({
        id: 's-demo-api', trackId: portfolio.id, kind: 'edit_milestone', authorId: 'u-ana', phaseId: null, milestoneId: api.id,
        payload: {
          practice: 'Add sign-up, login with sessions and one route only a signed-in user can open.',
          resources: [{ title: 'OWASP Authentication Cheat Sheet', url: 'https://cheatsheetseries.owasp.org/cheatsheets/Authentication_Cheat_Sheet.html', kind: 'docs', cost: 'free' }],
        },
        appliedPayload: null, message: null, status: 'pending', decidedBy: null, decidedAt: null, createdAt: ago(0.5),
      })
    }
  }

  if (vue) {
    state.collaborators.push({ trackId: vue.id, userId: DEMO_ME, invitedBy: 'u-luiza', status: 'accepted', createdAt: ago(20) })
    progress(vue, DEMO_ME, 2, 10, { evidenceKind: 'link', evidenceUrl: 'https://github.com/alex/vue-product-card' })
    const state_ = vue.phases.find(p => p.title === 'State')
    if (state_) {
      state.suggestions.push({
        id: 's-demo-composable', trackId: vue.id, kind: 'add_milestone', authorId: DEMO_ME, phaseId: state_.id, milestoneId: null,
        payload: { title: 'Write a composable with tests', tag: 'project', practice: 'useFetch with loading, error and abort, tested with Vitest.' },
        appliedPayload: null, message: 'Testing one made composables click for me.', status: 'pending', decidedBy: null, decidedAt: null, createdAt: ago(2),
      })
    }
    state.suggestions.push({
      id: 's-demo-declined', trackId: vue.id, kind: 'add_phase', authorId: DEMO_ME, phaseId: null, milestoneId: null,
      payload: { title: 'Nuxt' }, appliedPayload: null, message: null, status: 'rejected', decidedBy: 'u-luiza', decidedAt: ago(4), createdAt: ago(6),
    })
  }

  if (aws) state.collaborators.push({ trackId: aws.id, userId: DEMO_ME, invitedBy: 'u-rafa', status: 'pending', createdAt: ago(0.2) })
}

const ownOf = (r: CollabProgress) => ({ milestoneId: r.milestoneId, completedAt: r.completedAt, timeSpentMinutes: r.timeSpentMinutes, hasEvidence: r.evidenceKind !== null })

const collabEvidence = (r: CollabProgress): Evidence => ({
  id: `cp-${r.milestoneId}`,
  milestoneId: r.milestoneId,
  kind: r.evidenceKind ?? 'note',
  url: r.evidenceUrl,
  body: r.evidenceBody,
  learned: r.learned,
  fileName: null,
  hasFile: false,
  createdAt: r.completedAt,
})

export function localStorageDemo(key = `zth_demo_v${DEMO_STATE_VERSION}`): DemoStorage {
  return {
    load() {
      try {
        // Earlier versions lived under their own keys; they are never read again.
        for (let v = 1; v < DEMO_STATE_VERSION; v++) globalThis.localStorage?.removeItem(`zth_demo_v${v}`)
        const raw = globalThis.localStorage?.getItem(key)
        if (!raw) return null
        const parsed = JSON.parse(raw) as DemoState
        // Anything older or malformed starts over from the seed.
        const lists = [parsed?.tracks, parsed?.activities, parsed?.profiles, parsed?.evidences, parsed?.friendships, parsed?.follows, parsed?.kudos, parsed?.slugHistory, parsed?.handleHistory, parsed?.collaborators, parsed?.suggestions, parsed?.collabProgress, parsed?.courses, parsed?.courseSlugHistory, parsed?.joinRequests, parsed?.joinChoices, parsed?.notifications, parsed?.admins, parsed?.ideas, parsed?.ideaVotes, parsed?.ideaComments, parsed?.ideaAttachments]
        const ok = parsed?.version === DEMO_STATE_VERSION && lists.every(Array.isArray)
          && parsed.profiles.some(p => p.id === parsed.meId)
        return ok ? parsed : null
      }
      catch {
        return null
      }
    },
    save(state) {
      try {
        globalThis.localStorage?.setItem(key, JSON.stringify(state))
      }
      catch {
        // Private mode or quota: the demo keeps working in memory.
      }
    },
  }
}

/** The demo repository: the contract plus what only the demo has. */
export type DemoRepository = DataRepository & {
  reset(): void
  switchUser(id: string): void
  /** The landing page's showcase (docs/spec-landing.md): others' public courses, counted as a visitor sees them. */
  showcaseCourses(): Promise<PublicShowcaseCourse[]>
}

export function createDemoRepository(opts: { files: Record<string, string>, now?: () => Date, storage?: DemoStorage }): DemoRepository {
  const now = opts.now ?? (() => new Date())
  let state: DemoState = opts.storage?.load() ?? buildDemoState(opts.files, now())
  const persist = () => opts.storage?.save(state)
  /** Screenshots uploaded in the demo: object URLs, alive for this session only. */
  const sessionUrls = new Map<string, string>()

  const me = () => state.profiles.find(p => p.id === state.meId)!
  const profileOf = (id: string) => state.profiles.find(p => p.id === id)!
  const areFriends = (a: string, b: string) => state.friendships.some(f => f.status === 'accepted'
    && ((f.requesterId === a && f.addresseeId === b) || (f.requesterId === b && f.addresseeId === a)))
  // Accepted collaborators read the trail whatever its visibility (C2).
  const isCollaborator = (trackId: string, userId = state.meId) =>
    state.collaborators.some(c => c.trackId === trackId && c.userId === userId && c.status === 'accepted')
  const isMember = (t: StoredTrack, userId = state.meId) => t.ownerId === userId || isCollaborator(t.id, userId)
  const canView = (t: StoredTrack) => t.ownerId === state.meId || isCollaborator(t.id)
    || (!t.archived && (t.visibility === 'public' || (t.visibility === 'friends' && areFriends(t.ownerId, state.meId))))
  const canSeeActivity = (a: Activity, t: StoredTrack) => a.actorId === state.meId
    || (areFriends(a.actorId, state.meId) && canView(t))
    || (isMember(t) && isMember(t, a.actorId))
  const pathOfTrack = (t: StoredTrack) => trailPath({ id: t.id, slug: t.slug, ownerHandle: profileOf(t.ownerId).handle, visibility: t.visibility, archived: t.archived })

  // Mirrors the tracks_slug trigger: a slug follows the title; only exposed trails (public,
  // not archived) compete for it, so a hidden trail never pushes a public one to a suffix.
  // The previous slug of an exposed trail stays in the history until another exposed trail
  // of the owner takes it; a slug used only while hidden is not kept.
  const slugFor = (t: StoredTrack) => uniqueSlug(slugify(t.title), s => exposed(t)
    && state.tracks.some(x => x.ownerId === t.ownerId && x.slug === s && x.id !== t.id && exposed(x)))
  const setSlug = (t: StoredTrack, previous: { title: string, exposed: boolean } | null) => {
    if (previous && previous.exposed === exposed(t) && slugify(previous.title) === slugify(t.title)) return
    const old = t.slug
    t.slug = slugFor(t)
    if (previous?.exposed && old !== t.slug) {
      state.slugHistory = state.slugHistory.filter(h => !(h.ownerId === t.ownerId && h.slug === old))
      state.slugHistory.push({ ownerId: t.ownerId, slug: old, trackId: t.id })
    }
    if (exposed(t)) state.slugHistory = state.slugHistory.filter(h => !(h.ownerId === t.ownerId && h.slug === t.slug))
  }
  const trackById = (id: string) => state.tracks.find(t => t.id === id)
  const findMilestone = (id: string) => {
    for (const t of state.tracks) {
      for (const p of t.phases) {
        const m = p.milestones.find(x => x.id === id)
        if (m) return { track: t, phase: p, milestone: m }
      }
    }
    return null
  }
  const ownedMilestone = (id: string) => {
    const found = findMilestone(id)
    if (!found || !canView(found.track)) throw new RepoError('not_found')
    if (found.track.ownerId !== state.meId) throw new RepoError('forbidden')
    return found
  }
  const milestonesOf = (t: StoredTrack) => [...t.phases].sort((a, b) => a.position - b.position)
    .flatMap(p => [...p.milestones].sort((a, b) => a.position - b.position))

  const summary = (t: StoredTrack): TrackSummary => {
    const ms = milestonesOf(t)
    const done = ms.filter(m => m.completedAt)
    const { phases: _phases, ...track } = t
    return {
      ...clone(track),
      owner: clone(profileOf(t.ownerId)),
      total: ms.length,
      done: done.length,
      nextMilestoneTitle: ms.find(m => !m.completedAt)?.title ?? null,
      lastCompletedAt: done.map(m => m.completedAt!).sort().at(-1) ?? null,
    }
  }

  const recordCompletion = (t: StoredTrack, m: Milestone) => {
    if (!state.activities.some(a => a.trackId === t.id && a.type === 'track_started')) {
      state.activities.push({ id: newId('a'), type: 'track_started', actorId: t.ownerId, trackId: t.id, milestoneId: null, createdAt: m.completedAt! })
    }
    state.activities.push({ id: newId('a'), type: 'milestone_completed', actorId: t.ownerId, trackId: t.id, milestoneId: m.id, createdAt: m.completedAt! })
  }

  // Mirrors sync_track_completed: at most one track_completed, only while every milestone is done.
  const syncCompleted = (t: StoredTrack) => {
    const all = milestonesOf(t)
    const existing = state.activities.find(a => a.trackId === t.id && a.type === 'track_completed')
    const done = all.length > 0 && all.every(x => x.completedAt)
    if (done) {
      // Dated at the last completion; an existing event moves forward and keeps its cheers.
      const last = all.map(x => x.completedAt!).sort().at(-1)!
      if (existing) existing.createdAt = last
      else state.activities.push({ id: newId('a'), type: 'track_completed', actorId: t.ownerId, trackId: t.id, milestoneId: null, createdAt: last })
    }
    else if (existing) {
      dropActivities(a => a.trackId === t.id && a.type === 'track_completed')
    }
  }

  const dropActivities = (pred: (a: Activity) => boolean) => {
    const gone = new Set(state.activities.filter(pred).map(a => a.id))
    state.activities = state.activities.filter(a => !gone.has(a.id))
    state.kudos = state.kudos.filter(k => !gone.has(k.activityId))
  }

  /**
   * Mirrors collab_drop_member: progress, pending suggestions and completion activities go
   * (C9), and a follow too unless the trail's visibility still shows it to the person.
   */
  const dropMember = (trackId: string, userId: string) => {
    state.collabProgress = state.collabProgress.filter(r => !(r.trackId === trackId && r.userId === userId))
    state.suggestions = state.suggestions.filter(x => !(x.trackId === trackId && x.authorId === userId && x.status === 'pending'))
    dropActivities(a => a.trackId === trackId && a.actorId === userId && a.type === 'milestone_completed')
    const t = trackById(trackId)
    const stillVisible = !!t && t.ownerId !== userId && (t.visibility === 'public' || (t.visibility === 'friends' && areFriends(t.ownerId, userId)))
    if (!stillVisible) {
      state.follows = state.follows.filter(f => !(f.trackId === trackId && f.userId === userId))
      dropActivities(a => a.trackId === trackId && a.actorId === userId && a.type === 'track_followed')
    }
    // As notify_membership: an invite that goes away while pending takes its notification.
    if (state.collaborators.some(c => c.trackId === trackId && c.userId === userId && c.status === 'pending')) dropNotifications(userId, 'collab_invite', `invite:${trackId}`)
    state.collaborators = state.collaborators.filter(c => !(c.trackId === trackId && c.userId === userId))
  }

  // Requests to join (docs/spec-join.md): the owner sees open ones; the person asking sees
  // "sent" while open and for 30 days after a silent decline (J5).
  // What the owner sees and decides: pending, not withdrawn, on a trail that is not archived (J21).
  const ownerSees = (r: DemoJoinRequest) => r.status === 'pending' && !r.withdrawnAt && !trackById(r.trackId)?.archived
  const openRequests = (trackId: string) => state.joinRequests.filter(r => r.trackId === trackId && ownerSees(r))
  const recentlyDeclined = (r: DemoJoinRequest) => r.status === 'declined' && !!r.decidedAt && Date.parse(r.decidedAt) > now().getTime() - JOIN_LIMITS.declineDays * DAY
  const looksRequested = (r: DemoJoinRequest | undefined) => !!r && !r.withdrawnAt && (r.status === 'pending' || recentlyDeclined(r))

  // ---- Notifications: the rules of 20261211000500_notifications.sql ----
  const COLLAPSE = NOTIFICATION_LIMITS.collapseMinutes * 60_000
  type Refs = Partial<Pick<DemoNotification, 'trackId' | 'courseId' | 'milestoneId' | 'activityId' | 'suggestionId' | 'ideaId' | 'ideaStatus'>>
  /** Kinds where the same actor again is a duplicate (N27); every other kind resurfaces. */
  const ADDITIVE: readonly NotificationKind[] = ['kudos', 'track_followed', 'track_copied', 'course_followed']
  /**
   * As public.notify (20261211000700): never the actor; inside the window the newest row of the
   * group absorbs the event (N3, N4); the same actor again resurfaces a state kind (N27); an
   * additive undo and redo inside the window is put back quietly (N28).
   */
  const notify = (recipient: string | undefined, kind: NotificationKind, actor: string | null, group: string, windowMs: number | null, refs: Refs = {}, count = false) => {
    if (!recipient || recipient === actor) return
    const at = now().toISOString()
    const additive = ADDITIVE.includes(kind)
    // An additive undo and redo (N28), or a comment deleted and written again (I22): quietly back.
    if (windowMs !== null && actor && ((additive && !count) || kind === 'idea_comment')) {
      const i = (state.retractions ?? []).findIndex(r => r.actorId === actor && r.row.recipientId === recipient && r.row.kind === kind && r.row.groupKey === group)
      if (i >= 0) {
        const [back] = state.retractions!.splice(i, 1)
        if (Date.parse(back!.retractedAt) > now().getTime() - windowMs) {
          const row = state.notifications.find(n => n.id === back!.row.id)
          if (row) {
            if (!row.actorIds.includes(actor)) row.actorIds = [...row.actorIds, actor].slice(0, NOTIFICATION_LIMITS.actors)
            if (count) row.count += 1
          }
          else state.notifications.push({ ...back!.row, actorIds: [actor], ...(count ? { count: 1 } : {}) })
          return
        }
      }
    }
    if (windowMs !== null) {
      const row = state.notifications
        .filter(n => n.recipientId === recipient && n.kind === kind && n.groupKey === group && Date.parse(n.createdAt) > now().getTime() - windowMs)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0]
      if (row) {
        if (!count && (!actor || (additive && row.actorIds.includes(actor)))) return
        if (actor) row.actorIds = [actor, ...row.actorIds.filter(x => x !== actor)].slice(0, NOTIFICATION_LIMITS.actors)
        if (refs.milestoneId) row.milestoneId = refs.milestoneId
        if (refs.activityId) row.activityId = refs.activityId
        if (count) row.count += 1
        row.updatedAt = at
        row.readAt = null
        return
      }
    }
    state.notifications.push({
      id: newId('n'), recipientId: recipient, kind, actorIds: actor ? [actor] : [], trackId: refs.trackId ?? null, courseId: refs.courseId ?? null, milestoneId: refs.milestoneId ?? null,
      activityId: refs.activityId ?? null, suggestionId: refs.suggestionId ?? null, groupKey: group, count: 1, createdAt: at, updatedAt: at, readAt: null,
      ...(refs.ideaId ? { ideaId: refs.ideaId, ideaStatus: refs.ideaStatus ?? null } : {}),
    })
  }
  /** As public.notify_retract: the actor leaves the collapsed rows (remembered, N28); an empty row goes. */
  const retract = (kind: NotificationKind, group: string, actor: string) => {
    for (const n of state.notifications) {
      if (n.kind !== kind || n.groupKey !== group || !n.actorIds.includes(actor)) continue
      // Older than a day goes, as the tick prunes it (N30).
      state.retractions = (state.retractions ?? []).filter(r => Date.parse(r.retractedAt) > now().getTime() - DAY && !(r.actorId === actor && r.row.recipientId === n.recipientId && r.row.kind === kind && r.row.groupKey === group))
      state.retractions.push({ actorId: actor, row: { ...n, actorIds: [...n.actorIds] }, retractedAt: now().toISOString() })
      n.actorIds = n.actorIds.filter(x => x !== actor)
    }
    state.notifications = state.notifications.filter(n => !(n.kind === kind && n.groupKey === group && !n.actorIds.length))
  }
  /** Remembers how a row looked when an actor left it, for the window (N28); older than a day goes (N30). */
  const remember = (n: DemoNotification, actor: string) => {
    state.retractions = (state.retractions ?? []).filter(r => Date.parse(r.retractedAt) > now().getTime() - DAY && !(r.actorId === actor && r.row.recipientId === n.recipientId && r.row.kind === n.kind && r.row.groupKey === n.groupKey))
    state.retractions.push({ actorId: actor, row: { ...n, actorIds: [...n.actorIds] }, retractedAt: now().toISOString() })
  }
  const dropNotifications = (recipient: string, kind: NotificationKind, group: string) => {
    state.notifications = state.notifications.filter(n => !(n.recipientId === recipient && n.kind === kind && n.groupKey === group))
  }
  const readNotifications = (pred: (n: DemoNotification) => boolean) => {
    const at = now().toISOString()
    for (const n of state.notifications) if (!n.readAt && pred(n)) n.readAt = at
  }
  /** A friend request accepted (notify_friendship): the request is read, the requester is told. */
  const friendAccepted = (requester: string, addressee: string) => {
    readNotifications(n => n.recipientId === addressee && n.kind === 'friend_request' && n.groupKey === `friend:${requester}`)
    notify(requester, 'friend_accepted', state.meId, `friend:${addressee}`, 7 * DAY)
  }
  /**
   * The FK cascades: a row whose trail, course, activity or suggestion is gone is gone too. A
   * gone milestone takes only its overdue nudge, and a gone actor only leaves the row; a row
   * left with nobody goes (N29).
   */
  const notificationAlive = (n: DemoNotification) => (!n.trackId || !!trackById(n.trackId))
    && (!n.courseId || !!courseById(n.courseId))
    && (n.kind !== 'milestone_overdue' || !n.milestoneId || !!findMilestone(n.milestoneId))
    && (!n.activityId || state.activities.some(a => a.id === n.activityId))
    && (!n.suggestionId || state.suggestions.some(x => x.id === n.suggestionId))
    && (!n.actorIds.length || n.actorIds.some(id => state.profiles.some(p => p.id === id)))
    && (!n.ideaId || !!ideaById(n.ideaId))
  const toNotification = (n: DemoNotification): AppNotification => {
    const t = n.trackId ? trackById(n.trackId) : undefined
    const ok = !!t && (canView(t) || (n.kind === 'collab_invite' && state.collaborators.some(c => c.trackId === t.id && c.userId === n.recipientId && c.status === 'pending')))
    const actors = n.actorIds.filter(id => state.profiles.some(p => p.id === id))
    const actor = actors[0] ? profileOf(actors[0]) : null
    const c = n.courseId ? courseById(n.courseId) : undefined
    const courseOk = !!c && canViewCourse(c)
    const suggestion = n.suggestionId ? state.suggestions.find(x => x.id === n.suggestionId) : undefined
    const milestone = n.milestoneId ? findMilestone(n.milestoneId)?.milestone : undefined
    const idea = n.ideaId ? ideaById(n.ideaId) : undefined
    const ideaOk = !!idea && canViewIdea(idea, n.recipientId)
    return {
      id: n.id,
      kind: n.kind,
      actor: actor ? { id: actor.id, handle: actor.handle, displayName: actor.displayName, avatarUrl: actor.avatarUrl } : null,
      actorCount: Math.max(actors.length, 1),
      track: ok && t ? { id: t.id, title: t.title, emoji: t.emoji, color: t.color, slug: t.slug, visibility: t.visibility, archived: t.archived, ownerHandle: profileOf(t.ownerId).handle } : null,
      course: courseOk && c ? { id: c.id, title: c.title, emoji: c.emoji, color: c.color, slug: c.slug, visibility: c.visibility, ownerHandle: profileOf(c.ownerId).handle } : null,
      hidden: (!!n.trackId && !ok) || (!!n.courseId && !courseOk) || (!!n.ideaId && !ideaOk),
      message: (!n.trackId || ok) && (!n.courseId || courseOk) ? (n.message ?? null) : null,
      subject: ok ? (suggestion?.payload.title ?? milestone?.title ?? null) : null,
      count: n.count,
      at: n.updatedAt,
      read: n.readAt !== null,
      idea: ideaOk && idea ? { id: idea.id, title: idea.title, type: idea.type, status: n.ideaStatus ?? idea.status } : null,
    }
  }

  // ---- Ideas & bug reports: the rules of 20261211000800_ideas.sql ----
  const isAdmin = (userId = state.meId) => state.admins.includes(userId)
  const ideaById = (id: string) => state.ideas.find(i => i.id === id)
  /** As can_view_idea: ideas for everyone signed in, a bug for its reporter, hidden ones for nobody but the admins. */
  const canViewIdea = (i: DemoIdea, userId = state.meId) => isAdmin(userId) || (!i.hiddenAt && (i.type === 'idea' || i.authorId === userId))
  const votesOf = (id: string) => state.ideaVotes.filter(v => v.ideaId === id).length
  const visibleComments = (id: string) => state.ideaComments.filter(c => c.ideaId === id && !c.hiddenAt)
  const miniOf = (id: string | null) => {
    const p = id ? state.profiles.find(x => x.id === id) : undefined
    return p ? { id: p.id, handle: p.handle, displayName: p.displayName, avatarUrl: p.avatarUrl } : null
  }
  const ideaSummary = (i: DemoIdea): IdeaSummary => ({
    id: i.id, type: i.type, title: i.title, area: i.area, status: i.status, votes: votesOf(i.id), comments: visibleComments(i.id).length,
    voted: state.ideaVotes.some(v => v.ideaId === i.id && v.userId === state.meId), author: miniOf(i.authorId), mine: i.authorId === state.meId,
    hidden: !!i.hiddenAt, mergedInto: i.mergedInto, createdAt: i.createdAt,
  })
  const toIdeaAttachment = (a: DemoIdeaAttachment): IdeaAttachment => ({
    id: a.id, ideaId: a.ideaId, mimeType: a.mimeType, size: a.size, url: sessionUrls.get(a.id) ?? a.url, createdAt: a.createdAt,
  })
  const readableIdea = (id: string) => {
    const i = ideaById(id)
    if (!i || !canViewIdea(i)) throw new RepoError('not_found')
    return i
  }
  const requireAdmin = () => {
    if (!isAdmin()) throw new RepoError('forbidden', 'admins only')
  }
  const withinHour = (iso: string) => Date.parse(iso) > now().getTime() - 3_600_000
  /** As idea_throttle (I21): counts the log, never the surviving rows; admins are neither throttled nor logged. */
  const ideaThrottle = (kind: 'idea' | 'comment' | 'upload') => {
    if (isAdmin()) return
    const log = (state.ideaRateLog ?? []).filter(r => Date.parse(r.at) > now().getTime() - DAY)
    state.ideaRateLog = log
    const mine = log.filter(r => r.userId === state.meId && r.kind === kind)
    const perHour = kind === 'idea' ? IDEA_LIMITS.perHour : kind === 'comment' ? IDEA_LIMITS.commentsPerHour : IDEA_LIMITS.uploadsPerHour
    const perDay = kind === 'idea' ? IDEA_LIMITS.perDay : kind === 'upload' ? IDEA_LIMITS.uploadsPerDay : null
    const what = kind === 'idea' ? 'ideas' : kind === 'comment' ? 'comments' : 'screenshots'
    if (mine.filter(r => withinHour(r.at)).length >= perHour) throw new RepoError('invalid', `too many ${what} this hour`)
    if (perDay !== null && mine.length >= perDay) throw new RepoError('invalid', `too many ${what} today`)
    log.push({ userId: state.meId, kind, at: now().toISOString() })
  }
  /**
   * As notify_idea_comment_deleted (I22): an official reply takes its row; any other comment
   * leaves the row that absorbed it (count down, its author out unless another of theirs is in
   * that hour), remembered so commenting again puts it back quietly; an empty row goes.
   */
  const retractIdeaComment = (c: DemoIdeaComment) => {
    if (!c.authorId || !ideaById(c.ideaId)) return
    if (c.official) {
      state.notifications = state.notifications.filter(n => !(n.kind === 'idea_reply' && n.groupKey === `reply:${c.id}`))
      return
    }
    const at = Date.parse(c.createdAt)
    const rows = new Map<string, DemoNotification>()
    for (const n of state.notifications) {
      const created = Date.parse(n.createdAt)
      if (n.kind !== 'idea_comment' || n.groupKey !== `comment:${c.ideaId}` || !n.actorIds.includes(c.authorId) || created > at || created <= at - COLLAPSE) continue
      const prev = rows.get(n.recipientId)
      if (!prev || n.createdAt > prev.createdAt) rows.set(n.recipientId, n)
    }
    for (const n of rows.values()) {
      remember(n, c.authorId)
      const created = Date.parse(n.createdAt)
      const stays = state.ideaComments.some(x => x.id !== c.id && x.ideaId === c.ideaId && x.authorId === c.authorId && !x.official
        && Date.parse(x.createdAt) >= created && Date.parse(x.createdAt) < created + COLLAPSE)
      n.count = Math.max(n.count - 1, 0)
      if (!stays) n.actorIds = n.actorIds.filter(x => x !== c.authorId)
    }
    state.notifications = state.notifications.filter(n => !(rows.has(n.recipientId) && rows.get(n.recipientId) === n && (!n.count || !n.actorIds.length)))
  }
  /** As notify_idea_status: the author hears about every change, never from themselves. */
  const statusChanged = (i: DemoIdea) => notify(i.authorId ?? undefined, 'idea_status', state.meId, `status:${i.id}`, null, { ideaId: i.id, ideaStatus: i.status })

  /** As update_track: an absent key keeps the kept milestone's value; null or blank clears it. */
  const content = (m: MilestoneInput, prev?: Milestone) => ({
    notes: m.notes !== undefined ? normalizeNotes(m.notes) : (prev?.notes ?? null),
    practice: m.practice !== undefined ? (m.practice?.trim() || null) : (prev?.practice ?? null),
    doneWhen: m.doneWhen !== undefined ? (m.doneWhen?.trim() || null) : (prev?.doneWhen ?? null),
    resources: m.resources !== undefined
      ? m.resources.map((r): Resource => ({ title: r.title.trim(), url: r.url.trim(), kind: r.kind, cost: r.cost }))
      : clone(prev?.resources ?? []),
  })

  const validate = (input: TrackInput) => {
    const latest = now().getTime() + DAY
    if (!input.title.trim() || [...input.title].length > 80) throw new RepoError('invalid', 'title')
    if ([...(input.shareText?.trim() ?? '')].length > LIMITS.shareText) throw new RepoError('invalid', 'share_text')
    if (!input.phases.length || input.phases.length > 20) throw new RepoError('invalid', 'phases')
    if (input.phases.reduce((n, p) => n + p.milestones.length, 0) > 200) throw new RepoError('invalid', 'milestones')
    for (const p of input.phases) {
      if (!p.title.trim()) throw new RepoError('invalid', 'phase_title')
      for (const m of p.milestones) {
        if (!m.title.trim()) throw new RepoError('invalid', 'milestone_title')
        if (m.completedAt && new Date(m.completedAt).getTime() > latest) throw new RepoError('invalid', 'completed_at')
        const issue = contentIssues({ notes: m.notes, practice: m.practice, doneWhen: m.doneWhen, resources: m.resources })[0]
        if (issue) throw new RepoError('invalid', issue)
      }
    }
  }

  // ---- Courses: the rules of 20261211000200_courses.sql ----
  const canViewCourse = (c: DemoCourse) => c.ownerId === state.meId || c.visibility === 'public'
    || (c.visibility === 'friends' && areFriends(c.ownerId, state.meId))
  /** As the course_tracks select policy: the owner sees every trail; others only visible, unarchived ones (K2). */
  const courseTrails = (c: DemoCourse) => c.trackIds.map(trackById)
    .filter((t): t is StoredTrack => !!t && (c.ownerId === state.meId || (canView(t) && !t.archived)))
  const courseById = (id: string) => state.courses.find(c => c.id === id)
  /** As share_visible_to: whether `userId` would see the trail (not archived) or the course. */
  const shareVisibleTo = (kind: ShareKind, id: string, userId: string) => {
    if (kind === 'track') {
      const t = trackById(id)
      return !!t && !t.archived && (t.ownerId === userId || t.visibility === 'public'
        || (t.visibility === 'friends' && areFriends(t.ownerId, userId)) || isCollaborator(t.id, userId))
    }
    const c = courseById(id)
    return !!c && (c.ownerId === userId || c.visibility === 'public' || (c.visibility === 'friends' && areFriends(c.ownerId, userId)))
  }
  /** N26: only the owner sends what is not public. */
  const shareOwner = (kind: ShareKind, id: string) => (kind === 'track' ? trackById(id)?.ownerId : courseById(id)?.ownerId) === state.meId
  const sharePublic = (kind: ShareKind, id: string) => (kind === 'track' ? trackById(id)?.visibility : courseById(id)?.visibility) === 'public'
  /** I sent this item to this friend in the last 24 hours. */
  const recentlyShared = (kind: ShareKind, id: string, userId: string) => (state.shares ?? []).some(s => s.senderId === state.meId
    && s.recipientId === userId && s.kind === kind && s.itemId === id && Date.parse(s.createdAt) > now().getTime() - SHARE_LIMITS.dedupeHours * 3_600_000)
  const pathOfCourse = (c: DemoCourse) => coursePath({ id: c.id, slug: c.slug, visibility: c.visibility, ownerHandle: profileOf(c.ownerId).handle })
  // Mirrors the courses_slug trigger: only public courses compete; the exposed slug goes to history.
  const setCourseSlug = (c: DemoCourse, previous: { title: string, exposed: boolean } | null) => {
    const isExposed = c.visibility === 'public'
    if (previous && previous.exposed === isExposed && courseSlugBase(previous.title) === courseSlugBase(c.title)) return
    const old = c.slug
    c.slug = uniqueSlug(courseSlugBase(c.title), s => isExposed
      && state.courses.some(x => x.ownerId === c.ownerId && x.slug === s && x.id !== c.id && x.visibility === 'public'))
    if (previous?.exposed && old !== c.slug) {
      state.courseSlugHistory = state.courseSlugHistory.filter(h => !(h.ownerId === c.ownerId && h.slug === old))
      state.courseSlugHistory.push({ ownerId: c.ownerId, slug: old, courseId: c.id })
    }
    if (isExposed) state.courseSlugHistory = state.courseSlugHistory.filter(h => !(h.ownerId === c.ownerId && h.slug === c.slug))
  }
  const toCourse = (c: DemoCourse): CourseDetail => {
    const trails = courseTrails(c).map(summary)
    const { trackIds: _ids, ...rest } = c
    return { ...clone(rest), owner: clone(profileOf(c.ownerId)), trackCount: trails.length, ...courseProgress(trails), isOwner: c.ownerId === state.meId, trails }
  }
  const validateCourse = (input: CourseInput) => {
    const title = input.title.trim()
    if (!title || [...title].length > COURSE_LIMITS.title) throw new RepoError('invalid', 'title')
    if ([...(input.goal?.trim() ?? '')].length > COURSE_LIMITS.goal) throw new RepoError('invalid', 'goal')
    if ([...input.emoji.trim()].length > 8) throw new RepoError('invalid', 'emoji')
    if (input.trackIds.length > COURSE_LIMITS.trails) throw new RepoError('invalid', 'trails')
    if (new Set(input.trackIds).size !== input.trackIds.length) throw new RepoError('invalid', 'duplicate')
    // K1: only my own trails.
    if (input.trackIds.some(id => trackById(id)?.ownerId !== state.meId)) throw new RepoError('forbidden', 'own trails only')
  }

  // ---- The course choice screen: the rules of 20261211000900_course_join.sql ----
  /** The trails of a course that are not archived: what an approval joins (CJ-b). */
  const liveTrails = (c: DemoCourse) => c.trackIds.map(trackById).filter((t): t is StoredTrack => !!t && !t.archived)
  const memberOfAll = (c: DemoCourse, userId: string) => {
    const live = liveTrails(c)
    return live.length > 0 && live.every(t => isCollaborator(t.id, userId))
  }
  /** As course_joinable: the trails `userId` could join now (not archived, not theirs, with room). */
  const joinable = (c: DemoCourse, userId: string) => liveTrails(c).filter(t => !isCollaborator(t.id, userId)
    && (state.collaborators.some(x => x.trackId === t.id && x.userId === userId) || state.collaborators.filter(x => x.trackId === t.id).length < COLLAB_LIMITS.members)).length
  /** As course_request_shown: an open request the asker can no longer see the course for stays out of sight (CJ15). */
  const courseRequestShown = (r: DemoCourseJoinRequest) => r.status === 'pending' && !r.withdrawnAt
    && courseById(r.courseId)?.ownerId === state.meId && shareVisibleTo('course', r.courseId, r.userId)
  const recentlyDeclinedCourse = (r: DemoCourseJoinRequest) => r.status === 'declined' && !!r.decidedAt && Date.parse(r.decidedAt) > now().getTime() - JOIN_LIMITS.declineDays * DAY
  const looksCourseRequested = (r: DemoCourseJoinRequest | undefined) => !!r && !r.withdrawnAt && (r.status === 'pending' || recentlyDeclinedCourse(r))
  /** As course_follow_trail: the follower follows a trail they see, once per course follow. */
  const courseFollowTrail = (userId: string, courseId: string, trackId: string) => {
    const t = trackById(trackId)
    if (!t || t.ownerId === userId || !shareVisibleTo('track', trackId, userId) || !shareVisibleTo('course', courseId, userId)) return
    if (state.courseFollowTrails.some(r => r.userId === userId && r.courseId === courseId && r.trackId === trackId)) return
    const had = state.follows.some(f => f.userId === userId && f.trackId === trackId)
    state.courseFollowTrails.push({ userId, courseId, trackId, followed: !had })
    if (!had) {
      // No per-trail notification: the owner hears about the course (CJ4).
      state.follows.push({ userId, trackId })
      state.activities.push({ id: newId('a'), type: 'track_followed', actorId: userId, trackId, milestoneId: null, createdAt: now().toISOString() })
    }
  }

  const myBuilds = () => (state.builds ?? []).filter(b => b.userId === state.meId)
  const toBuild = (b: DemoBuild): AiBuild => {
    const t = b.trackId ? trackById(b.trackId) : undefined
    return { ...clone(b), trackPath: t ? pathOfTrack(t) : null, files: [] }
  }

  const repo: DemoRepository = {
    mode: 'demo',

    reset() {
      state = buildDemoState(opts.files, now())
      persist()
    },

    /** Demo only (C20): see the demo as another person, to play both sides of a shared trail. */
    switchUser(id) {
      if (!state.profiles.some(p => p.id === id)) throw new RepoError('not_found')
      state.meId = id
      persist()
    },

    async showcaseCourses() {
      // As the anonymous read: public courses, and in them only public, non-archived trails (K2).
      return state.courses.filter(c => c.visibility === 'public' && c.ownerId !== state.meId)
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
        .flatMap((c): PublicShowcaseCourse[] => {
          const trails = c.trackIds.map(trackById).filter((t): t is StoredTrack => !!t && t.visibility === 'public' && !t.archived).map(summary)
          const { done, total } = courseProgress(trails)
          const o = profileOf(c.ownerId)
          return total > 0
            ? [{ kind: 'course', id: c.id, slug: c.slug, title: c.title, emoji: c.emoji, color: c.color, trailCount: trails.length, done, total, owner: { handle: o.handle, displayName: o.displayName, avatarUrl: o.avatarUrl } }]
            : []
        })
    },

    async me() {
      return clone(me())
    },

    async updateProfile(patch) {
      const p = me()
      if (patch.handle !== undefined) {
        const handle = patch.handle.toLowerCase()
        if (!/^[a-z0-9_]{3,20}$/.test(handle)) throw new RepoError('invalid', 'handle')
        if (state.profiles.some(x => x.id !== p.id && x.handle === handle)) throw new RepoError('handle_taken')
        // Mirrors the profiles_handle_history trigger.
        if (handle !== p.handle) {
          state.handleHistory = state.handleHistory.filter(h => h.handle !== p.handle)
          state.handleHistory.push({ handle: p.handle, profileId: p.id })
        }
        state.handleHistory = state.handleHistory.filter(h => h.handle !== handle)
        p.handle = handle
      }
      if (patch.displayName !== undefined) p.displayName = patch.displayName?.trim() || null
      if (patch.locale !== undefined) p.locale = patch.locale as Locale
      if (patch.onboarded) p.onboarded = true
      persist()
      return clone(p)
    },

    async myCompletionsSince(since) {
      const from = since.toISOString()
      const shared = state.collabProgress.filter(r => r.userId === state.meId).map(r => r.completedAt)
      return [...state.tracks.filter(t => t.ownerId === state.meId).flatMap(milestonesOf).map(m => m.completedAt), ...shared]
        .filter((c): c is string => !!c && c >= from)
    },

    async listMyTracks() {
      return state.tracks.filter(t => t.ownerId === state.meId)
        .map(summary)
        .sort((a, b) => (b.lastCompletedAt ?? b.createdAt).localeCompare(a.lastCompletedAt ?? a.createdAt))
    },

    async getTrack(id) {
      const t = trackById(id)
      if (!t || !canView(t)) return null
      const followers = state.follows.filter(f => f.trackId === id).map(f => clone(profileOf(f.userId)))
      const ms = milestonesOf(t)
      const recentEvidence = state.evidences
        .filter(e => ms.some(m => m.id === e.milestoneId))
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        .slice(0, 5)
        .map(e => ({ ...clone(e), milestoneTitle: ms.find(m => m.id === e.milestoneId)!.title }))
      const counts = new Map<string, number>()
      for (const e of state.evidences) counts.set(e.milestoneId, (counts.get(e.milestoneId) ?? 0) + 1)
      if (t.ownerId !== state.meId && isCollaborator(t.id)) {
        const own = state.collabProgress.filter(r => r.trackId === t.id && r.userId === state.meId)
        const detail = overlayOwnProgress({ ...summary(t), phases: clone([...t.phases].sort((a, b) => a.position - b.position).map(p => ({ ...p, milestones: [...p.milestones].sort((a, b) => a.position - b.position) }))) }, own.map(ownOf))
        return {
          ...detail,
          followers,
          isFollowing: state.follows.some(f => f.trackId === id && f.userId === state.meId),
          isOwner: false,
          isCollaborator: true,
          recentEvidence: own.filter(r => r.evidenceKind).sort((a, b) => b.completedAt.localeCompare(a.completedAt)).slice(0, 5)
            .map(r => ({ ...collabEvidence(r), milestoneTitle: ms.find(m => m.id === r.milestoneId)?.title ?? '' })),
        } satisfies TrackDetail
      }
      return {
        ...summary(t),
        phases: clone([...t.phases].sort((a, b) => a.position - b.position)
          .map(p => ({
            ...p,
            milestones: [...p.milestones].sort((a, b) => a.position - b.position)
              .map(m => ({ ...m, evidenceCount: counts.get(m.id) ?? 0 })),
          }))),
        followers,
        isFollowing: state.follows.some(f => f.trackId === id && f.userId === state.meId),
        isOwner: t.ownerId === state.meId,
        isCollaborator: false,
        recentEvidence,
      } satisfies TrackDetail
    },

    async resolveTrack(handle, slug) {
      const h = handle.toLowerCase()
      const s = slug.toLowerCase()
      const owner = state.profiles.find(p => p.handle === h)
        ?? state.profiles.find(p => p.id === state.handleHistory.find(x => x.handle === h)?.profileId)
      if (!owner) return null
      // Same order as resolve_track: the exposed trail with that slug, then the history
      // (exposed or mine), then my own hidden trail. Someone else's hidden trail never
      // matches nor shadows anything (U4, U5).
      const mineOrExposed = (x: StoredTrack | undefined) => x && (exposed(x) || x.ownerId === state.meId) ? x : undefined
      const t = state.tracks.find(x => x.ownerId === owner.id && x.slug === s && exposed(x))
        ?? mineOrExposed(trackById(state.slugHistory.find(x => x.ownerId === owner.id && x.slug === s)?.trackId ?? ''))
        ?? state.tracks.find(x => x.ownerId === owner.id && x.slug === s && x.ownerId === state.meId)
      if (!t) return null
      return { id: t.id, handle: owner.handle, slug: t.slug }
    },

    async trackPath(id) {
      const t = trackById(id)
      return t && canView(t) ? pathOfTrack(t) : null
    },

    async createTrack(input) {
      validate(input)
      const id = newId('t')
      const at = now().toISOString()
      const track: StoredTrack = {
        id,
        ownerId: state.meId,
        title: input.title.trim(),
        goal: input.goal?.trim() || null,
        shareText: input.shareText?.trim() || null,
        emoji: input.emoji || '🎯',
        color: input.color,
        targetDate: input.targetDate,
        visibility: input.visibility,
        sourceTrackId: null,
        copiesCount: 0,
        createdAt: at,
        slug: '',
        archived: false,
        phases: input.phases.map((p, pi) => {
          const phaseId = newId('p')
          return {
            id: phaseId,
            title: p.title.trim(),
            position: pi,
            milestones: p.milestones.map((m, mi) => ({
              id: newId('m'), phaseId, title: m.title.trim(), tag: m.tag, position: mi,
              dueDate: m.dueDate, completedAt: m.completedAt ?? null, timeSpentMinutes: null, evidenceCount: 0,
              ...content(m),
            })),
          }
        }),
      }
      setSlug(track, null)
      state.tracks.push(track)
      for (const m of milestonesOf(track).filter(x => x.completedAt)) recordCompletion(track, m)
      syncCompleted(track)
      persist()
      return id
    },

    async updateTrack(id, input) {
      validate(input)
      const t = trackById(id)
      if (!t || t.ownerId !== state.meId) throw new RepoError('not_found')
      const existing = new Map(milestonesOf(t).map(m => [m.id, m]))
      const phaseIds = new Set(t.phases.map(p => p.id))
      const previous = { title: t.title, exposed: exposed(t) }
      t.title = input.title.trim()
      t.goal = input.goal?.trim() || null
      t.shareText = input.shareText?.trim() || null
      t.emoji = input.emoji || '🎯'
      t.color = input.color
      t.targetDate = input.targetDate
      t.visibility = input.visibility
      setSlug(t, previous)
      const kept = new Set<string>()
      t.phases = input.phases.map((p, pi) => {
        if (p.id && !phaseIds.has(p.id)) throw new RepoError('invalid', 'phase')
        const phaseId = p.id ?? newId('p')
        return {
          id: phaseId,
          title: p.title.trim(),
          position: pi,
          milestones: p.milestones.map((m, mi) => {
            const prev = m.id ? existing.get(m.id) : undefined
            if (m.id && !prev) throw new RepoError('invalid', 'milestone')
            if (prev) kept.add(prev.id)
            return {
              id: prev?.id ?? newId('m'),
              phaseId,
              title: m.title.trim(),
              tag: m.tag,
              position: mi,
              dueDate: m.dueDate,
              completedAt: prev ? prev.completedAt : (m.completedAt ?? null),
              timeSpentMinutes: prev?.timeSpentMinutes ?? null,
              evidenceCount: 0,
              ...content(m, prev),
            }
          }),
        }
      })
      // New milestones that arrive already done get their activity, as the insert trigger does.
      for (const m of milestonesOf(t).filter(x => x.completedAt && !existing.has(x.id))) recordCompletion(t, m)
      const removed = [...existing.keys()].filter(k => !kept.has(k))
      dropActivities(a => a.milestoneId !== null && removed.includes(a.milestoneId))
      state.evidences = state.evidences.filter(e => !removed.includes(e.milestoneId))
      // As the foreign keys: progress goes with its milestone; a suggestion loses its target (set null).
      state.collabProgress = state.collabProgress.filter(r => !removed.includes(r.milestoneId))
      const phasesNow = new Set(t.phases.map(p => p.id))
      for (const sg of state.suggestions.filter(x => x.trackId === t.id)) {
        if (sg.milestoneId && removed.includes(sg.milestoneId)) sg.milestoneId = null
        if (sg.phaseId && !phasesNow.has(sg.phaseId)) sg.phaseId = null
      }
      syncCompleted(t)
      persist()
    },

    async deleteTrack(id) {
      const t = trackById(id)
      if (!t || t.ownerId !== state.meId) throw new RepoError('not_found')
      const ms = new Set(milestonesOf(t).map(m => m.id))
      state.tracks = state.tracks.filter(x => x.id !== id)
      state.slugHistory = state.slugHistory.filter(h => h.trackId !== id)
      state.follows = state.follows.filter(f => f.trackId !== id)
      state.evidences = state.evidences.filter(e => !ms.has(e.milestoneId))
      state.collaborators = state.collaborators.filter(c => c.trackId !== id)
      state.suggestions = state.suggestions.filter(x => x.trackId !== id)
      state.collabProgress = state.collabProgress.filter(r => r.trackId !== id)
      state.joinRequests = state.joinRequests.filter(r => r.trackId !== id)
      state.joinChoices = state.joinChoices.filter(c => c.trackId !== id)
      // As course_tracks on delete cascade (K6): out of every course; the courses stay.
      for (const c of state.courses) c.trackIds = c.trackIds.filter(x => x !== id)
      dropActivities(a => a.trackId === id)
      for (const other of state.tracks) if (other.sourceTrackId === id) other.sourceTrackId = null
      // As ai_builds.track_id on delete set null: the build is open again (B11).
      for (const b of state.builds ?? []) {
        if (b.trackId === id) {
          b.trackId = null
          b.linkedAt = null
        }
      }
      persist()
    },

    async completeMilestone(milestoneId, input) {
      const { track, milestone } = ownedMilestone(milestoneId)
      const minutes = input?.timeSpentMinutes
      if (minutes != null && !(Number.isInteger(minutes) && minutes >= 0 && minutes <= 100_000)) throw new RepoError('invalid', 'minutes')
      if (input?.completedAt && new Date(input.completedAt).getTime() > now().getTime() + DAY) throw new RepoError('invalid', 'completed_at')
      if (milestone.completedAt) return
      milestone.completedAt = input?.completedAt ?? now().toISOString()
      milestone.timeSpentMinutes = input?.timeSpentMinutes ?? null
      const ev = input?.evidence
      if (ev) {
        state.evidences.push({
          id: newId('e'),
          milestoneId,
          kind: ev.kind,
          url: ev.url?.trim() || null,
          body: ev.body?.trim() || null,
          learned: ev.learned?.trim() || null,
          fileName: ev.file?.name ?? null,
          hasFile: false,
          createdAt: milestone.completedAt,
        })
      }
      recordCompletion(track, milestone)
      syncCompleted(track)
      persist()
    },

    async reopenMilestone(milestoneId) {
      const { track, milestone } = ownedMilestone(milestoneId)
      if (!milestone.completedAt) return
      milestone.completedAt = null
      milestone.timeSpentMinutes = null
      state.evidences = state.evidences.filter(e => e.milestoneId !== milestoneId)
      // Only the owner's completion: a collaborator's on the same milestone stays (C10).
      dropActivities(a => a.type === 'milestone_completed' && a.milestoneId === milestoneId && a.actorId === track.ownerId)
      syncCompleted(track)
      persist()
    },

    async setFollowing(trackId, following) {
      const t = trackById(trackId)
      if (!t || !canView(t)) throw new RepoError('not_found')
      const has = state.follows.some(f => f.trackId === trackId && f.userId === state.meId)
      if (following && !has) {
        state.follows.push({ userId: state.meId, trackId })
        state.activities.push({ id: newId('a'), type: 'track_followed', actorId: state.meId, trackId, milestoneId: null, createdAt: now().toISOString() })
        notify(t.ownerId, 'track_followed', state.meId, `follow:${trackId}`, COLLAPSE, { trackId })
      }
      if (!following && has) {
        // A trail unfollowed on its own is no longer the course's to take back (CJ3).
        for (const r of state.courseFollowTrails) if (r.userId === state.meId && r.trackId === trackId) r.followed = false
        retract('track_followed', `follow:${trackId}`, state.meId)
        state.follows = state.follows.filter(f => !(f.trackId === trackId && f.userId === state.meId))
        dropActivities(a => a.type === 'track_followed' && a.trackId === trackId && a.actorId === state.meId)
      }
      persist()
    },

    async explore({ search, filter = 'popular' }) {
      const q = search?.trim().toLowerCase()
      let list = state.tracks.filter(t => t.visibility !== 'private' && canView(t))
      if (filter === 'friends') list = list.filter(t => t.ownerId !== state.meId && areFriends(t.ownerId, state.meId))
      // Same rule as the Supabase query: title or goal.
      if (q) list = list.filter(t => [t.title, t.goal ?? ''].some(s => s.toLowerCase().includes(q)))
      const out = list.map(summary)
      if (filter === 'recent') out.sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      else out.sort((a, b) => b.copiesCount - a.copiesCount || a.title.localeCompare(b.title))
      return out.slice(0, 60)
    },

    async copyTrack(id) {
      const src = trackById(id)
      if (!src || !canView(src)) throw new RepoError('not_found')
      const newTrackId = newId('t')
      // Popularity counts people: only my first copy of a trail counts (as in copy_track).
      const first = !state.tracks.some(t => t.ownerId === state.meId && t.sourceTrackId === src.id)
      const copy: StoredTrack = {
        ...clone(src),
        id: newTrackId,
        ownerId: state.meId,
        targetDate: null,
        visibility: 'private',
        sourceTrackId: src.id,
        copiesCount: 0,
        createdAt: now().toISOString(),
        archived: false,
        phases: src.phases.map((p) => {
          const phaseId = newId('p')
          return {
            ...clone(p),
            id: phaseId,
            milestones: p.milestones.map(m => ({ ...clone(m), id: newId('m'), phaseId, completedAt: null, timeSpentMinutes: null, dueDate: null, evidenceCount: 0 })),
          }
        }),
      }
      setSlug(copy, null)
      state.tracks.push(copy)
      if (first) {
        src.copiesCount += 1
        notify(src.ownerId, 'track_copied', state.meId, `copy:${src.id}`, COLLAPSE, { trackId: src.id })
      }
      persist()
      return newTrackId
    },

    async friends(): Promise<Friends> {
      const accepted: Profile[] = []
      const incoming: Profile[] = []
      const outgoing: Profile[] = []
      for (const f of state.friendships) {
        if (f.requesterId !== state.meId && f.addresseeId !== state.meId) continue
        const other = profileOf(f.requesterId === state.meId ? f.addresseeId : f.requesterId)
        if (f.status === 'accepted') accepted.push(clone(other))
        else if (f.addresseeId === state.meId) incoming.push(clone(other))
        else outgoing.push(clone(other))
      }
      return { friends: accepted, incoming, outgoing }
    },

    async searchProfiles(query) {
      const q = query.trim().toLowerCase().replace(/^@/, '')
      if (!q) return []
      return state.profiles
        .filter(p => p.id !== state.meId && (p.handle.includes(q) || (p.displayName ?? '').toLowerCase().includes(q)))
        .slice(0, 10)
        .map(clone)
    },

    async requestFriend(userId) {
      if (userId === state.meId || !state.profiles.some(p => p.id === userId)) throw new RepoError('invalid')
      const existing = state.friendships.find(f => (f.requesterId === userId && f.addresseeId === state.meId) || (f.requesterId === state.meId && f.addresseeId === userId))
      if (existing) {
        if (existing.status === 'pending' && existing.addresseeId === state.meId) {
          existing.status = 'accepted'
          friendAccepted(userId, state.meId)
        }
      }
      else {
        state.friendships.push({ requesterId: state.meId, addresseeId: userId, status: 'pending' })
        notify(userId, 'friend_request', state.meId, `friend:${state.meId}`, 7 * DAY)
      }
      persist()
    },

    async respondFriend(userId, accept) {
      const f = state.friendships.find(x => x.requesterId === userId && x.addresseeId === state.meId && x.status === 'pending')
      if (!f) throw new RepoError('not_found')
      if (accept) {
        f.status = 'accepted'
        friendAccepted(userId, state.meId)
      }
      else {
        state.friendships = state.friendships.filter(x => x !== f)
        dropNotifications(state.meId, 'friend_request', `friend:${userId}`)
      }
      persist()
    },

    async cancelRequest(userId) {
      const f = state.friendships.find(x => x.requesterId === state.meId && x.addresseeId === userId && x.status === 'pending')
      if (!f) throw new RepoError('not_found')
      state.friendships = state.friendships.filter(x => x !== f)
      dropNotifications(userId, 'friend_request', `friend:${state.meId}`)
      persist()
    },

    async removeFriend(userId) {
      state.friendships = state.friendships.filter(f => !((f.requesterId === userId && f.addresseeId === state.meId) || (f.requesterId === state.meId && f.addresseeId === userId)))
      persist()
    },

    async feed() {
      return state.activities
        .filter((a) => {
          const t = trackById(a.trackId)
          if (!t) return false
          return canSeeActivity(a, t)
        })
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        .slice(0, 50)
        .map((a): FeedItem => {
          const t = trackById(a.trackId)!
          const kudos = state.kudos.filter(k => k.activityId === a.id)
          return {
            id: a.id,
            type: a.type,
            actor: clone(profileOf(a.actorId)),
            track: {
              id: t.id, title: t.title, emoji: t.emoji, color: t.color, slug: t.slug, visibility: t.visibility,
              archived: t.archived, ownerHandle: profileOf(t.ownerId).handle,
            },
            milestoneTitle: a.milestoneId ? (findMilestone(a.milestoneId)?.milestone.title ?? null) : null,
            createdAt: a.createdAt,
            kudosCount: kudos.length,
            kudosByMe: kudos.some(k => k.userId === state.meId),
          }
        })
    },

    async setKudos(activityId, on) {
      const a = state.activities.find(x => x.id === activityId)
      const t = a && trackById(a.trackId)
      // Whoever sees the item cheers it (can_view_activity): friends, and fellow members of the trail.
      if (!a || !t || !canSeeActivity(a, t)) throw new RepoError('not_found')
      if (a.actorId === state.meId) throw new RepoError('forbidden')
      const has = state.kudos.some(k => k.activityId === activityId && k.userId === state.meId)
      if (on && !has) {
        state.kudos.push({ activityId, userId: state.meId })
        notify(a.actorId, 'kudos', state.meId, `kudos:${a.id}`, COLLAPSE, { trackId: a.trackId, milestoneId: a.milestoneId, activityId: a.id })
      }
      if (!on && has) {
        state.kudos = state.kudos.filter(k => !(k.activityId === activityId && k.userId === state.meId))
        retract('kudos', `kudos:${a.id}`, state.meId)
      }
      persist()
    },

    async profile(handle) {
      const p = state.profiles.find(x => x.handle === handle.toLowerCase())
      if (!p) return null
      let friendState: FriendState = 'none'
      if (p.id === state.meId) friendState = 'self'
      else if (areFriends(p.id, state.meId)) friendState = 'friends'
      else {
        const f = state.friendships.find(x => (x.requesterId === p.id && x.addresseeId === state.meId) || (x.requesterId === state.meId && x.addresseeId === p.id))
        if (f) friendState = f.requesterId === state.meId ? 'outgoing' : 'incoming'
      }
      const visible = state.tracks.filter(t => t.ownerId === p.id && canView(t))
      const ms = visible.flatMap(milestonesOf)
      const ids = new Set(ms.map(m => m.id))
      const ev = state.evidences.filter(e => ids.has(e.milestoneId))
      const summaries = visible.map(summary)
      return {
        profile: clone(p),
        friendState,
        completedAt: ms.map(m => m.completedAt).filter((x): x is string => !!x),
        evidenceCount: ev.length,
        certificateCount: ev.filter(e => e.kind === 'certificate').length,
        activeTracks: summaries.filter(s => s.done < s.total).length,
        finishedTracks: summaries.filter(s => s.total > 0 && s.done === s.total).length,
        tracks: summaries,
      } satisfies ProfileDetail
    },

    // ---- Collaborative trails: the same rules as the RPCs of 20261210000900 ----
    async collaboration(trackId) {
      const t = trackById(trackId)
      if (!t || !isMember(t)) return null
      const role = t.ownerId === state.meId ? 'owner' as const : 'collaborator' as const
      const total = milestonesOf(t).length
      const doneBy = (userId: string) => userId === t.ownerId
        ? milestonesOf(t).filter(m => m.completedAt).length
        : state.collabProgress.filter(r => r.trackId === t.id && r.userId === userId).length
      const rows = state.collaborators.filter(c => c.trackId === t.id && (role === 'owner' || c.status === 'accepted'))
      const members: CollabMember[] = [
        { profile: clone(profileOf(t.ownerId)), role: 'owner', status: 'accepted', done: doneBy(t.ownerId), total },
        ...rows.map(c => ({ profile: clone(profileOf(c.userId)), role: 'collaborator' as const, status: c.status, done: c.status === 'accepted' ? doneBy(c.userId) : 0, total })),
      ]
      const visible = state.suggestions.filter(x => x.trackId === t.id && (role === 'owner' || x.authorId === state.meId))
      const pending = visible.filter(x => x.status === 'pending').sort((a, b) => a.createdAt.localeCompare(b.createdAt))
      const decided = visible.filter(x => x.status !== 'pending').sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, role === 'owner' ? 10 : 100)
      const suggestions: Suggestion[] = [...pending, ...decided].map(x => ({
        id: x.id, trackId: x.trackId, kind: x.kind, author: clone(profileOf(x.authorId)), phaseId: x.phaseId, milestoneId: x.milestoneId,
        payload: clone(x.payload), appliedPayload: x.appliedPayload ? clone(x.appliedPayload) : null, message: x.message,
        status: x.status, createdAt: x.createdAt, decidedAt: x.decidedAt,
      }))
      const requests: JoinRequest[] = role === 'owner'
        ? openRequests(t.id).sort((a, b) => a.askedAt.localeCompare(b.askedAt))
            .map(r => ({ profile: clone(profileOf(r.userId)), askedAt: r.askedAt, friends: areFriends(state.meId, r.userId) }))
        : []
      return { role, members, suggestions, requests }
    },

    async inviteCollaborator(trackId, userId) {
      const t = trackById(trackId)
      if (!t || t.ownerId !== state.meId) throw new RepoError('not_found')
      if (userId === state.meId) throw new RepoError('invalid', 'self')
      if (state.collaborators.some(c => c.trackId === trackId && c.userId === userId)) return
      if (!areFriends(state.meId, userId)) throw new RepoError('forbidden', 'only friends')
      if (state.collaborators.filter(c => c.trackId === trackId).length >= COLLAB_LIMITS.members) throw new RepoError('invalid', 'members')
      state.collaborators.push({ trackId, userId, invitedBy: state.meId, status: 'pending', createdAt: now().toISOString() })
      notify(userId, 'collab_invite', state.meId, `invite:${trackId}`, 30 * DAY, { trackId })
      persist()
    },

    async removeCollaborator(trackId, userId) {
      const t = trackById(trackId)
      if (!t || (t.ownerId !== state.meId && userId !== state.meId) || !state.collaborators.some(c => c.trackId === trackId && c.userId === userId)) {
        throw new RepoError('not_found')
      }
      dropMember(trackId, userId)
      persist()
    },

    async endCollaboration(trackId) {
      const t = trackById(trackId)
      if (!t || t.ownerId !== state.meId) throw new RepoError('not_found')
      for (const c of state.collaborators.filter(x => x.trackId === trackId)) dropMember(trackId, c.userId)
      state.suggestions = state.suggestions.filter(x => !(x.trackId === trackId && x.status === 'pending'))
      persist()
    },

    async myInvites() {
      return state.collaborators.filter(c => c.userId === state.meId && c.status === 'pending')
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        .flatMap((c) => {
          const t = trackById(c.trackId)
          if (!t) return []
          const o = profileOf(t.ownerId)
          return [{ trackId: t.id, title: t.title, emoji: t.emoji, color: t.color, owner: { handle: o.handle, displayName: o.displayName, avatarUrl: o.avatarUrl }, invitedAt: c.createdAt }]
        })
    },

    async respondInvite(trackId, accept) {
      const c = state.collaborators.find(x => x.trackId === trackId && x.userId === state.meId && x.status === 'pending')
      const t = trackById(trackId)
      if (!c || !t) throw new RepoError('not_found')
      if (!accept) {
        state.collaborators = state.collaborators.filter(x => x !== c)
        dropNotifications(state.meId, 'collab_invite', `invite:${trackId}`)
      }
      else {
        if (!areFriends(t.ownerId, state.meId)) throw new RepoError('forbidden', 'only friends')
        c.status = 'accepted'
        readNotifications(n => n.recipientId === state.meId && n.kind === 'collab_invite' && n.groupKey === `invite:${trackId}`)
        // As the join_request_settled trigger: a request is gone once the person is in.
        state.joinRequests = state.joinRequests.filter(r => !(r.trackId === trackId && r.userId === state.meId))
      }
      persist()
    },

    async listSharedTracks() {
      return state.tracks.filter(t => t.ownerId !== state.meId && !t.archived && isCollaborator(t.id))
        .map((t) => {
          const own = state.collabProgress.filter(r => r.trackId === t.id && r.userId === state.meId)
          const { phases: _phases, ...mine } = overlayOwnProgress({ ...summary(t), phases: clone(t.phases) }, own.map(ownOf))
          return mine
        })
        .sort((a, b) => (b.lastCompletedAt ?? b.createdAt).localeCompare(a.lastCompletedAt ?? a.createdAt))
    },

    async suggestChange(trackId, input) {
      const t = trackById(trackId)
      if (!t || t.ownerId === state.meId || !isCollaborator(trackId)) throw new RepoError('not_found')
      const payload = normalizeSuggestion(input.kind, input.payload)
      const issue = suggestionIssue(input.kind, payload, input.message)
      if (issue) throw new RepoError('invalid', issue)
      const phaseId = input.kind === 'add_milestone' ? (input.phaseId ?? null) : null
      const milestoneId = input.kind === 'edit_milestone' ? (input.milestoneId ?? null) : null
      if (input.kind === 'add_milestone' && !t.phases.some(p => p.id === phaseId)) throw new RepoError('not_found', 'phase')
      if (input.kind === 'edit_milestone' && !milestonesOf(t).some(m => m.id === milestoneId)) throw new RepoError('not_found', 'milestone')
      if (state.suggestions.filter(x => x.trackId === trackId && x.status === 'pending').length >= COLLAB_LIMITS.pendingSuggestions) {
        throw new RepoError('invalid', 'pending_suggestions')
      }
      const id = newId('s')
      state.suggestions.push({
        id, trackId, kind: input.kind, authorId: state.meId, phaseId, milestoneId, payload, appliedPayload: null,
        message: input.message?.trim() || null, status: 'pending', decidedBy: null, decidedAt: null, createdAt: now().toISOString(),
      })
      notify(t.ownerId, 'suggestion_received', state.meId, `suggestion:${id}`, null, { trackId, milestoneId, suggestionId: id })
      persist()
      return id
    },

    async withdrawSuggestion(id) {
      const x = state.suggestions.find(s => s.id === id && s.authorId === state.meId && s.status === 'pending')
      if (!x || !isCollaborator(x.trackId)) throw new RepoError('not_found')
      state.suggestions = state.suggestions.filter(s => s !== x)
      persist()
    },

    async decideSuggestion(id, accept, edited) {
      const x = state.suggestions.find(s => s.id === id)
      const t = x && trackById(x.trackId)
      if (!x || !t || t.ownerId !== state.meId) throw new RepoError('not_found')
      if (x.status !== 'pending') throw new RepoError('invalid', 'decided')
      const at = now().toISOString()
      const told = (kind: NotificationKind) => {
        readNotifications(n => n.suggestionId === x.id && n.kind === 'suggestion_received')
        notify(x.authorId, kind, state.meId, `decided:${x.id}`, null, { trackId: x.trackId, milestoneId: x.milestoneId, suggestionId: x.id })
      }
      if (!accept) {
        Object.assign(x, { status: 'rejected', decidedBy: state.meId, decidedAt: at })
        told('suggestion_declined')
        persist()
        return
      }
      const v = edited ? normalizeSuggestion(x.kind, edited) : x.payload
      const issue = suggestionIssue(x.kind, v)
      if (issue) throw new RepoError('invalid', issue)
      if (x.kind === 'add_phase') {
        if (t.phases.length >= LIMITS.phases) throw new RepoError('invalid', 'phases')
        t.phases.push({ id: newId('p'), title: v.title!.trim(), position: Math.max(-1, ...t.phases.map(p => p.position)) + 1, milestones: [] })
      }
      else if (x.kind === 'add_milestone') {
        const phase = t.phases.find(p => p.id === x.phaseId)
        if (!phase) throw new RepoError('not_found', 'the phase of this suggestion no longer exists')
        if (milestonesOf(t).length >= LIMITS.milestones) throw new RepoError('invalid', 'milestones')
        phase.milestones.push({
          id: newId('m'), phaseId: phase.id, title: v.title!.trim(), tag: v.tag?.trim() || null,
          position: Math.max(-1, ...phase.milestones.map(m => m.position)) + 1,
          dueDate: null, completedAt: null, timeSpentMinutes: null, evidenceCount: 0,
          notes: normalizeNotes(v.notes), practice: v.practice?.trim() || null, doneWhen: v.doneWhen?.trim() || null,
          resources: clone(v.resources ?? []),
        })
        // Adding an open milestone can make a finished trail unfinished, as the insert trigger does.
        syncCompleted(t)
      }
      else {
        const m = milestonesOf(t).find(y => y.id === x.milestoneId)
        if (!m) throw new RepoError('not_found', 'the milestone of this suggestion no longer exists')
        if (v.title !== undefined) m.title = v.title!.trim()
        if (v.tag !== undefined) m.tag = v.tag?.trim() || null
        if (v.notes !== undefined) m.notes = normalizeNotes(v.notes)
        if (v.practice !== undefined) m.practice = v.practice?.trim() || null
        if (v.doneWhen !== undefined) m.doneWhen = v.doneWhen?.trim() || null
        if (v.resources !== undefined) m.resources = clone(v.resources ?? [])
      }
      Object.assign(x, { status: 'accepted', appliedPayload: edited ? clone(v) : null, decidedBy: state.meId, decidedAt: at })
      told('suggestion_accepted')
      persist()
    },

    async completeSharedMilestone(milestoneId, input) {
      const found = findMilestone(milestoneId)
      if (!found || found.track.ownerId === state.meId || !isCollaborator(found.track.id)) throw new RepoError('not_found')
      const ev = input?.evidence
      if (ev && ev.kind !== 'link' && ev.kind !== 'note') throw new RepoError('invalid', 'evidence_kind')
      if (ev?.kind === 'link' && !/^https?:\/\/\S+$/i.test(ev.url?.trim() ?? '')) throw new RepoError('invalid', 'url')
      if (ev?.kind === 'note' && !ev.body?.trim()) throw new RepoError('invalid', 'note')
      const minutes = input?.timeSpentMinutes
      if (minutes != null && !(Number.isInteger(minutes) && minutes >= 0 && minutes <= 100_000)) throw new RepoError('invalid', 'minutes')
      if (input?.completedAt && new Date(input.completedAt).getTime() > now().getTime() + DAY) throw new RepoError('invalid', 'completed_at')
      if (state.collabProgress.some(r => r.milestoneId === milestoneId && r.userId === state.meId)) return
      const at = input?.completedAt ?? now().toISOString()
      state.collabProgress.push({
        trackId: found.track.id, milestoneId, userId: state.meId, completedAt: at, timeSpentMinutes: minutes ?? null,
        evidenceKind: ev ? ev.kind as 'link' | 'note' : null,
        evidenceUrl: ev?.kind === 'link' ? (ev.url?.trim() || null) : null,
        evidenceBody: ev ? (ev.body?.trim() || null) : null,
        learned: ev ? (ev.learned?.trim() || null) : null,
      })
      state.activities.push({ id: newId('a'), type: 'milestone_completed', actorId: state.meId, trackId: found.track.id, milestoneId, createdAt: at })
      notify(found.track.ownerId, 'collab_milestone', state.meId, `collab_done:${found.track.id}:${state.meId}`, COLLAPSE, { trackId: found.track.id, milestoneId }, true)
      persist()
    },

    async reopenSharedMilestone(milestoneId) {
      const found = findMilestone(milestoneId)
      if (!found || found.track.ownerId === state.meId || !isCollaborator(found.track.id)) throw new RepoError('not_found')
      state.collabProgress = state.collabProgress.filter(r => !(r.milestoneId === milestoneId && r.userId === state.meId))
      dropActivities(a => a.type === 'milestone_completed' && a.milestoneId === milestoneId && a.actorId === state.meId)
      persist()
    },

    // ---- Notification center (docs/spec-notifications.md) ----

    async notifications(opts = {}) {
      const limit = Math.min(Math.max(opts.limit ?? NOTIFICATION_LIMITS.page, 1), 50)
      const before = opts.before ?? null
      return state.notifications
        .filter(n => n.recipientId === state.meId && notificationAlive(n) && (!opts.unreadOnly || !n.readAt))
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt) || b.id.localeCompare(a.id))
        .filter(n => !before || n.updatedAt < before.at || (n.updatedAt === before.at && n.id < before.id))
        .slice(0, limit)
        .map(toNotification)
    },

    async unreadNotifications() {
      const n = state.notifications.filter(x => x.recipientId === state.meId && !x.readAt && notificationAlive(x)).length
      return Math.min(n, NOTIFICATION_LIMITS.unreadCap)
    },

    async markNotificationsRead(ids) {
      if (ids && ids.length > 100) throw new RepoError('invalid', 'at most 100')
      readNotifications(n => n.recipientId === state.meId && (!ids || ids.includes(n.id)))
      persist()
    },

    // ---- Share a trail or a course (20261211000600_share.sql) ----

    async shareTargets(kind, id) {
      if (!shareVisibleTo(kind, id, state.meId)) return []
      // N26: a non-owner gets friends only for a public item, and never who is a member.
      const owner = shareOwner(kind, id)
      if (!owner && !sharePublic(kind, id)) return []
      return state.profiles
        .filter(p => p.id !== state.meId && areFriends(p.id, state.meId))
        .sort((a, b) => (a.displayName || a.handle).toLowerCase().localeCompare((b.displayName || b.handle).toLowerCase()) || a.handle.localeCompare(b.handle))
        .map(p => ({
          profile: { id: p.id, handle: p.handle, displayName: p.displayName, avatarUrl: p.avatarUrl },
          canSee: shareVisibleTo(kind, id, p.id),
          shared: recentlyShared(kind, id, p.id),
          member: owner && kind === 'track' && isCollaborator(id, p.id),
        }))
    },

    async shareWithFriends(kind, id, recipientIds, message) {
      if (kind !== 'track' && kind !== 'course') throw new RepoError('invalid', 'unknown kind')
      const note = message?.trim() || null
      if (note && [...note].length > SHARE_LIMITS.message) throw new RepoError('invalid', 'message')
      const to = [...new Set(recipientIds)].filter(r => r !== state.meId)
      if (!to.length || to.length > SHARE_LIMITS.perSend) throw new RepoError('invalid', 'recipients')
      if (!shareVisibleTo(kind, id, state.meId)) throw new RepoError('not_found')
      if (!shareOwner(kind, id) && !sharePublic(kind, id)) throw new RepoError('forbidden', 'only the owner')
      if (to.some(r => !areFriends(r, state.meId))) throw new RepoError('forbidden', 'only friends')
      const fresh = to.filter(r => shareVisibleTo(kind, id, r) && !recentlyShared(kind, id, r))
      const hourAgo = now().getTime() - 3_600_000
      const lastHour = (state.shares ?? []).filter(s => s.senderId === state.meId && Date.parse(s.createdAt) > hourAgo).length
      if (lastHour + fresh.length > SHARE_LIMITS.perHour) throw new RepoError('invalid', 'too many shares this hour')
      const at = now().toISOString()
      state.shares ??= []
      for (const r of fresh) {
        state.shares.push({ senderId: state.meId, recipientId: r, kind, itemId: id, createdAt: at })
        state.notifications.push({
          id: newId('n'), recipientId: r, kind: kind === 'track' ? 'track_shared' : 'course_shared', actorIds: [state.meId],
          trackId: kind === 'track' ? id : null, courseId: kind === 'course' ? id : null, milestoneId: null, activityId: null, suggestionId: null,
          groupKey: `share:${kind}:${id}:${state.meId}`, message: note, count: 1, createdAt: at, updatedAt: at, readAt: null,
        })
      }
      persist()
      return fresh.length
    },

    async collabBadges() {
      return {
        invites: state.collaborators.filter(c => c.userId === state.meId && c.status === 'pending').length,
        suggestions: state.suggestions.filter(x => x.status === 'pending' && trackById(x.trackId)?.ownerId === state.meId).length,
        requests: state.joinRequests.filter(r => ownerSees(r) && trackById(r.trackId)?.ownerId === state.meId).length
          + state.courseJoinRequests.filter(courseRequestShown).length,
      }
    },

    // ---- The shared-link choice screen (docs/spec-join.md): the rules of 20261211000300 ----

    async joinOptions(trackId) {
      const t = trackById(trackId)
      if (!t || t.ownerId === state.meId || !canView(t)) return null
      const mine = state.collaborators.find(c => c.trackId === t.id && c.userId === state.meId)
      const copy = state.tracks.filter(x => x.ownerId === state.meId && x.sourceTrackId === t.id).sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0]
      return {
        choice: state.joinChoices.find(c => c.userId === state.meId && c.trackId === t.id)?.choice ?? null,
        following: state.follows.some(f => f.userId === state.meId && f.trackId === t.id),
        copyId: copy?.id ?? null,
        requested: looksRequested(state.joinRequests.find(r => r.trackId === t.id && r.userId === state.meId)),
        invited: mine?.status === 'pending',
        collaborator: mine?.status === 'accepted',
        friends: areFriends(t.ownerId, state.meId),
        full: t.archived || state.collaborators.filter(c => c.trackId === t.id).length >= COLLAB_LIMITS.members,
      }
    },

    async setJoinChoice(trackId, choice) {
      if (!isJoinChoice(choice)) throw new RepoError('invalid', 'unknown choice')
      const t = trackById(trackId)
      if (!t || t.ownerId === state.meId || t.archived || !canView(t)) throw new RepoError('not_found')
      const at = now().toISOString()
      const row = state.joinChoices.find(c => c.userId === state.meId && c.trackId === trackId)
      if (row) Object.assign(row, { choice, chosenAt: at })
      else state.joinChoices.push({ userId: state.meId, trackId, choice, chosenAt: at })
      persist()
    },

    async askToJoin(trackId) {
      const t = trackById(trackId)
      if (!t || t.archived || !canView(t)) throw new RepoError('not_found')
      if (t.ownerId === state.meId) throw new RepoError('invalid', 'own trail')
      const mine = state.collaborators.find(c => c.trackId === t.id && c.userId === state.meId)
      if (mine?.status === 'accepted') return
      if (mine) throw new RepoError('invalid', 'already invited')
      // Every limit first, counting the other trails only, so a declined request answers
      // like a pending one on every path (J20); "open" is what joinOptions shows as requested.
      if (state.collaborators.filter(c => c.trackId === t.id).length >= COLLAB_LIMITS.members) throw new RepoError('invalid', 'members')
      const others = state.joinRequests.filter(r => r.userId === state.meId && r.trackId !== t.id)
      if (others.filter(looksRequested).length >= JOIN_LIMITS.openPerPerson) throw new RepoError('invalid', 'open requests')
      const dayAgo = now().getTime() - DAY
      if (others.filter(r => Date.parse(r.askedAt) > dayAgo).length >= JOIN_LIMITS.perDay) throw new RepoError('invalid', 'today')
      const row = state.joinRequests.find(r => r.trackId === t.id && r.userId === state.meId)
      if (looksRequested(row)) return
      const at = now().toISOString()
      if (row && recentlyDeclined(row)) {
        // Withdrawn after a silent decline: back to "sent", still declined (J5).
        Object.assign(row, { withdrawnAt: null, askedAt: at })
        persist()
        return
      }
      if (row) Object.assign(row, { status: 'pending', askedAt: at, decidedAt: null, withdrawnAt: null })
      else state.joinRequests.push({ trackId: t.id, userId: state.meId, status: 'pending', askedAt: at, decidedAt: null, withdrawnAt: null })
      notify(t.ownerId, 'join_request', state.meId, `join:${t.id}:${state.meId}`, DAY, { trackId: t.id })
      persist()
    },

    async withdrawJoinRequest(trackId) {
      const row = state.joinRequests.find(r => r.trackId === trackId && r.userId === state.meId && !r.withdrawnAt)
      if (!row) return
      row.withdrawnAt = now().toISOString()
      const owner = trackById(trackId)?.ownerId
      if (owner && row.status === 'pending') dropNotifications(owner, 'join_request', `join:${trackId}:${state.meId}`)
      persist()
    },

    async incomingJoinRequests() {
      return state.joinRequests
        .filter(r => ownerSees(r) && trackById(r.trackId)?.ownerId === state.meId)
        .sort((a, b) => a.askedAt.localeCompare(b.askedAt))
        .map((r) => {
          const t = trackById(r.trackId)!
          return { trackId: t.id, trackTitle: t.title, trackEmoji: t.emoji, profile: clone(profileOf(r.userId)), askedAt: r.askedAt, friends: areFriends(state.meId, r.userId) }
        })
    },

    async decideJoinRequest(trackId, userId, accept) {
      const t = trackById(trackId)
      if (!t || t.ownerId !== state.meId) throw new RepoError('not_found')
      if (t.archived) throw new RepoError('invalid', 'archived')
      const row = state.joinRequests.find(r => r.trackId === trackId && r.userId === userId && r.status === 'pending' && !r.withdrawnAt)
      if (!row) throw new RepoError('not_found')
      readNotifications(n => n.recipientId === state.meId && n.kind === 'join_request' && n.groupKey === `join:${trackId}:${userId}`)
      if (!accept) {
        row.status = 'declined'
        row.decidedAt = now().toISOString()
        persist()
        return
      }
      const existing = state.collaborators.find(c => c.trackId === trackId && c.userId === userId)
      if (!existing && state.collaborators.filter(c => c.trackId === trackId).length >= COLLAB_LIMITS.members) throw new RepoError('invalid', 'members')
      // Friends first (J1): a pending request either way becomes accepted; none yet, one is made.
      const pair = state.friendships.find(f => (f.requesterId === userId && f.addresseeId === state.meId) || (f.requesterId === state.meId && f.addresseeId === userId))
      if (pair?.status === 'pending') friendAccepted(pair.requesterId, pair.addresseeId)
      if (pair) pair.status = 'accepted'
      else state.friendships.push({ requesterId: userId, addresseeId: state.meId, status: 'accepted' })
      if (existing) existing.status = 'accepted'
      else state.collaborators.push({ trackId, userId, invitedBy: state.meId, status: 'accepted', createdAt: now().toISOString() })
      readNotifications(n => n.recipientId === userId && n.kind === 'collab_invite' && n.groupKey === `invite:${trackId}`)
      notify(userId, 'join_accepted', state.meId, `joined:${trackId}`, 30 * DAY, { trackId })
      state.joinRequests = state.joinRequests.filter(r => r !== row)
      persist()
    },

    // AI apps connect only to the real backend.
    async aiActivity() {
      return []
    },

    // ---- "Build with AI", second round (docs/spec-ai-builds.md, B16) ----

    async aboutMe() {
      return state.aboutMe?.[state.meId] ?? ''
    },

    async setAboutMe(text) {
      const about = text.trim()
      if ([...about].length > BUILD_LIMITS.aboutMe) throw new RepoError('invalid', 'about_me')
      state.aboutMe = { ...state.aboutMe, [state.meId]: about }
      persist()
    },

    async listBuilds() {
      return myBuilds().sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).map(toBuild)
    },

    async getBuild(id) {
      const b = myBuilds().find(x => x.id === id)
      return b ? toBuild(b) : null
    },

    async saveBuild(input) {
      const goal = input.goal.trim()
      const research = input.research.trim()
      if ([...goal].length > BUILD_LIMITS.goal || [...research].length > BUILD_LIMITS.research) throw new RepoError('invalid', 'size')
      const at = now().toISOString()
      const existing = (state.builds ?? []).find(b => b.id === input.id)
      if (existing) {
        if (existing.userId !== state.meId) throw new RepoError('forbidden')
        existing.goal = goal
        existing.research = research
        existing.updatedAt = at
      }
      else {
        if (myBuilds().length >= BUILD_LIMITS.builds) throw new RepoError('invalid', 'builds')
        state.builds = [...(state.builds ?? []), { id: input.id, userId: state.meId, goal, research, trackId: null, linkedAt: null, createdAt: at, updatedAt: at }]
      }
      persist()
    },

    async deleteBuild(id) {
      if (!myBuilds().some(b => b.id === id)) throw new RepoError('not_found')
      state.builds = (state.builds ?? []).filter(b => b.id !== id)
      persist()
    },

    // Files need real storage; the demo keeps the flow without them (B16).
    async addBuildFile() {
      throw new RepoError('forbidden', 'demo_files')
    },
    async removeBuildFile() {
      throw new RepoError('not_found')
    },
    async buildFileUrl() {
      throw new RepoError('not_found')
    },

    async linkBuild(buildId, trackId) {
      const t = trackById(trackId)
      if (!t || t.ownerId !== state.meId) throw new RepoError('not_found', 'trail not found')
      const b = myBuilds().find(x => x.id === buildId)
      if (!b) throw new RepoError('not_found', 'build not found')
      if (b.trackId && b.trackId !== trackId && trackById(b.trackId)) throw new RepoError('invalid', 'already linked')
      if (b.trackId !== trackId) {
        b.trackId = trackId
        b.linkedAt = now().toISOString()
        b.updatedAt = b.linkedAt
      }
      persist()
    },

    async unlinkBuild(buildId) {
      const b = myBuilds().find(x => x.id === buildId)
      if (!b) throw new RepoError('not_found', 'build not found')
      b.trackId = null
      b.linkedAt = null
      b.updatedAt = now().toISOString()
      persist()
    },

    async listMyCourses() {
      return state.courses.filter(c => c.ownerId === state.meId)
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
        .map(toCourse)
        .map(({ trails: _trails, isOwner: _owner, ...c }) => c)
    },

    async getCourse(id) {
      const c = courseById(id)
      return c && canViewCourse(c) ? toCourse(c) : null
    },

    async resolveCourse(handle, slug) {
      const h = handle.toLowerCase()
      const s = slug.toLowerCase()
      const owner = state.profiles.find(p => p.handle === h)
        ?? state.profiles.find(p => p.id === state.handleHistory.find(x => x.handle === h)?.profileId)
      if (!owner) return null
      // Same order as resolve_course: public course, history (public or mine), my hidden one.
      const mineOrPublic = (c: DemoCourse | undefined) => c && (c.visibility === 'public' || c.ownerId === state.meId) ? c : undefined
      const c = state.courses.find(x => x.ownerId === owner.id && x.slug === s && x.visibility === 'public')
        ?? mineOrPublic(courseById(state.courseSlugHistory.find(x => x.ownerId === owner.id && x.slug === s)?.courseId ?? ''))
        ?? state.courses.find(x => x.ownerId === owner.id && x.slug === s && x.ownerId === state.meId)
      return c ? { id: c.id, handle: owner.handle, slug: c.slug } : null
    },

    async coursePath(id) {
      const c = courseById(id)
      return c && canViewCourse(c) ? pathOfCourse(c) : null
    },

    async saveCourse(id, input) {
      validateCourse(input)
      const at = now().toISOString()
      const fields = {
        title: input.title.trim(),
        goal: input.goal?.trim() || null,
        emoji: input.emoji.trim() || COURSE_DEFAULT_EMOJI,
        color: input.color,
        visibility: input.visibility,
        trackIds: [...input.trackIds],
      }
      if (id === null) {
        if (state.courses.filter(c => c.ownerId === state.meId).length >= COURSE_LIMITS.courses) throw new RepoError('invalid', 'courses')
        const course: DemoCourse = { id: newId('c'), ownerId: state.meId, slug: '', createdAt: at, updatedAt: at, ...fields }
        setCourseSlug(course, null)
        state.courses.push(course)
        persist()
        return course.id
      }
      const c = courseById(id)
      if (!c || c.ownerId !== state.meId) throw new RepoError('not_found')
      const previous = { title: c.title, exposed: c.visibility === 'public' }
      Object.assign(c, fields, { updatedAt: at })
      setCourseSlug(c, previous)
      // As the course_tracks_follow trigger: followers follow the trails added (CJ-c).
      for (const f of state.courseFollows.filter(x => x.courseId === c.id)) {
        for (const trackId of c.trackIds) courseFollowTrail(f.userId, c.id, trackId)
      }
      persist()
      return c.id
    },

    async deleteCourse(id) {
      const c = courseById(id)
      if (!c || c.ownerId !== state.meId) throw new RepoError('not_found')
      state.courses = state.courses.filter(x => x.id !== id)
      state.courseSlugHistory = state.courseSlugHistory.filter(h => h.courseId !== id)
      // The cascades: follows (their trail follows stay), requests and choices.
      for (const f of state.courseFollows.filter(x => x.courseId === id)) retract('course_followed', `course-follow:${id}`, f.userId)
      state.courseFollows = state.courseFollows.filter(x => x.courseId !== id)
      state.courseFollowTrails = state.courseFollowTrails.filter(x => x.courseId !== id)
      state.courseJoinRequests = state.courseJoinRequests.filter(x => x.courseId !== id)
      state.courseJoinChoices = state.courseJoinChoices.filter(x => x.courseId !== id)
      for (const c of state.courses) if (c.sourceCourseId === id) c.sourceCourseId = null
      persist()
    },

    // ---- Ideas & bug reports (20261211000800_ideas.sql) ----

    async isAdmin() {
      return isAdmin()
    },

    async listIdeas(query) {
      const list = state.ideas
        .filter(i => i.type === query.type && canViewIdea(i) && matchesStatus(i.status, query.status) && matchesSearch(i.title, query.search))
        .map(ideaSummary)
      const after = query.after
      // Keyset pagination in the board's order, as the Supabase repository.
      const page = sortIdeas(list, query.sort).filter(i => !after || compareIdeas(after, i, query.sort) < 0)
      return page.slice(0, Math.min(Math.max(query.limit ?? IDEA_PAGE, 1), 100))
    },

    async getIdea(id) {
      const i = ideaById(id)
      if (!i || !canViewIdea(i)) return null
      const target = i.mergedInto ? ideaById(i.mergedInto) : undefined
      const thread: IdeaComment[] = state.ideaComments
        .filter(c => c.ideaId === id && (!c.hiddenAt || isAdmin()))
        .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
        .map(c => ({ id: c.id, ideaId: c.ideaId, author: miniOf(c.authorId), body: c.body, official: c.official, hidden: !!c.hiddenAt, mine: c.authorId === state.meId, createdAt: c.createdAt }))
      const detail: IdeaDetail = {
        ...ideaSummary(i),
        description: i.description,
        adminNote: i.adminNote,
        statusChangedAt: i.statusChangedAt,
        deliveredAt: i.deliveredAt,
        mergedIntoTitle: target && canViewIdea(target) ? target.title : null,
        attachments: state.ideaAttachments.filter(a => a.ideaId === id).sort((a, b) => a.createdAt.localeCompare(b.createdAt)).map(toIdeaAttachment),
        thread,
      }
      return clone(detail)
    },

    async createIdea(input) {
      if (input.type !== 'idea' && input.type !== 'bug') throw new RepoError('invalid', 'type')
      if (ideaInputIssue(input)) throw new RepoError('invalid', ideaInputIssue(input)!)
      if (input.area !== null && !isIdeaArea(input.area)) throw new RepoError('invalid', 'area')
      ideaThrottle('idea')
      const id = newId('i')
      const i: DemoIdea = {
        id, authorId: state.meId, type: input.type, title: input.title.trim(), description: input.description.trim(), area: input.area,
        status: 'received', adminNote: null, mergedInto: null, hiddenAt: null, statusChangedAt: null, deliveredAt: null, createdAt: now().toISOString(),
      }
      state.ideas.push(i)
      // As notify_idea_created: a bug report goes to every admin.
      if (i.type === 'bug') for (const a of state.admins) notify(a, 'bug_report', state.meId, `bug:${id}`, null, { ideaId: id })
      persist()
      return id
    },

    async deleteIdea(id) {
      const i = readableIdea(id)
      const untouched = i.authorId === state.meId && i.status === 'received' && votesOf(id) === 0 && visibleComments(id).length === 0
      if (!untouched && !isAdmin()) throw new RepoError('forbidden')
      for (const a of state.ideaAttachments.filter(x => x.ideaId === id)) {
        const url = sessionUrls.get(a.id)
        if (url) globalThis.URL?.revokeObjectURL?.(url)
        sessionUrls.delete(a.id)
      }
      state.ideas = state.ideas.filter(x => x.id !== id)
      for (const x of state.ideas) if (x.mergedInto === id) x.mergedInto = null
      state.ideaVotes = state.ideaVotes.filter(v => v.ideaId !== id)
      state.ideaComments = state.ideaComments.filter(c => c.ideaId !== id)
      state.ideaAttachments = state.ideaAttachments.filter(a => a.ideaId !== id)
      state.notifications = state.notifications.filter(n => n.ideaId !== id)
      persist()
    },

    async addIdeaAttachment(ideaId, file) {
      const i = readableIdea(ideaId)
      if (i.authorId !== state.meId || i.status !== 'received' || i.hiddenAt) throw new RepoError('forbidden')
      const issue = ideaFileIssue(file, state.ideaAttachments.filter(a => a.ideaId === ideaId).length)
      if (issue) throw new RepoError('invalid', issue)
      ideaThrottle('upload')
      // The demo has no bucket: the picture lives for this session only.
      const a: DemoIdeaAttachment = { id: newId('ia'), ideaId, uploaderId: state.meId, mimeType: ideaFileType(file.name, file.type)!, size: file.size, url: null, createdAt: now().toISOString() }
      const url = globalThis.URL?.createObjectURL?.(file)
      if (url) sessionUrls.set(a.id, url)
      state.ideaAttachments.push(a)
      persist()
      return toIdeaAttachment(a)
    },

    async setIdeaVote(id, on) {
      const i = readableIdea(id)
      const had = state.ideaVotes.some(v => v.ideaId === id && v.userId === state.meId)
      if (on && !had) {
        // The insert policy, and sync_idea_votes under the row lock (I25).
        if (i.type !== 'idea' || i.hiddenAt || i.status === 'merged') throw new RepoError('forbidden')
        state.ideaVotes.push({ ideaId: id, userId: state.meId, createdAt: now().toISOString() })
      }
      if (!on) state.ideaVotes = state.ideaVotes.filter(v => !(v.ideaId === id && v.userId === state.meId))
      persist()
    },

    async addIdeaComment(ideaId, body, official = false) {
      const i = readableIdea(ideaId)
      const text = body.trim()
      if (!text || [...text].length > IDEA_LIMITS.comment) throw new RepoError('invalid', 'body')
      if (i.hiddenAt || i.status === 'merged') throw new RepoError('forbidden')
      if (official && !isAdmin()) throw new RepoError('forbidden', 'admins only')
      ideaThrottle('comment')
      const c: DemoIdeaComment = { id: newId('ic'), ideaId, authorId: state.meId, body: text, official, hiddenAt: null, createdAt: now().toISOString() }
      state.ideaComments.push(c)
      // As notify_idea_comment.
      const author = i.authorId ?? undefined
      if (official) notify(author, 'idea_reply', state.meId, `reply:${c.id}`, null, { ideaId })
      else {
        notify(author, 'idea_comment', state.meId, `comment:${ideaId}`, COLLAPSE, { ideaId }, true)
        if (i.type === 'bug' && i.authorId === state.meId) for (const a of state.admins) notify(a, 'idea_comment', state.meId, `comment:${ideaId}`, COLLAPSE, { ideaId }, true)
      }
      persist()
    },

    async deleteIdeaComment(id) {
      const c = state.ideaComments.find(x => x.id === id)
      if (!c || (c.authorId !== state.meId && !isAdmin())) throw new RepoError('forbidden')
      state.ideaComments = state.ideaComments.filter(x => x.id !== id)
      retractIdeaComment(c)
      persist()
    },

    async setIdeaStatus(id, status, note) {
      requireAdmin()
      if (!(['received', 'under_review', 'planned', 'in_progress', 'delivered', 'declined'] as string[]).includes(status)) throw new RepoError('invalid', 'status')
      const text = note?.trim() || null
      if (text && [...text].length > IDEA_LIMITS.note) throw new RepoError('invalid', 'note')
      const i = ideaById(id)
      if (!i) throw new RepoError('not_found')
      const changed = i.status !== status
      if (changed) i.statusChangedAt = now().toISOString()
      i.deliveredAt = status === 'delivered' ? (i.deliveredAt ?? now().toISOString()) : null
      i.status = status
      i.mergedInto = null
      i.adminNote = text
      if (changed) statusChanged(i)
      persist()
    },

    async mergeIdea(id, into) {
      requireAdmin()
      if (id === into) throw new RepoError('invalid', 'itself')
      const src = ideaById(id)
      const dst = ideaById(into)
      if (!src || !dst) throw new RepoError('not_found')
      if (src.status === 'merged' || dst.status === 'merged' || dst.hiddenAt || dst.type !== src.type) throw new RepoError('invalid', 'target')
      for (const v of state.ideaVotes.filter(x => x.ideaId === id)) {
        if (!state.ideaVotes.some(x => x.ideaId === into && x.userId === v.userId)) state.ideaVotes.push({ ...v, ideaId: into })
      }
      state.ideaVotes = state.ideaVotes.filter(x => x.ideaId !== id)
      src.status = 'merged'
      src.mergedInto = into
      src.statusChangedAt = now().toISOString()
      src.deliveredAt = null
      // Never a chain (I26): its own duplicates point at the original too.
      for (const x of state.ideas) if (x.mergedInto === id) x.mergedInto = into
      statusChanged(src)
      persist()
    },

    async setIdeaHidden(id, hidden) {
      requireAdmin()
      const i = ideaById(id)
      if (!i) throw new RepoError('not_found')
      i.hiddenAt = hidden ? (i.hiddenAt ?? now().toISOString()) : null
      persist()
    },

    async setIdeaCommentHidden(id, hidden) {
      requireAdmin()
      const c = state.ideaComments.find(x => x.id === id)
      if (!c) throw new RepoError('not_found')
      c.hiddenAt = hidden ? (c.hiddenAt ?? now().toISOString()) : null
      persist()
    },

    // ---- The course choice screen (docs/spec-join.md, "Cursos"): the rules of 20261211000900 ----

    async courseJoinOptions(courseId) {
      const c = courseById(courseId)
      if (!c || c.ownerId === state.meId || !canViewCourse(c)) return null
      const seen = courseTrails(c).length
      const copy = state.courses.filter(x => x.ownerId === state.meId && x.sourceCourseId === c.id).sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0]
      return {
        choice: state.courseJoinChoices.find(x => x.userId === state.meId && x.courseId === c.id)?.choice ?? null,
        following: state.courseFollows.some(f => f.userId === state.meId && f.courseId === c.id),
        copyId: copy?.id ?? null,
        requested: looksCourseRequested(state.courseJoinRequests.find(r => r.courseId === c.id && r.userId === state.meId)),
        invited: false,
        // Only the trails they see (CJ18).
        collaborator: seen > 0 && courseTrails(c).every(t => isCollaborator(t.id)),
        friends: areFriends(c.ownerId, state.meId),
        full: !courseTrails(c).some(t => !isCollaborator(t.id)
          && (state.collaborators.some(x => x.trackId === t.id && x.userId === state.meId) || state.collaborators.filter(x => x.trackId === t.id).length < COLLAB_LIMITS.members)),
        trails: seen,
        hidden: c.trackIds.filter(id => trackById(id)).length - seen,
      }
    },

    async setCourseJoinChoice(courseId, choice) {
      if (!isJoinChoice(choice)) throw new RepoError('invalid', 'unknown choice')
      const c = courseById(courseId)
      if (!c || c.ownerId === state.meId || !canViewCourse(c)) throw new RepoError('not_found')
      const at = now().toISOString()
      const row = state.courseJoinChoices.find(x => x.userId === state.meId && x.courseId === courseId)
      if (row) Object.assign(row, { choice, chosenAt: at })
      else state.courseJoinChoices.push({ userId: state.meId, courseId, choice, chosenAt: at })
      persist()
    },

    async followCourse(courseId) {
      const c = courseById(courseId)
      if (!c || !canViewCourse(c)) throw new RepoError('not_found')
      if (c.ownerId === state.meId) throw new RepoError('invalid', 'own course')
      if (!state.courseFollows.some(f => f.userId === state.meId && f.courseId === c.id)) {
        state.courseFollows.push({ userId: state.meId, courseId: c.id, createdAt: now().toISOString() })
        notify(c.ownerId, 'course_followed', state.meId, `course-follow:${c.id}`, COLLAPSE, { courseId: c.id })
      }
      for (const trackId of c.trackIds) courseFollowTrail(state.meId, c.id, trackId)
      persist()
    },

    async unfollowCourse(courseId, trails) {
      const mine = state.courseFollowTrails.filter(r => r.userId === state.meId && r.courseId === courseId)
      const heldElsewhere = (trackId: string) => state.courseFollowTrails.some(o => o.userId === state.meId && o.trackId === trackId && o.courseId !== courseId)
      if (trails) {
        // Another followed course that dealt with the same trail takes the follow over (only then: CJ3).
        for (const r of mine.filter(x => x.followed)) {
          for (const o of state.courseFollowTrails) if (o.userId === state.meId && o.trackId === r.trackId && o.courseId !== courseId) o.followed = true
        }
        for (const r of mine.filter(x => x.followed && !heldElsewhere(x.trackId))) {
          state.follows = state.follows.filter(f => !(f.userId === state.meId && f.trackId === r.trackId))
          dropActivities(a => a.type === 'track_followed' && a.trackId === r.trackId && a.actorId === state.meId)
        }
      }
      // "Only the course" keeps the owner's notification: they still follow the trails (CJ3).
      if (trails && state.courseFollows.some(f => f.userId === state.meId && f.courseId === courseId)) retract('course_followed', `course-follow:${courseId}`, state.meId)
      state.courseFollows = state.courseFollows.filter(f => !(f.userId === state.meId && f.courseId === courseId))
      state.courseFollowTrails = state.courseFollowTrails.filter(r => !(r.userId === state.meId && r.courseId === courseId))
      persist()
    },

    async listFollowedCourses() {
      return state.courseFollows.filter(f => f.userId === state.meId)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        .map(f => courseById(f.courseId))
        .filter((c): c is DemoCourse => !!c && canViewCourse(c))
        .map(toCourse)
        .map(({ trails: _trails, isOwner: _owner, ...c }) => c)
    },

    async copyCourse(courseId) {
      const src = courseById(courseId)
      if (!src || !canViewCourse(src)) throw new RepoError('not_found')
      if (src.ownerId === state.meId) throw new RepoError('invalid', 'own course')
      if (state.courses.filter(c => c.ownerId === state.meId).length >= COURSE_LIMITS.courses) throw new RepoError('invalid', 'courses')
      const seen = courseTrails(src)
      const trackIds: string[] = []
      for (const t of seen) trackIds.push(await repo.copyTrack(t.id))
      const at = now().toISOString()
      const course: DemoCourse = {
        id: newId('c'), ownerId: state.meId, title: src.title, goal: src.goal, emoji: src.emoji, color: src.color, visibility: 'private',
        slug: '', createdAt: at, updatedAt: at, trackIds, sourceCourseId: src.id,
      }
      setCourseSlug(course, null)
      state.courses.push(course)
      persist()
      return { id: course.id, copied: trackIds.length, skipped: src.trackIds.filter(id => trackById(id)).length - seen.length }
    },

    async askToJoinCourse(courseId) {
      const c = courseById(courseId)
      if (!c || !canViewCourse(c)) throw new RepoError('not_found')
      if (c.ownerId === state.meId) throw new RepoError('invalid', 'own course')
      if (memberOfAll(c, state.meId)) return
      if (joinable(c, state.meId) === 0) throw new RepoError('invalid', NOTHING_TO_JOIN)
      // The limits count trail and course requests together, only the other courses (CJ6, J20);
      // the daily one counts every course ask from the log, this course included (CJ17).
      const trailOpen = state.joinRequests.filter(r => r.userId === state.meId && looksRequested(r)).length
      const others = state.courseJoinRequests.filter(r => r.userId === state.meId && r.courseId !== c.id)
      if (trailOpen + others.filter(looksCourseRequested).length >= JOIN_LIMITS.openPerPerson) throw new RepoError('invalid', 'open requests')
      const dayAgo = now().getTime() - DAY
      state.courseJoinAsks = state.courseJoinAsks.filter(a => Date.parse(a.askedAt) > dayAgo)
      const today = state.joinRequests.filter(r => r.userId === state.meId && Date.parse(r.askedAt) > dayAgo).length + state.courseJoinAsks.filter(a => a.userId === state.meId).length
      if (today >= JOIN_LIMITS.perDay) throw new RepoError('invalid', 'today')
      const row = state.courseJoinRequests.find(r => r.courseId === c.id && r.userId === state.meId)
      if (looksCourseRequested(row)) return
      const at = now().toISOString()
      state.courseJoinAsks.push({ userId: state.meId, courseId: c.id, askedAt: at })
      if (row && recentlyDeclinedCourse(row)) {
        Object.assign(row, { withdrawnAt: null, askedAt: at })
        persist()
        return
      }
      if (row) Object.assign(row, { status: 'pending', askedAt: at, decidedAt: null, withdrawnAt: null })
      else state.courseJoinRequests.push({ courseId: c.id, userId: state.meId, status: 'pending', askedAt: at, decidedAt: null, withdrawnAt: null })
      notify(c.ownerId, 'course_join_request', state.meId, `course-join:${c.id}:${state.meId}`, DAY, { courseId: c.id })
      persist()
    },

    async withdrawCourseJoinRequest(courseId) {
      const row = state.courseJoinRequests.find(r => r.courseId === courseId && r.userId === state.meId && !r.withdrawnAt)
      if (!row) return
      row.withdrawnAt = now().toISOString()
      const owner = courseById(courseId)?.ownerId
      if (owner && row.status === 'pending') dropNotifications(owner, 'course_join_request', `course-join:${courseId}:${state.meId}`)
      persist()
    },

    async incomingCourseJoinRequests() {
      return state.courseJoinRequests
        .filter(courseRequestShown)
        .sort((a, b) => a.askedAt.localeCompare(b.askedAt))
        .map((r) => {
          const c = courseById(r.courseId)!
          const live = liveTrails(c)
          return {
            courseId: c.id, courseTitle: c.title, courseEmoji: c.emoji, profile: clone(profileOf(r.userId)), askedAt: r.askedAt, friends: areFriends(state.meId, r.userId),
            trails: live.length, privateTrails: live.filter(t => t.visibility === 'private').length,
          }
        })
    },

    async decideCourseJoinRequest(courseId, userId, accept) {
      const c = courseById(courseId)
      if (!c || c.ownerId !== state.meId) throw new RepoError('not_found')
      const row = state.courseJoinRequests.find(r => r.courseId === courseId && r.userId === userId && r.status === 'pending' && !r.withdrawnAt)
      if (!row || !courseRequestShown(row)) throw new RepoError('not_found')
      // Nothing left to join: refused before anything changes, the friendship included (CJ13).
      if (accept && joinable(c, userId) === 0) throw new RepoError('invalid', NOTHING_TO_JOIN)
      readNotifications(n => n.recipientId === state.meId && n.kind === 'course_join_request' && n.groupKey === `course-join:${courseId}:${userId}`)
      if (!accept) {
        row.status = 'declined'
        row.decidedAt = now().toISOString()
        persist()
        return 0
      }
      const pair = state.friendships.find(f => (f.requesterId === userId && f.addresseeId === state.meId) || (f.requesterId === state.meId && f.addresseeId === userId))
      if (pair?.status === 'pending') friendAccepted(pair.requesterId, pair.addresseeId)
      if (pair) pair.status = 'accepted'
      else state.friendships.push({ requesterId: userId, addresseeId: state.meId, status: 'accepted' })
      let joined = 0
      for (const t of liveTrails(c)) {
        const existing = state.collaborators.find(x => x.trackId === t.id && x.userId === userId)
        if (existing?.status === 'accepted') continue
        if (!existing && state.collaborators.filter(x => x.trackId === t.id).length >= COLLAB_LIMITS.members) continue
        if (existing) existing.status = 'accepted'
        else state.collaborators.push({ trackId: t.id, userId, invitedBy: state.meId, status: 'accepted', createdAt: now().toISOString() })
        readNotifications(n => n.recipientId === userId && n.kind === 'collab_invite' && n.groupKey === `invite:${t.id}`)
        // As join_request_settled: a trail request of theirs is settled too.
        state.joinRequests = state.joinRequests.filter(r => !(r.trackId === t.id && r.userId === userId))
        joined += 1
      }
      state.courseJoinRequests = state.courseJoinRequests.filter(r => r !== row)
      notify(userId, 'course_join_accepted', state.meId, `course-joined:${courseId}`, 30 * DAY, { courseId })
      persist()
      return joined
    },
  }
  return repo
}
