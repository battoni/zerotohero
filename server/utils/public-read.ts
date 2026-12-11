// What a signed-out visitor may see (docs/spec-previews.md), read with the anonymous
// client: the publishable key and no session, so the `to anon` RLS policies decide.
// Never the secret key. Demo mode has no data on the server, so it always answers null.
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '~~/shared/types/database'
import type { Phase, PublicCourseData, PublicProfileData, PublicShowcaseCourse, PublicShowcaseItem, PublicShowcaseTrail, PublicTrackData } from '~~/shared/types/domain'
import { courseProgress, shapeProfileCourses } from '~~/shared/utils/course'
import { SHOWCASE_LIMIT, mixShowcase, shapeShowcase, shapeShowcaseCourses } from '~~/shared/utils/showcase'
import { asResources } from '~~/shared/utils/track-list'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const HANDLE = /^[a-z0-9_]{3,20}$/

let anon: SupabaseClient<Database> | null = null

function anonClient(): SupabaseClient<Database> | null {
  const config = useRuntimeConfig()
  if (config.public.dataMode === 'demo') return null
  const { url, key } = config.public.supabase as { url?: string, key?: string }
  if (!url || !key) return null
  anon ??= createClient<Database>(url, key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  })
  return anon
}

function logged<T>(what: string, error: { message: string } | null, value: T): T | null {
  if (error) {
    console.error(`[public-read] ${what}: ${error.message}`)
    return null
  }
  return value
}

/** A public, non-archived trail; null for anything else (private, friends-only, archived, unknown, malformed). */
export async function readPublicTrack(id: string): Promise<PublicTrackData | null> {
  const db = anonClient()
  if (!db || !UUID.test(id)) return null
  const { data: t, error } = await db.from('tracks').select('id, owner_id, slug, title, goal, share_text, emoji, color')
    .eq('id', id).eq('visibility', 'public').is('archived_at', null).maybeSingle()
  if (!logged('track', error, t)) return null
  const [owner, phases, milestones] = await Promise.all([
    db.from('profiles').select('handle, display_name, avatar_url').eq('id', t!.owner_id).maybeSingle(),
    db.from('phases').select('id, title, position').eq('track_id', id).order('position'),
    db.from('milestones').select('id, phase_id, title, tag, position, due_date, completed_at, notes, practice, done_when, resources').eq('track_id', id).order('position'),
  ])
  if (!logged('owner', owner.error, owner.data) || !logged('phases', phases.error, phases.data) || !logged('milestones', milestones.error, milestones.data)) return null
  const ms = milestones.data!
  const shaped: Phase[] = phases.data!.map(p => ({
    id: p.id,
    title: p.title,
    position: p.position,
    milestones: ms.filter(m => m.phase_id === p.id).map(m => ({
      id: m.id,
      phaseId: m.phase_id,
      title: m.title,
      tag: m.tag,
      position: m.position,
      dueDate: m.due_date,
      completedAt: m.completed_at,
      timeSpentMinutes: null,
      evidenceCount: 0,
      notes: m.notes,
      practice: m.practice,
      doneWhen: m.done_when,
      resources: asResources(m.resources),
    })),
  }))
  return {
    id: t!.id,
    slug: t!.slug,
    title: t!.title,
    goal: t!.goal,
    shareText: t!.share_text,
    emoji: t!.emoji,
    color: t!.color,
    owner: { handle: owner.data!.handle, displayName: owner.data!.display_name, avatarUrl: owner.data!.avatar_url },
    done: ms.filter(m => m.completed_at).length,
    total: ms.length,
    phases: shaped,
  }
}

const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/

/**
 * A public trail by pretty URL (docs/spec-pretty-urls.md): current or old handle and
 * slug. The data carries the current handle and slug, so the page can point canonical
 * and og:url at the current address. resolve_track answers the anonymous caller only for
 * public, non-archived trails; anything else is null, like an unknown address.
 */
export async function readPublicTrailByPath(handle: string, slug: string): Promise<PublicTrackData | null> {
  const db = anonClient()
  const h = handle.toLowerCase()
  const s = slug.toLowerCase()
  if (!db || !HANDLE.test(h) || !SLUG.test(s) || s.length > 80) return null
  const { data, error } = await db.rpc('resolve_track', { p_handle: h, p_slug: s })
  const hit = logged('resolve', error, data)?.[0]
  return hit ? readPublicTrack(hit.track_id) : null
}

