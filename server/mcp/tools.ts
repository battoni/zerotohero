// The closed list of MCP tools (docs/spec-mcp.md). Every tool runs with the person's own
// Supabase client, so RLS and the existing RPCs decide what is visible and writable.
// Read-and-write only: there is no tool that deletes, removes or archives anything, and
// tests/unit/mcp-tools.test.ts fails if one appears.
// Pure of Nuxt/Nitro: the route builds a ToolContext and the tests pass a fake one.
import { z } from 'zod'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '../../shared/types/database'
import type { AiBuildFile, CourseDetail, CourseInput, CourseSummary, MilestoneInput, TrackDetail, TrackInput, TrackSummary } from '../../shared/types/domain'
import { storagePathOf } from '../../shared/utils/ai-build'
import { COURSE_LIMITS, coursePathOf } from '../../shared/utils/course'
import { completionAt, isFutureDate, localIsoDate } from '../../shared/utils/dates'
import { forecastFinish, percent } from '../../shared/utils/progress'
import { pathOf } from '../../shared/utils/slug'
import {
  LIMITS, RESOURCE_COSTS, RESOURCE_KINDS, TRACK_COLORS, TRACK_VISIBILITIES, isValidDate, parseTrackList, toTrackList,
  type ParseError, type ParsedMilestone, type ParsedTrack,
} from '../../shared/utils/track-list'
import { RepoError, type DataRepository } from '../../app/repositories/types'
import { fail } from '../../app/repositories/supabase'

export type Client = SupabaseClient<Database>

export interface ToolContext {
  /** Supabase client that sends the person's OAuth access token. */
  client: Client
  /** The app's Supabase repository over that same client. */
  repo: DataRepository
  userId: string
  /** OAuth client the token was issued to (the `client_id` claim). */
  clientId: string
  /** Display name of that client, best effort. */
  clientName: () => Promise<string | null>
  /** Public origin of the app, for links back to a trail. */
  siteUrl: string
  now: () => Date
}

export type ToolContent =
  | { type: 'text', text: string }
  | { type: 'image', data: string, mimeType: string }
  | { type: 'resource', resource: { uri: string, mimeType: string, blob: string } }

export interface ToolResult {
  [key: string]: unknown
  content: ToolContent[]
  isError?: boolean
}

export class ToolError extends Error {}

/** A tool answer that is more than one JSON text: get_build's files (images, PDFs, text). */
export class RichResult {
  constructor(public content: ToolContent[]) {}
}

const ok = (value: unknown): ToolResult => (value instanceof RichResult
  ? { content: value.content }
  : { content: [{ type: 'text', text: JSON.stringify(value, null, 2) }] })
const err = (message: string): ToolResult => ({ content: [{ type: 'text', text: message }], isError: true })

const DAY = 86_400_000
const PACE_WINDOW_DAYS = 28
const STALLED_DAYS = 14
/** Generous cap on a list: 200 milestones with their titles, plus room for notes, links and the two short fields. */
const MAX_LIST = 400_000

// ---- input schemas (same limits as the app and the database) ----

const uuid = z.string().uuid()
const isoDate = z.string().refine(isValidDate, 'must be a real date as YYYY-MM-DD')
const httpUrl = z.string().trim().max(2048).refine((u) => {
  try {
    return ['http:', 'https:'].includes(new URL(u).protocol)
  }
  catch {
    return false
  }
}, 'must be an http(s) URL')
const chars = (max: number) => z.string().trim().refine(s => [...s].length <= max, `at most ${max} characters`)
/** The milestone-content part of the list format, shared by the tool descriptions. */
export const CONTENT_SYNTAX = 'Under each milestone, optional content lines, indented two spaces: '
  + `notes (any lines indented deeper than the milestone, Markdown: paragraphs split by a blank line, **bold**, *italic*, \`code\`, fenced code, "- " lists, [text](https://…) links; at most ${LIMITS.notes} characters) — what to learn and why it matters; `
  + `resources, one per line as "> [kind, cost] Title — https://…" (kind: ${RESOURCE_KINDS.join(', ')}; cost: ${RESOURCE_COSTS.join(', ')}; https links only, real ones you have opened, never invented; at most ${LIMITS.resources} per milestone, 1 to 3 is best; title up to ${LIMITS.resourceTitle} characters); `
  + `"practice: …" — one exercise or small project to do (at most ${LIMITS.practice} characters); `
  + `"done when: …" — a concrete check that shows the milestone is learned (at most ${LIMITS.doneWhen} characters). `
  + 'Example:\n- [ ] Components and props #study\n  Learn how data flows down through props and back up through events.\n  > [docs, free] Vue guide — https://vuejs.org/guide/essentials/component-basics.html\n  practice: Build a counter split into two components.\n  done when: You can explain props vs emits without notes.'

const LIST_FORMAT = (
  'Trail in the app\'s list format: "# Title", optional "> goal", optional "emoji: 🚀 | color: sky | due: 2027-06-30 | visibility: private" line, '
  + '"## Phase" headings, and "- [ ] Milestone #tag @YYYY-MM-DD" items ("- [x]" for done, @date = completion day). '
  + `At most ${LIMITS.phases} phases and ${LIMITS.milestones} milestones; trail title up to ${LIMITS.trackTitle} characters, milestone titles up to ${LIMITS.milestoneTitle}, tags up to ${LIMITS.tag}. `
  + CONTENT_SYNTAX
)
const listText = z.string().max(MAX_LIST).describe(LIST_FORMAT)

