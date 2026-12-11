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

export interface PublicProfileData {
  profile: PublicOwner
  tracks: (Pick<Track, 'id' | 'slug' | 'title' | 'emoji' | 'color'> & { done: number, total: number })[]
}

/** Where a pretty URL points now (resolve_track). */
export interface ResolvedTrail {
  id: string
  handle: string
  slug: string
}
