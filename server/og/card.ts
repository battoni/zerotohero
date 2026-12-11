// Link preview cards (docs/spec-previews.md): 1200×630 PNGs drawn with satori (layout
// to SVG) and resvg (SVG to PNG). Pure: fonts, emoji and avatars come in as arguments,
// so the same code runs in the server routes and in scripts/og-default.ts.
import { Resvg } from '@resvg/resvg-js'
import satori from 'satori'
import type { TrackColor } from '../../shared/utils/track-list'

export const CARD_WIDTH = 1200
export const CARD_HEIGHT = 630

export interface CardFont {
  name: 'Figtree' | 'IBM Plex Mono'
  data: ArrayBuffer | Uint8Array
  weight: 500 | 600 | 800 | 900
}

/** Same gradients as the `cover-<color>` classes in app/assets/css/main.css. */
export const COVERS: Record<TrackColor, [string, string]> = {
  violet: ['#5B3FE6', '#7A55F0'],
  coral: ['#B3321A', '#C23E20'],
  sky: ['#0B63A8', '#1476C4'],
  mint: ['#0A6E4F', '#0C8561'],
  sun: ['#8A5300', '#A66500'],
}

const BRAND: [string, string] = ['#5B3FE6', '#C23E20']

interface Node {
  type: string
  props: Record<string, unknown> & { style?: Record<string, unknown>, children?: unknown }
}

const h = (type: string, style: Record<string, unknown>, children?: unknown, extra: Record<string, unknown> = {}): Node =>
  ({ type, props: { style, children, ...extra } })

const gradient = ([a, b]: [string, string]) => `linear-gradient(135deg, ${a}, ${b})`

/** Cuts at a word boundary and adds an ellipsis; satori also clamps to two lines. */
export function clip(text: string, max: number): string {
  const chars = [...text.trim()]
  if (chars.length <= max) return text.trim()
  const cut = chars.slice(0, max - 1).join('')
  const space = cut.lastIndexOf(' ')
  return `${(space > max * 0.6 ? cut.slice(0, space) : cut).trimEnd()}…`
}

/** vue-i18n plural forms ("one | many" or "zero | one | many") with {count}. */
export function pluralize(message: string, count: number): string {
  const forms = message.split(' | ')
  const form = forms.length >= 3 ? forms[Math.min(count, 2)]! : forms.length === 2 ? forms[count === 1 ? 0 : 1]! : forms[0]!
  return form.replaceAll('{count}', String(count))
}

// public/favicon.svg, the app mark.
const LOGO_SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#5B3FE6"/><stop offset="1" stop-color="#C23E20"/></linearGradient></defs><rect width="64" height="64" rx="16" fill="url(#g)"/><rect x="34" y="16" width="16" height="30" rx="3" fill="#fff" opacity=".92"/><path d="M14 44 L24 34 L30 38 L40 24" stroke="#fff" stroke-width="5" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>'
const LOGO_URI = `data:image/svg+xml;base64,${Buffer.from(LOGO_SVG).toString('base64')}`

function logo(size: number): Node {
  return h('img', { width: size, height: size, borderRadius: size * 0.25, boxShadow: '0 0 0 3px rgba(255,255,255,.35)' }, undefined, { src: LOGO_URI, width: size, height: size })
}

function brand(size = 30): Node {
  return h('div', { display: 'flex', alignItems: 'center', gap: 14 }, [
    logo(size * 1.45),
    h('span', { fontSize: size, fontWeight: 900, letterSpacing: -0.5 }, 'Zero to Hero'),
  ])
}

function circles(): Node[] {
  return [
    h('div', { position: 'absolute', right: -120, bottom: -220, width: 620, height: 620, borderRadius: 9999, background: 'rgba(255,255,255,.12)' }),
    h('div', { position: 'absolute', right: 170, top: -130, width: 260, height: 260, borderRadius: 9999, background: 'rgba(255,255,255,.07)' }),
  ]
}