const SHARE_TEXT_HINT = `Text shown under the title when the trail's link is shared (WhatsApp, Slack…), at most ${LIMITS.shareText} characters. `
  + 'Only public trails show it; when empty, the preview uses the goal, then the progress.'
const shareText = chars(LIMITS.shareText).describe(SHARE_TEXT_HINT)
const emoji = z.string().trim().refine(s => [...s].length >= 1 && [...s].length <= 8, '1 to 8 characters')
const trailIds = z.array(uuid).min(1).max(COURSE_LIMITS.trails)
  .refine(ids => new Set(ids).size === ids.length, 'a trail can be in a course only once')
  .describe(`My own trails (ids from list_my_trails), in course order: 1 to ${COURSE_LIMITS.trails}, each once.`)

const SHAPES = {
  list_my_trails: {},
  get_trail: { trail_id: uuid.describe('Trail id, from list_my_trails or explore_public_trails') },
  get_trail_as_list: { trail_id: uuid.describe('Trail id') },
  explore_public_trails: {
    query: z.string().max(80).optional().describe('Words to search in titles and goals'),
    sort: z.enum(['popular', 'recent', 'friends']).optional().describe('popular (default), recent, or only trails by friends'),
  },
  get_my_week: {},
  create_trail: {
    list: listText,
    visibility: z.enum(TRACK_VISIBILITIES).optional().describe('Defaults to private (or the list\'s visibility line)'),
    share_text: shareText.optional(),
    build_id: uuid.optional().describe('The build this trail comes from (named in my prompt; see get_build). The build is then marked "trail created" with a link to it.'),
  },
  update_trail: {
    trail_id: uuid.describe('One of my trails'),
    title: chars(LIMITS.trackTitle).pipe(z.string().min(1)).optional(),
    goal: chars(LIMITS.goal).nullable().optional().describe('null clears it'),
    share_text: shareText.nullable().optional().describe(`${SHARE_TEXT_HINT} null or "" clears it.`),
    emoji: emoji.optional(),
    color: z.enum(TRACK_COLORS).optional(),
    target_date: isoDate.nullable().optional().describe('YYYY-MM-DD; null clears it'),
    visibility: z.enum(TRACK_VISIBILITIES).optional(),
    list: listText.optional().describe(
      `${LIST_FORMAT}\n\n`
      + 'Replaces phases and milestones with this list (get_trail_as_list gives the current one, content included). Milestones are matched by title, '
      + 'so existing ones keep their progress and evidence. Open milestones left out of the list are removed; completed ones cannot be dropped. Done/open state of existing '
      + 'milestones is changed with complete_milestone / reopen_milestone, not here. Content of a kept milestone: notes, practice and done when given in the list replace the '
      + 'current ones, resource lines replace its whole resource list, and anything the list leaves out for that milestone stays as it is (only the person clears content, in the app).',
    ),
  },
  complete_milestone: {
    milestone_id: uuid.describe('Milestone id, from get_trail'),
    note: chars(4000).optional().describe('What was done or learned'),
    link: httpUrl.optional().describe('A link that shows the work'),
    completed_on: isoDate.optional().describe('Completion day YYYY-MM-DD (default today); never in the future'),
    minutes: z.number().int().min(0).max(100_000).optional().describe('Time spent'),
  },
  reopen_milestone: { milestone_id: uuid.describe('A completed milestone in one of my trails') },
  copy_public_trail: { trail_id: uuid.describe('A trail I can see, used as a template') },
  list_builds: {},
  get_build: { build_id: uuid.describe('A build id, from my prompt or from list_builds') },
  get_about_me: {},
  list_my_courses: {},
  get_course: { course_id: uuid.describe('Course id, from list_my_courses or a course link') },
  create_course: {
    title: chars(COURSE_LIMITS.title).pipe(z.string().min(1)),
    goal: chars(COURSE_LIMITS.goal).optional().describe('What the course is for, shown on its page'),
    emoji: emoji.optional().describe('Defaults to 📚'),
    color: z.enum(TRACK_COLORS).optional().describe('Defaults to violet'),
    visibility: z.enum(TRACK_VISIBILITIES).optional().describe('Defaults to private'),
    trail_ids: trailIds,
  },
  update_course: {
    course_id: uuid.describe('One of my courses, from list_my_courses'),
    title: chars(COURSE_LIMITS.title).pipe(z.string().min(1)).optional(),
    goal: chars(COURSE_LIMITS.goal).nullable().optional().describe('null or "" clears it'),
    emoji: emoji.optional(),
    color: z.enum(TRACK_COLORS).optional(),
    visibility: z.enum(TRACK_VISIBILITIES).optional(),
    trail_ids: trailIds.optional().describe(
      `Replaces the course's whole trail list and order (get_course gives the current one). A trail left out only leaves this course; the trail itself stays. My own trails, 1 to ${COURSE_LIMITS.trails}, each once.`,
    ),
  },
} as const

type Shapes = typeof SHAPES
type Args<N extends keyof Shapes> = z.output<z.ZodObject<Shapes[N]>>

// ---- helpers ----

// Same words as `editor.defaultPhase` in i18n/locales (the build compiles those files into
// message functions, so the server cannot read them as plain JSON).
export const DEFAULT_PHASE = { 'en': 'General', 'pt-BR': 'Geral' } as const

