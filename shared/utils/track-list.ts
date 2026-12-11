// Plain-text trail format, shared by "Paste a list" and the seeder.
// Spec: docs/spec-mvp.md §4. Pure functions — no Nuxt, no I/O.

import { localIsoDate } from './dates'

export const TRACK_COLORS = ['violet', 'coral', 'sky', 'mint', 'sun'] as const
export const TRACK_VISIBILITIES = ['private', 'friends', 'public'] as const
export type TrackColor = typeof TRACK_COLORS[number]
export type TrackVisibility = typeof TRACK_VISIBILITIES[number]

export const LIMITS = {
  phases: 20,
  milestones: 200,
  trackTitle: 80,
  goal: 280,
  shareText: 200,
  phaseTitle: 60,
  milestoneTitle: 140,
  tag: 24,
  // Milestone content (docs/spec-ai-trails.md, feature 1); same numbers as the CHECKs in
  // supabase/migrations/20261210000800_milestone_content.sql.
  notes: 4000,
  practice: 500,
  doneWhen: 500,
  resources: 10,
  resourceTitle: 120,
  resourceUrl: 2048,
} as const

export const RESOURCE_KINDS = ['article', 'video', 'course', 'book', 'repo', 'docs', 'certification', 'community', 'tool'] as const
export const RESOURCE_COSTS = ['free', 'paid', 'freemium'] as const
export type ResourceKind = typeof RESOURCE_KINDS[number]
export type ResourceCost = typeof RESOURCE_COSTS[number]

/** A link on a milestone (milestones.resources), in display order. */
export interface Resource {
  title: string
  url: string
  kind: ResourceKind
  cost: ResourceCost
}

/** What a milestone carries besides its title, tag and dates. */
export interface MilestoneContent {
  /** Markdown subset (shared/utils/markdown.ts). */
  notes: string | null
  /** "How to practice". */
  practice: string | null
  /** "Done when". */
  doneWhen: string | null
  resources: Resource[]
}

// https only, a host, no whitespace or control characters: the same rule as
// milestone_resources_valid() in the database.
// eslint-disable-next-line no-control-regex
const RESOURCE_URL = /^https:\/\/[^\]\s\x00-\x1F\x7F/?#@]+(?:[/?#][^\s\x00-\x1F\x7F]*)?$/

export function isResourceUrl(url: string): boolean {
  return url.length <= LIMITS.resourceUrl && RESOURCE_URL.test(url)
}

/** Trims every line's end and the whole text; blank becomes null. */
export function normalizeNotes(value: string | null | undefined): string | null {
  const text = (value ?? '').replace(/\r\n?/g, '\n').split('\n').map(l => l.trimEnd()).join('\n').trim()
  return text || null
}

/** Resources read from the database (jsonb): only well-formed entries, in order. */
export function asResources(value: unknown): Resource[] {
  if (!Array.isArray(value)) return []
  return value.filter((r): r is Resource => !!r && typeof r === 'object'
    && typeof r.title === 'string' && typeof r.url === 'string'
    && (RESOURCE_KINDS as readonly string[]).includes(r.kind) && (RESOURCE_COSTS as readonly string[]).includes(r.cost))
    .map(r => ({ title: r.title, url: r.url, kind: r.kind, cost: r.cost }))
}

/** The milestone has something to show in its detail panel. */
export function hasContent(c: Partial<MilestoneContent>): boolean {
  return !!(c.notes || c.practice || c.doneWhen || c.resources?.length)
}

export type ContentIssue = 'notes' | 'practice' | 'done_when' | 'too_many_resources' | 'resource_title' | 'resource_url'

/** What the database would refuse in a milestone's content (lengths count characters, as char_length does). */
export function contentIssues(c: Partial<MilestoneContent>): ContentIssue[] {
  const issues: ContentIssue[] = []
  const len = (s: string | null | undefined) => [...(s ?? '')].length
  if (len(c.notes) > LIMITS.notes) issues.push('notes')
  if (len(c.practice) > LIMITS.practice) issues.push('practice')
  if (len(c.doneWhen) > LIMITS.doneWhen) issues.push('done_when')
  const rs = c.resources ?? []
  if (rs.length > LIMITS.resources) issues.push('too_many_resources')
  if (rs.some(r => !r.title.trim() || len(r.title) > LIMITS.resourceTitle)) issues.push('resource_title')
  if (rs.some(r => !isResourceUrl(r.url))) issues.push('resource_url')
  return issues
}

