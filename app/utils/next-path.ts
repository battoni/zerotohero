// Where to go after signing in (?next= on /login). Only same-site paths, kept without
// the locale prefix so the caller can localize them to the language chosen at sign-in.

/** A safe in-app path without the locale prefix, or null. */
export function safeNextPath(raw: unknown): string | null {
  if (typeof raw !== 'string' || raw.length > 300) return null
  // Same origin only: one leading slash, no "//host" or "/\host", no control characters.
  if (!/^\/(?![/\\])/.test(raw) || raw.includes('\\') || [...raw].some(c => c.charCodeAt(0) < 0x20)) return null
  const path = raw.replace(/^\/pt-BR(?=[/?#]|$)/, '') || '/'
  if (/^\/(?:login|confirm)(?:[/?#]|$)/.test(path)) return null
  return path
}
