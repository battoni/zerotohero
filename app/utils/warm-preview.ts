const warmed = new Set<string>()

/**
 * Requests a public trail's preview card once per tab, in the background, so the first
 * robot that asks for it (WhatsApp gives up on slow cards) gets it from the edge cache.
 */
export function warmPreview(trackId: string) {
  if (warmed.has(trackId)) return
  warmed.add(trackId)
  fetch(`/og/track/${encodeURIComponent(trackId)}.png`, { priority: 'low' } as RequestInit).catch(() => {
    warmed.delete(trackId)
  })
}
