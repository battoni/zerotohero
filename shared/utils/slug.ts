// Trail slugs and addresses (docs/spec-pretty-urls.md). The same rules run in SQL
// (public.slugify and public.track_slug_for, migration 20261210000600_pretty_urls.sql);
// tests/db/slug-parity.test.ts checks that both give the same slug.
import type { TrackVisibility } from './track-list'

export const SLUG_MAX = 60
/** Slug of a title with nothing usable in it (only emoji or punctuation). */
export const SLUG_FALLBACK = 'trilha'
/** Words a slug may not be on its own: they would clash with routes under /u/<handle>/. */
export const RESERVED_SLUGS: readonly string[] = ['edit']

// Letters that do not decompose into a base letter plus accent (NFD). Same list in SQL.
const SPECIAL: readonly (readonly [string, string])[] = [
  ['ß', 'ss'], ['æ', 'ae'], ['Æ', 'ae'], ['œ', 'oe'], ['Œ', 'oe'], ['ø', 'o'], ['Ø', 'o'],
  ['ł', 'l'], ['Ł', 'l'], ['đ', 'd'], ['Đ', 'd'], ['ð', 'd'], ['Ð', 'd'], ['þ', 'th'], ['Þ', 'th'], ['ı', 'i'],
]

/**
 * Lowercase ASCII words joined by `-`: accents dropped (á→a, ç→c), emoji and punctuation
 * out, at most SLUG_MAX characters (cut at a `-` when there is one), SLUG_FALLBACK when
 * nothing is left. Only ASCII letters are lowercased, so the result does not depend on a
 * locale (JavaScript and every Postgres collation agree).
 */
export function slugify(title: string): string {
  let s = title.normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  for (const [from, to] of SPECIAL) s = s.split(from).join(to)
  s = s.replace(/[A-Z]/g, c => c.toLowerCase())
  s = s.replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
  if (s.length > SLUG_MAX) {
    const head = s.slice(0, SLUG_MAX + 1)
    const cut = head.lastIndexOf('-')
    s = (cut > 0 ? head.slice(0, cut) : s.slice(0, SLUG_MAX)).replace(/-+$/, '')
  }
  return s || SLUG_FALLBACK
}

/**
 * `base`, or `base-2`, `base-3`… : the first one that is not reserved and not taken. Only
 * exposed trails (public, not archived) compete; a hidden trail passes `() => false` and
 * keeps the plain title slug (see public.track_slug_for).
 */
export function uniqueSlug(base: string, isTaken: (slug: string) => boolean): string {
  if (!RESERVED_SLUGS.includes(base) && !isTaken(base)) return base
  for (let n = 2; ; n++) {
    const candidate = `${base}-${n}`
    if (!isTaken(candidate)) return candidate
  }
}

export interface TrailAddress {
  id: string
  slug: string
  ownerHandle: string
  visibility: TrackVisibility
  archived: boolean
}

/**
 * The address of a trail, without the locale prefix. Only a public, non-archived trail
 * gets /u/<handle>/<slug>: the slug carries the title, which would leak a private or
 * friends-only trail's name wherever the link goes (decision U5). Everything else keeps
 * /tracks/<id>.
 */
export function trailPath(t: TrailAddress): string {
  return t.visibility === 'public' && !t.archived
    ? `/u/${encodeURIComponent(t.ownerHandle)}/${encodeURIComponent(t.slug)}`
    : `/tracks/${encodeURIComponent(t.id)}`
}

/** trailPath of a trail as the screens hold it. */
export function pathOf(t: { id: string, slug: string, visibility: TrackVisibility, archived: boolean, owner: { handle: string } }): string {
  return trailPath({ id: t.id, slug: t.slug, ownerHandle: t.owner.handle, visibility: t.visibility, archived: t.archived })
}
