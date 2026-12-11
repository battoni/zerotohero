// Dictation in the browser (docs/spec-ai-builds.md, B4): MediaRecorder → /api/transcribe, with a
// fake recorder, microphone, timer and fetch.
import { describe, expect, it, vi } from 'vitest'
import {
  AUDIO_BITS_PER_SECOND, MAX_SECONDS, MAX_UPLOAD_BYTES, appendTranscript, clockLabel, createVoiceRecorder, type VoiceEnv,
} from '../../app/utils/voice'

class FakeRecorder {
  static last: FakeRecorder | null = null
  static failStart = false
  state = 'inactive'
  mimeType = 'audio/webm;codecs=opus'
  ondataavailable: ((e: { data: Blob }) => void) | null = null
  onstop: (() => void) | null = null
  constructor(public stream: unknown, public opts?: { audioBitsPerSecond?: number }) {
    if (FakeRecorder.failStart) throw new Error('bitrate not supported')
    FakeRecorder.last = this
  }

  start() {
    this.state = 'recording'
  }

  stop() {
    this.state = 'inactive'
    this.ondataavailable?.({ data: this.chunk })
    this.onstop?.()
  }

  chunk: Blob = new Blob(['audio-bytes'], { type: 'audio/webm' })
}

function setup(opts: { response?: () => Response | Promise<Response>, mic?: () => Promise<MediaStream> } = {}) {
  FakeRecorder.last = null
  FakeRecorder.failStart = false
  const stopTrack = vi.fn()
  let tick: (() => void) | null = null
  const fetchFn = vi.fn(async (_url: string, _init?: RequestInit) => (opts.response ?? (() => new Response(JSON.stringify({ text: 'learn Rust' }), { status: 200 })))())
  const env: Partial<VoiceEnv> = {
    getUserMedia: opts.mic ?? (async () => ({ getTracks: () => [{ stop: stopTrack }] }) as unknown as MediaStream),
    MediaRecorder: FakeRecorder as unknown as VoiceEnv['MediaRecorder'],
    fetch: fetchFn as unknown as typeof fetch,
    setInterval: (fn) => {
      tick = fn
      return 1
    },
    clearInterval: () => {
      tick = null
    },
  }
  const texts: string[] = []
  const busy: boolean[] = []
  const voice = createVoiceRecorder({ lang: () => 'pt', onText: t => texts.push(t), onBusy: b => busy.push(b), env })
  return { voice, fetchFn, texts, busy, stopTrack, tick: () => tick?.() }
}

const flush = () => new Promise(r => setTimeout(r, 0))

