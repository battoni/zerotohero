// Domain types the screens work with, independent of where data comes from.
import type { Resource, TrackColor, TrackVisibility } from '../utils/track-list'

export type EvidenceKind = 'link' | 'note' | 'file' | 'certificate'
export type ActivityType = 'milestone_completed' | 'track_completed' | 'track_started' | 'track_followed'
export type Locale = 'en' | 'pt-BR'

export interface Profile {
  id: string
  handle: string
  displayName: string | null
  avatarUrl: string | null
  locale: Locale
  onboarded: boolean
}

export interface Milestone {
  id: string
  phaseId: string
  title: string
  tag: string | null
  position: number
  dueDate: string | null
  completedAt: string | null
  timeSpentMinutes: number | null
  /** Evidence attached to this milestone (0 when unknown to the viewer). */
  evidenceCount: number
  /** Study content (docs/spec-ai-trails.md, feature 1): Markdown notes, "How to practice", "Done when", links. */
  notes: string | null
  practice: string | null
  doneWhen: string | null
  resources: Resource[]
}

export interface Phase {
  id: string
  title: string
  position: number
  milestones: Milestone[]
}

export interface Track {
  id: string
  ownerId: string
  title: string
  goal: string | null
  /** Text under the title in link previews (docs/spec-previews.md); falls back to the goal. */
  shareText: string | null
  emoji: string
  color: TrackColor
  targetDate: string | null
  visibility: TrackVisibility
  sourceTrackId: string | null
  copiesCount: number
  createdAt: string
  /** Unique per owner, follows the title (docs/spec-pretty-urls.md). */
  slug: string
  archived: boolean
}

export interface TrackSummary extends Track {
  owner: Profile
  total: number
  done: number
  nextMilestoneTitle: string | null
  lastCompletedAt: string | null
}

export interface Evidence {
  id: string
  milestoneId: string
  kind: EvidenceKind
  url: string | null
  body: string | null
  learned: string | null
  fileName: string | null
  /** A stored file the viewer can open through /api/evidence/:id/file. */
  hasFile: boolean
  createdAt: string
}

export interface TrackDetail extends TrackSummary {
  phases: Phase[]
  followers: Profile[]
  isFollowing: boolean
  isOwner: boolean
  /**
   * The viewer is an accepted collaborator (docs/spec-ai-trails.md, feature 3). Then the
   * milestones' completedAt, timeSpentMinutes and evidenceCount, done, nextMilestoneTitle,
   * lastCompletedAt and recentEvidence are the viewer's own progress, not the owner's.
   */
  isCollaborator: boolean
  recentEvidence: (Evidence & { milestoneTitle: string })[]
}

/** What the editor sends. Ids are present for existing phases/milestones. */
export interface TrackInput {
  title: string
  goal: string | null
  /** Empty or null clears it. */
  shareText: string | null
  emoji: string
  color: TrackColor
  targetDate: string | null
  visibility: TrackVisibility
  phases: {
    id?: string
    title: string
    milestones: MilestoneInput[]
  }[]
}

/**
 * One milestone in a whole-list write. Content keys left undefined keep what an existing
 * milestone has (update_track only touches a field whose key is present); null or blank clears it.
 */
export interface MilestoneInput {
  id?: string
  title: string
  tag: string | null
  dueDate: string | null
  completedAt?: string | null
  notes?: string | null
  practice?: string | null
  doneWhen?: string | null
  resources?: Resource[]
}

export interface EvidenceInput {
  kind: EvidenceKind
  url?: string | null
  body?: string | null
  learned?: string | null
  file?: File | null
}

export interface CompleteInput {
  completedAt?: string
  timeSpentMinutes?: number | null
  evidence?: EvidenceInput | null
}

export interface FeedItem {
  id: string
  type: ActivityType
  actor: Profile
  track: Pick<Track, 'id' | 'title' | 'emoji' | 'color' | 'slug' | 'visibility' | 'archived'> & { ownerHandle: string }
  milestoneTitle: string | null
  createdAt: string
  kudosCount: number
  kudosByMe: boolean
}