/**
 * Someone with at least one public trail or public course (K23), and only those; null
 * otherwise. The anon policy on profiles already lets a visitor read the owner of either.
 */
export async function readPublicProfile(handle: string): Promise<PublicProfileData | null> {
  const db = anonClient()
  const h = handle.toLowerCase()
  if (!db || !HANDLE.test(h)) return null
  const { data: p, error } = await db.from('profiles').select('id, handle, display_name, avatar_url').eq('handle', h).maybeSingle()
  if (!logged('profile', error, p)) return null
  const [tracksRes, coursesRes] = await Promise.all([
    db.from('tracks').select('id, slug, title, emoji, color')
      .eq('owner_id', p!.id).eq('visibility', 'public').is('archived_at', null).order('updated_at', { ascending: false }),
    db.from('courses').select('id, slug, title, emoji, color')
      .eq('owner_id', p!.id).eq('visibility', 'public').order('updated_at', { ascending: false }),
  ])
  const tracks = logged('profile tracks', tracksRes.error, tracksRes.data)
  const courses = logged('profile courses', coursesRes.error, coursesRes.data)
  if (!tracks || !courses || (!tracks.length && !courses.length)) return null
  const links = courses.length ? await db.rpc('course_trails', { p_courses: courses.map(c => c.id) }) : { data: [], error: null }
  if (!logged('profile course trails', links.error, links.data)) return null
  const ids = [...new Set([...tracks.map(t => t.id), ...links.data!.map(l => l.track_id)])]
  const { data: progress, error: pError } = ids.length
    ? await db.from('track_progress').select('track_id, total, done').in('track_id', ids)
    : { data: [], error: null }
  if (!logged('progress', pError, progress)) return null
  return {
    profile: { handle: p!.handle, displayName: p!.display_name, avatarUrl: p!.avatar_url },
    tracks: tracks.map((t) => {
      const pr = progress!.find(x => x.track_id === t.id)
      return { id: t.id, slug: t.slug, title: t.title, emoji: t.emoji, color: t.color, done: pr?.done ?? 0, total: pr?.total ?? 0 }
    }),
    courses: shapeProfileCourses(courses, links.data!, progress!),
  }
}

/**
 * Public trails and courses for the landing page's showcase (docs/spec-landing.md), mixed
 * by mixShowcase. Either half failing leaves it out; both failing is an empty strip.
 */
export async function readPublicShowcase(): Promise<PublicShowcaseItem[]> {
  const db = anonClient()
  if (!db) return []
  const [trails, courses] = await Promise.all([
    readShowcaseTrails(db).catch(() => []),
    readShowcaseCourses(db).catch(() => []),
  ])
  return mixShowcase(trails, courses)
}

/** Most copied, then most recently updated, with at least one milestone. */
async function readShowcaseTrails(db: SupabaseClient<Database>): Promise<PublicShowcaseTrail[]> {
  // A few extra rows: trails with no milestones are dropped after the progress read.
  const { data: tracks, error } = await db.from('tracks').select('id, owner_id, slug, title, emoji, color, copies_count')
    .eq('visibility', 'public').is('archived_at', null)
    .order('copies_count', { ascending: false }).order('updated_at', { ascending: false })
    .limit(SHOWCASE_LIMIT * 2)
  if (!logged('showcase tracks', error, tracks) || !tracks!.length) return []
  const [profiles, progress] = await Promise.all([
    db.from('profiles').select('id, handle, display_name, avatar_url').in('id', [...new Set(tracks!.map(t => t.owner_id))]),
    db.from('track_progress').select('track_id, total, done').in('track_id', tracks!.map(t => t.id)),
  ])
  if (!logged('showcase owners', profiles.error, profiles.data) || !logged('showcase progress', progress.error, progress.data)) return []
  return shapeShowcase(tracks!, profiles.data!, progress.data!)
}

/**
 * Most recently updated public courses. course_trails() answers the anonymous caller with
 * only the public, non-archived trails of each (K2, K19), so a private trail is neither
 * counted nor named; only counts and progress are read from them.
 */
