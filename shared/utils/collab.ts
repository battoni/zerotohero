// Pure rules for collaborative trails (docs/spec-ai-trails.md, feature 3), shared by the
// screens, both repositories and the tests. The database enforces the same limits
// (collab_payload_valid in supabase/migrations/20261210000900_collaboration.sql).
import type { Json } from '../types/database'
import type { Milestone, Phase, SuggestionKind, SuggestionPayload } from '../types/domain'
import { asResources, contentIssues, LIMITS, normalizeNotes, type ContentIssue, type Resource } from './track-list'

export const COLLAB_LIMITS = {
  /** People per trail, pending invites included. */
  members: 20,
  pendingSuggestions: 50,
  message: 500,
} as const

export const SUGGESTION_FIELDS = ['title', 'tag', 'notes', 'practice', 'doneWhen', 'resources'] as const
export type SuggestionField = typeof SUGGESTION_FIELDS[number]

const ALLOWED: Record<SuggestionKind, readonly SuggestionField[]> = {
  add_phase: ['title'],
  add_milestone: SUGGESTION_FIELDS,
  edit_milestone: SUGGESTION_FIELDS,
}

const trimResource = (r: Resource): Resource => ({ title: r.title.trim(), url: r.url.trim(), kind: r.kind, cost: r.cost })

/** Keys the payload actually carries (undefined means "not touched"). */
export function presentFields(p: SuggestionPayload): SuggestionField[] {
  return SUGGESTION_FIELDS.filter(f => p[f] !== undefined)
}

/**
 * Trims like the RPCs: blank text becomes null, notes keep their line breaks, links are
 * trimmed. Only the keys the kind allows, and only those present, are kept.
 */
export function normalizeSuggestion(kind: SuggestionKind, p: SuggestionPayload): SuggestionPayload {
  const out: SuggestionPayload = {}
  for (const f of ALLOWED[kind]) {
    if (p[f] === undefined) continue
    if (f === 'title') out.title = (p.title ?? '').trim()
    else if (f === 'notes') out.notes = normalizeNotes(p.notes)
    else if (f === 'resources') out.resources = p.resources ? p.resources.map(trimResource) : null
    else out[f] = p[f]?.trim() || null
  }
  return out
}

export type SuggestionIssue = 'empty' | 'title' | 'title_long' | 'tag' | 'message' | ContentIssue

/** The first thing wrong with a (normalized) suggestion, or null. */
export function suggestionIssue(kind: SuggestionKind, p: SuggestionPayload, message?: string | null): SuggestionIssue | null {
  if (!presentFields(p).length) return 'empty'
  if (presentFields(p).some(f => !ALLOWED[kind].includes(f))) return 'empty'
  if (kind !== 'edit_milestone' && p.title === undefined) return 'title'
  if (p.title !== undefined) {
    const title = (p.title ?? '').trim()
    if (!title) return 'title'
    if ([...title].length > (kind === 'add_phase' ? LIMITS.phaseTitle : LIMITS.milestoneTitle)) return 'title_long'
  }
  if ([...(p.tag?.trim() ?? '')].length > LIMITS.tag) return 'tag'
  const content = contentIssues({ notes: p.notes, practice: p.practice, doneWhen: p.doneWhen, resources: p.resources ?? [] })[0]
  if (content) return content
  if ([...(message?.trim() ?? '')].length > COLLAB_LIMITS.message) return 'message'
  return null
}

/** To the database's snake_case jsonb (done_when). */
export function toDbPayload(p: SuggestionPayload): { [key: string]: Json } {
  const out: { [key: string]: Json } = {}
  if (p.title !== undefined) out.title = p.title
  if (p.tag !== undefined) out.tag = p.tag
  if (p.notes !== undefined) out.notes = p.notes
  if (p.practice !== undefined) out.practice = p.practice
  if (p.doneWhen !== undefined) out.done_when = p.doneWhen
  if (p.resources !== undefined) out.resources = p.resources ? p.resources.map(r => ({ ...r })) : null
  return out
}

/** From the database's jsonb; unknown or malformed keys are dropped. */
export function fromDbPayload(value: unknown): SuggestionPayload {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {}
  const v = value as Record<string, unknown>
  const text = (x: unknown) => (typeof x === 'string' ? x : null)
  const out: SuggestionPayload = {}
  if ('title' in v && typeof v.title === 'string') out.title = v.title
  if ('tag' in v) out.tag = text(v.tag)
  if ('notes' in v) out.notes = text(v.notes)
  if ('practice' in v) out.practice = text(v.practice)
  if ('done_when' in v) out.doneWhen = text(v.done_when)
  if ('resources' in v) out.resources = v.resources === null ? null : asResources(v.resources)
  return out
}

