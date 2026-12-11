// The dictation route's logic (docs/spec-ai-builds.md, B4, B15), with a fake session, quota and Groq.
import { describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  GROQ_MODEL, GROQ_URL, MAX_AUDIO_BYTES, audioFileName, transcribe, transcribeLang, type TranscribeDeps,
} from '../../server/transcribe/transcribe'

const audio = (bytes = 10, type = 'audio/webm;codecs=opus') => ({ data: new Uint8Array(bytes), type })

function deps(over: Partial<TranscribeDeps> = {}) {
  const groq = vi.fn(async (_url: string, _init?: RequestInit) => new Response(JSON.stringify({ text: ' aprender Rust ' }), { status: 200 }))
  const takeSlot = vi.fn(async () => true)
  const d: TranscribeDeps = {
    apiKey: 'gsk_test',
    claims: async () => ({ sub: 'user-1' }),
    takeSlot,
    contentLength: 100,
    read: async () => ({ audio: audio(), lang: 'pt' }),
    fetchFn: groq as unknown as typeof fetch,
    log: () => {},
    ...over,
  }
  return { d, groq, takeSlot }
}

describe('transcribe', () => {
  it('sends the clip to Groq with the model and the pinned language, and returns the trimmed text', async () => {
    const { d, groq, takeSlot } = deps()
    expect(await transcribe(d)).toEqual({ status: 200, body: { text: 'aprender Rust' } })
    expect(takeSlot).toHaveBeenCalledOnce()
    const [url, init] = groq.mock.calls[0]!
    expect(url).toBe(GROQ_URL)
    expect(init!.headers).toEqual({ Authorization: 'Bearer gsk_test' })
    const form = init!.body as FormData
    expect(form.get('model')).toBe(GROQ_MODEL)
    expect(form.get('language')).toBe('pt')
    expect(form.get('response_format')).toBe('json')
    expect((form.get('file') as File).name).toBe('audio.webm')
  })

  it('answers 503 "unavailable" without a key, before anything else', async () => {
    const { d, groq, takeSlot } = deps({ apiKey: '', claims: async () => null })
    expect(await transcribe(d)).toEqual({ status: 503, body: { error: 'unavailable' } })
    expect(groq).not.toHaveBeenCalled()
    expect(takeSlot).not.toHaveBeenCalled()
  })

  it('needs a signed-in person, and refuses AI app tokens', async () => {
    expect((await transcribe(deps({ claims: async () => null }).d)).status).toBe(401)
    expect((await transcribe(deps({ claims: () => Promise.reject(new Error('bad jwt')) }).d)).status).toBe(401)
    const ai = deps({ claims: async () => ({ sub: 'user-1', client_id: 'claude' }) })
    expect(await transcribe(ai.d)).toEqual({ status: 403, body: { error: 'forbidden' } })
    expect(ai.takeSlot).not.toHaveBeenCalled()
  })

  it('refuses a body over 4 MB, by its declared size or by the audio itself', async () => {
    const declared = deps({ contentLength: MAX_AUDIO_BYTES + 100 * 1024 })
    expect((await transcribe(declared.d)).status).toBe(413)
    expect(declared.takeSlot).not.toHaveBeenCalled()
    const actual = deps({ read: async () => ({ audio: audio(MAX_AUDIO_BYTES + 1), lang: 'en' }) })
    expect(await transcribe(actual.d)).toEqual({ status: 413, body: { error: 'too_large' } })
  })

  it('needs audio and a readable form', async () => {
    expect((await transcribe(deps({ read: async () => ({ audio: null, lang: 'en' }) }).d)).status).toBe(400)
    expect((await transcribe(deps({ read: async () => ({ audio: audio(0), lang: 'en' }) }).d)).status).toBe(400)
    expect((await transcribe(deps({ read: () => Promise.reject(new Error('not multipart')) }).d)).body).toEqual({ error: 'invalid' })
  })

  it('stops at the quota (429) and when the quota cannot be checked (503), without calling Groq', async () => {
    const out = deps({ takeSlot: async () => false })
    expect(await transcribe(out.d)).toEqual({ status: 429, body: { error: 'rate_limited' } })
    expect(out.groq).not.toHaveBeenCalled()
    const broken = deps({ takeSlot: () => Promise.reject(new Error('function does not exist')) })
    expect((await transcribe(broken.d)).status).toBe(503)
  })

  it('maps Groq failures: 429 busy, others 502, empty text 422', async () => {
    const reply = (r: Response) => deps({ fetchFn: (async () => r) as unknown as typeof fetch }).d
    expect(await transcribe(reply(new Response('{}', { status: 429 })))).toEqual({ status: 429, body: { error: 'busy' } })
    expect((await transcribe(reply(new Response('nope', { status: 500 })))).status).toBe(502)
    expect((await transcribe(reply(new Response(JSON.stringify({ text: '   ' }), { status: 200 })))).status).toBe(422)
    expect((await transcribe(deps({ fetchFn: (() => Promise.reject(new Error('dns'))) as unknown as typeof fetch }).d)).status).toBe(502)
  })

  it('names the file so Groq decodes Safari\'s mp4 and the others', () => {
    expect(audioFileName('audio/mp4')).toBe('audio.mp4')
    expect(audioFileName('audio/webm;codecs=opus')).toBe('audio.webm')
    expect(audioFileName('audio/ogg;codecs=opus')).toBe('audio.ogg')
    expect(audioFileName('')).toBe('audio.webm')
    expect(transcribeLang('pt')).toBe('pt')
    expect(transcribeLang('pt-BR')).toBe('pt')
    expect(transcribeLang('en')).toBe('en')
    expect(transcribeLang('fr')).toBe('en')
  })
})

describe('the route and the key', () => {
  const root = join(__dirname, '..', '..')
  it('reads GROQ_API_KEY only in the server route, at runtime', () => {
    const route = readFileSync(join(root, 'server/api/transcribe.post.ts'), 'utf8')
    expect(route).toContain('process.env.GROQ_API_KEY')
    expect(readFileSync(join(root, 'nuxt.config.ts'), 'utf8')).not.toContain('GROQ')
    expect(readFileSync(join(root, '.env.example'), 'utf8')).toMatch(/^GROQ_API_KEY=$/m)
  })

  it('allows the microphone on our own pages', () => {
    expect(readFileSync(join(root, 'nuxt.config.ts'), 'utf8')).toContain('\'Permissions-Policy\': \'microphone=(self)\'')
  })
})
