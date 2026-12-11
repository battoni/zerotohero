import type {
  AiActivity, AiBuild, AppNotification, NotificationCursor, ShareKind, ShareTarget, AiBuildFile, AiBuildInput, CollabBadges, CourseDetail, CourseInput, CourseSummary, ResolvedCourse, CollabInvite, Collaboration, CompleteInput, ExploreFilter, FeedItem, Friends, Locale, Profile,
  IdeaAttachment, IdeaDetail, IdeaInput, IdeaQuery, IdeaStatus, IdeaSummary, CourseCopy, CourseJoinOptions, IncomingCourseJoinRequest, IncomingJoinRequest, JoinChoice, JoinOptions, ProfileDetail, ResolvedTrail, SuggestionInput, SuggestionPayload, TrackDetail, TrackInput, TrackSummary,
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

  // Collaborative trails (docs/spec-ai-trails.md, feature 3).
  /** My side of a shared trail: members, their progress and the suggestions I may see; null when I am not a member. */
  collaboration(trackId: string): Promise<Collaboration | null>
  /** Owner: invite a friend (pending until they accept). */
  inviteCollaborator(trackId: string, userId: string): Promise<void>
  /** Owner removes anyone (or cancels an invite); a collaborator passes their own id to leave. */
  removeCollaborator(trackId: string, userId: string): Promise<void>
  /** Owner: everyone out, pending suggestions gone. */
  endCollaboration(trackId: string): Promise<void>
  myInvites(): Promise<CollabInvite[]>
  respondInvite(trackId: string, accept: boolean): Promise<void>
  /** Trails I collaborate on, with my own progress. */
  listSharedTracks(): Promise<TrackSummary[]>
  suggestChange(trackId: string, input: SuggestionInput): Promise<string>
  withdrawSuggestion(id: string): Promise<void>
  /** Owner: accept (optionally with an edited payload) or reject. */
  decideSuggestion(id: string, accept: boolean, edited?: SuggestionPayload): Promise<void>
  /** A collaborator's own progress: link or note evidence, no file. */
  completeSharedMilestone(milestoneId: string, input?: CompleteInput): Promise<void>
  reopenSharedMilestone(milestoneId: string): Promise<void>
  collabBadges(): Promise<CollabBadges>

  // The shared-link choice screen (docs/spec-join.md).
  /** My ways into someone else's trail; null for my own, for a trail I cannot see, or signed out. */
  joinOptions(trackId: string): Promise<JoinOptions | null>
  /** Remembers what I chose, so the screen stops opening by itself (J2). */
  setJoinChoice(trackId: string, choice: JoinChoice): Promise<void>
  /** Asks the owner to let me collaborate (J1). Harmless when already asked. */
  askToJoin(trackId: string): Promise<void>
  /** Takes my request back. Harmless when there is none. */
  withdrawJoinRequest(trackId: string): Promise<void>
  /** Owner: open requests on all my trails, oldest first. */
  incomingJoinRequests(): Promise<IncomingJoinRequest[]>
  /** Owner: accept (membership, and friendship when needed) or decline, silently. */
  decideJoinRequest(trackId: string, userId: string, accept: boolean): Promise<void>

  // Notification center (docs/spec-notifications.md).
  /** My notifications, newest event first; `before` is the cursor of the previous page. */
  notifications(opts?: { unreadOnly?: boolean, before?: NotificationCursor | null, limit?: number }): Promise<AppNotification[]>
  /** How many are unread, up to NOTIFICATION_LIMITS.unreadCap. */
  unreadNotifications(): Promise<number>
  /** Marks these (or, with none given, all of mine) read. Only the person in the app (N8). */
  markNotificationsRead(ids?: string[]): Promise<void>
  /** My friends for the Share dialog, with who can see the item; [] for an item I cannot see. */
  shareTargets(kind: ShareKind, id: string): Promise<ShareTarget[]>
  /** Tells these friends; returns how many were told now (the others could not see it or got it in the last 24 h). */
  shareWithFriends(kind: ShareKind, id: string, recipientIds: string[], message: string | null): Promise<number>

  // "Build with AI", second round (docs/spec-ai-builds.md).
  /** My private "About me" (B3): only me and my AI apps read it; '' when never written. */
  aboutMe(): Promise<string>
  setAboutMe(text: string): Promise<void>
  /** My saved builds with their files, newest first. */
  listBuilds(): Promise<AiBuild[]>
  getBuild(id: string): Promise<AiBuild | null>
  /** Saves goal and research under the id the page made (B6): updates it, or creates it the first time. */
  saveBuild(input: AiBuildInput): Promise<void>
  /** Removes the files from storage first, then the build (B9). */
  deleteBuild(id: string): Promise<void>
  /** Registers the file, then uploads it (B8). Demo mode refuses with `forbidden` (B16). */
  addBuildFile(buildId: string, file: File): Promise<AiBuildFile>
  removeBuildFile(fileId: string): Promise<void>
  /** A short-lived download link with the original name (B22). */
  buildFileUrl(fileId: string): Promise<string>
  /** Links an open build of mine to a trail of mine (B10, B13). */
  linkBuild(buildId: string, trackId: string): Promise<void>
  /** Opens a linked build again (B29). Only the person in the app; an AI token is refused. */
  unlinkBuild(buildId: string): Promise<void>

  // Courses (docs/spec-courses.md).
  /** My courses, most recently changed first, with combined progress. */
  listMyCourses(): Promise<CourseSummary[]>
  /** A course I may see, with only the trails I may see (K2); null otherwise. */
  getCourse(id: string): Promise<CourseDetail | null>
  /** /u/<handle>/c/<slug> to the course and its current address; null when there is none I may open that way. */
  resolveCourse(handle: string, slug: string): Promise<ResolvedCourse | null>
  /** Where a visible course lives now (coursePath); null when not visible. */
  coursePath(id: string): Promise<string | null>
  /** Creates (id null) or replaces one of my courses and its ordered trails; returns the id. */
  saveCourse(id: string | null, input: CourseInput): Promise<string>
  /** Deletes one of my courses; its trails stay (K5). */
  deleteCourse(id: string): Promise<void>

  // Ideas & bug reports (docs/spec-ideas.md).
  /** Whether I run the board (app_admins). Only shows the tools: the database checks every act. */
  isAdmin(): Promise<boolean>
  /** Ideas for the board, or bug reports (mine; all of them for an admin), filtered and sorted. */
  listIdeas(query: IdeaQuery): Promise<IdeaSummary[]>
  /** One I may read, with its screenshots and thread; null otherwise. */
  getIdea(id: string): Promise<IdeaDetail | null>
  /** Submits; returns the id. Screenshots follow through addIdeaAttachment. */
  createIdea(input: IdeaInput): Promise<string>
  /** The author takes back an untouched one, or an admin removes one: screenshots first. */
  deleteIdea(id: string): Promise<void>
  /** Registers the screenshot, then uploads it (row before upload, I2). */
  addIdeaAttachment(ideaId: string, file: File): Promise<IdeaAttachment>
  setIdeaVote(id: string, on: boolean): Promise<void>
  /** official: an admin's reply on behalf of the board. */
  addIdeaComment(ideaId: string, body: string, official?: boolean): Promise<void>
  deleteIdeaComment(id: string): Promise<void>
  /** Admins: status with its public note ('merged' only through mergeIdea). */
  setIdeaStatus(id: string, status: Exclude<IdeaStatus, 'merged'>, note: string | null): Promise<void>
  /** Admins: a duplicate into its original; votes move over. */
  mergeIdea(id: string, into: string): Promise<void>
  setIdeaHidden(id: string, hidden: boolean): Promise<void>
  setIdeaCommentHidden(id: string, hidden: boolean): Promise<void>

  // The course choice screen (docs/spec-join.md, "Cursos").
  /** My ways into someone else's course; null for my own, a course I cannot see, or signed out. */
  courseJoinOptions(courseId: string): Promise<CourseJoinOptions | null>
  setCourseJoinChoice(courseId: string, choice: JoinChoice): Promise<void>
  /** Follows the course and each of its trails I can see; later trails too (CJ-c). */
  followCourse(courseId: string): Promise<void>
  /** Stops following; with `trails`, also the trail follows the course made (CJ3). */
  unfollowCourse(courseId: string, trails: boolean): Promise<void>
  /** Courses I follow, with the owner's progress on the trails I see. */
  listFollowedCourses(): Promise<CourseSummary[]>
  /** A private copy of the course and of each trail in it I can see (CJ-a). */
  copyCourse(courseId: string): Promise<CourseCopy>
  askToJoinCourse(courseId: string): Promise<void>
  withdrawCourseJoinRequest(courseId: string): Promise<void>
  /** Owner: open requests on all my courses, oldest first. */
  incomingCourseJoinRequests(): Promise<IncomingCourseJoinRequest[]>
  /** Owner: approve (every trail of the course, and friendship) or decline, silently; returns the trails joined. */
  decideCourseJoinRequest(courseId: string, userId: string, accept: boolean): Promise<number>
}

/** The message of a course ask or approval with no trail left to join (CJ13), as the database raises it. */
export const NOTHING_TO_JOIN = 'nothing in this course to join'

/** Whether an error is the "nothing left to join" refusal of a course (CJ13). */
export const isNothingToJoin = (e: unknown) => e instanceof RepoError && e.code === 'invalid' && e.message === NOTHING_TO_JOIN

export class RepoError extends Error {
  constructor(public code: 'not_found' | 'forbidden' | 'invalid' | 'handle_taken' | 'network', message?: string) {
    super(message ?? code)
  }
}
