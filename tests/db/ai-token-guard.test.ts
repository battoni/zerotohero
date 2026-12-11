// @vitest-environment node
// "Never delete" for AI apps, enforced in the database (migration 20261210000400_ai_token_guard.sql).
// A token with a `client_id` claim writes only through the MCP write RPCs and ai_activity.
import { beforeAll, describe, expect, it } from 'vitest'
import { asAiClient, asUser, createDb, createUser, rows, type Db } from './harness'

let db: Db
let ana: string, rafa: string, lu: string
let anaTrack: string, rafaTrack: string, rafaOther: string, activity: string

const CLIENT = 'claude-ai'

const asAi = <T>(user: string, fn: (tx: Db) => Promise<T>) => asAiClient(db, user, CLIENT, fn)

const trackPayload = (title: string, phases: unknown[]) => JSON.stringify({ title, emoji: '🎯', color: 'sky', visibility: 'private', phases })

async function create(user: string, title: string, visibility = 'private') {
  const r = await asUser(db, user, tx => rows<{ id: string }>(tx, 'select public.create_track($1) as id', [JSON.stringify({
    title, visibility, phases: [{ title: 'Base', milestones: [{ title: 'Open one' }, { title: 'Done one', completed_at: '2026-09-10T10:00:00Z' }] }],
  })]))
  return r[0]!.id
}

async function milestones(track: string) {
  return rows<{ id: string, title: string, phase_id: string, completed_at: string | null }>(db,
    'select id, title, phase_id, completed_at from public.milestones where track_id = $1 order by position', [track])
}

/** Count of rows a statement changed (0 when RLS hid them). */
async function changed(tx: Db, sql: string, params: unknown[] = []) {
  const r = await tx.query(sql, params)
  return r.affectedRows ?? 0
}

beforeAll(async () => {
  db = await createDb()
  ana = await createUser(db, 'ana')
  rafa = await createUser(db, 'rafa')
  lu = await createUser(db, 'luiza')

  // ana <-> rafa are friends; lu asked ana and waits.
  await asUser(db, ana, tx => tx.query('insert into public.friendships (requester_id, addressee_id) values ($1, $2)', [ana, rafa]))
  await asUser(db, rafa, tx => tx.query(`update public.friendships set status = 'accepted', responded_at = now() where requester_id = $1`, [ana]))
  await asUser(db, lu, tx => tx.query('insert into public.friendships (requester_id, addressee_id) values ($1, $2)', [lu, ana]))

  anaTrack = await create(ana, 'Ana trail')
  rafaTrack = await create(rafa, 'Rafa trail', 'public')
  rafaOther = await create(rafa, 'Rafa other', 'public')

  // Evidence on ana's completed milestone, a follow and a cheer to remove, a file in her folder.
  const done = (await milestones(anaTrack)).find(m => m.completed_at)!
  await asUser(db, ana, tx => tx.query(`insert into public.evidences (milestone_id, kind, body) values ($1, 'note', 'kept')`, [done.id]))
  await asUser(db, ana, tx => tx.query('insert into public.track_follows (user_id, track_id) values ($1, $2)', [ana, rafaTrack]))
  activity = (await rows<{ id: string }>(db, `select id from public.activities where track_id = $1 and type = 'milestone_completed'`, [rafaTrack]))[0]!.id
  await asUser(db, ana, tx => tx.query('insert into public.kudos (activity_id, user_id) values ($1, $2)', [activity, ana]))
  await db.query(`insert into storage.objects (bucket_id, name, owner) values ('evidence', $1, $2)`, [`${ana}/${done.id}/proof.pdf`, ana])
}, 60_000)

