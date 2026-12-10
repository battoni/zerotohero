import type {
  AiActivity, CompleteInput, ExploreFilter, FeedItem, Friends, Locale, Profile, ProfileDetail,
  ResolvedTrail, TrackDetail, TrackInput, TrackSummary,
} from '~~/shared/types/domain'

export type DataMode = 'demo' | 'supabase'

/** Everything the screens need. Two implementations: demo (in memory) and Supabase. */
export interface DataRepository {
  readonly mode: DataMode

  me(): Promise<Profile | null>
  updateProfile(patch: { handle?: string, displayName?: string | null, locale?: Locale, onboarded?: boolean }): Promise<Profile>

  listMyTracks(): Promise<TrackSummary[]>
  getTrack(id: string): Promise<TrackDetail | null>
  /**
   * A pretty URL (/u/<handle>/<slug>, current or old handle and slug) to the trail it
   * points at and its current address; null when there is none the caller may open that
   * way (a public, non-archived trail, or one of their own).
   */
  resolveTrack(handle: string, slug: string): Promise<ResolvedTrail | null>
  /** Where a visible trail lives now (trailPath in shared/utils/slug.ts); null when not visible. */
  trackPath(id: string): Promise<string | null>
  createTrack(input: TrackInput): Promise<string>
  updateTrack(id: string, input: TrackInput): Promise<void>
  deleteTrack(id: string): Promise<void>
  completeMilestone(milestoneId: string, input?: CompleteInput): Promise<void>
  reopenMilestone(milestoneId: string): Promise<void>
  setFollowing(trackId: string, following: boolean): Promise<void>

  explore(query: { search?: string, filter?: ExploreFilter }): Promise<TrackSummary[]>
  copyTrack(id: string): Promise<string>

  friends(): Promise<Friends>
  searchProfiles(query: string): Promise<Profile[]>
  requestFriend(userId: string): Promise<void>
  respondFriend(userId: string, accept: boolean): Promise<void>
  removeFriend(userId: string): Promise<void>
  /** Withdraws a request I sent that is still pending. */
  cancelRequest(userId: string): Promise<void>
  feed(): Promise<FeedItem[]>
  setKudos(activityId: string, on: boolean): Promise<void>

  profile(handle: string): Promise<ProfileDetail | null>
  /** completed_at of my own milestones completed at or after `since`. */
  myCompletionsSince(since: Date): Promise<string[]>

  /** Latest writes AI apps made for me through MCP, newest first. */
  aiActivity(limit: number): Promise<AiActivity[]>
}

export class RepoError extends Error {
  constructor(public code: 'not_found' | 'forbidden' | 'invalid' | 'handle_taken' | 'network', message?: string) {
    super(message ?? code)
  }
}
