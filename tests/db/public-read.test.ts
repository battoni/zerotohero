// @vitest-environment node
// Anonymous read (docs/spec-previews.md): public, non-archived trails with their
// phases and milestones, and the profiles of their owners. Nothing else.
import { beforeAll, describe, expect, it } from 'vitest'
import { asUser, createDb, createUser, rows, type Db } from './harness'

let db: Db
let ana: string, rafa: string, nobody: string
let pub: string, priv: string, friendsOnly: string, archived: string
let pubMilestone: string

async function makeTrack(owner: string, title: string, visibility: 'private' | 'friends' | 'public') {
  return asUser(db, owner, async (tx) => {
    const [t] = await rows<{ id: string }>(tx, `insert into public.tracks (title, visibility) values ($1, $2) returning id`, [title, visibility])
    const [p] = await rows<{ id: string }>(tx, `insert into public.phases (track_id, title, position) values ($1, 'Base', 0) returning id`, [t!.id])
    await tx.query(`insert into public.milestones (track_id, phase_id, title, position, completed_at, time_spent_minutes)
      values ($1, $2, 'First', 0, now(), 45), ($1, $2, 'Second', 1, null, null)`, [t!.id, p!.id])
    return t!.id
  })
}

const anon = <T>(fn: (tx: Db) => Promise<T>) => asUser(db, null, fn)

beforeAll(async () => {
  db = await createDb()
  ana = await createUser(db, 'ana')
  rafa = await createUser(db, 'rafa')
  nobody = await createUser(db, 'nobody')
  await asUser(db, ana, tx => tx.query(`update public.profiles set display_name = 'Ana', onboarded_at = now() where id = $1`, [ana]))

  pub = await makeTrack(ana, 'Ana public', 'public')
  priv = await makeTrack(ana, 'Ana private', 'private')
  friendsOnly = await makeTrack(ana, 'Ana friends', 'friends')
  archived = await makeTrack(rafa, 'Rafa archived', 'public')
  await makeTrack(rafa, 'Rafa private', 'private')
  await asUser(db, rafa, tx => tx.query('update public.tracks set archived_at = now() where id = $1', [archived]))

  const [m] = await rows<{ id: string }>(db, `select id from public.milestones where track_id = $1 and title = 'First'`, [pub])
  pubMilestone = m!.id
  // Evidence, a follow and kudos-able activity on the public trail.
  await asUser(db, ana, tx => tx.query(`insert into public.evidences (milestone_id, kind, body) values ($1, 'note', 'secret note')`, [pubMilestone]))
  await asUser(db, nobody, tx => tx.query('insert into public.track_follows (user_id, track_id) values ($1, $2)', [nobody, pub]))
}, 60_000)

describe('anonymous read', () => {
  it('reads a public trail with its phases and milestones', async () => {
    const tracks = await anon(tx => rows<{ id: string, title: string }>(tx, 'select id, title from public.tracks'))
    expect(tracks).toEqual([{ id: pub, title: 'Ana public' }])
    const phases = await anon(tx => rows<{ track_id: string }>(tx, 'select track_id from public.phases'))
    expect(phases.map(p => p.track_id)).toEqual([pub])
    const ms = await anon(tx => rows<{ title: string, completed_at: string | null }>(tx,
      'select title, completed_at from public.milestones where track_id = $1 order by position', [pub]))
    expect(ms.map(m => m.title)).toEqual(['First', 'Second'])
    expect(ms[0]!.completed_at).not.toBeNull()
  })

  it('computes progress through the view', async () => {
    const r = await anon(tx => rows<{ track_id: string, total: number, done: number }>(tx, 'select track_id, total, done from public.track_progress'))
    expect(r).toEqual([{ track_id: pub, total: 2, done: 1 }])
  })

  it('does not read private, friends-only or archived trails, nor their phases and milestones', async () => {
    for (const id of [priv, friendsOnly, archived]) {
      expect(await anon(tx => rows(tx, 'select id from public.tracks where id = $1', [id]))).toHaveLength(0)
      expect(await anon(tx => rows(tx, 'select id from public.phases where track_id = $1', [id]))).toHaveLength(0)
      expect(await anon(tx => rows(tx, 'select id from public.milestones where track_id = $1', [id]))).toHaveLength(0)
    }
  })

  it('reads only the profile of someone with a public trail, and only its public columns', async () => {
    const r = await anon(tx => rows(tx, 'select id, handle, display_name, avatar_url from public.profiles'))
    expect(r).toEqual([{ id: ana, handle: 'ana', display_name: 'Ana', avatar_url: null }])
    await expect(anon(tx => tx.query('select locale from public.profiles'))).rejects.toThrow(/permission denied/)
    await expect(anon(tx => tx.query('select onboarded_at from public.profiles'))).rejects.toThrow(/permission denied/)
  })

  it('does not read a profile whose only public trail is archived', async () => {
    const r = await anon(tx => rows(tx, 'select id from public.profiles where id = $1', [rafa]))
    expect(r).toHaveLength(0)
  })

  it('does not read time spent on a milestone', async () => {
    await expect(anon(tx => tx.query('select time_spent_minutes from public.milestones'))).rejects.toThrow(/permission denied/)
  })

  it('reads no evidence, activity, follow, kudos or friendship, even of a public trail', async () => {
    for (const table of ['evidences', 'activities', 'track_follows', 'kudos', 'friendships']) {
      expect(await anon(tx => rows(tx, `select * from public.${table}`)), table).toHaveLength(0)
    }
    // The rows exist: the signed-in owner sees them.
    expect(await asUser(db, ana, tx => rows(tx, 'select id from public.evidences'))).toHaveLength(1)
  })
})