export type FriendState = 'self' | 'none' | 'outgoing' | 'incoming' | 'friends'

export interface Friends {
  friends: Profile[]
  incoming: Profile[]
  outgoing: Profile[]
}

export interface ProfileDetail {
  profile: Profile
  friendState: FriendState
  completedAt: string[]
  evidenceCount: number
  certificateCount: number
  activeTracks: number
  finishedTracks: number
  tracks: TrackSummary[]
}

export type ExploreFilter = 'popular' | 'friends' | 'recent'

/** A write an AI app made through the MCP endpoint (docs/spec-mcp.md). */
export interface AiActivity {
  id: string
  clientId: string
  clientName: string | null
  tool: string
  trackId: string | null
  /** Where the trail lives now (trailPath), null when it is gone. */
  trackPath: string | null
  targetTitle: string | null
  createdAt: string
}

/** What a signed-out visitor sees of a public trail (docs/spec-previews.md): no evidence, followers or account data. */
export interface PublicOwner {
  handle: string
  displayName: string | null
  avatarUrl: string | null
}

export interface PublicTrackData {
  id: string
  slug: string
  title: string
  goal: string | null
  shareText: string | null
  emoji: string
  color: TrackColor
  owner: PublicOwner
  done: number
  total: number
  phases: Phase[]
}

/** A public trail on the landing page's showcase strip (docs/spec-landing.md). */
export interface PublicShowcaseTrail {
  kind: 'trail'
  id: string
  slug: string
  title: string
  emoji: string
  color: TrackColor
  copiesCount: number
  done: number
  total: number
  owner: PublicOwner
}

/**
 * A public course on the landing page's showcase strip (docs/spec-landing.md): only its
 * public, non-archived trails are counted (K2); their titles are never part of it.
 */
export interface PublicShowcaseCourse {
  kind: 'course'
  id: string
  slug: string
  title: string
  emoji: string
  color: TrackColor
  trailCount: number
  done: number
  total: number
  owner: PublicOwner
}

export type PublicShowcaseItem = PublicShowcaseTrail | PublicShowcaseCourse

/** A public course on a public profile (docs/spec-courses.md, K23): only its public trails count. */
export interface PublicProfileCourse {
  id: string
  slug: string
  title: string
  emoji: string
  color: TrackColor
  trailCount: number
  done: number
  total: number
}

/** Someone with a public trail or a public course (K23), and only those. */
export interface PublicProfileData {
  profile: PublicOwner
  tracks: (Pick<Track, 'id' | 'slug' | 'title' | 'emoji' | 'color'> & { done: number, total: number })[]
  courses: PublicProfileCourse[]
}

/** Where a pretty URL points now (resolve_track). */
export interface ResolvedTrail {
  id: string
  handle: string
  slug: string
}

// ---------------------------------------------------------------------------
// Collaborative trails (docs/spec-ai-trails.md, feature 3)
// ---------------------------------------------------------------------------
export type CollabRole = 'owner' | 'collaborator'
export type CollabStatus = 'pending' | 'accepted'
export type SuggestionKind = 'add_milestone' | 'edit_milestone' | 'add_phase'
export type SuggestionStatus = 'pending' | 'accepted' | 'rejected'

/** A member of a shared trail and their own progress on it. */
export interface CollabMember {
  profile: Profile
  role: CollabRole
  /** Always 'accepted' for the owner; pending invites are listed to the owner only. */
  status: CollabStatus
  done: number
  total: number
}

/**
 * What a suggestion proposes. add_phase: title. add_milestone: title and any content.
 * edit_milestone: only the keys that change; null clears a field.
 */
export interface SuggestionPayload {
  title?: string
  tag?: string | null
  notes?: string | null
  practice?: string | null
  doneWhen?: string | null
  resources?: Resource[] | null
}

