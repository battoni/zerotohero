// Dictation for "Build with AI" (docs/spec-ai-trails.md, feature 2, M5): the browser's Web Speech
// API writes into one of the page's fields. Plain Vue refs and an injected recognizer, so the
// logic is tested without a browser (tests/unit/dictation.test.ts).
import { ref } from 'vue'

export interface DictationResultLike { isFinal: boolean, 0: { transcript: string } }
export interface DictationEventLike { resultIndex: number, results: ArrayLike<DictationResultLike> }
export interface DictationRecognizer {
  lang: string
  continuous: boolean
  interimResults: boolean
  start: () => void
  stop: () => void
  abort: () => void
  onresult: ((e: DictationEventLike) => void) | null
  onerror: ((e: { error: string }) => void) | null
  onend: (() => void) | null
}
export type DictationRecognizerCtor = new () => DictationRecognizer
export type DictationError = 'denied' | 'noSpeech' | 'network' | 'generic'

const squash = (s: string) => s.replace(/\s+/g, ' ').trim()

/**
 * The session's text, recomputed from the whole result list on every event (never appended per
 * event), so it is the same whichever way the browser delivers results:
 * - desktop Chrome: each final result holds only its own words ("learn rust", "for backend");
 * - Chrome on Android: results can be re-sent, and a final result can repeat every earlier one
 *   ("learn rust", "learn rust for backend").
 * A final that starts with everything gathered so far replaces it instead of being added.
 */
export function dictationTranscript(results: ArrayLike<DictationResultLike>): { final: string, interim: string } {
  let final = ''
  let interim = ''
  for (let i = 0; i < results.length; i++) {
    const r = results[i]!
    const text = squash(r[0]?.transcript ?? '')
    if (!text) continue
    if (!r.isFinal) {
      interim = interim ? `${interim} ${text}` : text
      continue
    }
    const lower = text.toLowerCase()
    const sofar = final.toLowerCase()
    if (sofar && (lower === sofar || lower.startsWith(`${sofar} `))) final = text
    else final = final ? `${final} ${text}` : text
  }
  // On Android an interim result can also repeat the finals before it.
  const lowerInterim = interim.toLowerCase()
  const lowerFinal = final.toLowerCase()
  if (final && (lowerInterim === lowerFinal || lowerInterim.startsWith(`${lowerFinal} `))) interim = squash(interim.slice(final.length))
  return { final, interim }
}

/** The field's text before dictation started, then what was said, with one space between. */
export function joinDictation(base: string, said: string, max: number): string {
  if (!said) return base
  const joined = base && !/\s$/.test(base) ? `${base} ${said}` : `${base}${said}`
  return [...joined].slice(0, max).join('')
}

export function dictationErrorOf(code: string): DictationError | '' {
  if (code === 'not-allowed' || code === 'service-not-allowed') return 'denied'
  if (code === 'no-speech') return 'noSpeech'
  if (code === 'network') return 'network'
  if (code === 'aborted') return ''
  return 'generic'
}

export interface DictationOptions<F extends string> {
  recognizer: () => DictationRecognizerCtor | null
  lang: () => string
  read: (field: F) => string
  write: (field: F, value: string) => void
  max: (field: F) => number
}

export function createDictation<F extends string>(opts: DictationOptions<F>) {
  const listening = ref(false)
  /** The field being written to; the page draws its highlight from this, never from focus. */
  const field = ref<F | null>(null)
  const interim = ref('')
  const error = ref<DictationError | ''>('')
  /** A session ended normally (for the "stopped" announcement). */
  const ended = ref(false)
  let rec: DictationRecognizer | null = null

  function start(target: F): boolean {
    if (rec) return false
    const Ctor = opts.recognizer()
    if (!Ctor) return false
    error.value = ''
    interim.value = ''
    ended.value = false
    const base = opts.read(target)
    const r = new Ctor()
    r.lang = opts.lang()
    r.continuous = true
    r.interimResults = true
    r.onresult = (e) => {
      if (rec !== r) return
      const { final, interim: pending } = dictationTranscript(e.results)
      opts.write(target, joinDictation(base, final, opts.max(target)))
      interim.value = pending
    }
    r.onerror = (e) => {
      if (rec === r) error.value = dictationErrorOf(e.error)
    }
    r.onend = () => {
      if (rec !== r) return
      rec = null
      listening.value = false
      field.value = null
      interim.value = ''
      ended.value = !error.value
    }
    try {
      r.start()
    }
    catch {
      error.value = 'generic'
      return false
    }
    rec = r
    field.value = target
    listening.value = true
    return true
  }

  /** Stops listening; results already on their way still land in the same field. */
  function stop() {
    rec?.stop()
  }

  /** The person moved to another field: stop, so the highlight and the writing never disagree. */
  function focusChanged(to: F) {
    if (listening.value && field.value !== to) stop()
  }

  function dispose() {
    const r = rec
    rec = null
    r?.abort()
    listening.value = false
    field.value = null
  }

  return { listening, field, interim, error, ended, start, stop, focusChanged, dispose }
}
