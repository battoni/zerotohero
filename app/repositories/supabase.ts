// Supabase-backed repository. Row Level Security decides visibility; this file only
// shapes queries and maps rows to domain types. Composite writes go through the
// create_track / update_track / copy_track RPCs so they stay atomic.
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '~~/shared/types/database'
import type {
  AiBuild, AiBuildFile, AppNotification, IdeaAttachment, IdeaComment, IdeaSummary, CollabMember, NotificationKind, CompleteInput, CourseDetail, CourseInput, Evidence, FeedItem, FriendState, Friends, Milestone, MilestoneInput, Phase, Profile, ProfileDetail,
  Suggestion, Track, TrackDetail, TrackInput, TrackSummary,
} from '~~/shared/types/domain'
import { BUILD_LIMITS, buildFileIssue, buildFileType, storagePathOf } from '~~/shared/utils/ai-build'
import { fromDbPayload, normalizeSuggestion, overlayOwnProgress, toDbPayload, type OwnProgress } from '~~/shared/utils/collab'
import { trailPath } from '~~/shared/utils/slug'
import { NOTIFICATION_LIMITS } from '~~/shared/utils/notifications'
import { coursePath, courseProgress } from '~~/shared/utils/course'
import { IDEA_OPEN_STATUSES, IDEA_PAGE, ideaFileIssue, ideaFileType, ilikePattern, isIdeaArea, isIdeaStatus } from '~~/shared/utils/ideas'
import { asResources, normalizeNotes, type TrackColor, type TrackVisibility } from '~~/shared/utils/track-list'
import { RepoError, type DataRepository } from './types'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
/** Decided suggestions read per trail: the owner shows the last 10 (C18), a collaborator their own. */
const DECIDED_SHOWN = 50

type Client = SupabaseClient<Database>
type Tables = Database['public']['Tables']
type ProfileRow = Tables['profiles']['Row']
type TrackRow = Tables['tracks']['Row']
type MilestoneRow = Tables['milestones']['Row']
type EvidenceRow = Tables['evidences']['Row']
type ProgressRow = Database['public']['Views']['track_progress']['Row']
type SuggestionRow = Tables['track_suggestions']['Row']
type CollabProgressRow = Tables['collab_progress']['Row']
type BuildRow = Tables['ai_builds']['Row']
type BuildFileRow = Tables['ai_build_files']['Row']
type CourseRow = Tables['courses']['Row']
type IdeaRow = Tables['ideas']['Row']
type IdeaCommentRow = Tables['idea_comments']['Row']
type IdeaAttachmentRow = Tables['idea_attachments']['Row']

/** Private bucket of build files (20261211000100_ai_builds.sql). */
export const BUILD_BUCKET = 'ai-build-files'
/** Private bucket of idea and bug screenshots (20261211000800_ideas.sql). */
export const IDEA_BUCKET = 'idea-files'
/** How long a screenshot link lasts: the idea page asks again on every load. */
const IDEA_URL_SECONDS = 3600

interface PgError { code?: string, message: string }

export function fail(error: PgError | null): void {
  if (!error) return
  if (error.code === '23505') throw new RepoError('handle_taken', error.message)
  // Check violations and malformed values (bad uuid, date, enum) are input problems.
  if (error.code === '23514' || error.code?.startsWith('22')) throw new RepoError('invalid', error.message)
  // A reference that is gone (23503) or hidden, and PostgREST's "no rows".
  if (error.code === 'P0002' || error.code === '23503' || error.code === 'PGRST116') throw new RepoError('not_found', error.message)
  if (error.code === '42501') throw new RepoError('forbidden', error.message)
  throw new RepoError('network', error.message)
}

const toProfile = (r: ProfileRow): Profile => ({
  id: r.id,
  handle: r.handle,
  displayName: r.display_name,
  avatarUrl: r.avatar_url,
  locale: r.locale === 'pt-BR' ? 'pt-BR' : 'en',
  onboarded: r.onboarded_at !== null,
})

type NotificationRow = Database['public']['Functions']['my_notifications']['Returns'][number]

/** A row of my_notifications(): the trail only while visible (N6), the actor when there is one. */
export const toNotification = (r: NotificationRow): AppNotification => ({
  id: r.id,
  kind: r.kind as NotificationKind,
  actor: r.actor_id && r.actor_handle ? { id: r.actor_id, handle: r.actor_handle, displayName: r.actor_name, avatarUrl: r.actor_avatar } : null,
  actorCount: r.actor_count,
  track: r.track_id && r.track_title !== null
    ? {
        id: r.track_id, title: r.track_title, emoji: r.track_emoji ?? '🎯', color: (r.track_color ?? 'violet') as TrackColor,
        slug: r.track_slug ?? '', visibility: (r.track_visibility ?? 'private') as TrackVisibility, archived: !!r.track_archived,
        ownerHandle: r.track_owner_handle ?? '',
      }
    : null,
  course: r.course_id && r.course_title !== null
    ? {
        id: r.course_id, title: r.course_title, emoji: r.course_emoji ?? '📚', color: (r.course_color ?? 'violet') as TrackColor,
        slug: r.course_slug ?? '', visibility: (r.course_visibility ?? 'private') as TrackVisibility, ownerHandle: r.course_owner_handle ?? '',
      }
    : null,
  hidden: r.hidden,
  message: r.message,
  subject: r.subject,
  count: r.event_count,
  at: r.at,
  read: r.read_at !== null,
  idea: r.idea_id && r.idea_title !== null
    ? { id: r.idea_id, title: r.idea_title, type: r.idea_type === 'bug' ? 'bug' : 'idea', status: isIdeaStatus(r.idea_status) ? r.idea_status : 'received' }
    : null,
})

type MiniProfile = Pick<Profile, 'id' | 'handle' | 'displayName' | 'avatarUrl'>
const mini = (p: Profile | undefined): MiniProfile | null => (p ? { id: p.id, handle: p.handle, displayName: p.displayName, avatarUrl: p.avatarUrl } : null)

/** A row of ideas, as the board shows it. */
export const toIdeaSummary = (r: IdeaRow, me: string, voted: Set<string>, authors: Map<string, Profile>): IdeaSummary => ({
  id: r.id,
  type: r.type,
  title: r.title,
  area: isIdeaArea(r.area) ? r.area : null,
  status: isIdeaStatus(r.status) ? r.status : 'received',
  votes: r.votes_count,
  comments: r.comments_count,
  voted: voted.has(r.id),
  author: r.author_id ? mini(authors.get(r.author_id)) : null,
  mine: r.author_id === me,
  hidden: r.hidden_at !== null,
  mergedInto: r.merged_into,
  createdAt: r.created_at,
})

const toIdeaComment = (r: IdeaCommentRow, me: string, authors: Map<string, Profile>): IdeaComment => ({
  id: r.id,
  ideaId: r.idea_id,
  author: r.author_id ? mini(authors.get(r.author_id)) : null,
  body: r.body,
  official: r.is_official,
  hidden: r.hidden_at !== null,
  mine: r.author_id === me,
  createdAt: r.created_at,
})

const toIdeaAttachment = (r: IdeaAttachmentRow, url: string | null): IdeaAttachment => ({
  id: r.id,
  ideaId: r.idea_id,
  mimeType: r.mime_type,
  size: r.size_bytes,
  url,
  createdAt: r.created_at,
})

const toTrack = (r: TrackRow): Track => ({
  id: r.id,
  ownerId: r.owner_id,
  title: r.title,
  goal: r.goal,
  shareText: r.share_text ?? null,
  emoji: r.emoji,
  color: r.color,
  targetDate: r.target_date,
  visibility: r.visibility,
  sourceTrackId: r.source_track_id,
  copiesCount: r.copies_count,
  createdAt: r.created_at,
  slug: r.slug,
  archived: r.archived_at !== null,
})

const toMilestone = (r: MilestoneRow): Milestone => ({
  id: r.id,
  phaseId: r.phase_id,
  title: r.title,
  tag: r.tag,
  position: r.position,
  dueDate: r.due_date,
  completedAt: r.completed_at,
  timeSpentMinutes: r.time_spent_minutes,
  evidenceCount: 0,
  notes: r.notes ?? null,
  practice: r.practice ?? null,
  doneWhen: r.done_when ?? null,
  resources: asResources(r.resources),
})

const toEvidence = (r: EvidenceRow): Evidence => ({
  id: r.id,
  milestoneId: r.milestone_id,
  kind: r.kind,
  url: r.url,
  body: r.body,
  learned: r.learned,
  fileName: r.storage_path ? (r.storage_path.split('/').pop() ?? null)?.replace(/^\d+-/, '') ?? null : null,
  hasFile: r.storage_path !== null,
  createdAt: r.created_at,
})