export interface Suggestion {
  id: string
  trackId: string
  kind: SuggestionKind
  author: Profile
  /** The phase a new milestone goes to; null when it was deleted. */
  phaseId: string | null
  /** The milestone an edit targets; null when it was deleted. */
  milestoneId: string | null
  payload: SuggestionPayload
  /** What the owner applied after editing (edit then accept). */
  appliedPayload: SuggestionPayload | null
  message: string | null
  status: SuggestionStatus
  createdAt: string
  decidedAt: string | null
}

export interface SuggestionInput {
  kind: SuggestionKind
  phaseId?: string | null
  milestoneId?: string | null
  payload: SuggestionPayload
  message?: string | null
}

/** The viewer's side of a shared trail: null for anyone who is not a member. */
export interface Collaboration {
  role: CollabRole
  /** Owner first. */
  members: CollabMember[]
  /** Owner: pending first, then the latest decided. Collaborator: their own. */
  suggestions: Suggestion[]
  /** Owner: open requests to join, oldest first (docs/spec-join.md). Collaborator: none. */
  requests: JoinRequest[]
}

/** An invite waiting for me: just enough of the trail to decide. */
export interface CollabInvite {
  trackId: string
  title: string
  emoji: string
  color: TrackColor
  owner: PublicOwner
  invitedAt: string
}

export interface CollabBadges {
  invites: number
  suggestions: number
  /** Requests to join waiting on my trails (docs/spec-join.md). */
  requests: number
}

/** What someone picked on the shared-link choice screen (docs/spec-join.md, J2). */
export type JoinChoice = 'follow' | 'template' | 'collaborate' | 'look'

/** The viewer's ways into someone else's trail, for the choice screen. */
export interface JoinOptions {
  /** Their remembered choice; null until they choose. */
  choice: JoinChoice | null
  following: boolean
  /** My latest copy of this trail, if I made one. */
  copyId: string | null
  /** A request is open (or was declined lately, which looks the same: J5). */
  requested: boolean
  /** The owner already invited me. */
  invited: boolean
  collaborator: boolean
  /** The viewer and the owner are friends. */
  friends: boolean
  /** 20 people already (C1): no new request. */
  full: boolean
}

/** Someone asking to collaborate on my trail (docs/spec-join.md, J1). */
export interface JoinRequest {
  profile: Profile
  askedAt: string
  /** Already my friend; accepting someone who is not also makes us friends. */
  friends: boolean
}

/** A request on any of my trails, for "My trails". */
export interface IncomingJoinRequest extends JoinRequest {
  trackId: string
  trackTitle: string
  trackEmoji: string
}

/** The viewer's ways into someone else's course (docs/spec-join.md, "Cursos"). Never invited. */
export interface CourseJoinOptions extends JoinOptions {
  /** How many trails of the course the viewer sees (copied by "use as template"). */
  trails: number
  /** How many they do not see: left out of a copy, never named (CJ-a). */
  hidden: number
}

/** A request to collaborate on one of my courses (CJ-b). */
export interface IncomingCourseJoinRequest extends JoinRequest {
  courseId: string
  courseTitle: string
  courseEmoji: string
  /** Trails of the course an approval would open (not archived), and how many of them are private (CJ19). */
  trails: number
  privateTrails: number
}

/** What "use as template" made of a course (CJ-a). */
export interface CourseCopy {
  id: string
  /** Trails copied into it. */
  copied: number
  /** Trails left out because I could not see them. */
  skipped: number
}

/** A file attached to a saved build (docs/spec-ai-builds.md, B2). */
export interface AiBuildFile {
  id: string
  buildId: string
  name: string
  mimeType: string
  size: number
  createdAt: string
}

/** A saved "Build with AI" (docs/spec-ai-builds.md, B5): open until a trail is linked to it. */
export interface AiBuild {
  id: string
  goal: string
  research: string
  /** The trail made from it; null while the build is open (B11). */
  trackId: string | null
  /** Where that trail lives now; null when open or not visible. */
  trackPath: string | null
  linkedAt: string | null
  createdAt: string
  updatedAt: string
  files: AiBuildFile[]
}

