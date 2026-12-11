// @vitest-environment node
// The slug rule exists twice: public.slugify in SQL and shared/utils/slug.ts for demo mode
// and the app. They must agree on every title.
import { beforeAll, describe, expect, it } from 'vitest'
import { slugify } from '../../shared/utils/slug'
import { createDb, rows, type Db } from './harness'

let db: Db

beforeAll(async () => {
  db = await createDb()
}, 60_000)

const TITLES = [
  'Learn Rust',
  'Inglês técnico para devs',
  'Ação, emoção & coração!',
  'Ação Ñandú',
  'ÀÉÎÕÜ àéîõü ÇÑ çñ',
  'Straße, Æsir, Œuvre, Øresund, Łódź, Đorđe, Þór, ıstanbul',
  '🚀🔥',
  '🚀 Go to the moon 🌕',
  '   spaces   everywhere   ',
  '---dashes---and___underscores___',
  'C++ & C#: a tour (2027 edition)',
  'AWS Developer in 8 weeks',
  'edit',
  'Edit',
  '日本語のトレイル',
  'Привет мир',
  'Café decomposed: café au lait',
  'x'.repeat(80),
  'word '.repeat(20),
  `${'a'.repeat(59)} b c`,
  `${'a'.repeat(60)} tail`,
  `${'a'.repeat(61)}-tail`,
  'Week 1 / Week 2 \\ Week 3 | Week 4',
  'İstanbul',
  '',
  '!!!',
]

describe('slug parity between SQL and TypeScript', () => {
  it.each(TITLES)('%j', async (title) => {
    const [r] = await rows<{ s: string }>(db, 'select public.slugify($1) as s', [title])
    expect(r!.s).toBe(slugify(title))
  })
})

describe('combining marks', () => {
  it('are dropped by the escaped range in SQL and TypeScript alike', async () => {
    const [r] = await rows<{ s: string }>(db, `select public.slugify('Ação Ñandú') as s`)
    expect(r!.s).toBe('acao-nandu')
    expect(slugify('Ação Ñandú')).toBe('acao-nandu')
  })
})
