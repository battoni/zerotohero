// @vitest-environment node
// Milestones with content (migration 20261210000800_milestone_content.sql,
// docs/spec-ai-trails.md feature 1): notes, practice, done_when and resources.
import { beforeAll, describe, expect, it } from 'vitest'
import { LIMITS } from '../../shared/utils/track-list'
import { asAiClient, asUser, createDb, createUser, rows, type Db } from './harness'

let db: Db
let ana: string, rafa: string

interface Row { id: string, title: string, notes: string | null, practice: string | null, done_when: string | null, resources: unknown[] }

const VIDEO = { title: 'Intro', url: 'https://www.youtube.com/watch?v=abc', kind: 'video', cost: 'free' }
const BOOK = { title: 'The Book', url: 'https://example.com/book', kind: 'book', cost: 'paid' }

async function create(user: string, milestones: Record<string, unknown>[], extra: Record<string, unknown> = {}) {
  const payload = { title: 'Trail', phases: [{ title: 'Base', milestones }], ...extra }
  const r = await asUser(db, user, tx => rows<{ id: string }>(tx, 'select public.create_track($1) as id', [JSON.stringify(payload)]))
  return r[0]!.id
}

const read = (trackId: string) => rows<Row>(db, 'select id, title, notes, practice, done_when, resources from public.milestones where track_id = $1 order by position', [trackId])

const update = (user: string, id: string, milestones: Record<string, unknown>[]) =>
  asUser(db, user, async (tx) => {
    const phase = (await rows<{ id: string }>(tx, 'select id from public.phases where track_id = $1', [id]))[0]!
    await tx.query('select public.update_track($1, $2)', [id, JSON.stringify({ title: 'Trail', phases: [{ id: phase.id, title: 'Base', milestones }] })])
  })

beforeAll(async () => {
  db = await createDb()
  ana = await createUser(db, 'ana')
  rafa = await createUser(db, 'rafa')
}, 60_000)