/** A collaborator's own completion, shown as evidence on their view of the trail. */
export const collabEvidence = (r: CollabProgressRow): Evidence | null => (r.evidence_kind
  ? {
      id: `cp-${r.milestone_id}`,
      milestoneId: r.milestone_id,
      kind: r.evidence_kind,
      url: r.evidence_url,
      body: r.evidence_body,
      learned: r.learned,
      fileName: null,
      hasFile: false,
      createdAt: r.completed_at,
    }
  : null)

export const toSuggestion = (r: SuggestionRow, author: Profile): Suggestion => ({
  id: r.id,
  trackId: r.track_id,
  kind: r.kind,
  author,
  phaseId: r.phase_id,
  milestoneId: r.milestone_id,
  payload: fromDbPayload(r.payload),
  appliedPayload: r.applied_payload ? fromDbPayload(r.applied_payload) : null,
  message: r.message,
  status: r.status,
  createdAt: r.created_at,
  decidedAt: r.decided_at,
})

const ownProgress = (rows: CollabProgressRow[]): OwnProgress[] => rows.map(r => ({
  milestoneId: r.milestone_id,
  completedAt: r.completed_at,
  timeSpentMinutes: r.time_spent_minutes,
  hasEvidence: r.evidence_kind !== null,
}))

/** Content keys only when the input has them: an absent key keeps the stored value (update_track). */
export function contentPayload(m: MilestoneInput) {
  return {
    ...(m.notes !== undefined ? { notes: normalizeNotes(m.notes) } : {}),
    ...(m.practice !== undefined ? { practice: m.practice?.trim() || null } : {}),
    ...(m.doneWhen !== undefined ? { done_when: m.doneWhen?.trim() || null } : {}),
    ...(m.resources !== undefined ? { resources: m.resources.map(r => ({ title: r.title.trim(), url: r.url.trim(), kind: r.kind, cost: r.cost })) } : {}),
  }
}

const toPayload = (input: TrackInput) => ({
  title: input.title.trim(),
  goal: input.goal?.trim() || null,
  share_text: input.shareText?.trim() || null,
  emoji: input.emoji,
  color: input.color,
  target_date: input.targetDate,
  visibility: input.visibility,
  phases: input.phases.map(p => ({
    ...(p.id ? { id: p.id } : {}),
    title: p.title.trim(),
    milestones: p.milestones.map(m => ({
      ...(m.id ? { id: m.id } : {}),
      title: m.title.trim(),
      tag: m.tag,
      due_date: m.dueDate,
      ...(m.completedAt ? { completed_at: m.completedAt } : {}),
      ...contentPayload(m),
    })),
  })),
})

/** PostgREST `or()` filters break on commas and parentheses; keep the search literal. */
// PostgREST `or()` syntax characters become spaces; `_` is an ilike wildcard, so escape it.
const safeTerm = (q: string) => q.replace(/[,()*%\\]/g, ' ').trim().replace(/_/g, '\\_')