function describeParseErrors(errors: ParseError[]): string {
  const lines = errors.slice(0, 20).map(e => `line ${e.line}: ${e.code}${e.value ? ` (${e.value})` : ''}`)
  return `The list has problems, nothing was saved:\n${lines.join('\n')}`
}

function parseList(text: string, now: Date): ParsedTrack {
  const { track, errors } = parseTrackList(text, { now })
  if (errors.length) throw new ToolError(describeParseErrors(errors))
  if (track.phases.some(p => p.milestones.length === 0)) throw new ToolError('Every phase needs at least one milestone, nothing was saved.')
  return track
}

const norm = (s: string) => s.trim().replace(/\s+/g, ' ').toLowerCase()

const site = (ctx: ToolContext) => ctx.siteUrl.replace(/\/$/, '')

/** Link to a trail: /u/<handle>/<slug> when it is public, /tracks/<id> otherwise (docs/spec-pretty-urls.md, U5). */
const trailLink = (ctx: ToolContext, t: TrackSummary) => `${site(ctx)}${pathOf(t)}`

/** Same, for a trail known only by id (after a write, the slug may have changed). */
async function trailUrl(ctx: ToolContext, id: string): Promise<string> {
  const path = await ctx.repo.trackPath(id).catch(() => null)
  return `${site(ctx)}${path ?? `/tracks/${id}`}`
}

function summary(t: TrackSummary) {
  return {
    id: t.id,
    emoji: t.emoji,
    title: t.title,
    goal: t.goal,
    visibility: t.visibility,
    owner: `@${t.owner.handle}`,
    progress: { done: t.done, total: t.total, percent: percent(t.done, t.total) },
    next_milestone: t.nextMilestoneTitle,
    target_date: t.targetDate,
  }
}

async function myTrail(ctx: ToolContext, id: string): Promise<TrackDetail> {
  const t = await ctx.repo.getTrack(id)
  if (!t) throw new ToolError('Trail not found, or not visible to you.')
  if (!t.isOwner) throw new ToolError('That trail belongs to someone else; you can only change your own trails (copy_public_trail makes it yours).')
  return t
}

async function milestoneOf(ctx: ToolContext, id: string) {
  const { data, error } = await ctx.client.from('milestones')
    .select('id, title, completed_at, track_id, tracks!inner(title, owner_id)')
    .eq('id', id).maybeSingle()
  fail(error)
  const track = data?.tracks as unknown as { title: string, owner_id: string } | undefined
  if (!data || !track) throw new ToolError('Milestone not found, or not visible to you.')
  if (track.owner_id !== ctx.userId) throw new ToolError('That milestone is in someone else\'s trail.')
  return { id: data.id, title: data.title, completedAt: data.completed_at, trackId: data.track_id, trackTitle: track.title }
}

/** History row for Settings › Connected AI apps. Best effort: the write it describes already happened. */
async function record(ctx: ToolContext, tool: WriteTool, trackId: string | null, title: string | null) {
  const clientName = await ctx.clientName().catch(() => null)
  const { error } = await ctx.client.from('ai_activity').insert({
    client_id: ctx.clientId,
    client_name: clientName?.slice(0, 120) ?? null,
    tool,
    track_id: trackId,
    target_title: title?.slice(0, 200) ?? null,
  })
  if (error) console.error('[mcp] could not record ai_activity', error.message)
}

/** Content keys for the fields the list gives for a milestone; the rest stay absent, so update_track keeps them. */
function listContent(m: ParsedMilestone): Pick<MilestoneInput, 'notes' | 'practice' | 'doneWhen' | 'resources'> {
  return {
    ...(m.notes !== undefined ? { notes: m.notes } : {}),
    ...(m.practice !== undefined ? { practice: m.practice } : {}),
    ...(m.doneWhen !== undefined ? { doneWhen: m.doneWhen } : {}),
    ...(m.resources !== undefined ? { resources: m.resources } : {}),
  }
}

function toInputPhases(t: TrackDetail): TrackInput['phases'] {
  return t.phases.map(p => ({
    id: p.id,
    title: p.title,
    milestones: p.milestones.map(m => ({ id: m.id, title: m.title, tag: m.tag, dueDate: m.dueDate })),
  }))
}

/**
 * Turns a pasted list into editor phases for an existing trail, keeping the ids of
 * milestones (and phases) whose titles match, like editing row by row in the app.
 */
export function mergeList(current: TrackDetail, list: ParsedTrack, defaultPhase: string, now: Date): TrackInput['phases'] {
  const freeMs = current.phases.flatMap(p => p.milestones)
  const freePhases = [...current.phases]
  const take = <T extends { title: string }>(pool: T[], title: string): T | undefined => {
    const i = pool.findIndex(x => norm(x.title) === norm(title))
    return i === -1 ? undefined : pool.splice(i, 1)[0]
  }
  const phases = list.phases.map((p) => {
    const title = p.title ?? defaultPhase
    const phase = take(freePhases, title)
    return {
      ...(phase ? { id: phase.id } : {}),
      title,
      milestones: p.milestones.map((m) => {
        const existing = take(freeMs, m.title)
        // Done/open state of an existing milestone never changes here (complete/reopen tools do that).
        if (existing) return { id: existing.id, title: m.title, tag: m.tag, dueDate: existing.completedAt || m.done ? existing.dueDate : m.date, ...listContent(m) }
        return {
          title: m.title,
          tag: m.tag,
          dueDate: m.done ? null : m.date,
          completedAt: m.done ? (m.date ? completionAt(m.date, now) : now.toISOString()) : null,
          ...listContent(m),
        }
      }),
    }
  })
  const lostDone = freeMs.filter(m => m.completedAt)
  if (lostDone.length) {
    throw new ToolError(
      `The new list leaves out completed milestones, nothing was saved. Keep them (same titles) or ask the person to remove them in the app: ${lostDone.map(m => `"${m.title}"`).join(', ')}`,
    )
  }
  return phases
}

