// Glue between the /og/* routes and the card renderer (server/og/card.ts).
import type { H3Event } from 'h3'
import en from '~~/i18n/locales/en.json'
import ptBR from '~~/i18n/locales/pt-BR.json'
import { defaultCard, renderCard, type CardFont } from '../og/card'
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

/**
 * Sends a card as PNG. If the card cannot be drawn (a broken image, say), sends the
 * generic card instead, so a preview never ends in an error.
 */
export async function sendCard(event: H3Event, node: Node | null, lang: Lang) {
  const all = await cardFonts()
  const generic = () => defaultCard({ slogan: ogMessages(lang).meta.slogan })
  let png: Buffer
  try {
    png = await renderCard(node ?? generic(), all)
  }
  catch (e) {
    console.error('[og] card failed, sending the generic one:', e)
    png = await renderCard(generic(), all)
  }
  setHeader(event, 'Content-Type', 'image/png')
  setHeader(event, 'Cache-Control', 'public, s-maxage=3600, stale-while-revalidate=86400')
  setHeader(event, 'Content-Length', png.length)
  return png
}

// avatar_url is editable by its owner, so the server only fetches from the sign-in providers.
const AVATAR_HOSTS = /^(?:[a-z0-9-]+\.googleusercontent\.com|avatars\.githubusercontent\.com)$/

/** An avatar as a data: URI for the card: provider host, PNG or JPEG, small, quick; null otherwise. */
export async function fetchAvatar(url: string | null): Promise<string | null> {
  let parsed: URL
  try {
    parsed = new URL(url ?? '')
  }
  catch {
    return null
  }
  if (parsed.protocol !== 'https:' || !AVATAR_HOSTS.test(parsed.hostname)) return null
  try {
    const res = await fetch(parsed, { signal: AbortSignal.timeout(3000), redirect: 'error' })
    const type = res.headers.get('content-type')?.split(';')[0]?.trim()
    if (!res.ok || (type !== 'image/png' && type !== 'image/jpeg')) return null
    const buf = Buffer.from(await res.arrayBuffer())
    if (buf.length > 1_000_000) return null
    return `data:${type};base64,${buf.toString('base64')}`
  }
  catch {
    return null
  }
}