function frame(colors: [string, string], children: Node[]): Node {
  return h('div', {
    width: CARD_WIDTH, height: CARD_HEIGHT, display: 'flex', position: 'relative',
    backgroundImage: gradient(colors), color: '#FFFFFF', fontFamily: 'Figtree', overflow: 'hidden',
  }, [
    ...circles(),
    h('div', {
      position: 'absolute', left: 72, top: 64, width: CARD_WIDTH - 144, height: CARD_HEIGHT - 128,
      display: 'flex', flexDirection: 'column', justifyContent: 'space-between',
    }, children),
  ])
}

export interface TrackCardData {
  title: string
  emoji: string
  color: TrackColor
  handle: string
  done: number
  total: number
}

export function trackCard(d: TrackCardData, label?: string): Node {
  const pct = d.total ? Math.round((d.done / d.total) * 100) : 0
  const handle = h('span', { fontSize: 30, fontWeight: 800, opacity: 0.92 }, `@${d.handle}`)
  return frame(COVERS[d.color] ?? COVERS.violet, [
    h('div', { display: 'flex', justifyContent: 'space-between', alignItems: 'center' }, [
      brand(),
      label
        ? h('div', { display: 'flex', alignItems: 'center', gap: 18 }, [
            h('span', { display: 'flex', padding: '8px 22px', borderRadius: 9999, background: 'rgba(255,255,255,.2)', fontSize: 28, fontWeight: 800 }, label),
            handle,
          ])
        : handle,
    ]),
    h('div', { display: 'flex', alignItems: 'center', gap: 44 }, [
      h('div', {
        display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0,
        width: 176, height: 176, borderRadius: 40, background: 'rgba(255,255,255,.16)', fontSize: 104,
      }, d.emoji),
      h('div', {
        display: 'block', fontSize: 72, fontWeight: 900, lineHeight: 1.08, letterSpacing: -1,
        maxWidth: 840, lineClamp: 2,
      }, clip(d.title, 64)),
    ]),
    h('div', { display: 'flex', alignItems: 'center', gap: 28 }, [
      h('span', { fontFamily: 'IBM Plex Mono', fontSize: 56, fontWeight: 500, width: 170 }, `${pct}%`),
      h('div', { display: 'flex', flexGrow: 1, height: 22, borderRadius: 9999, background: 'rgba(255,255,255,.28)' },
        h('div', { width: `${pct}%`, height: 22, borderRadius: 9999, background: '#FFFFFF' })),
      h('span', { fontFamily: 'IBM Plex Mono', fontSize: 34, fontWeight: 500, opacity: 0.92 }, `${d.done}/${d.total}`),
    ]),
  ])
}

export interface CourseCardData extends TrackCardData {
  /** Already localized, e.g. "Course · 3 trails". */
  label: string
}

/** A course (docs/spec-courses.md): the trail card with a "Course · N trails" chip by the handle. */
export function courseCard(d: CourseCardData): Node {
  return trackCard(d, d.label)
}

export interface ProfileCardData {
  name: string
  handle: string
  /** A data: URI (PNG/JPEG) already fetched, or null for the initial. */
  avatar: string | null
  /** Already localized, e.g. "3 public trails". */
  trailsLabel: string
}

export function profileCard(d: ProfileCardData): Node {
  const initial = [...(d.name.trim() || d.handle)][0]?.toUpperCase() ?? '?'
  const avatar = d.avatar
    ? h('img', { width: 220, height: 220, borderRadius: 9999, objectFit: 'cover', boxShadow: '0 0 0 8px rgba(255,255,255,.25)' }, undefined, { src: d.avatar, width: 220, height: 220 })
    : h('div', {
        display: 'flex', alignItems: 'center', justifyContent: 'center', width: 220, height: 220, borderRadius: 9999,
        background: 'rgba(255,255,255,.18)', fontSize: 110, fontWeight: 900,
      }, initial)
  return frame(COVERS.violet, [
    brand(),
    h('div', { display: 'flex', alignItems: 'center', gap: 56 }, [
      avatar,
      h('div', { display: 'flex', flexDirection: 'column', gap: 10, maxWidth: 760 }, [
        h('div', { display: 'block', fontSize: 76, fontWeight: 900, lineHeight: 1.05, letterSpacing: -1, lineClamp: 2 }, clip(d.name, 48)),
        h('span', { fontSize: 36, fontWeight: 800, opacity: 0.9 }, `@${d.handle}`),
        h('span', {
          display: 'flex', alignSelf: 'flex-start', marginTop: 18, padding: '10px 24px', borderRadius: 9999,
          background: 'rgba(255,255,255,.18)', fontSize: 30, fontWeight: 800,
        }, d.trailsLabel),
      ]),
    ]),
    // Same height as the brand row, so the profile sits in the middle.
    h('div', { display: 'flex', height: 44 }),
  ])
}