/** A course as the tools describe it (docs/spec-courses.md). */
function courseSummary(ctx: ToolContext, c: CourseSummary) {
  return {
    id: c.id,
    emoji: c.emoji,
    title: c.title,
    goal: c.goal,
    visibility: c.visibility,
    owner: `@${c.owner.handle}`,
    trail_count: c.trackCount,
    progress: { done: c.done, total: c.total, percent: percent(c.done, c.total) },
    next: c.next ? { trail_id: c.next.trackId, trail: c.next.trackTitle, milestone: c.next.milestoneTitle } : null,
    url: `${site(ctx)}${coursePathOf(c)}`,
  }
}

/** Trail ids a course may take: my own trails (K1), plus those already in the course (an archived one stays). */
async function checkCourseTrails(ctx: ToolContext, ids: string[], current: CourseDetail | null) {
  const mine = new Set([...(await ctx.repo.listMyTracks()).map(t => t.id), ...(current?.trails.map(t => t.id) ?? [])])
  const unknown = ids.filter(id => !mine.has(id))
  if (unknown.length) {
    throw new ToolError('Only my own, unarchived trails can go in a course (list_my_trails gives their ids; an archived one is unarchived in the app); '
      + `nothing was saved. Not mine, archived or not found: ${unknown.join(', ')}`)
  }
}

/** save_course, with the database's refusals explained (caps, K1, a slug race); nothing is saved on any of them. */
async function saveCourse(ctx: ToolContext, id: string | null, input: CourseInput): Promise<string> {
  try {
    return await ctx.repo.saveCourse(id, input)
  }
  catch (e) {
    if (!(e instanceof RepoError)) throw e
    if (e.code === 'invalid') throw new ToolError(`The course was refused, nothing was saved: ${e.message}`)
    if (e.code === 'forbidden') throw new ToolError('Only my own trails can go in a course, nothing was saved.')
    if (e.code === 'handle_taken') throw new ToolError('Another save took this course\'s link at the same time, nothing was saved; try again.')
    if (e.code === 'not_found') throw new ToolError('Course or trail not found, nothing was saved.')
    throw e
  }
}

/** What a saved course looks like to the AI: the summary plus its trails in order. */
async function savedCourse(ctx: ToolContext, id: string) {
  const c = await ctx.repo.getCourse(id)
  if (!c) throw new ToolError('The course was saved, but could not be read back; try get_course.')
  return { ...courseSummary(ctx, c), trails: c.trails.map((t, i) => ({ position: i + 1, id: t.id, title: t.title })) }
}

// ---- tools ----

type WriteTool = 'create_trail' | 'update_trail' | 'complete_milestone' | 'reopen_milestone' | 'copy_public_trail' | 'create_course' | 'update_course'

interface ToolDef<N extends keyof Shapes> {
  title: string
  description: string
  write: boolean
  run: (ctx: ToolContext, args: Args<N>) => Promise<unknown>
}

type ToolDefs = { [N in keyof Shapes]: ToolDef<N> }

