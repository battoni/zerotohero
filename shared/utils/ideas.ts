// Ideas & bug reports (docs/spec-ideas.md): limits, statuses, screenshot checks and the board's
// filter and order. Pure, shared by the pages, both repositories and the tests.
import type { IdeaArea, IdeaCursor, IdeaStatus, IdeaStatusFilter, IdeaSummary } from '../types/domain'

/** Same numbers as the CHECKs and triggers of 20261211000800_ideas.sql. */
export const IDEA_LIMITS = {
  titleMin: 3,
  title: 120,
  description: 5000,
  note: 2000,
  comment: 2000,
  files: 5,
  fileBytes: 5 * 1024 * 1024,
  perHour: 5,
  perDay: 20,
  commentsPerHour: 30,
  /** Screenshots registered, deleted or not (I21): 5 per submission at the submission limits. */
  uploadsPerHour: 25,
  uploadsPerDay: 100,
} as const

export const IDEA_STATUSES: readonly IdeaStatus[] = ['received', 'under_review', 'planned', 'in_progress', 'delivered', 'declined', 'merged']
/** What an admin picks in the status menu: merging has its own action. */
export const IDEA_SETTABLE_STATUSES: readonly IdeaStatus[] = IDEA_STATUSES.filter(s => s !== 'merged')
/** Still moving: the board's default filter. */
export const IDEA_OPEN_STATUSES: readonly IdeaStatus[] = ['received', 'under_review', 'planned', 'in_progress']
export const IDEA_AREAS: readonly IdeaArea[] = ['trails', 'courses', 'friends', 'ai', 'notifications', 'other']

export const isIdeaStatus = (v: unknown): v is IdeaStatus => typeof v === 'string' && (IDEA_STATUSES as readonly string[]).includes(v)
export const isIdeaArea = (v: unknown): v is IdeaArea => typeof v === 'string' && (IDEA_AREAS as readonly string[]).includes(v)
export const isStatusFilter = (v: unknown): v is IdeaStatusFilter => v === 'open' || v === 'all' || isIdeaStatus(v)

export const IDEA_FILE_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'] as const
export type IdeaFileType = typeof IDEA_FILE_TYPES[number]
export const IDEA_FILE_ACCEPT = IDEA_FILE_TYPES.join(',')

const BY_EXTENSION: Record<string, IdeaFileType> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif' }

/** The type a screenshot is stored as: the reported one when allowed, else its extension when the browser reported none. Never SVG. */
export function ideaFileType(name: string, reported: string): IdeaFileType | null {
  const type = (reported.split(';')[0] ?? '').trim().toLowerCase()
  if ((IDEA_FILE_TYPES as readonly string[]).includes(type)) return type as IdeaFileType
  if (type && type !== 'application/octet-stream') return null
  return BY_EXTENSION[name.toLowerCase().match(/\.([a-z0-9]+)$/)?.[1] ?? ''] ?? null
}

export type IdeaFileIssue = 'type' | 'size' | 'count' | 'empty'

/** Why a screenshot cannot be attached, or null. `count` = screenshots already picked. */
export function ideaFileIssue(file: { name: string, type: string, size: number }, count: number): IdeaFileIssue | null {
  if (count >= IDEA_LIMITS.files) return 'count'
  if (!ideaFileType(file.name, file.type)) return 'type'
  if (file.size <= 0) return 'empty'
  if (file.size > IDEA_LIMITS.fileBytes) return 'size'
  return null
}

/** A screenshot picked in the form, before it is sent; url is a local preview (createObjectURL). */
export interface PickedShot { key: string, file: File, url: string }

export const ideaStoragePath = (ideaId: string, fileId: string) => `${ideaId}/${fileId}`

/** Why the form cannot be sent yet, or null. */
export function ideaInputIssue(input: { title: string, description: string }): 'title' | 'description' | null {
  const title = [...input.title.trim()].length
  if (title < IDEA_LIMITS.titleMin || title > IDEA_LIMITS.title) return 'title'
  if ([...input.description.trim()].length > IDEA_LIMITS.description) return 'description'
  return null
}

/** Whether an item passes the status filter. 'open' leaves out what is done, declined or merged. */
export function matchesStatus(status: IdeaStatus, filter: IdeaStatusFilter): boolean {
  if (filter === 'all') return true
  if (filter === 'open') return IDEA_OPEN_STATUSES.includes(status)
  return status === filter
}

/** Ideas per page on the board (Load more) and in the admin's merge target list. */
export const IDEA_PAGE = 30

/** The board's order: top = most votes, then newest; new = newest first; the id breaks ties. Negative: a comes first. */
export function compareIdeas(a: IdeaCursor, b: IdeaCursor, sort: 'top' | 'new'): number {
  return (sort === 'top' ? b.votes - a.votes : 0) || b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id)
}

/** Top: most votes, then newest. New: newest first. */
export function sortIdeas<T extends IdeaCursor>(list: T[], sort: 'top' | 'new'): T[] {
  return [...list].sort((a, b) => compareIdeas(a, b, sort))
}

/** The cursor that continues after this item. */
export const ideaCursor = (i: IdeaCursor): IdeaCursor => ({ id: i.id, votes: i.votes, createdAt: i.createdAt })

/** Appends a page, skipping what is already listed (a vote between pages can move an item across the boundary). */
export function appendPage<T extends { id: string }>(list: T[], page: T[]): T[] {
  const seen = new Set(list.map(i => i.id))
  return [...list, ...page.filter(i => !seen.has(i.id))]
}

/** Whether a title contains the search text, case ignored (the demo's ILIKE). */
export const matchesSearch = (title: string, search?: string) =>
  !search?.trim() || title.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase())

/** A title search as an ILIKE pattern: the person's %, _ and backslash are literal. */
export const ilikePattern = (text: string) => `%${text.trim().replace(/[\\%_]/g, m => `\\${m}`)}%`

/** The author may take it back while nobody acted on it (the delete policy). */
export const canWithdraw = (i: Pick<IdeaSummary, 'mine' | 'status' | 'votes' | 'comments'>) =>
  i.mine && i.status === 'received' && i.votes === 0 && i.comments === 0

/** The author may still add screenshots (the attachments insert policy). */
export const canAttach = (i: Pick<IdeaSummary, 'mine' | 'status' | 'hidden'>) => i.mine && i.status === 'received' && !i.hidden

export const ideaPath = (id: string) => `/ideas/${id}`
