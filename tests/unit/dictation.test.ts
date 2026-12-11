// @vitest-environment node
// Dictation on the "Build with AI" page, with a fake SpeechRecognition (docs/spec-ai-trails.md M5).
import { beforeEach, describe, expect, it } from 'vitest'
import {
  createDictation, dictationErrorOf, dictationTranscript, joinDictation,
  type DictationEventLike, type DictationRecognizer, type DictationResultLike,
} from '../../app/utils/dictation'

type Field = 'goal' | 'about'

class FakeRecognizer implements DictationRecognizer {
  static last: FakeRecognizer | null = null
  lang = ''
  continuous = false
  interimResults = false
  started = false
  stopped = false
  aborted = false
  onresult: ((e: DictationEventLike) => void) | null = null
  onerror: ((e: { error: string }) => void) | null = null
  onend: (() => void) | null = null
  constructor() {
    FakeRecognizer.last = this
  }

  start() {
    this.started = true
  }

  stop() {
    this.stopped = true
  }

  abort() {
    this.aborted = true
  }

  /** Delivers a result list, as the browser does on every result event. */
  emit(results: [string, boolean][], resultIndex = 0) {
    const list: DictationResultLike[] = results.map(([transcript, isFinal]) => ({ isFinal, 0: { transcript } }))
    this.onresult?.({ resultIndex, results: list })
  }

  end() {
    this.onend?.()
  }
}

let fields: Record<Field, string>

function setup(max = 500) {
  return createDictation<Field>({
    recognizer: () => FakeRecognizer,
    lang: () => 'en-US',
    read: f => fields[f],
    write: (f, v) => (fields[f] = v),
    max: () => max,
  })
}

beforeEach(() => {
  fields = { goal: '', about: '' }
  FakeRecognizer.last = null
})

describe('dictationTranscript', () => {
  it('joins desktop-style finals, each holding only its own words', () => {
    expect(dictationTranscript([
      { isFinal: true, 0: { transcript: 'learn rust' } },
      { isFinal: true, 0: { transcript: ' for backend' } },
      { isFinal: false, 0: { transcript: ' develop' } },
    ])).toEqual({ final: 'learn rust for backend', interim: 'develop' })
  })

  it('keeps Android-style cumulative finals once', () => {
    expect(dictationTranscript([
      { isFinal: true, 0: { transcript: 'learn' } },
      { isFinal: true, 0: { transcript: 'learn rust' } },
      { isFinal: true, 0: { transcript: 'Learn rust for backend' } },
      { isFinal: false, 0: { transcript: 'Learn rust for backend development' } },
    ])).toEqual({ final: 'Learn rust for backend', interim: 'development' })
  })
})

describe('joinDictation', () => {
  it('adds one space after existing text and cuts at the limit', () => {
    expect(joinDictation('Rust', 'for backend', 500)).toBe('Rust for backend')
    expect(joinDictation('Rust ', 'for backend', 500)).toBe('Rust for backend')
    expect(joinDictation('', 'for backend', 500)).toBe('for backend')
    expect(joinDictation('Rust', '', 500)).toBe('Rust')
    expect(joinDictation('ab', 'cdef', 4)).toBe('ab c')
  })
})

describe('createDictation', () => {
  it('writes desktop-style incremental finals once, after the text already in the field', () => {
    fields.goal = 'I want to'
    const d = setup()
    expect(d.start('goal')).toBe(true)
    const rec = FakeRecognizer.last!
    expect(rec.started && rec.continuous && rec.interimResults).toBe(true)
    expect(rec.lang).toBe('en-US')
    rec.emit([['learn', false]])
    expect(fields.goal).toBe('I want to')
    expect(d.interim.value).toBe('learn')
    rec.emit([['learn rust', true]])
    rec.emit([['learn rust', true], [' for backend', true]], 1)
    rec.emit([['learn rust', true], [' for backend', true], [' development', false]], 2)
    expect(fields.goal).toBe('I want to learn rust for backend')
    expect(d.interim.value).toBe('development')
    expect(fields.about).toBe('')
  })

  it('writes Android-style cumulative (and re-sent) finals once', () => {
    const d = setup()
    d.start('goal')
    const rec = FakeRecognizer.last!
    rec.emit([['learn', true]])
    rec.emit([['learn', true], ['learn rust', true]], 0)
    rec.emit([['learn', true], ['learn rust', true], ['learn rust for backend', true]], 0)
    // The same list again: nothing new.
    rec.emit([['learn', true], ['learn rust', true], ['learn rust for backend', true]], 0)
    expect(fields.goal).toBe('learn rust for backend')
  })

  it('stops when the person focuses the other field, and keeps writing only to the first one', () => {
    const d = setup()
    d.start('goal')
    const rec = FakeRecognizer.last!
    rec.emit([['rust', true]])
    d.focusChanged('goal')
    expect(rec.stopped).toBe(false)
    d.focusChanged('about')
    expect(rec.stopped).toBe(true)
    // A result already on its way still lands in the field the highlight is on.
    expect(d.field.value).toBe('goal')
    rec.emit([['rust', true], [' backend', true]])
    expect(fields).toEqual({ goal: 'rust backend', about: '' })
    rec.end()
    expect(d.listening.value).toBe(false)
    expect(d.field.value).toBeNull()
    expect(d.ended.value).toBe(true)
  })

  it('reports errors, and a normal end only when there was none', () => {
    const d = setup()
    d.start('about')
    FakeRecognizer.last!.onerror?.({ error: 'not-allowed' })
    FakeRecognizer.last!.end()
    expect(d.error.value).toBe('denied')
    expect(d.ended.value).toBe(false)
    expect(d.start('about')).toBe(true)
    expect(d.error.value).toBe('')
  })

  it('does nothing without speech recognition', () => {
    const d = createDictation<Field>({ recognizer: () => null, lang: () => 'en-US', read: f => fields[f], write: () => {}, max: () => 500 })
    expect(d.start('goal')).toBe(false)
    expect(d.listening.value).toBe(false)
  })

  it('maps browser error codes', () => {
    expect(dictationErrorOf('service-not-allowed')).toBe('denied')
    expect(dictationErrorOf('no-speech')).toBe('noSpeech')
    expect(dictationErrorOf('network')).toBe('network')
    expect(dictationErrorOf('aborted')).toBe('')
    expect(dictationErrorOf('audio-capture')).toBe('generic')
  })
})