// Words accepted for kind and cost in a list line, so a list written in Portuguese works too.
const KIND_ALIASES: Record<string, ResourceKind> = {
  article: 'article', artigo: 'article', post: 'article', blog: 'article',
  video: 'video', vídeo: 'video', playlist: 'video', youtube: 'video',
  course: 'course', curso: 'course',
  book: 'book', livro: 'book', ebook: 'book',
  repo: 'repo', repository: 'repo', repositório: 'repo', repositorio: 'repo', github: 'repo',
  docs: 'docs', doc: 'docs', documentation: 'docs', documentação: 'docs', documentacao: 'docs',
  certification: 'certification', certificate: 'certification', certificação: 'certification', certificacao: 'certification', certificado: 'certification', exam: 'certification', prova: 'certification',
  community: 'community', comunidade: 'community', forum: 'community', fórum: 'community',
  tool: 'tool', ferramenta: 'tool', app: 'tool',
}
const COST_ALIASES: Record<string, ResourceCost> = {
  free: 'free', grátis: 'free', gratis: 'free', gratuito: 'free', gratuita: 'free',
  paid: 'paid', pago: 'paid', paga: 'paid',
  freemium: 'freemium',
}

export interface ParsedMilestone {
  title: string
  tag: string | null
  /** YYYY-MM-DD. Due date when open; completion date when `done`. */
  date: string | null
  done: boolean
  /** Content lines under the milestone; absent when the list has none of that kind. */
  notes?: string
  practice?: string
  doneWhen?: string
  resources?: Resource[]
}

export interface ParsedPhase {
  /** `null` is the default phase for milestones listed before any `## ` heading. */
  title: string | null
  milestones: ParsedMilestone[]
}

export interface ParsedTrack {
  title: string | null
  goal: string | null
  emoji: string | null
  color: TrackColor | null
  due: string | null
  visibility: TrackVisibility | null
  phases: ParsedPhase[]
}

export type ParseErrorCode =
  | 'empty'
  | 'unknown_meta'
  | 'invalid_color'
  | 'invalid_visibility'
  | 'invalid_date'
  | 'future_date'
  | 'too_long'
  | 'too_many_phases'
  | 'too_many_milestones'
  | 'invalid_resource'
  | 'invalid_url'
  | 'too_many_resources'

export interface ParseError {
  /** 1-based line number. */
  line: number
  code: ParseErrorCode
  value?: string
}

export interface ParseResult {
  track: ParsedTrack
  errors: ParseError[]
}

type MetaKey = 'emoji' | 'color' | 'due' | 'visibility'
const META_LINE = /^\s*(emoji|color|due|visibility)\s*:/
// A tag starts with a letter, so "#42" in "Fix issue #42" stays in the title.
const TAG = /(^|\s)#(\p{L}[\p{L}\p{N}_-]*)/u
const DATE = /(^|\s)@(\d{4}-\d{2}-\d{2})(?=\s|$)/
const ITEM = /^\s*(?:[-*+]|\d+[.)])\s+(?:\[([ xX])\]\s+)?(.*)$/
// Content under a milestone (docs/spec-mvp.md §4): `> [kind, cost] Title — https://…`,
// `practice: …` and `done when: …` (also in Portuguese).
const RESOURCE_LINE = /^>\s*\[([^\]]*)\]\s*(.*)$/
/** Words that open a "practice" line under a milestone, matched case-insensitively. */
export const PRACTICE_KEYWORDS = ['practice', 'how to practice', 'praticar', 'como praticar'] as const
/** Words that open a "done when" line under a milestone, matched case-insensitively. */
export const DONE_WHEN_KEYWORDS = ['done when', 'pronto quando'] as const
/** Every field keyword: a note line must not start with one followed by ":". */
export const FIELD_KEYWORDS = [...PRACTICE_KEYWORDS, ...DONE_WHEN_KEYWORDS] as const
const FIELD_LINE = new RegExp(`^(${FIELD_KEYWORDS.join('|')})\\s*:\\s*(.*)$`, 'i')
const URL_AT_END = /^(.*?)\s*<?(https?:\/\/\S+?)>?$/i
const URL_AT_START = /^<?(https?:\/\/\S+?)>?(?:\s+[—–\-|:]\s*|\s+)(.+)$/i
const MD_LINK = /^\[(.+)\]\((https?:\/\/\S+)\)$/i