describe('create_track', () => {
  it('stores content trimmed, blank as null, and resources in order', async () => {
    const id = await create(ana, [
      { title: 'One', notes: '  **Read** this\n\nthen that  \n', practice: '  Do it ', done_when: ' It works ', resources: [VIDEO, BOOK] },
      { title: 'Two', notes: ' \n ', practice: '', done_when: null, resources: null },
      { title: 'Three' },
    ])
    expect(await read(id)).toEqual([
      expect.objectContaining({ title: 'One', notes: '**Read** this\n\nthen that', practice: 'Do it', done_when: 'It works', resources: [VIDEO, BOOK] }),
      expect.objectContaining({ title: 'Two', notes: null, practice: null, done_when: null, resources: [] }),
      expect.objectContaining({ title: 'Three', notes: null, practice: null, done_when: null, resources: [] }),
    ])
  })

  it('matches LIMITS: notes, practice and done_when at the limit pass (characters, not bytes), one more is refused', async () => {
    const id = await create(ana, [{ title: 'Max', notes: '🎯'.repeat(LIMITS.notes), practice: 'p'.repeat(LIMITS.practice), done_when: 'd'.repeat(LIMITS.doneWhen) }])
    expect((await read(id))[0]!.notes).toHaveLength(LIMITS.notes * 2) // UTF-16 length
    await expect(create(ana, [{ title: 'x', notes: 'n'.repeat(LIMITS.notes + 1) }])).rejects.toThrow(/milestones_notes_length/)
    await expect(create(ana, [{ title: 'x', practice: 'p'.repeat(LIMITS.practice + 1) }])).rejects.toThrow(/milestones_practice_length/)
    await expect(create(ana, [{ title: 'x', done_when: 'd'.repeat(LIMITS.doneWhen + 1) }])).rejects.toThrow(/milestones_done_when_length/)
  })

  it('matches LIMITS for resources: 10 pass, 11 are refused; titles up to 120, URLs up to 2048', async () => {
    const ten = Array.from({ length: LIMITS.resources }, (_, i) => ({ ...VIDEO, title: `R${i}` }))
    await create(ana, [{ title: 'Ten', resources: ten }])
    await expect(create(ana, [{ title: 'x', resources: [...ten, VIDEO] }])).rejects.toThrow(/milestones_resources_valid/)
    await create(ana, [{ title: 'Long', resources: [{ ...VIDEO, title: 't'.repeat(LIMITS.resourceTitle), url: `https://a.dev/${'x'.repeat(LIMITS.resourceUrl - 'https://a.dev/'.length)}` }] }])
    await expect(create(ana, [{ title: 'x', resources: [{ ...VIDEO, title: 't'.repeat(LIMITS.resourceTitle + 1) }] }])).rejects.toThrow(/milestones_resources_valid/)
    await expect(create(ana, [{ title: 'x', resources: [{ ...VIDEO, url: `https://a.dev/${'x'.repeat(LIMITS.resourceUrl)}` }] }])).rejects.toThrow(/milestones_resources_valid/)
  })

  it.each([
    ['http', { ...VIDEO, url: 'http://example.com' }],
    ['javascript', { ...VIDEO, url: 'javascript:alert(1)' }],
    ['no host', { ...VIDEO, url: 'https:///x' }],
    ['spaces', { ...VIDEO, url: 'https://a.dev/a b' }],
    ['user info', { ...VIDEO, url: 'https://user@a.dev' }],
    ['unknown kind', { ...VIDEO, kind: 'podcast' }],
    ['unknown cost', { ...VIDEO, cost: 'cheap' }],
    ['blank title', { ...VIDEO, title: '   ' }],
    ['missing cost', { title: 'x', url: 'https://a.dev', kind: 'video' }],
    ['extra key', { ...VIDEO, onclick: 'x' }],
    ['number title', { ...VIDEO, title: 42 }],
  ])('refuses a resource with %s', async (_label, resource) => {
    await expect(create(ana, [{ title: 'x', resources: [resource] }])).rejects.toThrow(/milestones_resources_valid/)
  })

  it('refuses resources that are not an array of objects', async () => {
    await expect(create(ana, [{ title: 'x', resources: { a: 1 } }])).rejects.toThrow(/milestones_resources_valid/)
    await expect(create(ana, [{ title: 'x', resources: ['https://a.dev'] }])).rejects.toThrow(/milestones_resources_valid/)
  })
})

describe('update_track', () => {
  it('keeps the content of kept milestones when the keys are absent (older clients)', async () => {
    const id = await create(ana, [{ title: 'One', notes: 'N', practice: 'P', done_when: 'D', resources: [VIDEO] }])
    const [m] = await read(id)
    await update(ana, id, [{ id: m!.id, title: 'One renamed' }])
    expect((await read(id))[0]).toMatchObject({ title: 'One renamed', notes: 'N', practice: 'P', done_when: 'D', resources: [VIDEO] })
  })

  it('sets and clears each field when its key is present', async () => {
    const id = await create(ana, [{ title: 'One', notes: 'N', practice: 'P', done_when: 'D', resources: [VIDEO] }])
    const [m] = await read(id)
    await update(ana, id, [{ id: m!.id, title: 'One', notes: ' New ', practice: 'P2', resources: [BOOK, VIDEO] }])
    expect((await read(id))[0]).toMatchObject({ notes: 'New', practice: 'P2', done_when: 'D', resources: [BOOK, VIDEO] })
    await update(ana, id, [{ id: m!.id, title: 'One', notes: null, practice: '  ', done_when: '', resources: [] }])
    expect((await read(id))[0]).toMatchObject({ notes: null, practice: null, done_when: null, resources: [] })
    await update(ana, id, [{ id: m!.id, title: 'One', resources: [VIDEO] }])
    await update(ana, id, [{ id: m!.id, title: 'One', resources: null }])
    expect((await read(id))[0]!.resources).toEqual([])
  })

  it('stores content on new milestones and refuses invalid content without changing anything', async () => {
    const id = await create(ana, [{ title: 'One', notes: 'Keep' }])
    const [m] = await read(id)
    await update(ana, id, [{ id: m!.id, title: 'One' }, { title: 'Two', notes: 'Fresh', resources: [BOOK] }])
    expect(await read(id)).toEqual([
      expect.objectContaining({ title: 'One', notes: 'Keep' }),
      expect.objectContaining({ title: 'Two', notes: 'Fresh', resources: [BOOK] }),
    ])
    await expect(update(ana, id, [{ id: m!.id, title: 'One', resources: [{ ...VIDEO, url: 'http://a.dev' }] }])).rejects.toThrow(/milestones_resources_valid/)
    expect((await read(id))).toHaveLength(2)
  })
})

