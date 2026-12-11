// Dictation for "Build with AI" (docs/spec-ai-builds.md, B4 and B15): the browser records a short
// clip and this sends it to Groq's Whisper. Pure of Nuxt/Nitro: the route passes the session,
// the quota and the request body in, so tests call it with fakes.
//
// Groq, ported from the owner's working implementation: free tier, whisper-large-v3-turbo and the
// fastest hosted option (someone is watching a spinner). Anthropic's API has no speech-to-text.

export const GROQ_URL = 'https://api.groq.com/openai/v1/audio/transcriptions'
export const GROQ_MODEL = 'whisper-large-v3-turbo'

/**
 * Vercel refuses a request body over 4.5 MB with its own opaque 413 before the function runs,
 * so the cap sits just under it and an oversized clip gets our JSON answer. Five minutes at
 * 32 kbps is ~1.2 MB: this is headroom, not the operating point. Groq itself takes 25 MB.
 */
export const MAX_AUDIO_BYTES = 4 * 1024 * 1024

export type TranscribeLang = 'en' | 'pt'
export type TranscribeError =
  | 'unavailable' | 'unauthorized' | 'forbidden' | 'too_large' | 'invalid' | 'no_audio' | 'rate_limited' | 'busy' | 'empty' | 'failed'

export interface TranscribeResult {
  status: number
  body: { text: string } | { error: TranscribeError }
}

export interface AudioPart {
  data: Uint8Array
  type: string
}

export interface TranscribeDeps {
  /** GROQ_API_KEY, read at runtime. */
  apiKey: string | undefined
  /** Claims of the verified session (signature checked), or null when signed out. */
  claims: () => Promise<{ sub?: unknown, client_id?: unknown } | null>
  /** Takes one transcription from the quotas (take_transcribe_slot); false = none left. */
  takeSlot: () => Promise<boolean>
  /** Declared request size, checked before reading the body. */
  contentLength: number
  /** Reads the multipart body: the `audio` part and the `lang` field. */
  read: () => Promise<{ audio: AudioPart | null, lang: string }>
  fetchFn?: typeof fetch
  log?: (message: string, detail?: unknown) => void
}

const fail = (status: number, error: TranscribeError): TranscribeResult => ({ status, body: { error } })

/** Groq picks the decoder from the file name: Safari records AAC in mp4, Chrome and Firefox opus in webm or ogg. */
export function audioFileName(type: string): string {
  const t = type.toLowerCase()
  if (t.includes('mp4') || t.includes('aac') || t.includes('m4a')) return 'audio.mp4'
  if (t.includes('ogg')) return 'audio.ogg'
  if (t.includes('mpeg') || t.includes('mp3')) return 'audio.mp3'
  if (t.includes('wav')) return 'audio.wav'
  return 'audio.webm'
}

/** The interface language pins Whisper's: auto-detection on short, noisy clips drifts. */
export const transcribeLang = (value: string): TranscribeLang => (value === 'pt' || value.toLowerCase().startsWith('pt') ? 'pt' : 'en')

export async function transcribe(deps: TranscribeDeps): Promise<TranscribeResult> {
  const log = deps.log ?? ((m: string, d?: unknown) => console.error(`[transcribe] ${m}`, d ?? ''))
  // Without a key the page must stay usable: it shows dictation as unavailable and typing works.
  if (!deps.apiKey) return fail(503, 'unavailable')

  const claims = await deps.claims().catch(() => null)
  if (!claims || typeof claims.sub !== 'string' || !claims.sub) return fail(401, 'unauthorized')
  // Dictation is for people in the app, not for AI apps holding an OAuth token.
  if (claims.client_id) return fail(403, 'forbidden')

  if (deps.contentLength > MAX_AUDIO_BYTES + 64 * 1024) return fail(413, 'too_large')
  let input: Awaited<ReturnType<TranscribeDeps['read']>>
  try {
    input = await deps.read()
  }
  catch {
    return fail(400, 'invalid')
  }
  if (!input.audio || !input.audio.data.byteLength) return fail(400, 'no_audio')
  if (input.audio.data.byteLength > MAX_AUDIO_BYTES) return fail(413, 'too_large')

  let slot: boolean
  try {
    slot = await deps.takeSlot()
  }
  catch (e) {
    log('quota check failed', e)
    return fail(503, 'unavailable')
  }
  if (!slot) return fail(429, 'rate_limited')

  const type = input.audio.type || 'audio/webm'
  const upstream = new FormData()
  upstream.append('file', new Blob([input.audio.data as BlobPart], { type }), audioFileName(type))
  upstream.append('model', GROQ_MODEL)
  upstream.append('language', transcribeLang(input.lang))
  upstream.append('response_format', 'json')

  try {
    const response = await (deps.fetchFn ?? fetch)(GROQ_URL, {
      method: 'POST',
      headers: { Authorization: `Bearer ${deps.apiKey}` },
      body: upstream,
    })
    if (response.status === 429) return fail(429, 'busy')
    if (!response.ok) {
      log(`upstream error ${response.status}`, await response.text().catch(() => ''))
      return fail(502, 'failed')
    }
    const data = await response.json() as { text?: string }
    const text = data.text?.trim()
    if (!text) return fail(422, 'empty')
    return { status: 200, body: { text } }
  }
  catch (e) {
    log('request failed', e)
    return fail(502, 'failed')
  }
}