type Current = Pick<Milestone, 'title' | 'tag' | 'notes' | 'practice' | 'doneWhen' | 'resources'>

const valueOf = (c: Current, f: SuggestionField): string | Resource[] | null => c[f] ?? null

function same(a: string | Resource[] | null | undefined, b: string | Resource[] | null | undefined): boolean {
  const norm = (x: typeof a) => (Array.isArray(x) ? (x.length ? JSON.stringify(x.map(trimResource)) : null) : (x?.trim() || null))
  return norm(a) === norm(b)
}

/**
 * An edit built from a form filled with the milestone's current values: only the fields
 * that differ go in the payload (so an untouched field never overwrites a newer value).
 */
export function editPayload(current: Current, form: Required<Omit<SuggestionPayload, 'resources'>> & { resources: Resource[] }): SuggestionPayload {
  const out: SuggestionPayload = {}
  for (const f of SUGGESTION_FIELDS) {
    if (same(valueOf(current, f), form[f])) continue
    if (f === 'resources') out.resources = form.resources.map(trimResource)
    else if (f === 'title') out.title = form.title.trim()
    else if (f === 'notes') out.notes = normalizeNotes(form.notes)
    else out[f] = form[f]?.trim() || null
  }
  return out
}

export interface DiffRow {
  field: SuggestionField
  before: string | null
  after: string | null
}

/** Links as readable lines for a before/after view. */
export function resourcesText(rs: Resource[] | null | undefined): string | null {
  if (!rs?.length) return null
  return rs.map(r => `${r.title} (${r.kind}, ${r.cost}) — ${r.url}`).join('\n')
}

const asText = (v: string | Resource[] | null | undefined): string | null =>
  Array.isArray(v) ? resourcesText(v) : (v?.trim() || null)

/**
 * Field by field, what accepting would change. A new phase or milestone lists what it
 * brings (before is null); an edit lists only the fields that differ from the milestone
 * as it is now. Empty for an edit whose target is gone (current null).
 */
export function suggestionDiff(kind: SuggestionKind, payload: SuggestionPayload, current: Current | null): DiffRow[] {
  const rows: DiffRow[] = []
  for (const f of ALLOWED[kind]) {
    const next = payload[f]
    if (next === undefined) continue
    if (kind === 'edit_milestone') {
      if (!current || same(valueOf(current, f), next)) continue
      rows.push({ field: f, before: asText(valueOf(current, f)), after: asText(next) })
    }
    else {
      const after = asText(next)
      if (after !== null) rows.push({ field: f, before: null, after })
    }
  }
  return rows
}

/** One of my completions on a shared trail (collab_progress). */
export interface OwnProgress {
  milestoneId: string
  completedAt: string
  timeSpentMinutes: number | null
  hasEvidence: boolean
}

/**
 * A collaborator sees their own progress on a shared trail (D4): completion, time and
 * evidence come from their rows instead of the owner's milestones. Mutates and returns
 * the track, with done, nextMilestoneTitle and lastCompletedAt recounted.
 */
export function overlayOwnProgress<T extends { phases: Phase[], done: number, nextMilestoneTitle: string | null, lastCompletedAt: string | null }>(track: T, own: OwnProgress[]): T {
  const byMilestone = new Map(own.map(r => [r.milestoneId, r]))
  const ordered = [...track.phases].sort((a, b) => a.position - b.position)
    .flatMap(p => [...p.milestones].sort((a, b) => a.position - b.position))
  for (const m of ordered) {
    const mine = byMilestone.get(m.id)
    m.completedAt = mine?.completedAt ?? null
    m.timeSpentMinutes = mine?.timeSpentMinutes ?? null
    m.evidenceCount = mine?.hasEvidence ? 1 : 0
  }
  const done = ordered.filter(m => m.completedAt)
  track.done = done.length
  track.nextMilestoneTitle = ordered.find(m => !m.completedAt)?.title ?? null
  track.lastCompletedAt = done.map(m => m.completedAt!).sort().at(-1) ?? null
  return track
}