export interface DefaultCardData {
  /** Already localized slogan. */
  slogan: string
}

export function defaultCard(d: DefaultCardData): Node {
  // A trail of milestones, three done and one current, as on the landing page.
  const dot = (state: 'done' | 'current' | 'open') => h('div', {
    display: 'flex', width: 64, height: 64, borderRadius: 9999,
    border: state === 'open' ? '6px solid rgba(255,255,255,.55)' : '6px solid #FFFFFF',
    background: state === 'done' ? '#FFFFFF' : 'transparent',
    boxShadow: state === 'current' ? '0 0 0 12px rgba(255,255,255,.22)' : 'none',
  })
  const line = (on: boolean) => h('div', { display: 'flex', width: 96, height: 8, borderRadius: 9999, background: on ? '#FFFFFF' : 'rgba(255,255,255,.4)' })
  return frame(BRAND, [
    brand(40),
    h('div', { display: 'flex', flexDirection: 'column', gap: 48 }, [
      h('div', { display: 'flex', alignItems: 'center' }, [dot('done'), line(true), dot('done'), line(true), dot('done'), line(false), dot('current'), line(false), dot('open')]),
      h('div', { display: 'block', fontSize: 76, fontWeight: 900, lineHeight: 1.06, letterSpacing: -1, maxWidth: 1000, lineClamp: 2 }, clip(d.slogan, 70)),
    ]),
  ])
}

// --- Emoji ------------------------------------------------------------------
// Satori asks for emoji as images; Twemoji SVGs (CC-BY 4.0) from jsDelivr.

const U200D = String.fromCharCode(8205)

/** Twemoji file name for an emoji grapheme: code points in hex, VS16 dropped unless a ZWJ sequence. */
export function emojiCode(emoji: string): string {
  const s = emoji.includes(U200D) ? emoji : emoji.replace(/️/g, '')
  return [...s].map(c => c.codePointAt(0)!.toString(16)).join('-')
}

export type EmojiLoader = (emoji: string) => Promise<string | null>

const emojiCache = new Map<string, string | null>()

/** Fetches an emoji as a data: URI, cached per process. Null when it cannot be fetched. */
export const twemoji: EmojiLoader = async (emoji) => {
  const code = emojiCode(emoji)
  if (!/^[0-9a-f-]{2,64}$/.test(code)) return null
  if (emojiCache.has(code)) return emojiCache.get(code)!
  let uri: string | null = null
  try {
    const res = await fetch(`https://cdn.jsdelivr.net/gh/jdecked/twemoji@15.1.0/assets/svg/${code}.svg`, { signal: AbortSignal.timeout(3000) })
    if (res.ok) uri = `data:image/svg+xml;base64,${Buffer.from(await res.text()).toString('base64')}`
  }
  catch {
    uri = null
  }
  if (uri || emojiCache.size < 500) emojiCache.set(code, uri)
  return uri
}

// --- Render -------------------------------------------------------------------

export async function renderCard(node: Node, fonts: CardFont[], loadEmoji: EmojiLoader = twemoji): Promise<Buffer> {
  const svg = await satori(node as Parameters<typeof satori>[0], {
    width: CARD_WIDTH,
    height: CARD_HEIGHT,
    fonts: fonts.map(f => ({ name: f.name, data: f.data as ArrayBuffer, weight: f.weight, style: 'normal' as const })),
    loadAdditionalAsset: async (code, segment) => {
      if (code === 'emoji') return (await loadEmoji(segment)) ?? ''
      // Scripts the bundled Latin fonts do not cover are left out rather than failing the card.
      return []
    },
  })
  const png = new Resvg(svg, { fitTo: { mode: 'width', value: CARD_WIDTH } }).render().asPng()
  return Buffer.from(png)
}