describe('an AI token cannot write tables directly', () => {
  it('cannot delete, update or insert trails, phases and milestones', async () => {
    const [open, done] = await milestones(anaTrack)
    await asAi(ana, async (tx) => {
      expect(await changed(tx, 'delete from public.tracks where id = $1', [anaTrack])).toBe(0)
      expect(await changed(tx, `update public.tracks set title = 'x' where id = $1`, [anaTrack])).toBe(0)
      expect(await changed(tx, 'delete from public.phases where track_id = $1', [anaTrack])).toBe(0)
      expect(await changed(tx, `update public.phases set title = 'x' where track_id = $1`, [anaTrack])).toBe(0)
      expect(await changed(tx, 'delete from public.milestones where id = $1', [open!.id])).toBe(0)
      expect(await changed(tx, 'update public.milestones set completed_at = null where id = $1', [done!.id])).toBe(0)
    })
    await expect(asAi(ana, tx => tx.query(`insert into public.tracks (title) values ('Direct')`))).rejects.toThrow(/row-level security/)
    await expect(asAi(ana, tx => tx.query(`insert into public.phases (track_id, title) values ($1, 'Direct')`, [anaTrack]))).rejects.toThrow(/row-level security/)
    await expect(asAi(ana, tx => tx.query(`insert into public.milestones (track_id, phase_id, title) values ($1, $2, 'Direct')`, [anaTrack, open!.phase_id])))
      .rejects.toThrow(/row-level security/)
    expect(await rows(db, 'select id from public.tracks where id = $1', [anaTrack])).toHaveLength(1)
    expect(await milestones(anaTrack)).toHaveLength(2)
  })

  it('cannot touch evidence rows', async () => {
    const done = (await milestones(anaTrack)).find(m => m.completed_at)!
    await asAi(ana, async (tx) => {
      expect(await changed(tx, 'delete from public.evidences where milestone_id = $1', [done.id])).toBe(0)
      expect(await changed(tx, `update public.evidences set body = 'x' where milestone_id = $1`, [done.id])).toBe(0)
    })
    await expect(asAi(ana, tx => tx.query(`insert into public.evidences (milestone_id, kind, body) values ($1, 'note', 'x')`, [done.id])))
      .rejects.toThrow(/row-level security/)
    expect(await rows(db, 'select body from public.evidences where milestone_id = $1', [done.id])).toEqual([{ body: 'kept' }])
  })

  it('cannot change the profile', async () => {
    await asAi(ana, async (tx) => {
      expect(await changed(tx, `update public.profiles set display_name = 'AI' where id = $1`, [ana])).toBe(0)
      expect(await changed(tx, 'delete from public.profiles where id = $1', [ana])).toBe(0)
    })
    expect((await rows<{ display_name: string | null }>(db, 'select display_name from public.profiles where id = $1', [ana]))[0]!.display_name).toBeNull()
  })

  it('cannot add, accept or remove friends', async () => {
    await asAi(ana, async (tx) => {
      expect(await changed(tx, 'delete from public.friendships where $1 in (requester_id, addressee_id)', [ana])).toBe(0)
      expect(await changed(tx, `update public.friendships set status = 'accepted', responded_at = now() where requester_id = $1`, [lu])).toBe(0)
    })
    await expect(asAi(rafa, tx => tx.query('insert into public.friendships (requester_id, addressee_id) values ($1, $2)', [rafa, lu])))
      .rejects.toThrow(/row-level security/)
    expect(await rows(db, 'select status from public.friendships where $1 in (requester_id, addressee_id) order by status', [ana]))
      .toEqual([{ status: 'pending' }, { status: 'accepted' }])
  })

  it('cannot follow, unfollow, cheer or take a cheer back', async () => {
    await asAi(ana, async (tx) => {
      expect(await changed(tx, 'delete from public.track_follows where user_id = $1', [ana])).toBe(0)
      expect(await changed(tx, 'delete from public.kudos where user_id = $1', [ana])).toBe(0)
    })
    await expect(asAi(ana, tx => tx.query('insert into public.track_follows (user_id, track_id) values ($1, $2)', [ana, rafaOther])))
      .rejects.toThrow(/row-level security/)
    await expect(asAi(lu, tx => tx.query('insert into public.kudos (activity_id, user_id) values ($1, $2)', [activity, lu])))
      .rejects.toThrow(/row-level security/)
    expect(await rows(db, 'select track_id from public.track_follows where user_id = $1', [ana])).toEqual([{ track_id: rafaTrack }])
    expect(await rows(db, 'select user_id from public.kudos where activity_id = $1', [activity])).toEqual([{ user_id: ana }])
  })

  it('cannot write activities', async () => {
    await expect(asAi(ana, tx => tx.query(`insert into public.activities (actor_id, type, track_id) values ($1, 'track_started', $2)`, [ana, anaTrack])))
      .rejects.toThrow(/row-level security/)
    await asAi(ana, async (tx) => {
      expect(await changed(tx, 'delete from public.activities where actor_id = $1', [ana])).toBe(0)
    })
  })

  it('cannot upload, replace or remove evidence files', async () => {
    await asAi(ana, async (tx) => {
      expect(await changed(tx, `delete from storage.objects where bucket_id = 'evidence'`)).toBe(0)
      expect(await changed(tx, `update storage.objects set name = name || '.x' where bucket_id = 'evidence'`)).toBe(0)
    })
    await expect(asAi(ana, tx => tx.query(`insert into storage.objects (bucket_id, name) values ('evidence', $1)`, [`${ana}/m/new.pdf`])))
      .rejects.toThrow(/row-level security/)
    expect(await rows(db, `select name from storage.objects where bucket_id = 'evidence'`)).toHaveLength(1)
  })

  it('has no way to turn the RPC flag on: only the five write RPCs call set_config', async () => {
    const r = await rows<{ proname: string }>(db, `select p.proname from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prosrc ilike '%set_config%' order by 1`)
    expect(r.map(x => x.proname)).toEqual(['complete_milestone', 'create_track', 'reopen_milestone', 'save_course', 'update_track'])
    const allowed = await asAi(ana, tx => rows<{ ok: boolean }>(tx, 'select public.ai_write_allowed() as ok'))
    expect(allowed).toEqual([{ ok: false }])
  })
})

