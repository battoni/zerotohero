// Dictation for "Build with AI" (docs/spec-ai-builds.md, B4): MediaRecorder → /api/transcribe
// (Groq's Whisper), ported from the owner's working VoiceInput. Not the Web Speech API: it is
// Chrome/Safari only, unreliable on iOS and poor with background noise. The transcript always goes
// back into a field for review, never submitted on its own. Plain Vue refs and an injectable
// environment, so tests/unit/voice.test.ts runs it with a fake recorder and fetch.
import { ref } from 'vue'

/**
 * 'blocked' and 'unsupported' are different failures and must not be merged: the first
 * getUserMedia call raises the permission prompt and can fail for passing reasons (dismissed,
 * tab lost focus), so a refusal keeps the button; only a missing API or device retires it.
 * 'unavailable' = the server has no transcription (503): the page offers typing only.
 */
export type VoiceState = 'idle' | 'recording' | 'processing' | 'error' | 'blocked' | 'unsupported' | 'unavailable'
export type VoiceError = 'generic' | 'busy' | 'tooLong' | 'empty' | 'signedOut'

/** Five minutes: what actually bounds a clip is Vercel's 4.5 MB body cap, ~18 minutes away at 32 kbps. */
export const MAX_SECONDS = 300
/** 32 kbps mono: speech stays clean, and Chrome's default ~128 kbps would make a slow upload on a phone. */
export const AUDIO_BITS_PER_SECOND = 32_000
/** Same cap as the server (MAX_AUDIO_BYTES): Vercel's own 413 is not JSON, so fail here first. */
export const MAX_UPLOAD_BYTES = 4 * 1024 * 1024

interface RecorderLike {
  state: string
  mimeType: string
  ondataavailable: ((e: { data: Blob }) => void) | null
  onstop: (() => void) | null
  start: () => void
  stop: () => void
}
type RecorderCtor = new (stream: MediaStream, opts?: { audioBitsPerSecond?: number }) => RecorderLike

export interface VoiceEnv {
  getUserMedia: ((c: MediaStreamConstraints) => Promise<MediaStream>) | null
  MediaRecorder: RecorderCtor | null
  fetch: typeof fetch
  setInterval: (fn: () => void, ms: number) => unknown
  clearInterval: (id: unknown) => void
}

function browserEnv(): VoiceEnv {
  const w = globalThis as unknown as { navigator?: Navigator, MediaRecorder?: RecorderCtor }
  const media = w.navigator?.mediaDevices
  return {
    getUserMedia: media?.getUserMedia ? c => media.getUserMedia(c) : null,
    MediaRecorder: w.MediaRecorder ?? null,
    fetch: (...a) => globalThis.fetch(...a),
    setInterval: (fn, ms) => globalThis.setInterval(fn, ms),
    clearInterval: id => globalThis.clearInterval(id as ReturnType<typeof setInterval>),
  }
}

export interface VoiceOptions {
  /** 'en' or 'pt', from the interface language. */
  lang: () => 'en' | 'pt'
  onText: (text: string) => void
  /** Recording or sending: the page keeps the target field highlighted meanwhile. */
  onBusy?: (busy: boolean) => void
  env?: Partial<VoiceEnv>
  endpoint?: string
}

export function createVoiceRecorder(opts: VoiceOptions) {
  const env = { ...browserEnv(), ...opts.env }
  const state = ref<VoiceState>('idle')
  const error = ref<VoiceError | ''>('')
  const seconds = ref(0)

  let recorder: RecorderLike | null = null
  let stream: MediaStream | null = null
  let chunks: Blob[] = []
  let timer: unknown = null
  let disposed = false

  const setState = (s: VoiceState) => {
    state.value = s
    opts.onBusy?.(s === 'recording' || s === 'processing')
  }

  function cleanup() {
    if (timer !== null) {
      env.clearInterval(timer)
      timer = null
    }
    stream?.getTracks().forEach(t => t.stop())
    stream = null
    recorder = null
  }

  async function start() {
    if (state.value === 'recording' || state.value === 'processing' || state.value === 'unavailable') return
    error.value = ''
    if (!env.getUserMedia || !env.MediaRecorder) {
      setState('unsupported')
      return
    }
    try {
      stream = await env.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true } })
    }
    catch (cause) {
      // No device at all is permanent; a refusal is not, and the button has to survive it.
      setState((cause as { name?: string } | undefined)?.name === 'NotFoundError' ? 'unsupported' : 'blocked')
      return
    }
    if (disposed) {
      cleanup()
      return
    }
    chunks = []
    try {
      // A hint: Safari records AAC in mp4 and may ignore it; the size check below is the backstop.
      const rec = new env.MediaRecorder(stream, { audioBitsPerSecond: AUDIO_BITS_PER_SECOND })
      rec.ondataavailable = (e) => {
        if (e.data.size > 0) chunks.push(e.data)
      }
      rec.onstop = () => void send(rec.mimeType)
      rec.start()
      recorder = rec
    }
    catch {
      // Some Safari builds reject the bitrate option; say so and keep the button.
      cleanup()
      error.value = 'generic'
      setState('error')
      return
    }
    seconds.value = 0
    setState('recording')
    timer = env.setInterval(() => {
      seconds.value += 1
      if (seconds.value >= MAX_SECONDS) stop()
    }, 1000)
  }

  function stop() {
    if (recorder?.state === 'recording') recorder.stop()
    if (timer !== null) {
      env.clearInterval(timer)
      timer = null
    }
  }

  async function send(mimeType: string) {
    if (disposed) return
    setState('processing')
    const blob = new Blob(chunks, { type: mimeType || 'audio/webm' })
    cleanup()
    if (blob.size > MAX_UPLOAD_BYTES) {
      error.value = 'tooLong'
      setState('error')
      return
    }
    try {
      const body = new FormData()
      body.append('audio', blob, 'audio')
      body.append('lang', opts.lang())
      const response = await env.fetch(opts.endpoint ?? '/api/transcribe', { method: 'POST', body, credentials: 'same-origin' })
      if (disposed) return
      if (response.status === 503) {
        setState('unavailable')
        return
      }
      if (!response.ok) {
        error.value = response.status === 429 ? 'busy' : response.status === 401 ? 'signedOut' : response.status === 413 ? 'tooLong' : response.status === 422 ? 'empty' : 'generic'
        setState('error')
        return
      }
      const data = await response.json() as { text?: string }
      const text = data.text?.trim()
      if (!text) {
        error.value = 'empty'
        setState('error')
        return
      }
      opts.onText(text)
      setState('idle')
    }
    catch {
      if (disposed) return
      error.value = 'generic'
      setState('error')
    }
  }

  function dispose() {
    disposed = true
    if (recorder?.state === 'recording') {
      recorder.onstop = null
      recorder.stop()
    }
    cleanup()
  }

  return { state, error, seconds, start, stop, dispose }
}

/** 0:42, 4:05. */
export function clockLabel(total: number): string {
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`
}

/** The field's text, then the transcript, with one space or line between; cut to the field's limit. */
export function appendTranscript(base: string, text: string, max: number): string {
  const joined = !base.trim() ? text : /\s$/.test(base) ? `${base}${text}` : `${base} ${text}`
  return [...joined].slice(0, max).join('')
}
