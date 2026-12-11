// Glue between the /og/* routes and the card renderer (server/og/card.ts).
import type { H3Event } from 'h3'
import en from '~~/i18n/locales/en.json'
import ptBR from '~~/i18n/locales/pt-BR.json'
import { defaultCard, emojiCode, renderCard, twemoji, type CardFont, type EmojiLoader } from '../og/card'
import { loadFonts } from '../og/fonts'

type Node = Parameters<typeof renderCard>[0]
type Lang = 'en' | 'pt-BR'

let fonts: Promise<CardFont[]> | null = null

function cardFonts(): Promise<CardFont[]> {
  fonts ??= loadFonts(async (file) => {
    const raw = await useStorage('assets:server').getItemRaw(`fonts/${file}`)
    return raw ? new Uint8Array(raw as ArrayBuffer) : null
  }).catch((e) => {
    fonts = null
    throw e
  })
  return fonts
}

// The editor's emoji ship with the server (server/assets/emoji, Twemoji 15.1.0, CC-BY 4.0), so a
// cold card does not wait ~0.5 s on jsDelivr for them; any other emoji is still fetched.
const bundledEmoji: EmojiLoader = async (emoji) => {
  const code = emojiCode(emoji)
  if (/^[0-9a-f-]{2,64}$/.test(code)) {
    const svg = await useStorage('assets:server').getItemRaw(`emoji/${code}.svg`).catch(() => null)
    if (svg) return `data:image/svg+xml;base64,${Buffer.from(svg as ArrayBuffer).toString('base64')}`
  }
  return twemoji(emoji)
}

/** `?lang=pt-BR` picks the card language; anything else is English. */
export function ogLang(event: H3Event): Lang {
  return getQuery(event).lang === 'pt-BR' ? 'pt-BR' : 'en'
}

export function ogMessages(lang: Lang) {
  return lang === 'pt-BR' ? ptBR : en
}

/** The name from the route param `<name>.png`, or null when it is not a .png path. */
export function pngParam(event: H3Event, param: string): string | null {
  const m = /^(.+)\.png$/.exec(getRouterParam(event, param) ?? '')
  if (!m) return null
  try {
    return decodeURIComponent(m[1]!)
  }
  catch {
    return '' // malformed escape: no such trail or profile, so the generic card
  }
}

/** Cache of a real card: an hour on the CDN, then served stale while it refreshes. */
export const CARD_CACHE = 'public, s-maxage=3600, stale-while-revalidate=86400'
/**
 * Cache of the generic card (hidden, unknown or broken). Short, so a trail or profile that
 * just went public shows its own card within a minute instead of an hour.
 */
export const GENERIC_CARD_CACHE = 'public, s-maxage=60'

/**
 * Sends a card as PNG. If the card cannot be drawn (a broken image, say), sends the
 * generic card instead, so a preview never ends in an error.
 */
export async function sendCard(event: H3Event, node: Node | null, lang: Lang) {
  const all = await cardFonts()
  const generic = () => defaultCard({ slogan: ogMessages(lang).meta.slogan })
  let png: Buffer
  let isGeneric = node === null
  try {
    png = await renderCard(node ?? generic(), all, bundledEmoji)
  }
  catch (e) {
    console.error('[og] card failed, sending the generic one:', e)
    png = await renderCard(generic(), all)
    isGeneric = true
  }
  setHeader(event, 'Content-Type', 'image/png')
  setHeader(event, 'Cache-Control', isGeneric ? GENERIC_CARD_CACHE : CARD_CACHE)
  setHeader(event, 'Content-Length', png.length)
  return png
}