describe('an AI token writes through the MCP RPCs', () => {
  it('creates a trail with create_track, and the triggers still record its activity', async () => {
    const [{ id }] = await asAi(ana, tx => rows<{ id: string }>(tx, 'select public.create_track($1) as id', [trackPayload('AI made', [
      { title: 'One', milestones: [{ title: 'A' }, { title: 'B', completed_at: '2026-09-11T10:00:00Z' }] },
    ])])) as [{ id: string }]
    expect(await rows(db, 'select owner_id, title from public.tracks where id = $1', [id])).toEqual([{ owner_id: ana, title: 'AI made' }])
    const acts = await rows<{ type: string }>(db, 'select type from public.activities where track_id = $1 order by type', [id])
    expect(acts.map(a => a.type)).toEqual(['milestone_completed', 'track_started'])
  })

  it('edits with update_track, dropping an open milestone left out of the list', async () => {
    const [{ id }] = await asUser(db, ana, tx => rows<{ id: string }>(tx, 'select public.create_track($1) as id', [trackPayload('To edit', [
      { title: 'One', milestones: [{ title: 'Keep' }, { title: 'Drop' }, { title: 'Done', completed_at: '2026-09-11T10:00:00Z' }] },
    ])])) as [{ id: string }]
    const ms = await milestones(id)
    const phase = ms[0]!.phase_id
    await asAi(ana, tx => tx.query('select public.update_track($1, $2)', [id, trackPayload('Edited', [
      { id: phase, title: 'One', milestones: [{ id: ms[0]!.id, title: 'Keep' }, { id: ms[2]!.id, title: 'Done' }, { title: 'New' }] },
    ])]))
    expect((await milestones(id)).map(m => m.title)).toEqual(['Keep', 'Done', 'New'])
    expect(await rows(db, 'select title from public.tracks where id = $1', [id])).toEqual([{ title: 'Edited' }])
  })

  it('update_track refuses to drop a completed milestone for an AI token, not for the person', async () => {
    const [{ id }] = await asUser(db, ana, tx => rows<{ id: string }>(tx, 'select public.create_track($1) as id', [trackPayload('Progress', [
      { title: 'One', milestones: [{ title: 'Open' }, { title: 'Done', completed_at: '2026-09-11T10:00:00Z' }] },
    ])])) as [{ id: string }]
    const ms = await milestones(id)
    const without = trackPayload('Progress', [{ id: ms[0]!.phase_id, title: 'One', milestones: [{ id: ms[0]!.id, title: 'Open' }] }])
    await expect(asAi(ana, tx => tx.query('select public.update_track($1, $2)', [id, without]))).rejects.toThrow(/cannot delete a completed milestone/)
    // A new phase list that drops the old phase (cascade) is caught too.
    await expect(asAi(ana, tx => tx.query('select public.update_track($1, $2)', [id, trackPayload('Progress', [{ title: 'Other', milestones: [{ title: 'X' }] }])])))
      .rejects.toThrow(/cannot delete a completed milestone/)
    expect(await milestones(id)).toHaveLength(2)
    await asUser(db, ana, tx => tx.query('select public.update_track($1, $2)', [id, without]))
    expect((await milestones(id)).map(m => m.title)).toEqual(['Open'])
  })

  it('completes and reopens with complete_milestone and reopen_milestone, evidence included', async () => {
    const [{ id }] = await asUser(db, ana, tx => rows<{ id: string }>(tx, 'select public.create_track($1) as id', [trackPayload('Steps', [
      { title: 'One', milestones: [{ title: 'Step' }, { title: 'Later' }] },
    ])])) as [{ id: string }]
    const m = (await milestones(id))[0]!
    const [{ ok }] = await asAi(ana, tx => rows<{ ok: boolean }>(tx, 'select public.complete_milestone($1, null, 15, $2) as ok', [
      m.id, JSON.stringify({ kind: 'link', url: 'https://example.com/proof', body: 'did it' }),
    ])) as [{ ok: boolean }]
    expect(ok).toBe(true)
    expect(await rows(db, 'select kind, url from public.evidences where milestone_id = $1', [m.id])).toEqual([{ kind: 'link', url: 'https://example.com/proof' }])
    expect((await rows<{ type: string }>(db, 'select type from public.activities where milestone_id = $1', [m.id])).map(a => a.type)).toEqual(['milestone_completed'])

    await asAi(ana, tx => tx.query('select public.reopen_milestone($1)', [m.id]))
    expect((await milestones(id))[0]!.completed_at).toBeNull()
    expect(await rows(db, 'select id from public.evidences where milestone_id = $1', [m.id])).toEqual([])
    expect(await rows(db, 'select id from public.activities where milestone_id = $1', [m.id])).toEqual([])
  })

  it('copies a visible trail with copy_track', async () => {
    const [{ id }] = await asAi(ana, tx => rows<{ id: string }>(tx, 'select public.copy_track($1) as id', [rafaTrack])) as [{ id: string }]
    expect(await rows(db, 'select owner_id, visibility, source_track_id from public.tracks where id = $1', [id]))
      .toEqual([{ owner_id: ana, visibility: 'private', source_track_id: rafaTrack }])
    expect(await milestones(id)).toHaveLength(2)
  })

  it('records its history in ai_activity', async () => {
    await asAi(ana, tx => tx.query(`insert into public.ai_activity (client_id, tool, target_title) values ($1, 'create_trail', 'T')`, [CLIENT]))
    expect(await rows(db, 'select user_id, client_id from public.ai_activity')).toEqual([{ user_id: ana, client_id: CLIENT }])
  })

  it('leaves the flag off once an RPC returns, even in the same transaction', async () => {
    const [open] = await milestones(anaTrack)
    await asAi(ana, async (tx) => {
      await tx.query('select public.create_track($1)', [trackPayload('Then', [{ title: 'P', milestones: [{ title: 'M' }] }])])
      const [s] = await rows<{ flag: string | null }>(tx, `select current_setting('zth.via_rpc', true) as flag`)
      expect(s!.flag === null || s!.flag === '').toBe(true)
      expect(await changed(tx, 'delete from public.milestones where id = $1', [open!.id])).toBe(0)
    })
  })
})

