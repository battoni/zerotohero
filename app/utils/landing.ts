// Small helpers for the landing page illustrations (docs/spec-landing.md).

const BURST_COLORS = ['var(--mint)', 'var(--violet)', 'var(--coral)', 'var(--sun)', 'var(--sky)']

/** Confetti pieces spread evenly on a circle, as UiConfetti draws them. */
export function landingBurst(count: number, radius: number) {
  return Array.from({ length: count }, (_, i) => {
    const a = (Math.PI * 2 * i) / count - Math.PI / 2
    return { i, color: BURST_COLORS[i % BURST_COLORS.length]!, x: Math.round(Math.cos(a) * radius), y: Math.round(Math.sin(a) * radius) }
  })
}

/** Host of the site, for the illustrations' addresses (never a hard-coded domain). */
export function siteHost(siteUrl: string): string {
  try {
    return new URL(siteUrl).host
  }
  catch {
    return siteUrl.replace(/^https?:\/\//, '').replace(/\/.*$/, '')
  }
}

/** Month spelled out: "March 14" / "14 de março" (a short pt-BR month ends in a dot that clashes with the sentence's). */
export const LONG: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'long' }