export interface AiBuildInput {
  id: string
  goal: string
  research: string
}

// ---------------------------------------------------------------------------
// Courses (docs/spec-courses.md)
// ---------------------------------------------------------------------------

/** A course: several of the owner's trails, in order (K1, K3). */
export interface Course {
  id: string
  ownerId: string
  title: string
  goal: string | null
  emoji: string
  color: TrackColor
  visibility: TrackVisibility
  /** Follows the title; only public courses get /u/<handle>/c/<slug> (K8). */
  slug: string
  createdAt: string
  updatedAt: string
}

/** Where a course stands for the viewer: only the trails they may see count (K2). */
export interface CourseProgress {
  done: number
  total: number
  /** The first unfinished trail (in course order) and its next milestone; null when all is done. */
  next: { trackId: string, trackTitle: string, milestoneTitle: string | null } | null
}

export interface CourseSummary extends Course, CourseProgress {
  owner: Profile
  /** How many trails the viewer sees in it. */
  trackCount: number
}

export interface CourseDetail extends CourseSummary {
  isOwner: boolean
  /** The trails the viewer may see, in course order. */
  trails: TrackSummary[]
}

/** What the course form sends. */
export interface CourseInput {
  title: string
  goal: string | null
  emoji: string
  color: TrackColor
  visibility: TrackVisibility
  /** My own trails, in order (K1). */
  trackIds: string[]
}

/** Where a course's pretty URL points now (resolve_course). */
export interface ResolvedCourse {
  id: string
  handle: string
  slug: string
}

/** A trail of a public course, as a signed-out visitor sees it. */
export interface PublicCourseTrail {
  id: string
  slug: string
  title: string
  emoji: string
  color: TrackColor
  done: number
  total: number
  nextMilestoneTitle: string | null
}

/** What a signed-out visitor sees of a public course: its public trails only (K2). */
export interface PublicCourseData {
  id: string
  slug: string
  title: string
  goal: string | null
  emoji: string
  color: TrackColor
  owner: PublicOwner
  done: number
  total: number
  trails: PublicCourseTrail[]
}

// ---- Notification center (docs/spec-notifications.md) ----

/** What a notification is about. The idea-board kinds are reserved (N-c) and render generically. */
export type NotificationKind =
  | 'friend_request' | 'friend_accepted' | 'kudos' | 'track_followed' | 'track_copied'
  | 'collab_invite' | 'join_request' | 'join_accepted' | 'suggestion_received' | 'suggestion_accepted'
  | 'suggestion_declined' | 'collab_milestone' | 'milestone_overdue' | 'trail_stale'
  | 'track_shared' | 'course_shared'
  | 'course_followed' | 'course_join_request' | 'course_join_accepted'
  | 'idea_status' | 'idea_reply' | 'idea_comment' | 'bug_report'

export type NotificationTrail = Pick<Track, 'id' | 'title' | 'emoji' | 'color' | 'slug' | 'visibility' | 'archived'> & { ownerHandle: string }
export type NotificationCourse = Pick<Track, 'id' | 'title' | 'emoji' | 'color' | 'slug' | 'visibility'> & { ownerHandle: string }

export interface AppNotification {
  id: string
  kind: NotificationKind
  /** The latest person behind it; null for the nudges. */
  actor: Pick<Profile, 'id' | 'handle' | 'displayName' | 'avatarUrl'> | null
  /** Distinct people folded into it (N4): "Ana and 2 others" is 3. */
  actorCount: number
  /** The trail, only while I can see it (N6); null when there is none or I lost access. */
  track: NotificationTrail | null
  /** The course of a shared course, only while I can see it. */
  course: NotificationCourse | null
  /** There was a trail or course, but I can no longer see it: say "a trail", no link. */
  hidden: boolean
  /** The sender's note on a share, only with the item. */
  message: string | null
  /** Milestone or suggestion title, only with the trail. */
  subject: string | null
  /** Events folded into a count (a collaborator's completions, comments on an idea). */
  count: number
  /** The idea or bug report (docs/spec-ideas.md), only while I can still read it (N6). */
  idea?: NotificationIdea | null
  /** The latest event. */
  at: string
  read: boolean
}