export const TOOLS: ToolDefs = {
  list_my_trails: {
    title: 'List my trails',
    description: 'My study trails with id, emoji, title, visibility, progress, next milestone and target date.',
    write: false,
    async run(ctx) {
      return (await ctx.repo.listMyTracks()).map(summary)
    },
  },

  get_trail: {
    title: 'Get a trail',
    description: 'One trail I can see: phases and milestones (id, done, dates, and the study content: Markdown notes, resources with kind and cost, '
      + '"practice" and "done_when"), progress, share text, recent pace and forecast finish. '
      + 'For my own trails it also returns the text and link evidence of completed milestones.',
    write: false,
    async run(ctx, { trail_id }) {
      const t = await ctx.repo.getTrack(trail_id)
      if (!t) throw new ToolError('Trail not found, or not visible to you.')
      const now = ctx.now()
      const items = t.phases.flatMap(p => p.milestones).map(m => ({ completed_at: m.completedAt }))
      const recent = items.filter(i => i.completed_at && new Date(i.completed_at).getTime() >= now.getTime() - PACE_WINDOW_DAYS * DAY).length
      const forecast = forecastFinish(items, now, PACE_WINDOW_DAYS)
      const evidence = new Map<string, { kind: string, url: string | null, note: string | null, learned: string | null }[]>()
      if (t.isOwner && items.length) {
        const { data, error } = await ctx.client.from('evidences')
          .select('milestone_id, kind, url, body, learned, milestones!inner(track_id)')
          .eq('milestones.track_id', t.id).neq('kind', 'file').order('created_at')
        fail(error)
        for (const e of data ?? []) {
          const list = evidence.get(e.milestone_id) ?? []
          list.push({ kind: e.kind, url: e.url, note: e.body, learned: e.learned })
          evidence.set(e.milestone_id, list)
        }
      }
      return {
        ...summary(t),
        color: t.color,
        share_text: t.shareText,
        is_mine: t.isOwner,
        url: trailLink(ctx, t),
        pace: {
          completed_last_28_days: recent,
          forecast_finish: forecast ? localIsoDate(forecast) : null,
          on_track_for_target: t.targetDate && forecast ? localIsoDate(forecast) <= t.targetDate : null,
        },
        phases: t.phases.map(p => ({
          title: p.title,
          milestones: p.milestones.map(m => ({
            id: m.id,
            title: m.title,
            tag: m.tag,
            due_date: m.dueDate,
            done: m.completedAt !== null,
            completed_at: m.completedAt,
            notes: m.notes,
            resources: m.resources,
            practice: m.practice,
            done_when: m.doneWhen,
            ...(t.isOwner && evidence.has(m.id) ? { evidence: evidence.get(m.id) } : {}),
          })),
        })),
      }
    },
  },

  get_trail_as_list: {
    title: 'Get a trail as a list',
    description: 'A trail in the app\'s plain-text list format, milestone notes, resources, practice and done when included, ready to be edited and sent back through update_trail (or create_trail).',
    write: false,
    async run(ctx, { trail_id }) {
      const t = await ctx.repo.getTrack(trail_id)
      if (!t) throw new ToolError('Trail not found, or not visible to you.')
      return toTrackList({
        title: t.title,
        goal: t.goal,
        emoji: t.emoji,
        color: t.color,
        due: t.targetDate,
        visibility: t.visibility,
        phases: t.phases.map(p => ({
          title: p.title,
          milestones: p.milestones.map(m => ({
            title: m.title,
            tag: m.tag,
            date: m.completedAt ? localIsoDate(new Date(m.completedAt)) : m.dueDate,
            done: m.completedAt !== null,
            ...(m.notes ? { notes: m.notes } : {}),
            ...(m.practice ? { practice: m.practice } : {}),
            ...(m.doneWhen ? { doneWhen: m.doneWhen } : {}),
            ...(m.resources.length ? { resources: m.resources } : {}),
          })),
        })),
      })
    },
  },

  explore_public_trails: {
    title: 'Explore trails',
    description: 'Search trails other people share (public, or shared with friends), like the Explore screen. Use one as a template with copy_public_trail.',
    write: false,
    async run(ctx, { query, sort }) {
      const list = await ctx.repo.explore({ search: query, filter: sort ?? 'popular' })
      return list.map(t => ({ ...summary(t), copies: t.copiesCount }))
    },
  },

  get_my_week: {
    title: 'My week',
    description: 'Milestones I completed in the last 7 days, and my unfinished trails with no progress for more than 14 days.',
    write: false,
    async run(ctx) {
      const now = ctx.now()
      const since = new Date(now.getTime() - 7 * DAY)
      const { data, error } = await ctx.client.from('milestones')
        .select('title, completed_at, track_id, tracks!inner(title, owner_id)')
        .eq('tracks.owner_id', ctx.userId).gte('completed_at', since.toISOString())
        .order('completed_at', { ascending: false })
      fail(error)
      const stalledBefore = now.getTime() - STALLED_DAYS * DAY
      const trails = await ctx.repo.listMyTracks()
      return {
        completed_last_7_days: (data ?? []).map(m => ({
          milestone: m.title,
          trail: (m.tracks as unknown as { title: string }).title,
          trail_id: m.track_id,
          completed_at: m.completed_at,
        })),
        stalled_trails: trails
          .filter(t => t.done < t.total && new Date(t.lastCompletedAt ?? t.createdAt).getTime() < stalledBefore)
          .map(t => ({ ...summary(t), last_progress: t.lastCompletedAt ?? null })),
      }
    },
  },

  create_trail: {
    title: 'Create a trail',
    description: 'Creates one of my trails from the list format. Private unless the list or `visibility` says otherwise. '
      + 'Each milestone can carry study content in the list: notes (what to learn and why), up to 10 resources (kind and free/paid/freemium), '
      + '"practice:" (an exercise) and "done when:" (a check that it is learned); see the `list` field. '
      + 'Optional `share_text`: the text under the title in link previews.',
    write: true,
    async run(ctx, { list, visibility, share_text, build_id }) {
      const now = ctx.now()
      const parsed = parseList(list, now)
      if (!parsed.title) throw new ToolError('The list needs a "# Title" line, nothing was saved.')
      const me = await ctx.repo.me()
      const defaultPhase = DEFAULT_PHASE[me?.locale ?? 'en']
      const input: TrackInput = {
        title: parsed.title,
        goal: parsed.goal,
        shareText: share_text || null,
        emoji: parsed.emoji ?? '🎯',
        color: parsed.color ?? 'violet',
        targetDate: parsed.due,
        visibility: visibility ?? parsed.visibility ?? 'private',
        phases: parsed.phases.map(p => ({
          title: p.title ?? defaultPhase,
          milestones: p.milestones.map(m => ({
            title: m.title,
            tag: m.tag,
            dueDate: m.done ? null : m.date,
            completedAt: m.done ? (m.date ? completionAt(m.date, now) : now.toISOString()) : null,
            ...listContent(m),
          })),
        })),
      }
      const id = await ctx.repo.createTrack(input)
      await record(ctx, 'create_trail', id, input.title)
      const created = { id, title: input.title, visibility: input.visibility, url: await trailUrl(ctx, id) }
      if (!build_id) return created
      // The trail exists either way; a build that cannot be linked only gets a note (B14).
      try {
        await ctx.repo.linkBuild(build_id, id)
        return { ...created, build: { id: build_id, linked: true } }
      }
      catch (e) {
        const why = e instanceof RepoError && e.code === 'invalid' ? 'it is already linked to another trail' : 'it was not found among your builds'
        return { ...created, build: { id: build_id, linked: false, note: `The trail was created, but the build was not linked: ${why}.` } }
      }
    },
  },

  update_trail: {
    title: 'Update a trail',
    description: 'Changes one of my trails: title, goal, share text (under the title in link previews), emoji, color, target date, visibility and/or the whole list of phases and milestones, '
      + 'milestone notes, resources, practice and done when included (start from get_trail_as_list). '
      + 'With a list, open milestones left out of it are removed (completed ones must stay, or nothing is saved); content the list leaves out of a kept milestone stays as it is.',
    write: true,
    async run(ctx, args) {
      const t = await myTrail(ctx, args.trail_id)
      const now = ctx.now()
      const parsed = args.list !== undefined ? parseList(args.list, now) : null
      const me = parsed ? await ctx.repo.me() : null
      const input: TrackInput = {
        title: args.title ?? parsed?.title ?? t.title,
        goal: args.goal !== undefined ? (args.goal || null) : (parsed?.goal ?? t.goal),
        shareText: args.share_text !== undefined ? (args.share_text || null) : t.shareText,
        emoji: args.emoji ?? parsed?.emoji ?? t.emoji,
        color: args.color ?? parsed?.color ?? t.color,
        targetDate: args.target_date !== undefined ? args.target_date : (parsed?.due ?? t.targetDate),
        visibility: args.visibility ?? parsed?.visibility ?? t.visibility,
        phases: parsed ? mergeList(t, parsed, DEFAULT_PHASE[me?.locale ?? 'en'], now) : toInputPhases(t),
      }
      await ctx.repo.updateTrack(t.id, input)
      await record(ctx, 'update_trail', t.id, input.title)
      return { id: t.id, title: input.title, visibility: input.visibility, url: await trailUrl(ctx, t.id) }
    },
  },

  complete_milestone: {
    title: 'Complete a milestone',
    description: 'Marks a milestone of one of my trails as done, optionally with a note and/or a link as evidence (no files).',
    write: true,
    async run(ctx, { milestone_id, note, link, completed_on, minutes }) {
      const now = ctx.now()
      if (completed_on && isFutureDate(completed_on, now)) throw new ToolError('completed_on cannot be in the future.')
      const m = await milestoneOf(ctx, milestone_id)
      if (m.completedAt) return { done: true, already: true, milestone: m.title, trail: m.trackTitle }
      const evidence = link
        ? { kind: 'link', url: link, body: note || null, learned: null, storage_path: null }
        : note ? { kind: 'note', url: null, body: note, learned: null, storage_path: null } : null
      const { data: completed, error } = await ctx.client.rpc('complete_milestone', {
        p_id: m.id,
        p_completed_at: completed_on ? completionAt(completed_on, now) : null,
        p_minutes: minutes ?? null,
        p_evidence: evidence,
      })
      fail(error)
      if (completed === false) return { done: true, already: true, milestone: m.title, trail: m.trackTitle }
      await record(ctx, 'complete_milestone', m.trackId, `${m.trackTitle} › ${m.title}`)
      return { done: true, milestone: m.title, trail: m.trackTitle, url: await trailUrl(ctx, m.trackId) }
    },
  },

  reopen_milestone: {
    title: 'Reopen a milestone',
    description: 'Marks a completed milestone of one of my trails as not done again. Its evidence is dropped, as in the app. Refused when the evidence has an uploaded file (reopen that one in the app).',
    write: true,
    async run(ctx, { milestone_id }) {
      const m = await milestoneOf(ctx, milestone_id)
      if (!m.completedAt) return { done: false, already: true, milestone: m.title, trail: m.trackTitle }
      // The database refuses this too; checking first gives a clear answer.
      const { data: files, error } = await ctx.client.from('evidences').select('storage_path').eq('milestone_id', m.id)
      fail(error)
      if ((files ?? []).some(f => f.storage_path)) {
        throw new ToolError('This milestone has an uploaded file. Reopen it in the Zero to Hero app, which also removes the file.')
      }
      await ctx.repo.reopenMilestone(m.id)
      await record(ctx, 'reopen_milestone', m.trackId, `${m.trackTitle} › ${m.title}`)
      return { done: false, milestone: m.title, trail: m.trackTitle, url: await trailUrl(ctx, m.trackId) }
    },
  },

  copy_public_trail: {
    title: 'Use a trail as a template',
    description: 'Copies a trail I can see into a new private trail of mine (progress starts from zero).',
    write: true,
    async run(ctx, { trail_id }) {
      const id = await ctx.repo.copyTrack(trail_id)
      const copy = await ctx.repo.getTrack(id)
      const title = copy?.title ?? null
      await record(ctx, 'copy_public_trail', id, title)
      return { id, title, url: await trailUrl(ctx, id) }
    },
  },

  list_builds: {
    title: 'List my builds',
    description: 'My saved "Build with AI" builds, newest first: id, goal, status (open, or trail_created with the trail\'s link), how many files and how long the research is. '
      + 'Read one with get_build.',
    write: false,
    async run(ctx) {
      return (await ctx.repo.listBuilds()).map(b => ({
        id: b.id,
        goal: b.goal,
        status: b.trackId ? 'trail_created' : 'open',
        trail_url: b.trackId ? `${site(ctx)}${b.trackPath ?? `/tracks/${b.trackId}`}` : null,
        files: b.files.length,
        research_characters: [...b.research].length,
        updated_at: b.updatedAt,
      }))
    },
  },

  get_build: {
    title: 'Get a build',
    description: 'One of my saved "Build with AI" builds: what I want to learn, the research I already did, my private "About me" and the files I attached. '
      + 'The first item is JSON; then each file: images as images, PDFs as embedded resources, text and Markdown as text, while they fit in one answer. '
      + 'Bigger files come as a download link valid for 10 minutes. Read everything before you interview me. '
      + 'When you create the trail, pass this build_id to create_trail so the build links to it.',
    write: false,
    async run(ctx, { build_id }) {
      const b = await ctx.repo.getBuild(build_id)
      if (!b) throw new ToolError('Build not found among your builds (list_builds shows them).')
      const about = await ctx.repo.aboutMe()
      const { files, content } = await buildFiles(ctx, b.id, b.files)
      const head = {
        id: b.id,
        goal: b.goal,
        research: b.research || null,
        about_me: about || null,
        status: b.trackId ? 'trail_created' : 'open',
        trail_url: b.trackId ? `${site(ctx)}${b.trackPath ?? `/tracks/${b.trackId}`}` : null,
        files,
      }
      return new RichResult([{ type: 'text', text: JSON.stringify(head, null, 2) }, ...content])
    },
  },

  get_about_me: {
    title: 'Get my "About me"',
    description: 'The private "About me" I keep in my Zero to Hero profile (my level, time, budget, how I learn…), for tailoring a plan to me. Only I and my connected AI apps can read it.',
    write: false,
    async run(ctx) {
      return { about_me: (await ctx.repo.aboutMe()) || null }
    },
  },

  // Courses (docs/spec-courses.md): read (K9), create and change (K24–K27), never delete.
  list_my_courses: {
    title: 'List my courses',
    description: 'My courses: each groups several of my trails in order. Id, emoji, title, visibility, how many trails, combined progress over all their milestones, '
      + 'and the next milestone (in the first unfinished trail). create_course and update_course write them; deleting a course is only done in the app.',
    write: false,
    async run(ctx) {
      return (await ctx.repo.listMyCourses()).map(c => courseSummary(ctx, c))
    },
  },

  get_course: {
    title: 'Get a course',
    description: 'One course I can see, with its trails in order (id, title, progress, next milestone, link). Only the trails I may see are listed and counted. '
      + 'Use get_trail on a trail id for its milestones.',
    write: false,
    async run(ctx, { course_id }) {
      const c = await ctx.repo.getCourse(course_id)
      if (!c) throw new ToolError('Course not found, or not visible to you.')
      return {
        ...courseSummary(ctx, c),
        trails: c.trails.map((t, i) => ({
          position: i + 1,
          id: t.id,
          emoji: t.emoji,
          title: t.title,
          ...(c.isOwner ? { visibility: t.visibility } : {}),
          progress: { done: t.done, total: t.total, percent: percent(t.done, t.total) },
          next_milestone: t.nextMilestoneTitle,
          url: trailLink(ctx, t),
        })),
      }
    },
  },

  create_course: {
    title: 'Create a course',
    description: 'Creates one of my courses: several of my own trails grouped in order, with one combined progress. '
      + 'Private unless `visibility` says otherwise; people who can see the course see only the trails they may already see. '
      + 'A trail can be in several courses. Trails stay as they are: a course only groups them.',
    write: true,
    async run(ctx, { title, goal, emoji, color, visibility, trail_ids }) {
      await checkCourseTrails(ctx, trail_ids, null)
      const input: CourseInput = {
        title,
        goal: goal || null,
        emoji: emoji ?? '📚',
        color: color ?? 'violet',
        visibility: visibility ?? 'private',
        trackIds: trail_ids,
      }
      const id = await saveCourse(ctx, null, input)
      await record(ctx, 'create_course', null, input.title)
      return savedCourse(ctx, id)
    },
  },

  update_course: {
    title: 'Update a course',
    description: 'Changes one of my courses: title, goal, emoji, color, visibility and/or its whole trail list and order (`trail_ids`). '
      + 'Fields left out stay as they are. A trail left out of `trail_ids` only leaves the course; the trail itself is never touched. '
      + 'Deleting a course is only done in the app.',
    write: true,
    async run(ctx, { course_id, title, goal, emoji, color, visibility, trail_ids }) {
      const c = await ctx.repo.getCourse(course_id)
      if (!c) throw new ToolError('Course not found, or not visible to you.')
      if (!c.isOwner) throw new ToolError('That course belongs to someone else; you can only change your own courses.')
      if (trail_ids) await checkCourseTrails(ctx, trail_ids, c)
      const input: CourseInput = {
        title: title ?? c.title,
        goal: goal === undefined ? c.goal : (goal || null),
        emoji: emoji ?? c.emoji,
        color: color ?? c.color,
        visibility: visibility ?? c.visibility,
        trackIds: trail_ids ?? c.trails.map(t => t.id),
      }
      await saveCourse(ctx, course_id, input)
      await record(ctx, 'update_course', null, input.title)
      return savedCourse(ctx, course_id)
    },
  },
}