async function readShowcaseCourses(db: SupabaseClient<Database>): Promise<PublicShowcaseCourse[]> {
  const { data: courses, error } = await db.from('courses').select('id, owner_id, slug, title, emoji, color')
    .eq('visibility', 'public').order('updated_at', { ascending: false })
    .limit(SHOWCASE_LIMIT * 2)
  if (!logged('showcase courses', error, courses) || !courses!.length) return []
  const [profiles, links] = await Promise.all([
    db.from('profiles').select('id, handle, display_name, avatar_url').in('id', [...new Set(courses!.map(c => c.owner_id))]),
    db.rpc('course_trails', { p_courses: courses!.map(c => c.id) }),
  ])
  if (!logged('showcase course owners', profiles.error, profiles.data) || !logged('showcase course trails', links.error, links.data)) return []
  const ids = [...new Set(links.data!.map(l => l.track_id))]
  const { data: progress, error: pError } = ids.length
    ? await db.from('track_progress').select('track_id, total, done').in('track_id', ids)
    : { data: [], error: null }
  if (!logged('showcase course progress', pError, progress)) return []
  return shapeShowcaseCourses(courses!, links.data!, profiles.data!, progress!)
}

/**
 * A public course (docs/spec-courses.md) with only its public, non-archived trails, in
 * order: course_trails() repeats the anon policies of course_tracks and tracks, leaving every
 * other trail out (K2) and numbering the rest 1..n (K19), so a private trail is neither
 * listed, counted nor betrayed by a gap. Null for anything but a public course.
 */
export async function readPublicCourse(id: string): Promise<PublicCourseData | null> {
  const db = anonClient()
  if (!db || !UUID.test(id)) return null
  const { data: c, error } = await db.from('courses').select('id, owner_id, slug, title, goal, emoji, color')
    .eq('id', id).eq('visibility', 'public').maybeSingle()
  if (!logged('course', error, c)) return null
  const [owner, links] = await Promise.all([
    db.from('profiles').select('handle, display_name, avatar_url').eq('id', c!.owner_id).maybeSingle(),
    db.rpc('course_trails', { p_courses: [id] }),
  ])
  if (!logged('course owner', owner.error, owner.data) || !logged('course trails', links.error, links.data)) return null
  const ids = [...links.data!].sort((a, b) => a.position - b.position).map(l => l.track_id)
  const [tracks, progress] = ids.length
    ? await Promise.all([
        db.from('tracks').select('id, slug, title, emoji, color').in('id', ids).eq('visibility', 'public').is('archived_at', null),
        db.from('track_progress').select('track_id, total, done, next_milestone_title').in('track_id', ids),
      ])
    : [{ data: [], error: null }, { data: [], error: null }]
  if (!logged('course tracks', tracks.error, tracks.data) || !logged('course progress', progress.error, progress.data)) return null
  const trails = ids.map(tid => tracks.data!.find(t => t.id === tid)).filter(t => !!t).map((t) => {
    const p = progress.data!.find(x => x.track_id === t!.id)
    return { id: t!.id, slug: t!.slug, title: t!.title, emoji: t!.emoji, color: t!.color, done: p?.done ?? 0, total: p?.total ?? 0, nextMilestoneTitle: p?.next_milestone_title ?? null }
  })
  const { done, total } = courseProgress(trails)
  return {
    id: c!.id,
    slug: c!.slug,
    title: c!.title,
    goal: c!.goal,
    emoji: c!.emoji,
    color: c!.color,
    owner: { handle: owner.data!.handle, displayName: owner.data!.display_name, avatarUrl: owner.data!.avatar_url },
    done,
    total,
    trails,
  }
}

/** A public course by pretty URL (/u/<handle>/c/<slug>, current or old handle and slug). */
export async function readPublicCourseByPath(handle: string, slug: string): Promise<PublicCourseData | null> {
  const db = anonClient()
  const h = handle.toLowerCase()
  const s = slug.toLowerCase()
  if (!db || !HANDLE.test(h) || !SLUG.test(s) || s.length > 80) return null
  const { data, error } = await db.rpc('resolve_course', { p_handle: h, p_slug: s })
  const hit = logged('resolve course', error, data)?.[0]
  return hit ? readPublicCourse(hit.course_id) : null
}