describe('createVoiceRecorder', () => {
  it('records at 32 kbps, sends the clip with the language, and hands the text back', async () => {
    const { voice, fetchFn, texts, busy, stopTrack } = setup()
    await voice.start()
    expect(voice.state.value).toBe('recording')
    expect(FakeRecorder.last!.opts).toEqual({ audioBitsPerSecond: AUDIO_BITS_PER_SECOND })
    voice.stop()
    await flush()
    await flush()
    expect(voice.state.value).toBe('idle')
    expect(texts).toEqual(['learn Rust'])
    expect(busy).toEqual([true, true, false])
    expect(stopTrack).toHaveBeenCalled()
    const [url, init] = fetchFn.mock.calls[0]!
    expect(url).toBe('/api/transcribe')
    const body = init!.body as FormData
    expect(body.get('lang')).toBe('pt')
    expect((body.get('audio') as Blob).type).toBe('audio/webm;codecs=opus')
  })

  it('stops by itself at five minutes', async () => {
    const { voice, tick } = setup()
    await voice.start()
    for (let i = 0; i < MAX_SECONDS - 1; i++) tick()
    expect(voice.state.value).toBe('recording')
    tick()
    await flush()
    expect(voice.state.value).not.toBe('recording')
    expect(voice.seconds.value).toBe(MAX_SECONDS)
  })

  it('refuses a clip over 4 MB before uploading it', async () => {
    const { voice, fetchFn } = setup()
    await voice.start()
    FakeRecorder.last!.chunk = new Blob([new Uint8Array(MAX_UPLOAD_BYTES + 1)])
    voice.stop()
    await flush()
    expect(fetchFn).not.toHaveBeenCalled()
    expect([voice.state.value, voice.error.value]).toEqual(['error', 'tooLong'])
  })

  it('turns 503 into "unavailable" for good, and other answers into errors', async () => {
    const cases: [number, string][] = [[429, 'busy'], [401, 'signedOut'], [413, 'tooLong'], [422, 'empty'], [502, 'generic']]
    for (const [status, error] of cases) {
      const { voice } = setup({ response: () => new Response('{}', { status }) })
      await voice.start()
      voice.stop()
      await flush()
      await flush()
      expect([voice.state.value, voice.error.value]).toEqual(['error', error])
      // An error keeps the button: another try is possible.
      await voice.start()
      expect(voice.state.value).toBe('recording')
    }
    const { voice } = setup({ response: () => new Response('{"error":"unavailable"}', { status: 503 }) })
    await voice.start()
    voice.stop()
    await flush()
    await flush()
    expect(voice.state.value).toBe('unavailable')
    await voice.start()
    expect(voice.state.value).toBe('unavailable')
  })

  it('a network failure or an empty transcript is an error, never text', async () => {
    const { voice, texts } = setup({ response: () => Promise.reject(new Error('offline')) })
    await voice.start()
    voice.stop()
    await flush()
    await flush()
    expect([voice.state.value, voice.error.value]).toEqual(['error', 'generic'])
    const empty = setup({ response: () => new Response(JSON.stringify({ text: '  ' }), { status: 200 }) })
    await empty.voice.start()
    empty.voice.stop()
    await flush()
    await flush()
    expect(empty.voice.error.value).toBe('empty')
    expect(texts).toEqual([])
  })

  it('tells a refused permission (blocked, keeps the button) from no microphone or no API (unsupported)', async () => {
    const denied = setup({ mic: () => Promise.reject(Object.assign(new Error('no'), { name: 'NotAllowedError' })) })
    await denied.voice.start()
    expect(denied.voice.state.value).toBe('blocked')
    const none = setup({ mic: () => Promise.reject(Object.assign(new Error('no'), { name: 'NotFoundError' })) })
    await none.voice.start()
    expect(none.voice.state.value).toBe('unsupported')
    const noApi = createVoiceRecorder({ lang: () => 'en', onText: () => {}, env: { getUserMedia: null, MediaRecorder: null } })
    await noApi.start()
    expect(noApi.state.value).toBe('unsupported')
  })

  it('a recorder that rejects the bitrate option is an error, not silence', async () => {
    const { voice, stopTrack } = setup()
    FakeRecorder.failStart = true
    await voice.start()
    expect([voice.state.value, voice.error.value]).toEqual(['error', 'generic'])
    expect(stopTrack).toHaveBeenCalled()
  })

  it('dispose drops a recording without sending it', async () => {
    const { voice, fetchFn } = setup()
    await voice.start()
    voice.dispose()
    await flush()
    expect(fetchFn).not.toHaveBeenCalled()
  })
})

describe('helpers', () => {
  it('appends the transcript after what was typed, within the limit', () => {
    expect(appendTranscript('', 'hello', 10)).toBe('hello')
    expect(appendTranscript('I want', 'to learn', 100)).toBe('I want to learn')
    expect(appendTranscript('line\n', 'next', 100)).toBe('line\nnext')
    expect(appendTranscript('abc', 'defghij', 6)).toBe('abc de')
  })

  it('labels the clock', () => {
    expect(clockLabel(0)).toBe('0:00')
    expect(clockLabel(65)).toBe('1:05')
    expect(clockLabel(300)).toBe('5:00')
  })
})