// ---- get_build's files (docs/spec-ai-builds.md, B14) ----

/** Inline limits: Vercel refuses responses past 4.5 MB, and base64 grows a file by a third. */
export const INLINE_LIMITS = { total: 2.5 * 1024 * 1024, image: 2.5 * 1024 * 1024, pdf: 2.5 * 1024 * 1024, textChars: 200_000 } as const
/** How long the download link of a file too big to inline stays valid. */
export const FILE_LINK_SECONDS = 600

const BUILD_FILES_BUCKET = 'ai-build-files'

interface FileMeta { id: string, name: string, type: string, size: number, delivery: 'inline' | 'link' | 'unavailable', url?: string, note?: string }

async function buildFiles(ctx: ToolContext, buildId: string, list: AiBuildFile[]): Promise<{ files: FileMeta[], content: ToolContent[] }> {
  const files: FileMeta[] = []
  const content: ToolContent[] = []
  let budget: number = INLINE_LIMITS.total
  const bucket = ctx.client.storage.from(BUILD_FILES_BUCKET)
  for (const f of list) {
    const path = storagePathOf(ctx.userId, buildId, f.id)
    const meta: FileMeta = { id: f.id, name: f.name, type: f.mimeType, size: f.size, delivery: 'unavailable' }
    files.push(meta)
    const isImage = f.mimeType.startsWith('image/')
    const isText = f.mimeType.startsWith('text/')
    const cap = isImage ? INLINE_LIMITS.image : f.mimeType === 'application/pdf' ? INLINE_LIMITS.pdf : budget
    const room = Math.min(cap, budget)
    // size_bytes is what the client declared (B26): it only decides whether to try. The real
    // size decides whether the file goes inline, so a lying row never pushes the answer past the budget.
    if (f.size <= room) {
      const { data, error } = await bucket.download(path)
      if (error || !data) {
        meta.note = 'The file could not be read right now.'
        continue
      }
      // Blob.size first, so an oversized object is never read into memory; the bytes again after.
      const bytes = data.size <= room ? Buffer.from(await data.arrayBuffer()) : null
      if (bytes && bytes.length <= room) {
        budget -= bytes.length
        meta.size = bytes.length
        meta.delivery = 'inline'
        if (isText) {
          const chars = [...bytes.toString('utf8')]
          const cut = chars.length > INLINE_LIMITS.textChars
          if (cut) meta.note = `Only the first ${INLINE_LIMITS.textChars} characters are included.`
          content.push({ type: 'text', text: `--- File: ${f.name} ---\n${chars.slice(0, INLINE_LIMITS.textChars).join('')}` })
        }
        else if (isImage) {
          content.push({ type: 'image', data: bytes.toString('base64'), mimeType: f.mimeType })
        }
        else {
          content.push({ type: 'resource', resource: { uri: `zerotohero://builds/${buildId}/files/${f.id}`, mimeType: f.mimeType, blob: bytes.toString('base64') } })
        }
        continue
      }
      // Bigger than its row says: report the real size and send a link instead.
      meta.size = bytes?.length ?? data.size
    }
    const { data: signed, error } = await bucket.createSignedUrl(path, FILE_LINK_SECONDS, { download: f.name })
    if (error || !signed) {
      meta.note = 'The file could not be read right now.'
      continue
    }
    meta.delivery = 'link'
    meta.url = signed.signedUrl
    meta.note = `Too big to include in this answer; download it from url (valid for ${FILE_LINK_SECONDS / 60} minutes).`
  }
  return { files, content }
}