describe('anonymous writes', () => {
  it('cannot insert in any table', async () => {
    const attempts: [string, unknown[]][] = [
      [`insert into public.tracks (owner_id, title, visibility) values ($1, 'x', 'public')`, [ana]],
      [`insert into public.phases (track_id, title) values ($1, 'x')`, [pub]],
      [`insert into public.milestones (track_id, phase_id, title) select $1, id, 'x' from public.phases where track_id = $1`, [pub]],
      [`insert into public.evidences (milestone_id, owner_id, kind, body) values ($1, $2, 'note', 'x')`, [pubMilestone, ana]],
      [`insert into public.track_follows (user_id, track_id) values ($1, $2)`, [rafa, pub]],
      [`insert into public.friendships (requester_id, addressee_id) values ($1, $2)`, [rafa, nobody]],
      [`insert into public.profiles (id, handle) values ($1, 'ghost')`, [nobody]],
    ]
    for (const [sql, params] of attempts) {
      await expect(anon(tx => tx.query(sql, params)), sql).rejects.toThrow(/row-level security|permission denied/)
    }
  })

  it('cannot update or delete anything', async () => {
    const statements = [
      `update public.tracks set title = 'hacked'`,
      `update public.phases set title = 'hacked'`,
      `update public.milestones set completed_at = null`,
      `update public.profiles set display_name = 'hacked'`,
      `delete from public.milestones`,
      `delete from public.phases`,
      `delete from public.tracks`,
      `delete from public.profiles`,
      `delete from public.evidences`,
      `delete from public.track_follows`,
    ]
    for (const sql of statements) {
      // Either refused outright or no row is visible to change.
      await anon(tx => tx.query(sql)).catch((e: Error) => expect(e.message).toMatch(/permission denied|row-level security/))
    }
    const [t] = await rows<{ title: string }>(db, 'select title from public.tracks where id = $1', [pub])
    expect(t!.title).toBe('Ana public')
    const [p] = await rows<{ display_name: string }>(db, 'select display_name from public.profiles where id = $1', [ana])
    expect(p!.display_name).toBe('Ana')
    const [m] = await rows<{ completed_at: string | null }>(db, 'select completed_at from public.milestones where id = $1', [pubMilestone])
    expect(m!.completed_at).not.toBeNull()
    expect(await rows(db, 'select 1 from public.phases where track_id = $1', [pub])).toHaveLength(1)
    expect(await rows(db, 'select 1 from public.evidences')).toHaveLength(1)
    expect(await rows(db, 'select 1 from public.track_follows')).toHaveLength(1)
    expect(await rows(db, 'select 1 from public.profiles')).toHaveLength(3)
  })

  it('cannot copy a public trail', async () => {
    await expect(anon(tx => tx.query('select public.copy_track($1)', [pub]))).rejects.toThrow(/permission denied/)
  })
})