function indentOf(raw: string): number {
  let n = 0
  for (const ch of raw) {
    if (ch === ' ') n += 1
    else if (ch === '\t') n += 4
    else break
  }
  return n
}

/** Drops up to `n` columns of leading whitespace. */
function dedent(raw: string, n: number): string {
  let i = 0
  let cols = 0
  while (i < raw.length && cols < n && (raw[i] === ' ' || raw[i] === '\t')) {
    cols += raw[i] === '\t' ? 4 : 1
    i += 1
  }
  return raw.slice(i)
}

function parseResource(line: string, lineNo: number, errors: ParseError[]): Resource | null {
  const m = line.match(RESOURCE_LINE)!
  let kind: ResourceKind | null = null
  let cost: ResourceCost | null = null
  for (const word of m[1]!.split(/[,|/;]/).map(w => w.trim().toLowerCase()).filter(Boolean)) {
    kind ??= KIND_ALIASES[word] ?? null
    cost ??= COST_ALIASES[word] ?? null
  }
  const rest = m[2]!.trim()
  let title = ''
  let url = ''
  const md = rest.match(MD_LINK)
  const end = rest.match(URL_AT_END)
  const start = rest.match(URL_AT_START)
  if (md) [title, url] = [md[1]!, md[2]!]
  else if (end) [title, url] = [end[1]!.replace(/[\s—–\-|:]+$/, ''), end[2]!]
  else if (start) [url, title] = [start[1]!, start[2]!]
  if (!kind || !cost || !url) {
    errors.push({ line: lineNo, code: 'invalid_resource', value: line })
    return null
  }
  if (!isResourceUrl(url)) {
    errors.push({ line: lineNo, code: 'invalid_url', value: url })
    return null
  }
  title = title.trim()
  if (!title) title = url.replace(/^https:\/\//, '').replace(/\/$/, '')
  return { title: clip(title, LIMITS.resourceTitle, lineNo, errors), url, kind, cost }
}

interface OpenMilestone {
  /** null when the milestone was dropped (limits, empty title): its content is dropped too. */
  m: ParsedMilestone | null
  indent: number
  notes: string[]
  noteIndent: number
  noteLine: number
  blanks: number
  resourceLimitHit: boolean
}

export function isValidDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const d = new Date(`${value}T00:00:00Z`)
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value
}

function clip(value: string, max: number, line: number, errors: ParseError[]): string {
  const chars = [...value]
  if (chars.length <= max) return value
  errors.push({ line, code: 'too_long', value })
  return chars.slice(0, max).join('').trimEnd()
}

