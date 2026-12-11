// @vitest-environment node
// Share text under the title in link previews (migration 20261210000700_share_text.sql,
// docs/spec-previews.md "Texto do cartão").
import { beforeAll, describe, expect, it } from 'vitest'
import { asAiClient, asUser, createDb, createUser, rows, type Db } from './harness'

let db: Db
let ana: string, rafa: string

const phases = [{ title: 'Base', milestones: [{ title: 'One' }] }]

async function create(user: string, extra: Record<string, unknown>) {
  const r = await asUser(db, user, tx => rows<{ id: string }>(tx, 'select public.create_track($1) as id', [JSON.stringify({ title: 'Trail', phases, ...extra })]))
  return r[0]!.id
}

/** update_track with the structure kept as it is (set currentPhases first). */
let currentPhases: unknown[] = []
const update = (user: string, id: string, extra: Record<string, unknown>) =>
  asUser(db, user, tx => tx.query('select public.update_track($1, $2)', [id, JSON.stringify({ title: 'Trail', phases: currentPhases, ...extra })]))

async function shareText(id: string) {
  return (await rows<{ share_text: string | null }>(db, 'select share_text from public.tracks where id = $1', [id]))[0]!.share_text
}

/** The payload phases that keep the trail as it is (update_track replaces the structure). */
async function keepPhases(id: string) {
  const ps = await rows<{ id: string, title: string }>(db, 'select id, title from public.phases where track_id = $1 order by position', [id])
  const ms = await rows<{ id: string, phase_id: string, title: string }>(db, 'select id, phase_id, title from public.milestones where track_id = $1 order by position', [id])
  return ps.map(p => ({ id: p.id, title: p.title, milestones: ms.filter(m => m.phase_id === p.id).map(m => ({ id: m.id, title: m.title })) }))
}

beforeAll(async () => {
  db = await createDb()
  ana = await createUser(db, 'ana')
  rafa = await createUser(db, 'rafa')
}, 60_000)

describe('create_track and update_track', () => {
  it('create stores it trimmed, and blank or absent as null', async () => {
    expect(await shareText(await create(ana, { share_text: '  My road to AWS  ' }))).toBe('My road to AWS')
    expect(await shareText(await create(ana, { share_text: '   ' }))).toBeNull()
    expect(await shareText(await create(ana, {}))).toBeNull()
  })

  it('update sets it, keeps it when the key is absent, and clears it with null or blank', async () => {
    const id = await create(ana, { share_text: 'First' })
    currentPhases = await keepPhases(id)
    await update(ana, id, { share_text: 'Second' })
    expect(await shareText(id)).toBe('Second')
    await update(ana, id, {})
    expect(await shareText(id)).toBe('Second')
    await update(ana, id, { share_text: '' })
    expect(await shareText(id)).toBeNull()
    await update(ana, id, { share_text: 'Back' })
    await update(ana, id, { share_text: null })
    expect(await shareText(id)).toBeNull()
  })

  it('allows 200 characters (emoji count as one) and refuses 201', async () => {
    expect(await shareText(await create(ana, { share_text: '🎯'.repeat(200) }))).toHaveLength(400) // UTF-16 length
    await expect(create(ana, { share_text: 'x'.repeat(201) })).rejects.toThrow(/tracks_share_text_length/)
    const id = await create(ana, {})
    currentPhases = await keepPhases(id)
    await expect(update(ana, id, { share_text: 'x'.repeat(201) })).rejects.toThrow(/tracks_share_text_length/)
    expect(await shareText(id)).toBeNull()
  })

  it('cannot change someone else\'s trail', async () => {
    const id = await create(rafa, { share_text: 'Rafa' })
    currentPhases = await keepPhases(id)
    await expect(update(ana, id, { share_text: 'Mine' })).rejects.toThrow(/trail not found/)
    expect(await shareText(id)).toBe('Rafa')
  })

  it('copy_track copies it with the goal', async () => {
    const src = await create(rafa, { share_text: 'Template text', goal: 'Goal', visibility: 'public' })
    const r = await asUser(db, ana, tx => rows<{ id: string }>(tx, 'select public.copy_track($1) as id', [src]))
    expect(await shareText(r[0]!.id)).toBe('Template text')
  })
})

describe('an AI token', () => {
  it('sets it through update_track, but a direct update changes no row', async () => {
    const id = await create(ana, { share_text: 'Person' })
    const keep = await keepPhases(id)
    await asAiClient(db, ana, 'claude-ai', tx => tx.query('select public.update_track($1, $2)', [id, JSON.stringify({ title: 'Trail', share_text: 'From AI', phases: keep })]))
    expect(await shareText(id)).toBe('From AI')
    const r = await asAiClient(db, ana, 'claude-ai', tx => tx.query(`update public.tracks set share_text = 'Direct' where id = $1`, [id]))
    expect(r.affectedRows ?? 0).toBe(0)
    expect(await shareText(id)).toBe('From AI')
  })
})

describe('anonymous read', () => {
  it('reads it on a public trail, not on a private or friends-only one', async () => {
    const pub = await create(ana, { share_text: 'Public text', visibility: 'public' })
    const priv = await create(ana, { share_text: 'Private text', visibility: 'private' })
    const friends = await create(ana, { share_text: 'Friends text', visibility: 'friends' })
    const read = (id: string) => asUser(db, null, tx => rows<{ share_text: string | null }>(tx, 'select share_text from public.tracks where id = $1', [id]))
    expect(await read(pub)).toEqual([{ share_text: 'Public text' }])
    expect(await read(priv)).toEqual([])
    expect(await read(friends)).toEqual([])
  })
})