describe('copy_track', () => {
  it('copies notes, practice, done when and resources', async () => {
    const src = await create(rafa, [{ title: 'Template', notes: 'Read', practice: 'Do', done_when: 'Done', resources: [VIDEO, BOOK] }], { visibility: 'public' })
    const r = await asUser(db, ana, tx => rows<{ id: string }>(tx, 'select public.copy_track($1) as id', [src]))
    expect((await read(r[0]!.id))[0]).toMatchObject({ title: 'Template', notes: 'Read', practice: 'Do', done_when: 'Done', resources: [VIDEO, BOOK] })
  })
})

describe('an AI token', () => {
  it('writes content through create_track and update_track, but a direct update changes no row', async () => {
    const payload = { title: 'AI trail', phases: [{ title: 'Base', milestones: [{ title: 'One', notes: 'From AI', resources: [VIDEO] }] }] }
    const created = await asAiClient(db, ana, 'claude-ai', tx => rows<{ id: string }>(tx, 'select public.create_track($1) as id', [JSON.stringify(payload)]))
    const id = created[0]!.id
    const [m] = await read(id)
    expect(m).toMatchObject({ notes: 'From AI', resources: [VIDEO] })
    const phase = (await rows<{ id: string }>(db, 'select id from public.phases where track_id = $1', [id]))[0]!
    await asAiClient(db, ana, 'claude-ai', tx => tx.query('select public.update_track($1, $2)', [id, JSON.stringify({
      title: 'AI trail', phases: [{ id: phase.id, title: 'Base', milestones: [{ id: m!.id, title: 'One', practice: 'Practice from AI' }] }],
    })]))
    expect((await read(id))[0]).toMatchObject({ notes: 'From AI', practice: 'Practice from AI' })
    const direct = await asAiClient(db, ana, 'claude-ai', tx => tx.query(`update public.milestones set notes = 'Direct', resources = '[]' where id = $1`, [m!.id]))
    expect(direct.affectedRows ?? 0).toBe(0)
    expect((await read(id))[0]).toMatchObject({ notes: 'From AI', resources: [VIDEO] })
  })
})

describe('anonymous read', () => {
  it('reads content on public trails only', async () => {
    const content = { notes: 'N', practice: 'P', done_when: 'D', resources: [VIDEO] }
    const pub = await create(ana, [{ title: 'Pub', ...content }], { visibility: 'public' })
    const priv = await create(ana, [{ title: 'Priv', ...content }], { visibility: 'private' })
    const friends = await create(ana, [{ title: 'Fr', ...content }], { visibility: 'friends' })
    const anonRead = (id: string) => asUser(db, null, tx => rows(tx, 'select notes, practice, done_when, resources from public.milestones where track_id = $1', [id]))
    expect(await anonRead(pub)).toEqual([{ notes: 'N', practice: 'P', done_when: 'D', resources: [VIDEO] }])
    expect(await anonRead(priv)).toEqual([])
    expect(await anonRead(friends)).toEqual([])
  })

  it('still cannot read time spent', async () => {
    const pub = await create(ana, [{ title: 'Pub' }], { visibility: 'public' })
    await expect(asUser(db, null, tx => rows(tx, 'select time_spent_minutes from public.milestones where track_id = $1', [pub]))).rejects.toThrow(/permission denied/)
  })
})
