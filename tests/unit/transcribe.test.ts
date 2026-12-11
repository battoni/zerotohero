// The dictation route's logic (docs/spec-ai-builds.md, B4, B15), with a fake session, quota and Groq.
import { describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  GROQ_MODEL, GROQ_URL, MAX_AUDIO_BYTES, audioFileName, declaredLength, transcribe, transcribeLang, type TranscribeDeps,
} from '../../server/transcribe/transcribe'

const USER = '00000000-0000-4000-8000-000000000001'
const audio = (bytes = 10, type = 'audio/webm;codecs=opus') => ({ data: new Uint8Array(bytes), type })

function deps(over: Partial<TranscribeDeps> = {}) {
  const groq = vi.fn(async (_url: string, _init?: RequestInit) => new Response(JSON.stringify({ text: ' aprender Rust ' }), { status: 200 }))
  const takeSlot = vi.fn(async (_user: string) => true)
  const refundSlot = vi.fn(async (_user: string) => {})
  const d: TranscribeDeps = {
    apiKey: 'gsk_test',
    claims: async () => ({ sub: USER }),
    takeSlot,
    refundSlot,
    contentLength: 100,
    read: async () => ({ audio: audio(), lang: 'pt' }),
    fetchFn: groq as unknown as typeof fetch,
    log: () => {},
    ...over,
  }
  return { d, groq, takeSlot, refundSlot }
}

describe('transcribe', () => {
  it('sends the clip to Groq with the model and the pinned language, and returns the trimmed text', async () => {
    const { d, groq, takeSlot } = deps()
    expect(await transcribe(d)).toEqual({ status: 200, body: { text: 'aprender Rust' } })
    expect(takeSlot).toHaveBeenCalledOnce()
    // The quota is taken for the verified session's id (B27).
    expect(takeSlot).toHaveBeenCalledWith(USER)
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
    // The id goes to an RPC run with the secret key: anything but a uuid is refused (B27).
    const odd = deps({ claims: async () => ({ sub: 'user-1' }) })
    expect((await transcribe(odd.d)).status).toBe(401)
    expect(odd.takeSlot).not.toHaveBeenCalled()
    const ai = deps({ claims: async () => ({ sub: USER, client_id: 'claude' }) })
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

  it('answers 411 when Content-Length is missing or not a number, before reading the body (B30)', async () => {
    const read = vi.fn(async () => ({ audio: audio(), lang: 'en' }))
    for (const header of [undefined, '', 'abc', '12abc', '-5', '1e3']) {
      const { d, takeSlot } = deps({ contentLength: declaredLength(header), read })
      expect(await transcribe(d)).toEqual({ status: 411, body: { error: 'length_required' } })
      expect(takeSlot).not.toHaveBeenCalled()
    }
    expect(read).not.toHaveBeenCalled()
    expect(declaredLength('1024')).toBe(1024)
    expect(declaredLength('0')).toBe(0)
    expect((await transcribe(deps({ contentLength: declaredLength('2048') }).d)).status).toBe(200)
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

  it('gives the slot back when Groq fails (429, 5xx, network), not when the clip was the problem (B31)', async () => {
    const reply = (r: Response) => deps({ fetchFn: (async () => r) as unknown as typeof fetch })
    for (const r of [new Response('{}', { status: 429 }), new Response('down', { status: 503 })]) {
      const x = reply(r)
      await transcribe(x.d)
      expect(x.refundSlot).toHaveBeenCalledExactlyOnceWith(USER)
    }
    const offline = deps({ fetchFn: (() => Promise.reject(new Error('dns'))) as unknown as typeof fetch })
    await transcribe(offline.d)
    expect(offline.refundSlot).toHaveBeenCalledExactlyOnceWith(USER)
    for (const r of [new Response('bad audio', { status: 400 }), new Response(JSON.stringify({ text: ' ' }), { status: 200 }), new Response(JSON.stringify({ text: 'ok' }), { status: 200 })]) {
      const x = reply(r)
      await transcribe(x.d)
      expect(x.refundSlot).not.toHaveBeenCalled()
    }
    // A refund that fails is logged; the answer stays the same.
    const failing = deps({ fetchFn: (async () => new Response('{}', { status: 429 })) as unknown as typeof fetch, refundSlot: () => Promise.reject(new Error('db down')) })
    expect(await transcribe(failing.d)).toEqual({ status: 429, body: { error: 'busy' } })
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
    // The quota RPCs run with the secret key, for the verified id (B27).
    expect(route).toContain('serverSupabaseServiceRole(event).rpc(\'take_transcribe_slot\', { p_user: userId })')
    expect(route).not.toContain('serverSupabaseClient')
    expect(readFileSync(join(root, 'nuxt.config.ts'), 'utf8')).not.toContain('GROQ')
    expect(readFileSync(join(root, '.env.example'), 'utf8')).toMatch(/^GROQ_API_KEY=$/m)
  })

  it('allows the microphone on our own pages', () => {
    expect(readFileSync(join(root, 'nuxt.config.ts'), 'utf8')).toContain('\'Permissions-Policy\': \'microphone=(self)\'')
  })
})