describe('the person\'s own session is unchanged', () => {
  it('writes tables directly as before', async () => {
    const [open] = await milestones(anaTrack)
    await asUser(db, ana, async (tx) => {
      expect(await changed(tx, `update public.tracks set title = 'Renamed' where id = $1`, [anaTrack])).toBe(1)
      expect(await changed(tx, `update public.profiles set display_name = 'Ana' where id = $1`, [ana])).toBe(1)
      expect(await changed(tx, 'delete from public.milestones where id = $1', [open!.id])).toBe(1)
      expect(await changed(tx, 'delete from public.kudos where user_id = $1', [ana])).toBe(1)
      expect(await changed(tx, 'delete from public.track_follows where user_id = $1', [ana])).toBe(1)
      expect(await changed(tx, `update public.friendships set status = 'accepted', responded_at = now() where requester_id = $1`, [lu])).toBe(1)
      expect(await changed(tx, `delete from storage.objects where bucket_id = 'evidence'`)).toBe(1)
      expect(await changed(tx, 'delete from public.tracks where id = $1', [anaTrack])).toBe(1)
    })
    const ok = await asUser(db, ana, tx => rows<{ ok: boolean }>(tx, 'select public.ai_write_allowed() as ok'))
    expect(ok).toEqual([{ ok: true }])
  })

  it('still uploads evidence files', async () => {
    await asUser(db, ana, tx => tx.query(`insert into storage.objects (bucket_id, name) values ('evidence', $1)`, [`${ana}/m/new.pdf`]))
    expect(await rows(db, `select name from storage.objects where bucket_id = 'evidence'`)).toEqual([{ name: `${ana}/m/new.pdf` }])
  })
})

describe('reopening a milestone with an uploaded file', () => {
  it('is refused for an AI token and allowed for the person', async () => {
    const [{ id }] = await asUser(db, ana, tx => rows<{ id: string }>(tx, 'select public.create_track($1) as id', [trackPayload('Files', [
      { title: 'One', milestones: [{ title: 'Cert' }] },
    ])])) as [{ id: string }]
    const m = (await milestones(id))[0]!
    await asUser(db, ana, tx => tx.query('select public.complete_milestone($1, null, null, $2)', [
      m.id, JSON.stringify({ kind: 'file', storage_path: `${ana}/${m.id}/cert.pdf` }),
    ]))

    await expect(asAi(ana, tx => tx.query('select public.reopen_milestone($1)', [m.id]))).rejects.toThrow(/uploaded file/)
    expect((await milestones(id))[0]!.completed_at).not.toBeNull()

    const [{ reopen_milestone: paths }] = await asUser(db, ana, tx => rows<{ reopen_milestone: string[] }>(tx, 'select public.reopen_milestone($1)', [m.id])) as [{ reopen_milestone: string[] }]
    expect(paths).toEqual([`${ana}/${m.id}/cert.pdf`])
    expect((await milestones(id))[0]!.completed_at).toBeNull()
  })
})