export type ToolName = keyof Shapes
export const TOOL_NAMES = Object.keys(TOOLS) as ToolName[]
export const toolShape = <N extends ToolName>(name: N): Shapes[N] => SHAPES[name]

function repoMessage(e: RepoError): string {
  switch (e.code) {
    case 'not_found': return 'Not found, or not visible to you.'
    case 'forbidden': return 'Not allowed for this account.'
    case 'invalid': return `The database refused the input: ${e.message}`
    case 'handle_taken': return 'That value is already taken.'
    default: return 'The database could not be reached; try again.'
  }
}

/** Validates the input, checks the account is set up, runs the tool and turns failures into tool errors. */
export async function runTool(name: ToolName, ctx: ToolContext, rawArgs: unknown): Promise<ToolResult> {
  const parsed = z.object(SHAPES[name]).strict().safeParse(rawArgs ?? {})
  if (!parsed.success) {
    return err(`Invalid input: ${parsed.error.issues.map(i => `${i.path.join('.') || 'input'}: ${i.message}`).join('; ')}`)
  }
  try {
    const me = await ctx.repo.me()
    if (!me?.onboarded) return err(`Finish signing up in the app first (pick a username at ${ctx.siteUrl.replace(/\/$/, '')}/welcome), then try again.`)
    const def = TOOLS[name] as ToolDef<typeof name>
    return ok(await def.run(ctx, parsed.data as never))
  }
  catch (e) {
    if (e instanceof ToolError) return err(e.message)
    if (e instanceof RepoError) return err(repoMessage(e))
    console.error(`[mcp] ${name} failed`, e)
    return err('Something went wrong on the server; try again.')
  }
}
