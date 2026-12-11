// Saved builds of "Build with AI" (docs/spec-ai-builds.md): limits, file types and which builds
// "My trails" shows. Pure, shared by the page, both repositories, the MCP tools and the tests.
import type { AiBuild } from '../types/domain'

/** Same numbers as the CHECKs and triggers of 20261211000100_ai_builds.sql. */
export const BUILD_LIMITS = {
  goal: 500,
  research: 100_000,
  aboutMe: 4000,
  files: 10,
  fileBytes: 10 * 1024 * 1024,
  builds: 50,
} as const

export const BUILD_FILE_TYPES = [
  'image/png', 'image/jpeg', 'image/webp', 'image/gif', 'application/pdf', 'text/plain', 'text/markdown',
] as const
export type BuildFileType = typeof BUILD_FILE_TYPES[number]

/** What the file picker offers (types and extensions, for browsers that report no type). */
export const BUILD_FILE_ACCEPT = [...BUILD_FILE_TYPES, '.md', '.markdown', '.txt'].join(',')

const BY_EXTENSION: Record<string, BuildFileType> = {
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif',
  pdf: 'application/pdf', txt: 'text/plain', md: 'text/markdown', markdown: 'text/markdown',
}

/**
 * The type a file is stored as (B21): the one the browser reports when it is on the list,
 * otherwise the one its extension implies (`.md` often comes with no type or `text/x-markdown`).
 */
export function buildFileType(name: string, reported: string): BuildFileType | null {
  const type = (reported.split(';')[0] ?? '').trim().toLowerCase()
  if ((BUILD_FILE_TYPES as readonly string[]).includes(type)) return type as BuildFileType
  if (type === 'text/x-markdown') return 'text/markdown'
  const ext = name.toLowerCase().match(/\.([a-z0-9]+)$/)?.[1] ?? ''
  const byExt = BY_EXTENSION[ext]
  // An extension never turns a binary the browser recognized (zip, exe…) into text or an image.
  if (byExt && (!type || type === 'application/octet-stream' || type.startsWith('text/'))) return byExt
  return null
}

export type BuildFileIssue = 'type' | 'size' | 'count' | 'empty'

/** Why a file cannot be attached, or null when it can. `count` = files the build already has. */
export function buildFileIssue(file: { name: string, type: string, size: number }, count: number): BuildFileIssue | null {
  if (count >= BUILD_LIMITS.files) return 'count'
  if (!buildFileType(file.name, file.type)) return 'type'
  if (file.size <= 0) return 'empty'
  if (file.size > BUILD_LIMITS.fileBytes) return 'size'
  return null
}

export function storagePathOf(userId: string, buildId: string, fileId: string): string {
  return `${userId}/${buildId}/${fileId}`
}

export type BuildStatus = 'open' | 'linked'
export const buildStatus = (b: Pick<AiBuild, 'trackId'>): BuildStatus => (b.trackId ? 'linked' : 'open')

/** How long a build linked to its trail stays in "In progress with AI" (B12). */
export const RECENT_LINKED_DAYS = 7

/** "In progress with AI": open builds and the ones linked in the last 7 days, newest first. */
export function buildsToShow(builds: AiBuild[], now: Date): AiBuild[] {
  const since = now.getTime() - RECENT_LINKED_DAYS * 86_400_000
  return builds
    .filter(b => !b.trackId || (b.linkedAt !== null && new Date(b.linkedAt).getTime() >= since))
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
}

/** The open build "Paste a list" offers to link (B13): the most recently touched one with a goal. */
export function latestOpenBuild(builds: AiBuild[]): AiBuild | null {
  return builds.filter(b => !b.trackId && b.goal.trim()).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0] ?? null
}

/**
 * What "Paste a list" offers to link (B13, B33): the build the person came from (`?build=`, set by
 * the link on "Build with AI"), ticked; otherwise the most recent open one, unticked, so a trail
 * pasted for something else is never linked by accident.
 */
export function pasteBuildOffer(builds: AiBuild[], fromBuild: string | null | undefined): { build: AiBuild, checked: boolean } | null {
  const from = fromBuild ? builds.find(b => b.id === fromBuild && !b.trackId) : undefined
  if (from) return { build: from, checked: true }
  const latest = latestOpenBuild(builds)
  return latest ? { build: latest, checked: false } : null
}

/** 1.2 MB, 340 KB… in the locale's number format. */
export function formatBytes(bytes: number, locale: string): string {
  const units = ['B', 'KB', 'MB'] as const
  let value = bytes
  let unit = 0
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024
    unit++
  }
  const digits = unit === 0 || value >= 10 ? 0 : 1
  return `${value.toLocaleString(locale, { maximumFractionDigits: digits })} ${units[unit]}`
}