function isStructured(lines: string[]): boolean {
  return lines.some(l => /^\s*#{1,2}(\s|$)/.test(l) || ITEM.test(l) || /^\s*>/.test(l))
}

function parseMilestone(raw: string, done: boolean, line: number, errors: ParseError[]): ParsedMilestone | null {
  let text = raw
  let tag: string | null = null
  let date: string | null = null

  const tagMatch = text.match(TAG)
  if (tagMatch) {
    tag = clip(tagMatch[2]!, LIMITS.tag, line, errors)
    text = text.replace(tagMatch[0], tagMatch[1]!)
  }
  const dateMatch = text.match(DATE)
  if (dateMatch) {
    if (isValidDate(dateMatch[2]!)) date = dateMatch[2]!
    else errors.push({ line, code: 'invalid_date', value: dateMatch[2] })
    text = text.replace(dateMatch[0], dateMatch[1]!)
  }
  // `\#` and `\@` are literal characters written by toTrackList.
  const title = text.replace(/\\([#@])/g, '$1').replace(/\s+/g, ' ').trim()
  if (!title) return null
  return { title: clip(title, LIMITS.milestoneTitle, line, errors), tag, date, done }
}

function parseMeta(line: string, lineNo: number, track: ParsedTrack, errors: ParseError[]) {
  for (const part of line.split('|')) {
    const idx = part.indexOf(':')
    if (idx === -1) continue
    const key = part.slice(0, idx).trim()
    const value = part.slice(idx + 1).trim()
    if (!value) continue
    switch (key as MetaKey) {
      case 'emoji':
        track.emoji = [...value].slice(0, 8).join('')
        break
      case 'color':
        if ((TRACK_COLORS as readonly string[]).includes(value.toLowerCase())) track.color = value.toLowerCase() as TrackColor
        else errors.push({ line: lineNo, code: 'invalid_color', value })
        break
      case 'due':
        if (isValidDate(value)) track.due = value
        else errors.push({ line: lineNo, code: 'invalid_date', value })
        break
      case 'visibility':
        if ((TRACK_VISIBILITIES as readonly string[]).includes(value.toLowerCase())) track.visibility = value.toLowerCase() as TrackVisibility
        else errors.push({ line: lineNo, code: 'invalid_visibility', value })
        break
      default:
        errors.push({ line: lineNo, code: 'unknown_meta', value: key })
    }
  }
}

export interface ParseOptions {
  /** Reference for "done in the future" checks; `null` skips them (demo seeds are re-dated). */
  now?: Date | null
}

export function parseTrackList(input: string, options: ParseOptions = {}): ParseResult {
  const errors: ParseError[] = []
  const now = options.now === undefined ? new Date() : options.now
  // Completion dates are the user's calendar days: nothing after today, local time.
  const latestDone = now ? localIsoDate(now) : null
  const track: ParsedTrack = { title: null, goal: null, emoji: null, color: null, due: null, visibility: null, phases: [] }
  const lines = input.replace(/\r\n?/g, '\n').split('\n')
  const structured = isStructured(lines)

  let current: ParsedPhase | null = null
  let milestoneCount = 0
  let seenContent = false
  let phaseLimitHit = false
  let milestoneLimitHit = false

  const phaseFor = (): ParsedPhase => {
    if (!current) {
      current = { title: null, milestones: [] }
      track.phases.push(current)
    }
    return current
  }

  let open: OpenMilestone | null = null
  const closeMilestone = () => {
    if (open?.m && open.notes.length) {
      const notes = normalizeNotes(open.notes.join('\n'))
      if (notes) open.m.notes = clip(notes, LIMITS.notes, open.noteLine, errors)
    }
    open = null
  }

  const addMilestone = (raw: string, done: boolean, lineNo: number, indent = 0) => {
    closeMilestone()
    if (phaseLimitHit && current === null) return
    open = { m: null, indent, notes: [], noteIndent: 0, noteLine: lineNo, blanks: 0, resourceLimitHit: false }
    if (milestoneCount >= LIMITS.milestones) {
      if (!milestoneLimitHit) errors.push({ line: lineNo, code: 'too_many_milestones' })
      milestoneLimitHit = true
      return
    }
    const m = parseMilestone(raw, done, lineNo, errors)
    if (!m) return
    if (m.done && m.date && latestDone && m.date > latestDone) {
      errors.push({ line: lineNo, code: 'future_date', value: m.date })
      m.date = null
    }
    phaseFor().milestones.push(m)
    milestoneCount += 1
    open.m = m
  }

  /** A line under the open milestone: a resource, practice / done when, or notes. False when it is none. */
  const addContent = (rawLine: string, line: string, lineNo: number): boolean => {
    const o = open
    if (!o) return false
    const indent = indentOf(rawLine)
    if (RESOURCE_LINE.test(line)) {
      o.blanks = 0
      if (!o.m) return true
      const list = o.m.resources ?? []
      if (list.length >= LIMITS.resources) {
        if (!o.resourceLimitHit) errors.push({ line: lineNo, code: 'too_many_resources' })
        o.resourceLimitHit = true
        return true
      }
      const r = parseResource(line, lineNo, errors)
      if (r) o.m.resources = [...list, r]
      return true
    }
    const field = line.match(FIELD_LINE)
    if (field) {
      o.blanks = 0
      if (!o.m) return true
      const value = field[2]!.trim()
      if (!value) return true
      const isPractice = (PRACTICE_KEYWORDS as readonly string[]).includes(field[1]!.trim().toLowerCase())
      if (isPractice) o.m.practice = clip(o.m.practice ? `${o.m.practice} ${value}` : value, LIMITS.practice, lineNo, errors)
      else o.m.doneWhen = clip(o.m.doneWhen ? `${o.m.doneWhen} ${value}` : value, LIMITS.doneWhen, lineNo, errors)
      return true
    }
    if (indent <= o.indent) return false
    if (!o.notes.length) {
      o.noteIndent = indent
      o.noteLine = lineNo
    }
    else {
      for (; o.blanks > 0; o.blanks -= 1) o.notes.push('')
    }
    o.blanks = 0
    // `\` at the start is the escape toTrackList writes before a note line that would read as content.
    o.notes.push(dedent(rawLine, o.noteIndent).replace(/^\\/, ''))
    return true
  }

  lines.forEach((rawLine, i) => {
    const lineNo = i + 1
    const line = rawLine.trim()
    if (!line) {
      if (open?.notes.length) open.blanks += 1
      return
    }

    if (!structured) {
      addMilestone(line, false, lineNo)
      return
    }

    if (addContent(rawLine, line, lineNo)) return
    if (open) open.blanks = 0

    if (/^#(\s|$)/.test(line)) {
      closeMilestone()
      const title = line.slice(1).trim()
      if (track.title === null && title) track.title = clip(title, LIMITS.trackTitle, lineNo, errors)
      return
    }
    if (/^##(\s|$)/.test(line)) {
      closeMilestone()
      seenContent = true
      if (track.phases.length >= LIMITS.phases) {
        if (!phaseLimitHit) errors.push({ line: lineNo, code: 'too_many_phases' })
        phaseLimitHit = true
        current = null
        return
      }
      const title = clip(line.replace(/^##\s*/, '').trim(), LIMITS.phaseTitle, lineNo, errors)
      current = { title: title || null, milestones: [] }
      track.phases.push(current)
      return
    }
    if (/^>/.test(line)) {
      const goal = line.replace(/^>\s?/, '').trim()
      if (goal) track.goal = clip(track.goal ? `${track.goal} ${goal}` : goal, LIMITS.goal, lineNo, errors)
      return
    }
    if (!seenContent && META_LINE.test(line)) {
      parseMeta(line, lineNo, track, errors)
      return
    }
    const item = line.match(ITEM)
    seenContent = true
    if (phaseLimitHit && current === null) return
    if (item) addMilestone(item[2]!, (item[1] ?? ' ').toLowerCase() === 'x', lineNo, indentOf(rawLine))
    else addMilestone(line, false, lineNo, indentOf(rawLine))
  })
  closeMilestone()

  if (milestoneCount === 0 && track.phases.length === 0) {
    errors.push({ line: 1, code: 'empty' })
  }
  return { track, errors }
}

const oneLine = (s: string) => s.replace(/\s+/g, ' ').trim()

/** The lines toTrackList writes under a milestone: notes, resources, practice, done when. */
function contentLines(m: ParsedMilestone): string[] {
  const out: string[] = []
  const notes = normalizeNotes(m.notes)
  if (notes) {
    for (const line of notes.split('\n')) {
      if (!line.trim()) {
        out.push('')
        continue
      }
      const t = line.trim()
      const escape = t.startsWith('>') || t.startsWith('\\') || FIELD_LINE.test(t)
      out.push(`  ${escape ? '\\' : ''}${line}`)
    }
  }
  for (const r of m.resources ?? []) out.push(`  > [${r.kind}, ${r.cost}] ${oneLine(r.title)} — ${r.url}`)
  if (m.practice?.trim()) out.push(`  practice: ${oneLine(m.practice)}`)
  if (m.doneWhen?.trim()) out.push(`  done when: ${oneLine(m.doneWhen)}`)
  return out
}

export function toTrackList(track: ParsedTrack): string {
  const out: string[] = []
  if (track.title) out.push(`# ${track.title}`)
  if (track.goal) out.push(`> ${track.goal}`)
  const meta: string[] = []
  if (track.emoji) meta.push(`emoji: ${track.emoji}`)
  if (track.color) meta.push(`color: ${track.color}`)
  if (track.due) meta.push(`due: ${track.due}`)
  if (track.visibility) meta.push(`visibility: ${track.visibility}`)
  if (meta.length) out.push(meta.join(' | '))
  if (out.length) out.push('')

  track.phases.forEach((phase, i) => {
    if (phase.title !== null) out.push(`## ${phase.title}`)
    else if (i > 0) out.push('##')
    for (const m of phase.milestones) {
      const safe = m.title.replace(/(^|\s)([#@])/g, '$1\\$2')
      const parts = [`- [${m.done ? 'x' : ' '}] ${safe}`]
      if (m.tag) parts.push(`#${m.tag}`)
      if (m.date) parts.push(`@${m.date}`)
      out.push(parts.join(' '))
      out.push(...contentLines(m))
    }
  })
  return `${out.join('\n').trimEnd()}\n`
}