export function createSupabaseRepository(client: Client): DataRepository {
  let cachedUid: string | null = null
  const uid = async (): Promise<string> => {
    if (cachedUid) return cachedUid
    const { data } = await client.auth.getUser()
    if (!data.user) throw new RepoError('forbidden', 'not signed in')
    cachedUid = data.user.id
    return cachedUid
  }
  client.auth.onAuthStateChange(() => {
    cachedUid = null
  })

  /** Storage paths of a trail's evidence files (own trails only: storage is per user). */
  const trackFiles = async (trackId: string): Promise<string[]> => {
    const { data, error } = await client.from('evidences').select('storage_path, milestones!inner(track_id)')
      .eq('milestones.track_id', trackId).not('storage_path', 'is', null)
    fail(error)
    return (data ?? []).map(r => r.storage_path).filter((p): p is string => !!p)
  }

  // Best effort: the rows are already gone, so a failed removal only leaves an unreachable file.
  const removeFiles = async (paths: string[]) => {
    if (paths.length) await client.storage.from('evidence').remove(paths).catch(() => {})
  }

  const profilesByIds = async (ids: string[]): Promise<Map<string, Profile>> => {
    const unique = [...new Set(ids)]
    if (!unique.length) return new Map()
    const { data, error } = await client.from('profiles').select('*').in('id', unique)
    fail(error)
    return new Map((data ?? []).map(r => [r.id, toProfile(r)]))
  }

  const summaries = async (rows: TrackRow[]): Promise<TrackSummary[]> => {
    if (!rows.length) return []
    const ids = rows.map(r => r.id)
    const [{ data: progress, error }, owners] = await Promise.all([
      client.from('track_progress').select('*').in('track_id', ids),
      profilesByIds(rows.map(r => r.owner_id)),
    ])
    fail(error)
    const byId = new Map((progress ?? []).map((p: ProgressRow) => [p.track_id, p]))
    return rows.map((r) => {
      const p = byId.get(r.id)
      return {
        ...toTrack(r),
        owner: owners.get(r.owner_id)!,
        total: p?.total ?? 0,
        done: p?.done ?? 0,
        nextMilestoneTitle: p?.next_milestone_title ?? null,
        lastCompletedAt: p?.last_completed_at ?? null,
      }
    })
  }

  const friendIds = async (me: string): Promise<string[]> => {
    const { data, error } = await client.from('friendships').select('*').eq('status', 'accepted')
    fail(error)
    return (data ?? []).map(f => (f.requester_id === me ? f.addressee_id : f.requester_id))
  }

  /**
   * Courses with the trails the caller sees, in course order (docs/spec-courses.md).
   * course_trails() leaves out any trail the caller may not see (K2) and numbers the rest
   * 1..n, so a hidden trail never reaches this code, not even as a gap (K19); the trails
   * read is filtered by RLS again.
   */
  const toCourses = async (rows: CourseRow[]): Promise<CourseDetail[]> => {
    if (!rows.length) return []
    const me = await uid()
    const { data: links, error } = await client.rpc('course_trails', { p_courses: rows.map(r => r.id) })
    fail(error)
    const trackIds = [...new Set((links ?? []).map(l => l.track_id))]
    const [tracksRes, owners] = await Promise.all([
      trackIds.length ? client.from('tracks').select('*').in('id', trackIds) : Promise.resolve({ data: [] as TrackRow[], error: null }),
      profilesByIds(rows.map(r => r.owner_id)),
    ])
    fail(tracksRes.error)
    const byId = new Map((await summaries(tracksRes.data ?? [])).map(t => [t.id, t]))
    return rows.filter(r => owners.has(r.owner_id)).map((r) => {
      const trails = (links ?? []).filter(l => l.course_id === r.id).sort((a, b) => a.position - b.position)
        .map(l => byId.get(l.track_id)).filter((t): t is TrackSummary => !!t)
      return {
        id: r.id,
        ownerId: r.owner_id,
        title: r.title,
        goal: r.goal,
        emoji: r.emoji,
        color: r.color,
        visibility: r.visibility,
        slug: r.slug,
        createdAt: r.created_at,
        updatedAt: r.updated_at,
        owner: owners.get(r.owner_id)!,
        trackCount: trails.length,
        ...courseProgress(trails),
        isOwner: r.owner_id === me,
        trails,
      }
    })
  }

  const coursePayload = (input: CourseInput) => ({
    title: input.title.trim(),
    goal: input.goal?.trim() || null,
    emoji: input.emoji.trim() || '📚',
    color: input.color,
    visibility: input.visibility,
    track_ids: input.trackIds,
  })

  const repo: DataRepository = {
    mode: 'supabase',

    async me() {
      const { data: auth } = await client.auth.getUser()
      if (!auth.user) return null
      const { data, error } = await client.from('profiles').select('*').eq('id', auth.user.id).maybeSingle()
      fail(error)
      return data ? toProfile(data) : null
    },

    async updateProfile(patch) {
      const me = await uid()
      const update: Tables['profiles']['Update'] = {}
      if (patch.handle !== undefined) update.handle = patch.handle.toLowerCase()
      if (patch.displayName !== undefined) update.display_name = patch.displayName?.trim() || null
      if (patch.locale !== undefined) update.locale = patch.locale
      if (patch.onboarded) update.onboarded_at = new Date().toISOString()
      const { data, error } = await client.from('profiles').update(update).eq('id', me).select('*').single()
      fail(error)
      return toProfile(data!)
    },

    async myCompletionsSince(since) {
      const me = await uid()
      const [{ data, error }, shared] = await Promise.all([
        client.from('milestones').select('completed_at, tracks!inner(owner_id)')
          .eq('tracks.owner_id', me).gte('completed_at', since.toISOString()),
        // My own progress on trails I collaborate on counts as my week too.
        client.from('collab_progress').select('completed_at').eq('user_id', me).gte('completed_at', since.toISOString()),
      ])
      fail(error)
      fail(shared.error)
      return [...(data ?? []).map(r => r.completed_at), ...(shared.data ?? []).map(r => r.completed_at)]
        .filter((c): c is string => !!c)
    },

    async listMyTracks() {
      const me = await uid()
      const { data, error } = await client.from('tracks').select('*')
        .eq('owner_id', me).is('archived_at', null).order('updated_at', { ascending: false })
      fail(error)
      const list = await summaries(data ?? [])
      return list.sort((a, b) => (b.lastCompletedAt ?? b.createdAt).localeCompare(a.lastCompletedAt ?? a.createdAt))
    },

    async getTrack(id) {
      // Ids come from the URL (?from=, /tracks/:id); a malformed one is just "not found".
      if (!UUID.test(id)) return null
      const me = await uid()
      const { data: row, error } = await client.from('tracks').select('*').eq('id', id).maybeSingle()
      fail(error)
      if (!row) return null
      const isOwner = row.owner_id === me
      const [[summary], phasesRes, msRes, followsRes, memberRes] = await Promise.all([
        summaries([row]),
        client.from('phases').select('*').eq('track_id', id).order('position'),
        client.from('milestones').select('*').eq('track_id', id).order('position'),
        client.from('track_follows').select('*').eq('track_id', id),
        isOwner
          ? Promise.resolve({ data: null, error: null })
          : client.from('track_collaborators').select('status').eq('track_id', id).eq('user_id', me).eq('status', 'accepted').maybeSingle(),
      ])
      fail(phasesRes.error)
      fail(msRes.error)
      fail(followsRes.error)
      fail(memberRes.error)
      const isCollaborator = !!memberRes.data
      const milestones = (msRes.data ?? []).map(toMilestone)
      const phases: Phase[] = (phasesRes.data ?? []).map(p => ({
        id: p.id,
        title: p.title,
        position: p.position,
        milestones: milestones.filter(m => m.phaseId === p.id),
      }))
      const followerIds = (followsRes.data ?? []).map(f => f.user_id)
      const followers = await profilesByIds(followerIds)

      let recentEvidence: TrackDetail['recentEvidence'] = []
      if (isCollaborator) {
        const { data: own, error: ownError } = await client.from('collab_progress').select('*').eq('track_id', id).eq('user_id', me)
        fail(ownError)
        const detail = overlayOwnProgress({ ...summary!, phases }, ownProgress(own ?? []))
        recentEvidence = (own ?? []).sort((a, b) => b.completed_at.localeCompare(a.completed_at))
          .map(r => collabEvidence(r)).filter((e): e is Evidence => !!e).slice(0, 5)
          .map(e => ({ ...e, milestoneTitle: milestones.find(m => m.id === e.milestoneId)?.title ?? '' }))
        return {
          ...detail,
          followers: followerIds.map(fid => followers.get(fid)).filter((p): p is Profile => !!p),
          isFollowing: followerIds.includes(me),
          isOwner: false,
          isCollaborator: true,
          recentEvidence,
        }
      }
      if (milestones.length) {
        // Filter through the milestone join: a long trail would overflow an id list in the URL.
        const { data: ev, error: evError } = await client.from('evidences').select('*, milestones!inner(track_id)')
          .eq('milestones.track_id', id).order('created_at', { ascending: false })
        fail(evError)
        for (const e of ev ?? []) {
          const m = milestones.find(x => x.id === e.milestone_id)
          if (m) m.evidenceCount += 1
        }
        recentEvidence = (ev ?? []).slice(0, 5).map(e => ({
          ...toEvidence(e),
          milestoneTitle: milestones.find(m => m.id === e.milestone_id)?.title ?? '',
        }))
      }

      return {
        ...summary!,
        phases,
        followers: followerIds.map(fid => followers.get(fid)).filter((p): p is Profile => !!p),
        isFollowing: followerIds.includes(me),
        isOwner,
        isCollaborator: false,
        recentEvidence,
      }
    },

    async resolveTrack(handle, slug) {
      const { data, error } = await client.rpc('resolve_track', { p_handle: handle, p_slug: slug })
      fail(error)
      const r = data?.[0]
      return r ? { id: r.track_id, handle: r.handle, slug: r.slug } : null
    },

    async trackPath(id) {
      if (!UUID.test(id)) return null
      const { data: t, error } = await client.from('tracks').select('id, owner_id, slug, visibility, archived_at').eq('id', id).maybeSingle()
      fail(error)
      if (!t) return null
      const { data: p, error: pError } = await client.from('profiles').select('handle').eq('id', t.owner_id).maybeSingle()
      fail(pError)
      if (!p) return null
      return trailPath({ id: t.id, slug: t.slug, ownerHandle: p.handle, visibility: t.visibility, archived: t.archived_at !== null })
    },

    async createTrack(input) {
      const { data, error } = await client.rpc('create_track', { payload: toPayload(input) })
      fail(error)
      return data as string
    },

    async updateTrack(id, input) {
      // Milestones dropped by the edit take their evidence rows with them (cascade); remove their files too.
      const before = await trackFiles(id)
      const { error } = await client.rpc('update_track', { p_id: id, payload: toPayload(input) })
      fail(error)
      if (before.length) {
        const after = new Set(await trackFiles(id))
        await removeFiles(before.filter(p => !after.has(p)))
      }
    },

    async deleteTrack(id) {
      const files = await trackFiles(id)
      const { data, error } = await client.from('tracks').delete().eq('id', id).select('id')
      fail(error)
      if (!data?.length) throw new RepoError('not_found')
      await removeFiles(files)
    },

    async completeMilestone(milestoneId, input?: CompleteInput) {
      const me = await uid()
      const ev = input?.evidence
      // Upload first; the RPC then completes the milestone and records the evidence atomically.
      let storagePath: string | null = null
      if (ev?.file) {
        const safeName = ev.file.name.replace(/[^\w.-]+/g, '_').replace(/\.{2,}/g, '.').slice(-80)
        storagePath = `${me}/${milestoneId}/${Date.now()}-${safeName}`
        const { error: upError } = await client.storage.from('evidence').upload(storagePath, ev.file, { contentType: ev.file.type })
        if (upError) throw new RepoError('network', upError.message)
      }
      const { data: completed, error } = await client.rpc('complete_milestone', {
        p_id: milestoneId,
        p_completed_at: input?.completedAt ?? null,
        p_minutes: input?.timeSpentMinutes ?? null,
        p_evidence: ev
          ? { kind: ev.kind, url: ev.url?.trim() || null, body: ev.body?.trim() || null, learned: ev.learned?.trim() || null, storage_path: storagePath }
          : null,
      })
      // Failed, or already completed (double submit, another tab): the upload has no row to belong to.
      if ((error || completed === false) && storagePath) await removeFiles([storagePath])
      fail(error)
    },

    async reopenMilestone(milestoneId) {
      const { data: paths, error } = await client.rpc('reopen_milestone', { p_id: milestoneId })
      fail(error)
      await removeFiles(paths ?? [])
    },

    async setFollowing(trackId, following) {
      const me = await uid()
      if (following) {
        const { error } = await client.from('track_follows').upsert({ user_id: me, track_id: trackId }, { ignoreDuplicates: true })
        fail(error)
      }
      else {
        const { error } = await client.from('track_follows').delete().eq('user_id', me).eq('track_id', trackId)
        fail(error)
      }
    },

    async explore({ search, filter = 'popular' }) {
      const me = await uid()
      let q = client.from('tracks').select('*').in('visibility', ['public', 'friends']).is('archived_at', null)
      const term = search ? safeTerm(search) : ''
      if (term) q = q.or(`title.ilike.%${term}%,goal.ilike.%${term}%`)
      if (filter === 'friends') {
        const ids = await friendIds(me)
        if (!ids.length) return []
        q = q.in('owner_id', ids)
      }
      q = filter === 'recent'
        ? q.order('created_at', { ascending: false })
        : q.order('copies_count', { ascending: false }).order('title')
      const { data, error } = await q.limit(60)
      fail(error)
      return summaries(data ?? [])
    },

    async copyTrack(id) {
      const { data, error } = await client.rpc('copy_track', { source: id })
      fail(error)
      return data as string
    },

    async friends(): Promise<Friends> {
      const me = await uid()
      const { data, error } = await client.from('friendships').select('*')
      fail(error)
      const rows = data ?? []
      const people = await profilesByIds(rows.map(f => (f.requester_id === me ? f.addressee_id : f.requester_id)))
      const other = (f: Tables['friendships']['Row']) => people.get(f.requester_id === me ? f.addressee_id : f.requester_id)
      const pick = (pred: (f: Tables['friendships']['Row']) => boolean) =>
        rows.filter(pred).map(other).filter((p): p is Profile => !!p)
      return {
        friends: pick(f => f.status === 'accepted'),
        incoming: pick(f => f.status === 'pending' && f.addressee_id === me),
        outgoing: pick(f => f.status === 'pending' && f.requester_id === me),
      }
    },

    async searchProfiles(query) {
      const me = await uid()
      const term = safeTerm(query.replace(/^@/, ''))
      if (!term) return []
      const { data, error } = await client.from('profiles').select('*')
        .neq('id', me).or(`handle.ilike.%${term}%,display_name.ilike.%${term}%`).limit(10)
      fail(error)
      return (data ?? []).map(toProfile)
    },

    async requestFriend(userId) {
      const me = await uid()
      const { data: incoming, error } = await client.from('friendships').select('*')
        .eq('requester_id', userId).eq('addressee_id', me).maybeSingle()
      fail(error)
      if (incoming) {
        if (incoming.status === 'pending') {
          const { error: upError } = await client.from('friendships')
            .update({ status: 'accepted', responded_at: new Date().toISOString() })
            .eq('requester_id', userId).eq('addressee_id', me)
          fail(upError)
        }
        return
      }
      const { error: insError } = await client.from('friendships').insert({ requester_id: me, addressee_id: userId })
      if (insError?.code === '23505') return
      fail(insError)
    },

    async respondFriend(userId, accept) {
      const me = await uid()
      if (accept) {
        const { data, error } = await client.from('friendships')
          .update({ status: 'accepted', responded_at: new Date().toISOString() })
          .eq('requester_id', userId).eq('addressee_id', me).eq('status', 'pending').select('requester_id')
        fail(error)
        if (!data?.length) throw new RepoError('not_found')
      }
      else {
        // Only a pending request: a stale "decline" must not end a friendship accepted meanwhile.
        const { data, error } = await client.from('friendships').delete()
          .eq('requester_id', userId).eq('addressee_id', me).eq('status', 'pending').select('requester_id')
        fail(error)
        if (!data?.length) throw new RepoError('not_found')
      }
    },

    async cancelRequest(userId) {
      const me = await uid()
      const { data, error } = await client.from('friendships').delete()
        .eq('requester_id', me).eq('addressee_id', userId).eq('status', 'pending').select('addressee_id')
      fail(error)
      if (!data?.length) throw new RepoError('not_found')
    },

    async removeFriend(userId) {
      const me = await uid()
      const { error } = await client.from('friendships').delete()
        .or(`and(requester_id.eq.${me},addressee_id.eq.${userId}),and(requester_id.eq.${userId},addressee_id.eq.${me})`)
      fail(error)
    },

    async feed() {
      const me = await uid()
      const { data, error } = await client.from('activities').select('*').order('created_at', { ascending: false }).limit(50)
      fail(error)
      const acts = data ?? []
      if (!acts.length) return []
      const trackIds = [...new Set(acts.map(a => a.track_id))]
      const msIds = acts.map(a => a.milestone_id).filter((x): x is string => !!x)
      const [people, tracksRes, msRes, kudosRes] = await Promise.all([
        profilesByIds(acts.map(a => a.actor_id)),
        client.from('tracks').select('id,owner_id,title,emoji,color,slug,visibility,archived_at').in('id', trackIds),
        msIds.length ? client.from('milestones').select('id,title').in('id', msIds) : Promise.resolve({ data: [], error: null }),
        client.from('kudos').select('*').in('activity_id', acts.map(a => a.id)),
      ])
      fail(tracksRes.error)
      fail(msRes.error)
      fail(kudosRes.error)
      const tracks = new Map((tracksRes.data ?? []).map(t => [t.id, t]))
      // The trail's owner is not always the actor (a follow): their handle builds the link.
      const owners = await profilesByIds([...tracks.values()].map(t => t.owner_id))
      const titles = new Map((msRes.data ?? []).map(m => [m.id, m.title]))
      const kudos = kudosRes.data ?? []
      return acts.flatMap((a): FeedItem[] => {
        const t = tracks.get(a.track_id)
        const actor = people.get(a.actor_id)
        const owner = t && owners.get(t.owner_id)
        if (!t || !actor || !owner) return []
        const mine = kudos.filter(k => k.activity_id === a.id)
        return [{
          id: a.id,
          type: a.type,
          actor,
          track: {
            id: t.id, title: t.title, emoji: t.emoji, color: t.color, slug: t.slug, visibility: t.visibility,
            archived: t.archived_at !== null, ownerHandle: owner.handle,
          },
          milestoneTitle: a.milestone_id ? (titles.get(a.milestone_id) ?? null) : null,
          createdAt: a.created_at,
          kudosCount: mine.length,
          kudosByMe: mine.some(k => k.user_id === me),
        }]
      })
    },

    async setKudos(activityId, on) {
      const me = await uid()
      if (on) {
        const { error } = await client.from('kudos').insert({ activity_id: activityId, user_id: me })
        if (error?.code === '23505') return
        fail(error)
      }
      else {
        const { error } = await client.from('kudos').delete().eq('activity_id', activityId).eq('user_id', me)
        fail(error)
      }
    },

    async profile(handle) {
      const me = await uid()
      const { data: row, error } = await client.from('profiles').select('*').eq('handle', handle.toLowerCase()).maybeSingle()
      fail(error)
      if (!row) return null
      let friendState: FriendState = 'none'
      if (row.id === me) {
        friendState = 'self'
      }
      else {
        const { data: f, error: fError } = await client.from('friendships').select('*')
          .or(`and(requester_id.eq.${me},addressee_id.eq.${row.id}),and(requester_id.eq.${row.id},addressee_id.eq.${me})`)
          .maybeSingle()
        fail(fError)
        if (f) friendState = f.status === 'accepted' ? 'friends' : f.requester_id === me ? 'outgoing' : 'incoming'
      }
      const { data: trackRows, error: tError } = await client.from('tracks').select('*')
        .eq('owner_id', row.id).is('archived_at', null).order('updated_at', { ascending: false })
      fail(tError)
      const tracks = await summaries(trackRows ?? [])
      const ids = tracks.map(t => t.id)
      let completedAt: string[] = []
      let evidenceCount = 0
      let certificateCount = 0
      if (ids.length) {
        const { data: ms, error: mError } = await client.from('milestones').select('id,completed_at')
          .in('track_id', ids).not('completed_at', 'is', null)
          // Newest first, so a cap (PostgREST max-rows) drops old history, never this week.
          .order('completed_at', { ascending: false }).limit(1000)
        fail(mError)
        completedAt = (ms ?? []).map(m => m.completed_at!).filter(Boolean)
        if (completedAt.length) {
          // Counted server-side: a row list would stop at PostgREST's max-rows.
          const count = (kind?: 'certificate') => {
            let q = client.from('evidences').select('id, milestones!inner(track_id, completed_at)', { count: 'exact', head: true })
              .in('milestones.track_id', ids).not('milestones.completed_at', 'is', null)
            if (kind) q = q.eq('kind', kind)
            return q
          }
          const [all, certs] = await Promise.all([count(), count('certificate')])
          fail(all.error)
          fail(certs.error)
          evidenceCount = all.count ?? 0
          certificateCount = certs.count ?? 0
        }
      }
      return {
        profile: toProfile(row),
        friendState,
        completedAt,
        evidenceCount,
        certificateCount,
        activeTracks: tracks.filter(t => t.done < t.total).length,
        finishedTracks: tracks.filter(t => t.total > 0 && t.done === t.total).length,
        tracks,
      } satisfies ProfileDetail
    },

    async aiActivity(limit) {
      const { data, error } = await client.from('ai_activity').select('*').order('created_at', { ascending: false }).limit(limit)
      fail(error)
      const ids = [...new Set((data ?? []).map(r => r.track_id).filter((x): x is string => !!x))]
      const paths = new Map<string, string>()
      if (ids.length) {
        const { data: ts, error: tError } = await client.from('tracks').select('id, owner_id, slug, visibility, archived_at').in('id', ids)
        fail(tError)
        const owners = await profilesByIds((ts ?? []).map(t => t.owner_id))
        for (const t of ts ?? []) {
          const o = owners.get(t.owner_id)
          if (o) paths.set(t.id, trailPath({ id: t.id, slug: t.slug, ownerHandle: o.handle, visibility: t.visibility, archived: t.archived_at !== null }))
        }
      }
      return (data ?? []).map(r => ({
        id: r.id,
        clientId: r.client_id,
        clientName: r.client_name,
        tool: r.tool,
        trackId: r.track_id,
        trackPath: r.track_id ? (paths.get(r.track_id) ?? null) : null,
        targetTitle: r.target_title,
        createdAt: r.created_at,
      }))
    },
    async collaboration(trackId) {
      if (!UUID.test(trackId)) return null
      const me = await uid()
      const { data: t, error } = await client.from('tracks').select('id, owner_id').eq('id', trackId).maybeSingle()
      fail(error)
      if (!t) return null
      // Pending and decided apart: every pending one (the database caps them at 50), and only
      // the latest decided ones, so a long history never pushes a pending one out (C18).
      // Open requests to join (docs/spec-join.md): RLS shows them to the owner only.
      const [rowsRes, progressRes, pendingRes, decidedRes, requestsRes] = await Promise.all([
        client.from('track_collaborators').select('*').eq('track_id', trackId).order('created_at'),
        client.rpc('track_members_progress', { p_track: trackId }),
        client.from('track_suggestions').select('*').eq('track_id', trackId).eq('status', 'pending').order('created_at'),
        client.from('track_suggestions').select('*').eq('track_id', trackId).neq('status', 'pending').order('decided_at', { ascending: false }).limit(DECIDED_SHOWN),
        t.owner_id === me
          ? client.from('join_requests').select('user_id, asked_at').eq('track_id', trackId).order('asked_at')
          : Promise.resolve({ data: [] as { user_id: string, asked_at: string }[], error: null }),
      ])
      fail(rowsRes.error)
      fail(progressRes.error)
      fail(pendingRes.error)
      fail(decidedRes.error)
      fail(requestsRes.error)
      const role = t.owner_id === me ? 'owner' : (rowsRes.data ?? []).some(r => r.user_id === me && r.status === 'accepted') ? 'collaborator' : null
      if (!role) return null
      const progress = new Map((progressRes.data ?? []).map(p => [p.user_id, p]))
      const total = progressRes.data?.[0]?.total ?? 0
      // A collaborator sees the accepted members (the RLS hides pending invites from them).
      const collabRows = (rowsRes.data ?? []).filter(r => role === 'owner' || r.status === 'accepted')
      const pending = pendingRes.data ?? []
      const decided = (decidedRes.data ?? []).slice(0, role === 'owner' ? 10 : DECIDED_SHOWN)
      const suggestionRows = [...pending, ...decided]
      const requestRows = requestsRes.data ?? []
      const people = await profilesByIds([t.owner_id, ...collabRows.map(r => r.user_id), ...suggestionRows.map(r => r.author_id), ...requestRows.map(r => r.user_id)])
      let friendIds = new Set<string>()
      if (requestRows.length) {
        const { data: fr, error: frError } = await client.from('friendships').select('requester_id, addressee_id').eq('status', 'accepted')
        fail(frError)
        friendIds = new Set((fr ?? []).map(f => (f.requester_id === me ? f.addressee_id : f.requester_id)))
      }
      const owner = people.get(t.owner_id)
      const members: CollabMember[] = [
        ...(owner ? [{ profile: owner, role: 'owner' as const, status: 'accepted' as const, done: progress.get(t.owner_id)?.done ?? 0, total }] : []),
        ...collabRows.flatMap((r) => {
          const p = people.get(r.user_id)
          return p ? [{ profile: p, role: 'collaborator' as const, status: r.status, done: progress.get(r.user_id)?.done ?? 0, total }] : []
        }),
      ]
      const suggestions = suggestionRows.flatMap((r) => {
        const author = people.get(r.author_id)
        return author ? [toSuggestion(r, author)] : []
      })
      const requests = requestRows.flatMap((r) => {
        const p = people.get(r.user_id)
        return p ? [{ profile: p, askedAt: r.asked_at, friends: friendIds.has(r.user_id) }] : []
      })
      return { role, members, suggestions, requests }
    },

    async inviteCollaborator(trackId, userId) {
      const { error } = await client.rpc('invite_collaborator', { p_track: trackId, p_user: userId })
      fail(error)
    },

    async removeCollaborator(trackId, userId) {
      const { error } = await client.rpc('remove_collaborator', { p_track: trackId, p_user: userId })
      fail(error)
    },

    async endCollaboration(trackId) {
      const { error } = await client.rpc('end_collaboration', { p_track: trackId })
      fail(error)
    },

    async myInvites() {
      const { data, error } = await client.rpc('my_collab_invites', {})
      fail(error)
      return (data ?? []).map(r => ({
        trackId: r.track_id,
        title: r.title,
        emoji: r.emoji,
        color: r.color,
        owner: { handle: r.owner_handle, displayName: r.owner_name, avatarUrl: r.owner_avatar },
        invitedAt: r.invited_at,
      }))
    },

    async respondInvite(trackId, accept) {
      const { error } = await client.rpc('respond_collab_invite', { p_track: trackId, p_accept: accept })
      fail(error)
    },

    async listSharedTracks() {
      const me = await uid()
      const { data: memberships, error } = await client.from('track_collaborators').select('track_id').eq('user_id', me).eq('status', 'accepted')
      fail(error)
      const ids = (memberships ?? []).map(r => r.track_id)
      if (!ids.length) return []
      const [tracksRes, phasesRes, msRes, ownRes] = await Promise.all([
        client.from('tracks').select('*').in('id', ids).is('archived_at', null),
        client.from('phases').select('id, track_id, position').in('track_id', ids),
        client.from('milestones').select('id, track_id, phase_id, title, position').in('track_id', ids),
        client.from('collab_progress').select('*').eq('user_id', me).in('track_id', ids),
      ])
      fail(tracksRes.error)
      fail(phasesRes.error)
      fail(msRes.error)
      fail(ownRes.error)
      const list = await summaries(tracksRes.data ?? [])
      return list.map((t) => {
        const phases: Phase[] = (phasesRes.data ?? []).filter(p => p.track_id === t.id).map(p => ({
          id: p.id,
          title: '',
          position: p.position,
          milestones: (msRes.data ?? []).filter(m => m.phase_id === p.id).map(m => ({
            id: m.id, phaseId: m.phase_id, title: m.title, tag: null, position: m.position, dueDate: null, completedAt: null,
            timeSpentMinutes: null, evidenceCount: 0, notes: null, practice: null, doneWhen: null, resources: [],
          })),
        }))
        const { phases: _phases, ...mine } = overlayOwnProgress({ ...t, phases }, ownProgress((ownRes.data ?? []).filter(r => r.track_id === t.id)))
        return mine
      }).sort((a, b) => (b.lastCompletedAt ?? b.createdAt).localeCompare(a.lastCompletedAt ?? a.createdAt))
    },

    async suggestChange(trackId, input) {
      const payload = normalizeSuggestion(input.kind, input.payload)
      const { data, error } = await client.rpc('suggest_change', {
        p_track: trackId,
        p_kind: input.kind,
        p_phase: input.kind === 'add_milestone' ? (input.phaseId ?? null) : null,
        p_milestone: input.kind === 'edit_milestone' ? (input.milestoneId ?? null) : null,
        p_payload: toDbPayload(payload),
        p_message: input.message?.trim() || null,
      })
      fail(error)
      return data as string
    },

    async withdrawSuggestion(id) {
      const { error } = await client.rpc('withdraw_suggestion', { p_id: id })
      fail(error)
    },

    async decideSuggestion(id, accept, edited) {
      let payload: ReturnType<typeof toDbPayload> | null = null
      if (accept && edited) {
        const { data: row, error } = await client.from('track_suggestions').select('kind').eq('id', id).maybeSingle()
        fail(error)
        if (!row) throw new RepoError('not_found')
        payload = toDbPayload(normalizeSuggestion(row.kind, edited))
      }
      const { error } = await client.rpc('decide_suggestion', { p_id: id, p_accept: accept, p_payload: payload })
      fail(error)
    },

    async completeSharedMilestone(milestoneId, input?: CompleteInput) {
      const ev = input?.evidence
      if (ev && ev.kind !== 'link' && ev.kind !== 'note') throw new RepoError('invalid', 'evidence_kind')
      const { error } = await client.rpc('complete_shared_milestone', {
        p_milestone: milestoneId,
        p_completed_at: input?.completedAt ?? null,
        p_minutes: input?.timeSpentMinutes ?? null,
        p_evidence: ev ? { kind: ev.kind, url: ev.url?.trim() || null, body: ev.body?.trim() || null, learned: ev.learned?.trim() || null } : null,
      })
      fail(error)
    },

    async reopenSharedMilestone(milestoneId) {
      const { error } = await client.rpc('reopen_shared_milestone', { p_milestone: milestoneId })
      fail(error)
    },

    // ---- Notification center (docs/spec-notifications.md) ----

    async notifications(opts = {}) {
      const { data, error } = await client.rpc('my_notifications', {
        p_unread_only: opts.unreadOnly ?? false,
        p_before_at: opts.before?.at ?? null,
        p_before_id: opts.before?.id ?? null,
        p_limit: opts.limit ?? NOTIFICATION_LIMITS.page,
      })
      fail(error)
      return (data ?? []).map(toNotification)
    },

    async unreadNotifications() {
      const { data, error } = await client.rpc('notifications_unread', {})
      fail(error)
      return typeof data === 'number' ? data : 0
    },

    async markNotificationsRead(ids) {
      if (ids && !ids.length) return
      const { error } = await client.rpc('mark_notifications_read', { p_ids: ids ?? null })
      fail(error)
    },

    async shareTargets(kind, id) {
      if (!UUID.test(id)) return []
      const { data, error } = await client.rpc('share_targets', { p_kind: kind, p_id: id })
      fail(error)
      return (data ?? []).map(r => ({
        profile: { id: r.user_id, handle: r.handle, displayName: r.display_name, avatarUrl: r.avatar_url },
        canSee: r.can_see, shared: r.shared, member: r.member,
      }))
    },

    async shareWithFriends(kind, id, recipientIds, message) {
      const { data, error } = await client.rpc('share_with_friends', { p_kind: kind, p_id: id, p_recipients: recipientIds, p_message: message })
      fail(error)
      return typeof data === 'number' ? data : 0
    },

    async collabBadges() {
      const { data, error } = await client.rpc('collab_badges', {})
      fail(error)
      return { invites: data?.[0]?.invites ?? 0, suggestions: data?.[0]?.suggestions ?? 0, requests: data?.[0]?.requests ?? 0 }
    },

    // ---- The shared-link choice screen (docs/spec-join.md) ----

    async joinOptions(trackId) {
      if (!UUID.test(trackId)) return null
      const { data, error } = await client.rpc('join_options', { p_track: trackId })
      fail(error)
      const r = data?.[0]
      if (!r) return null
      return {
        choice: r.choice, following: r.following, copyId: r.copy_id, requested: r.requested,
        invited: r.invited, collaborator: r.collaborator, friends: r.friends, full: r.full,
      }
    },

    async setJoinChoice(trackId, choice) {
      const { error } = await client.rpc('set_join_choice', { p_track: trackId, p_choice: choice })
      fail(error)
    },

    async askToJoin(trackId) {
      const { error } = await client.rpc('ask_to_join', { p_track: trackId })
      fail(error)
    },

    async withdrawJoinRequest(trackId) {
      const { error } = await client.rpc('withdraw_join_request', { p_track: trackId })
      fail(error)
    },

    async incomingJoinRequests() {
      const me = await uid()
      // RLS shows the owner only the open requests on their own trails.
      const { data, error } = await client.from('join_requests').select('track_id, user_id, asked_at').order('asked_at')
      fail(error)
      const rows = data ?? []
      if (!rows.length) return []
      const [tracksRes, friendsRes, people] = await Promise.all([
        client.from('tracks').select('id, title, emoji').in('id', [...new Set(rows.map(r => r.track_id))]),
        client.from('friendships').select('requester_id, addressee_id').eq('status', 'accepted'),
        profilesByIds(rows.map(r => r.user_id)),
      ])
      fail(tracksRes.error)
      fail(friendsRes.error)
      const trails = new Map((tracksRes.data ?? []).map(t => [t.id, t]))
      const friendIds = new Set((friendsRes.data ?? []).map(f => (f.requester_id === me ? f.addressee_id : f.requester_id)))
      return rows.flatMap((r) => {
        const t = trails.get(r.track_id)
        const p = people.get(r.user_id)
        return t && p ? [{ trackId: t.id, trackTitle: t.title, trackEmoji: t.emoji, profile: p, askedAt: r.asked_at, friends: friendIds.has(r.user_id) }] : []
      })
    },

    async decideJoinRequest(trackId, userId, accept) {
      const { error } = await client.rpc('decide_join_request', { p_track: trackId, p_user: userId, p_accept: accept })
      fail(error)
    },

    // ---- "Build with AI", second round (docs/spec-ai-builds.md) ----

    async aboutMe() {
      const me = await uid()
      const { data, error } = await client.from('profile_private').select('about_me').eq('user_id', me).maybeSingle()
      fail(error)
      return data?.about_me ?? ''
    },

    async setAboutMe(text) {
      const me = await uid()
      const about = text.trim()
      if ([...about].length > BUILD_LIMITS.aboutMe) throw new RepoError('invalid', 'about_me')
      const { error } = await client.from('profile_private').upsert({ user_id: me, about_me: about }, { onConflict: 'user_id' })
      fail(error)
    },

    async listBuilds() {
      const { data, error } = await client.from('ai_builds').select('*').order('updated_at', { ascending: false })
      fail(error)
      return toBuilds(data ?? [])
    },

    async getBuild(id) {
      if (!UUID.test(id)) return null
      const { data, error } = await client.from('ai_builds').select('*').eq('id', id).maybeSingle()
      fail(error)
      return data ? (await toBuilds([data]))[0]! : null
    },

    async saveBuild(input) {
      if (!UUID.test(input.id)) throw new RepoError('invalid', 'id')
      const patch = { goal: input.goal.trim(), research: input.research.trim() }
      if ([...patch.goal].length > BUILD_LIMITS.goal || [...patch.research].length > BUILD_LIMITS.research) throw new RepoError('invalid', 'size')
      // Update first (B6): PostgREST's upsert would rewrite the key, which the API roles may not update.
      const { data, error } = await client.from('ai_builds').update(patch).eq('id', input.id).select('id')
      fail(error)
      if (data?.length) return
      const { error: insertError } = await client.from('ai_builds').insert({ id: input.id, ...patch })
      if (insertError?.code === '23505') {
        // Another tab created it in between, or the id is someone else's (RLS hides it): then the update hits nothing.
        const { data: again, error: againError } = await client.from('ai_builds').update(patch).eq('id', input.id).select('id')
        fail(againError)
        if (!again?.length) throw new RepoError('forbidden', 'build belongs to someone else')
        return
      }
      fail(insertError)
    },

    async deleteBuild(id) {
      const { data: files, error } = await client.from('ai_build_files').select('storage_path').eq('build_id', id)
      fail(error)
      // Files first (B9): a failure leaves everything in place instead of orphaned files.
      const paths = (files ?? []).map(f => f.storage_path)
      if (paths.length) {
        const { error: rmError } = await client.storage.from(BUILD_BUCKET).remove(paths)
        if (rmError) throw new RepoError('network', rmError.message)
      }
      const { data, error: delError } = await client.from('ai_builds').delete().eq('id', id).select('id')
      fail(delError)
      if (!data?.length) throw new RepoError('not_found')
    },

    async addBuildFile(buildId, file) {
      const me = await uid()
      const { count, error: countError } = await client.from('ai_build_files').select('id', { count: 'exact', head: true }).eq('build_id', buildId)
      fail(countError)
      const issue = buildFileIssue(file, count ?? 0)
      if (issue) throw new RepoError('invalid', issue)
      const type = buildFileType(file.name, file.type)!
      const id = crypto.randomUUID()
      const path = storagePathOf(me, buildId, id)
      const name = [...file.name.trim()].slice(-200).join('') || 'file'
      // Register first (B8): the database checks type, size and count, and Storage only takes a registered path.
      const { data, error } = await client.from('ai_build_files')
        .insert({ id, build_id: buildId, name, mime_type: type, size_bytes: file.size, storage_path: path })
        .select('*').single()
      fail(error)
      const { error: upError } = await client.storage.from(BUILD_BUCKET).upload(path, file, { contentType: type, upsert: false })
      if (upError) {
        // A timeout can come back after the bytes landed: remove the object too (B28), then the row.
        // If the object stays, the database keeps its row (B25) and the person can remove the file.
        await client.storage.from(BUILD_BUCKET).remove([path]).catch(() => null)
        await client.from('ai_build_files').delete().eq('id', id)
        throw new RepoError('network', upError.message)
      }
      return toBuildFile(data!)
    },

    async removeBuildFile(fileId) {
      const { data, error } = await client.from('ai_build_files').select('storage_path').eq('id', fileId).maybeSingle()
      fail(error)
      if (!data) throw new RepoError('not_found')
      const { error: rmError } = await client.storage.from(BUILD_BUCKET).remove([data.storage_path])
      if (rmError) throw new RepoError('network', rmError.message)
      const { error: delError } = await client.from('ai_build_files').delete().eq('id', fileId)
      fail(delError)
    },

    async buildFileUrl(fileId) {
      const { data, error } = await client.from('ai_build_files').select('storage_path, name').eq('id', fileId).maybeSingle()
      fail(error)
      if (!data) throw new RepoError('not_found')
      const { data: signed, error: signError } = await client.storage.from(BUILD_BUCKET).createSignedUrl(data.storage_path, 300, { download: data.name })
      if (signError || !signed) throw new RepoError('network', signError?.message)
      return signed.signedUrl
    },

    async linkBuild(buildId, trackId) {
      const { error } = await client.rpc('link_ai_build', { p_build: buildId, p_track: trackId })
      fail(error)
    },

    async unlinkBuild(buildId) {
      const { error } = await client.rpc('link_ai_build', { p_build: buildId, p_track: null })
      fail(error)
    },

    async listMyCourses() {
      const me = await uid()
      const { data, error } = await client.from('courses').select('*').eq('owner_id', me).order('updated_at', { ascending: false })
      fail(error)
      return (await toCourses(data ?? [])).map(({ trails: _trails, isOwner: _owner, ...c }) => c)
    },

    async getCourse(id) {
      if (!UUID.test(id)) return null
      const { data, error } = await client.from('courses').select('*').eq('id', id).maybeSingle()
      fail(error)
      return data ? (await toCourses([data]))[0] ?? null : null
    },

    async resolveCourse(handle, slug) {
      const { data, error } = await client.rpc('resolve_course', { p_handle: handle, p_slug: slug })
      fail(error)
      const r = data?.[0]
      return r ? { id: r.course_id, handle: r.handle, slug: r.slug } : null
    },

    async coursePath(id) {
      if (!UUID.test(id)) return null
      const { data: c, error } = await client.from('courses').select('id, owner_id, slug, visibility').eq('id', id).maybeSingle()
      fail(error)
      if (!c) return null
      const { data: p, error: pError } = await client.from('profiles').select('handle').eq('id', c.owner_id).maybeSingle()
      fail(pError)
      return p ? coursePath({ id: c.id, slug: c.slug, visibility: c.visibility, ownerHandle: p.handle }) : null
    },

    async saveCourse(id, input) {
      const { data, error } = await client.rpc('save_course', { p_course: id, payload: coursePayload(input) })
      fail(error)
      return data as string
    },

    async deleteCourse(id) {
      if (!UUID.test(id)) throw new RepoError('not_found')
      const { data, error } = await client.from('courses').delete().eq('id', id).select('id')
      fail(error)
      if (!data?.length) throw new RepoError('not_found')
    },

    // ---- Ideas & bug reports (docs/spec-ideas.md). RLS decides who reads what (I1). ----

    async isAdmin() {
      const { data, error } = await client.rpc('is_app_admin', {})
      fail(error)
      return data === true
    },

    async listIdeas(query) {
      const me = await uid()
      let req = client.from('ideas').select('*').eq('type', query.type)
      if (query.status === 'open') req = req.in('status', [...IDEA_OPEN_STATUSES])
      else if (query.status !== 'all') req = req.eq('status', query.status)
      if (query.search?.trim()) req = req.ilike('title', ilikePattern(query.search))
      // Keyset pagination in the board's order (votes, created_at, id; all descending).
      const after = query.after
      if (after && UUID.test(after.id)) {
        const at = `"${after.createdAt.replace(/"/g, '')}"`
        const votes = Math.trunc(after.votes)
        req = req.or(query.sort === 'top'
          ? `votes_count.lt.${votes},and(votes_count.eq.${votes},created_at.lt.${at}),and(votes_count.eq.${votes},created_at.eq.${at},id.lt.${after.id})`
          : `created_at.lt.${at},and(created_at.eq.${at},id.lt.${after.id})`)
      }
      if (query.sort === 'top') req = req.order('votes_count', { ascending: false })
      req = req.order('created_at', { ascending: false }).order('id', { ascending: false })
      const { data, error } = await req.limit(Math.min(Math.max(query.limit ?? IDEA_PAGE, 1), 100))
      fail(error)
      return toIdeas(data ?? [], me)
    },

    async getIdea(id) {
      if (!UUID.test(id)) return null
      const me = await uid()
      const { data: row, error } = await client.from('ideas').select('*').eq('id', id).maybeSingle()
      fail(error)
      if (!row) return null
      const [summaries, comments, files, target] = await Promise.all([
        toIdeas([row], me),
        client.from('idea_comments').select('*').eq('idea_id', id).order('created_at'),
        client.from('idea_attachments').select('*').eq('idea_id', id).order('created_at'),
        row.merged_into
          ? client.from('ideas').select('title').eq('id', row.merged_into).maybeSingle()
          : Promise.resolve({ data: null, error: null }),
      ])
      fail(comments.error)
      fail(files.error)
      const authors = await profilesByIds((comments.data ?? []).map(c => c.author_id).filter((x): x is string => !!x))
      const urls = new Map<string, string>()
      if (files.data?.length) {
        // Signed links to show them; the bucket's read policy follows the idea's (a bug's: reporter + admins).
        const { data: signed } = await client.storage.from(IDEA_BUCKET).createSignedUrls(files.data.map(f => f.storage_path), IDEA_URL_SECONDS)
        for (const x of signed ?? []) if (x.path && x.signedUrl) urls.set(x.path, x.signedUrl)
      }
      return {
        ...summaries[0]!,
        description: row.description,
        adminNote: row.admin_note,
        statusChangedAt: row.status_changed_at,
        deliveredAt: row.delivered_at,
        mergedIntoTitle: target.data?.title ?? null,
        attachments: (files.data ?? []).map(f => toIdeaAttachment(f, urls.get(f.storage_path) ?? null)),
        thread: (comments.data ?? []).map(c => toIdeaComment(c, me, authors)),
      }
    },

    async createIdea(input) {
      // The database picks the id (I24) and the insert returns it.
      const { data, error } = await client.from('ideas').insert({
        type: input.type, title: input.title.trim(), description: input.description.trim(), area: input.area,
      }).select('id').single()
      fail(error)
      if (!data?.id) throw new RepoError('network', 'no id returned')
      return data.id
    },

    async deleteIdea(id) {
      if (!UUID.test(id)) throw new RepoError('not_found')
      // The row first: if the delete policy refuses (someone voted meanwhile, not an admin),
      // nothing is touched, screenshots included. The cascade takes the attachment rows; their
      // objects are orphans the tick sweeps within a day (I27). Removing them here, before,
      // could lose a bug's evidence to a refused delete; after, Storage no longer lets anyone
      // but the sweep remove them (its delete policy follows the rows).
      const { data, error } = await client.from('ideas').delete().eq('id', id).select('id')
      fail(error)
      if (!data?.length) throw new RepoError('forbidden')
    },

    async addIdeaAttachment(ideaId, file) {
      const { count, error: countError } = await client.from('idea_attachments').select('id', { count: 'exact', head: true }).eq('idea_id', ideaId)
      fail(countError)
      const issue = ideaFileIssue(file, count ?? 0)
      if (issue) throw new RepoError('invalid', issue)
      const type = ideaFileType(file.name, file.type)!
      // Row first (I2): the database checks type, size, count, throttle and authorship, picks
      // the id and writes the path (I24); Storage takes only a registered path.
      const { data, error } = await client.from('idea_attachments')
        .insert({ idea_id: ideaId, mime_type: type, size_bytes: file.size })
        .select('*').single()
      fail(error)
      if (!data) throw new RepoError('network', 'no row returned')
      const path = data.storage_path
      const { error: upError } = await client.storage.from(IDEA_BUCKET).upload(path, file, { contentType: type, upsert: false })
      if (upError) {
        // As addBuildFile (B28): the object too, then the row; if the object stays, the row stays and the sweep decides.
        await client.storage.from(IDEA_BUCKET).remove([path]).catch(() => null)
        await client.from('idea_attachments').delete().eq('id', data.id)
        throw new RepoError('network', upError.message)
      }
      const { data: signed } = await client.storage.from(IDEA_BUCKET).createSignedUrl(path, IDEA_URL_SECONDS)
      return toIdeaAttachment(data!, signed?.signedUrl ?? null)
    },

    async setIdeaVote(id, on) {
      if (on) {
        const { error } = await client.from('idea_votes').insert({ idea_id: id })
        // Already voted (another tab): the vote is there, which is what was asked.
        if (error?.code === '23505') return
        fail(error)
        return
      }
      const me = await uid()
      const { error } = await client.from('idea_votes').delete().eq('idea_id', id).eq('user_id', me)
      fail(error)
    },

    async addIdeaComment(ideaId, body, official = false) {
      const { error } = await client.from('idea_comments').insert({ idea_id: ideaId, body: body.trim(), is_official: official })
      fail(error)
    },

    async deleteIdeaComment(id) {
      const { data, error } = await client.from('idea_comments').delete().eq('id', id).select('id')
      fail(error)
      if (!data?.length) throw new RepoError('forbidden')
    },

    async setIdeaStatus(id, status, note) {
      const { error } = await client.rpc('admin_set_idea_status', { p_idea: id, p_status: status, p_note: note })
      fail(error)
    },

    async mergeIdea(id, into) {
      if (!UUID.test(into)) throw new RepoError('invalid', 'target')
      const { error } = await client.rpc('admin_merge_idea', { p_idea: id, p_into: into })
      fail(error)
    },

    async setIdeaHidden(id, hidden) {
      const { error } = await client.rpc('admin_set_idea_hidden', { p_idea: id, p_hidden: hidden })
      fail(error)
    },

    async setIdeaCommentHidden(id, hidden) {
      const { error } = await client.rpc('admin_set_comment_hidden', { p_comment: id, p_hidden: hidden })
      fail(error)
    },

    // ---- The course choice screen (docs/spec-join.md, "Cursos") ----

    async courseJoinOptions(courseId) {
      if (!UUID.test(courseId)) return null
      const { data, error } = await client.rpc('course_join_options', { p_course: courseId })
      fail(error)
      const r = data?.[0]
      if (!r) return null
      return {
        choice: r.choice, following: r.following, copyId: r.copy_id, requested: r.requested, invited: false,
        collaborator: r.collaborator, friends: r.friends, full: r.full, trails: r.trails, hidden: r.hidden,
      }
    },

    async setCourseJoinChoice(courseId, choice) {
      const { error } = await client.rpc('set_course_join_choice', { p_course: courseId, p_choice: choice })
      fail(error)
    },

    async followCourse(courseId) {
      const { error } = await client.rpc('follow_course', { p_course: courseId })
      fail(error)
    },

    async unfollowCourse(courseId, trails) {
      const { error } = await client.rpc('unfollow_course', { p_course: courseId, p_trails: trails })
      fail(error)
    },

    async listFollowedCourses() {
      const me = await uid()
      const { data: follows, error } = await client.from('course_follows').select('course_id, created_at').eq('user_id', me).order('created_at', { ascending: false })
      fail(error)
      const ids = (follows ?? []).map(f => f.course_id)
      if (!ids.length) return []
      // RLS keeps only the courses I may still see.
      const { data, error: cError } = await client.from('courses').select('*').in('id', ids)
      fail(cError)
      const order = new Map(ids.map((id, i) => [id, i]))
      const rows = (data ?? []).sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0))
      return (await toCourses(rows)).map(({ trails: _trails, isOwner: _owner, ...c }) => c)
    },

    async copyCourse(courseId) {
      const { data, error } = await client.rpc('copy_course', { p_course: courseId })
      fail(error)
      const r = data?.[0]
      if (!r) throw new RepoError('not_found')
      return { id: r.course_id, copied: r.copied, skipped: r.skipped }
    },

    async askToJoinCourse(courseId) {
      const { error } = await client.rpc('ask_to_join_course', { p_course: courseId })
      fail(error)
    },

    async withdrawCourseJoinRequest(courseId) {
      const { error } = await client.rpc('withdraw_course_join_request', { p_course: courseId })
      fail(error)
    },

    async incomingCourseJoinRequests() {
      const me = await uid()
      // RLS shows the owner only the open requests on their own courses.
      const { data, error } = await client.from('course_join_requests').select('course_id, user_id, asked_at').order('asked_at')
      fail(error)
      const rows = data ?? []
      if (!rows.length) return []
      const courseIds = [...new Set(rows.map(r => r.course_id))]
      const [coursesRes, linksRes, friendsRes, people] = await Promise.all([
        client.from('courses').select('id, title, emoji').in('id', courseIds),
        client.from('course_tracks').select('course_id, track_id').in('course_id', courseIds),
        client.from('friendships').select('requester_id, addressee_id').eq('status', 'accepted'),
        profilesByIds(rows.map(r => r.user_id)),
      ])
      fail(coursesRes.error)
      fail(linksRes.error)
      fail(friendsRes.error)
      const links = linksRes.data ?? []
      // The owner's own trails: what an approval would open, and how many are private (CJ19).
      const tracksRes = links.length
        ? await client.from('tracks').select('id, visibility, archived_at').in('id', [...new Set(links.map(l => l.track_id))])
        : { data: [] as { id: string, visibility: string, archived_at: string | null }[], error: null }
      fail(tracksRes.error)
      const live = new Map((tracksRes.data ?? []).filter(t => !t.archived_at).map(t => [t.id, t.visibility]))
      const countOf = (courseId: string, onlyPrivate: boolean) =>
        links.filter(l => l.course_id === courseId && live.has(l.track_id) && (!onlyPrivate || live.get(l.track_id) === 'private')).length
      const courses = new Map((coursesRes.data ?? []).map(c => [c.id, c]))
      const friendIds = new Set((friendsRes.data ?? []).map(f => (f.requester_id === me ? f.addressee_id : f.requester_id)))
      return rows.flatMap((r) => {
        const c = courses.get(r.course_id)
        const p = people.get(r.user_id)
        return c && p
          ? [{ courseId: c.id, courseTitle: c.title, courseEmoji: c.emoji, profile: p, askedAt: r.asked_at, friends: friendIds.has(r.user_id), trails: countOf(c.id, false), privateTrails: countOf(c.id, true) }]
          : []
      })
    },

    async decideCourseJoinRequest(courseId, userId, accept) {
      const { data, error } = await client.rpc('decide_course_join_request', { p_course: courseId, p_user: userId, p_accept: accept })
      fail(error)
      return typeof data === 'number' ? data : 0
    },
  }

  /** Rows of ideas with their authors and my votes. */
  async function toIdeas(rows: IdeaRow[], me: string): Promise<IdeaSummary[]> {
    if (!rows.length) return []
    const ids = rows.map(r => r.id)
    const [{ data: votes, error }, authors] = await Promise.all([
      client.from('idea_votes').select('idea_id').eq('user_id', me).in('idea_id', ids),
      profilesByIds(rows.map(r => r.author_id).filter((x): x is string => !!x)),
    ])
    fail(error)
    const voted = new Set((votes ?? []).map(v => v.idea_id))
    return rows.map(r => toIdeaSummary(r, me, voted, authors))
  }

  /** Rows of ai_builds with their files and the current path of a linked trail. */
  async function toBuilds(rows: BuildRow[]): Promise<AiBuild[]> {
    if (!rows.length) return []
    const ids = rows.map(r => r.id)
    const trackIds = [...new Set(rows.map(r => r.track_id).filter((x): x is string => !!x))]
    const [{ data: files, error }, tracks] = await Promise.all([
      client.from('ai_build_files').select('*').in('build_id', ids).order('created_at'),
      trackIds.length
        ? client.from('tracks').select('id, owner_id, slug, visibility, archived_at').in('id', trackIds)
        : Promise.resolve({ data: [] as Pick<TrackRow, 'id' | 'owner_id' | 'slug' | 'visibility' | 'archived_at'>[], error: null }),
    ])
    fail(error)
    fail(tracks.error)
    const owners = await profilesByIds((tracks.data ?? []).map(t => t.owner_id))
    const paths = new Map<string, string>()
    for (const t of tracks.data ?? []) {
      const o = owners.get(t.owner_id)
      if (o) paths.set(t.id, trailPath({ id: t.id, slug: t.slug, ownerHandle: o.handle, visibility: t.visibility, archived: t.archived_at !== null }))
    }
    return rows.map(r => ({
      id: r.id,
      goal: r.goal,
      research: r.research,
      trackId: r.track_id,
      trackPath: r.track_id ? (paths.get(r.track_id) ?? null) : null,
      linkedAt: r.linked_at,
      createdAt: r.created_at,
      updatedAt: r.updated_at,
      files: (files ?? []).filter(f => f.build_id === r.id).map(toBuildFile),
    }))
  }

  return repo
}

const toBuildFile = (r: BuildFileRow): AiBuildFile => ({
  id: r.id,
  buildId: r.build_id,
  name: r.name,
  mimeType: r.mime_type,
  size: r.size_bytes,
  createdAt: r.created_at,
})