/** An idea or bug report as a notification shows it; status = the one the notification announced. */
export interface NotificationIdea { id: string, title: string, type: IdeaType, status: IdeaStatus }

/** Keyset cursor for the next page: the last item's `at` and `id`. */
export interface NotificationCursor { at: string, id: string }

/** What the Share dialog shares (docs/spec-notifications.md, N20+). */
export type ShareKind = 'track' | 'course'

/** One of my friends, as the Share dialog lists them. */
export interface ShareTarget {
  profile: Pick<Profile, 'id' | 'handle' | 'displayName' | 'avatarUrl'>
  /** They would see the item now; only these can be picked. */
  canSee: boolean
  /** I sent it to them in the last 24 hours (sending again tells nothing new). */
  shared: boolean
  /** Already in it: the trail's owner or collaborator, the course's owner. */
  member: boolean
}

// ---- Ideas & bug reports (docs/spec-ideas.md) ----

export type IdeaType = 'idea' | 'bug'
export type IdeaStatus = 'received' | 'under_review' | 'planned' | 'in_progress' | 'delivered' | 'declined' | 'merged'
export type IdeaArea = 'trails' | 'courses' | 'friends' | 'ai' | 'notifications' | 'other'
export type IdeaSort = 'top' | 'new'
/** The board's status filter: everything still open, one status, or all of them. */
export type IdeaStatusFilter = 'open' | 'all' | IdeaStatus

export interface IdeaQuery {
  type: IdeaType
  sort: IdeaSort
  status: IdeaStatusFilter
  /** Keyset pagination: the page after this item, in the same order (the last item of the previous page). */
  after?: IdeaCursor | null
  /** Page size (default IDEA_PAGE). A full page means there may be more. */
  limit?: number
  /** Only titles containing this text, case ignored (the admin's merge target search). */
  search?: string
}

/** Where a page of the board ended: the sort keys of its last item. */
export type IdeaCursor = Pick<IdeaSummary, 'id' | 'votes' | 'createdAt'>

export interface IdeaSummary {
  id: string
  type: IdeaType
  title: string
  area: IdeaArea | null
  status: IdeaStatus
  votes: number
  comments: number
  /** I voted for it. */
  voted: boolean
  /** null once the author's account is gone. */
  author: Pick<Profile, 'id' | 'handle' | 'displayName' | 'avatarUrl'> | null
  mine: boolean
  /** Hidden by an admin: only admins see it (flagged). */
  hidden: boolean
  mergedInto: string | null
  createdAt: string
}

export interface IdeaAttachment {
  id: string
  ideaId: string
  mimeType: string
  size: number
  /** A short-lived link to show it; null when it cannot be shown (demo after a reload). */
  url: string | null
  createdAt: string
}

export interface IdeaComment {
  id: string
  ideaId: string
  author: Pick<Profile, 'id' | 'handle' | 'displayName' | 'avatarUrl'> | null
  body: string
  /** An admin's reply on behalf of the board. */
  official: boolean
  /** Hidden by an admin: only admins see it. */
  hidden: boolean
  mine: boolean
  createdAt: string
}

export interface IdeaDetail extends IdeaSummary {
  description: string
  adminNote: string | null
  statusChangedAt: string | null
  deliveredAt: string | null
  /** The original a merged one points at, when I can read it. */
  mergedIntoTitle: string | null
  attachments: IdeaAttachment[]
  thread: IdeaComment[]
}

export interface IdeaInput {
  type: IdeaType
  title: string
  description: string
  area: IdeaArea | null
}
