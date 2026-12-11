// The shared-link choice screen (docs/spec-join.md): pure rules shared by the screen, the
// demo repository and the tests. The database keeps the same numbers
// (20261211000300_join_requests.sql).
import type { JoinChoice, JoinOptions } from '../types/domain'

export const JOIN_LIMITS = {
  /** Open requests one person may have at once (J6). */
  openPerPerson: 10,
  /** Asks one person may make in 24 hours, withdrawn ones included (J6). */
  perDay: 20,
  /** A declined request keeps looking "sent" to the person this long (J5). */
  declineDays: 30,
} as const

export const JOIN_CHOICES = ['follow', 'template', 'collaborate', 'look'] as const satisfies readonly JoinChoice[]
/** The three cards (look is the quiet "just look around"). */
export const JOIN_CARDS = ['follow', 'template', 'collaborate'] as const satisfies readonly JoinChoice[]

export function isJoinChoice(v: unknown): v is JoinChoice {
  return typeof v === 'string' && (JOIN_CHOICES as readonly string[]).includes(v)
}

/** A choice carried through sign-in (`?join=`): one of the three cards, else null. */
export function joinFromQuery(v: unknown): Exclude<JoinChoice, 'look'> | null {
  const one = Array.isArray(v) ? v[0] : v
  return one === 'follow' || one === 'template' || one === 'collaborate' ? one : null
}

/** The trail's address with the choice to perform after sign-in (J2). */
export function joinReturnPath(path: string, choice: Exclude<JoinChoice, 'look'>): string {
  const bare = path.split(/[?#]/)[0] || '/'
  return `${bare}?join=${choice}`
}

/**
 * Opens by itself on the first visit only (J2): not once a choice is remembered, nor when
 * the person is already in some way (following, has a copy, asked, invited, collaborating),
 * which counts as having chosen (J3).
 */
export function opensByItself(o: JoinOptions | null): boolean {
  if (!o) return false
  return !o.choice && !o.following && !o.copyId && !o.requested && !o.invited && !o.collaborator
}

/** The card picked first when the screen opens: the remembered choice, else what they already do. */
export function initialCard(o: JoinOptions | null): Exclude<JoinChoice, 'look'> | null {
  if (!o) return null
  if (o.choice && o.choice !== 'look') return o.choice
  if (o.requested || o.invited) return 'collaborate'
  if (o.following) return 'follow'
  if (o.copyId) return 'template'
  return null
}

/** Where a signed-out visitor's choice for a trail is kept in this browser (J2). */
export const visitorChoiceKey = (trackId: string) => `zth_join:${trackId}`

/**
 * The proof that this tab's visitor picked a card before signing in (J19): `?join=` alone is
 * only a suggestion anyone can put in a link. Kept in sessionStorage (this tab only; it
 * survives the OAuth round trip, a same-tab navigation) for a short while, and used once.
 */
export const pendingJoinKey = (trackId: string) => `zth_join_pending:${trackId}`
export const PENDING_JOIN_TTL_MS = 30 * 60 * 1000

type Storage = Pick<globalThis.Storage, 'getItem' | 'setItem' | 'removeItem'>
const tabStorage = (): Storage | null => {
  try {
    return globalThis.sessionStorage ?? null
  }
  catch {
    return null
  }
}

/** The visitor's dialog writes the marker right before sending them to sign in. */
export function markPendingJoin(trackId: string, card: Exclude<JoinChoice, 'look'>, at = Date.now(), store = tabStorage()): void {
  try {
    store?.setItem(pendingJoinKey(trackId), JSON.stringify({ card, at }))
  }
  catch {
    // Private mode: the trail page will just ask again.
  }
}

/** Reads and removes the marker: the card it carries while fresh, else null. */
export function takePendingJoin(trackId: string, now = Date.now(), store = tabStorage()): Exclude<JoinChoice, 'look'> | null {
  try {
    const raw = store?.getItem(pendingJoinKey(trackId)) ?? null
    store?.removeItem(pendingJoinKey(trackId))
    if (!raw) return null
    const { card, at } = JSON.parse(raw) as { card?: unknown, at?: unknown }
    const fresh = typeof at === 'number' && at <= now && now - at <= PENDING_JOIN_TTL_MS
    return fresh ? joinFromQuery(card) : null
  }
  catch {
    return null
  }
}
