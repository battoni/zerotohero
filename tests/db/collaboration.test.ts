// @vitest-environment node
// Collaborative trails (docs/spec-ai-trails.md, feature 3; migration 20261210000900_collaboration.sql).
// Every role against every new table and function: owner, accepted collaborator, pending
// invitee, friend of the owner who was not invited, stranger, anonymous and AI token.
import { beforeAll, describe, expect, it } from 'vitest'
import { asAiClient, asUser, createDb, createUser, rows, type Db } from './harness'

let db: Db
let ana: string, rafa: string, lu: string, carla: string, bruno: string
let shared: string
let basePhase: string
let openM: string, doneM: string, laterM: string
let other: string, otherM: string, otherPhase: string

const NEW_TABLES = ['track_collaborators', 'track_suggestions', 'collab_progress'] as const

async function befriend(a: string, b: string) {
  await db.query(`insert into public.friendships (requester_id, addressee_id, status, responded_at) values ($1, $2, 'accepted', now())`, [a, b])
}

async function create(user: string, title: string, visibility = 'private', phases?: unknown[]) {
  const r = await asUser(db, user, tx => rows<{ id: string }>(tx, 'select public.create_track($1) as id', [JSON.stringify({
    title,
    visibility,
    phases: phases ?? [
      { title: 'Base', milestones: [{ title: 'Open one' }, { title: 'Done one', completed_at: '2026-09-10T10:00:00Z', notes: 'Owner notes' }] },
      { title: 'Next', milestones: [{ title: 'Later', tag: 'study' }] },
    ],
  })]))
  return r[0]!.id
}

async function milestones(track: string) {
  return rows<{ id: string, title: string, phase_id: string, completed_at: string | null, position: number, tag: string | null, notes: string | null, practice: string | null, done_when: string | null, resources: unknown }>(db,
    `select m.id, m.title, m.phase_id, m.completed_at, m.position, m.tag, m.notes, m.practice, m.done_when, m.resources
       from public.milestones m join public.phases p on p.id = m.phase_id
      where m.track_id = $1 order by p.position, m.position`, [track])
}

const as = <T>(user: string | null, fn: (tx: Db) => Promise<T>) => asUser(db, user, fn)
const asAi = <T>(user: string, fn: (tx: Db) => Promise<T>) => asAiClient(db, user, 'claude-ai', fn)
const q = (user: string | null, sql: string, params: unknown[] = []) => as(user, tx => rows(tx, sql, params))

const invite = (owner: string, track: string, user: string) => q(owner, 'select public.invite_collaborator($1, $2)', [track, user])
const respond = (user: string, track: string, accept: boolean) => q(user, 'select public.respond_collab_invite($1, $2)', [track, accept])
const suggest = async (user: string, track: string, kind: string, phase: string | null, milestone: string | null, payload: unknown, message: string | null = null) => {
  const r = await q(user, 'select public.suggest_change($1, $2, $3, $4, $5, $6) as id', [track, kind, phase, milestone, JSON.stringify(payload), message])
  return (r[0] as { id: string }).id
}
const decide = (owner: string, id: string, accept: boolean, payload: unknown = null) =>
  q(owner, 'select public.decide_suggestion($1, $2, $3) as id', [id, accept, payload === null ? null : JSON.stringify(payload)])
const completeShared = (user: string, milestone: string, opts: { at?: string | null, minutes?: number | null, evidence?: unknown } = {}) =>
  q(user, 'select public.complete_shared_milestone($1, $2, $3, $4) as ok', [milestone, opts.at ?? null, opts.minutes ?? null, opts.evidence === undefined ? null : JSON.stringify(opts.evidence)])
    .then(r => (r[0] as { ok: boolean }).ok)

async function suggestionRow(id: string) {
  return (await rows<{ status: string, decided_by: string | null, decided_at: string | null, payload: unknown, applied_payload: unknown }>(db,
    'select status, decided_by, decided_at, payload, applied_payload from public.track_suggestions where id = $1', [id]))[0]
}

beforeAll(async () => {
  db = await createDb()
  ana = await createUser(db, 'ana')
  rafa = await createUser(db, 'rafa')
  lu = await createUser(db, 'luiza')
  carla = await createUser(db, 'carla')
  bruno = await createUser(db, 'bruno')
  // ana is friends with rafa, lu and carla; bruno is nobody's friend. rafa and lu are not friends.
  await befriend(ana, rafa)
  await befriend(lu, ana)
  await befriend(ana, carla)

  shared = await create(ana, 'Shared trail')
  const ms = await milestones(shared)
  ;[openM, doneM, laterM] = [ms[0]!.id, ms[1]!.id, ms[2]!.id]
  basePhase = ms[0]!.phase_id

  await as(ana, tx => tx.query(`insert into public.evidences (milestone_id, kind, body) values ($1, 'note', 'owner proof')`, [doneM]))

  other = await create(ana, 'Another trail')
  otherM = (await milestones(other))[0]!.id
  otherPhase = (await milestones(other))[0]!.phase_id
}, 60_000)

describe('invites', () => {
  it('the owner invites a friend; anyone else, a non-friend or oneself is refused', async () => {
    await invite(ana, shared, rafa)
    await invite(ana, shared, lu)
    // Again is harmless.
    await invite(ana, shared, rafa)
    expect(await rows(db, 'select user_id, status, invited_by from public.track_collaborators where track_id = $1 order by user_id', [shared]))
      .toEqual([{ user_id: rafa, status: 'pending', invited_by: ana }, { user_id: lu, status: 'pending', invited_by: ana }])

    await expect(invite(ana, shared, bruno)).rejects.toThrow(/only friends/)
    await expect(invite(ana, shared, ana)).rejects.toThrow(/someone else/)
    await expect(invite(rafa, shared, carla)).rejects.toThrow(/trail not found/)
    await expect(invite(bruno, shared, carla)).rejects.toThrow(/trail not found/)
    await expect(q(null, 'select public.invite_collaborator($1, $2)', [shared, carla])).rejects.toThrow(/permission denied/)
  })

  it('caps a trail at 20 people, pending invites included', async () => {
    const big = await create(ana, 'Big group')
    for (let i = 0; i < 20; i++) {
      const u = await createUser(db, `friend${i}`)
      await befriend(ana, u)
      await invite(ana, big, u)
    }
    const one = await createUser(db, 'friend20')
    await befriend(ana, one)
    await expect(invite(ana, big, one)).rejects.toThrow(/at most 20 collaborators/)
    await q(ana, 'delete from public.tracks where id = $1', [big])
  })

  it('a pending invitee sees only the invite, never the trail', async () => {
    for (const sql of [
      'select id from public.tracks where id = $1',
      'select id from public.phases where track_id = $1',
      'select id from public.milestones where track_id = $1',
      'select e.id from public.evidences e join public.milestones m on m.id = e.milestone_id where m.track_id = $1',
      'select * from public.track_members_progress($1)',
    ]) {
      expect(await q(rafa, sql, [shared])).toEqual([])
    }
    expect(await q(rafa, 'select public.can_view_track($1) as ok', [shared])).toEqual([{ ok: false }])
    expect(await q(rafa, 'select track_id, title, emoji, owner_handle, owner_id from public.my_collab_invites()'))
      .toEqual([{ track_id: shared, title: 'Shared trail', emoji: '🎯', owner_handle: 'ana', owner_id: ana }])
    expect(await q(rafa, 'select * from public.collab_badges()')).toEqual([{ invites: 1, suggestions: 0, requests: 0 }])
    // Only their own membership row.
    expect(await q(rafa, 'select user_id from public.track_collaborators')).toEqual([{ user_id: rafa }])
    await expect(suggest(rafa, shared, 'add_phase', null, null, { title: 'X' })).rejects.toThrow(/trail not found/)
    await expect(completeShared(rafa, openM)).rejects.toThrow(/milestone not found/)
  })

  it('declining removes the invite; accepting needs the friendship to still exist', async () => {
    await respond(lu, shared, false)
    expect(await q(lu, 'select * from public.my_collab_invites()')).toEqual([])
    await expect(respond(lu, shared, true)).rejects.toThrow(/invite not found/)

    // carla is invited, then the friendship ends: she can no longer join.
    await invite(ana, shared, carla)
    await db.query('delete from public.friendships where $1 in (requester_id, addressee_id) and $2 in (requester_id, addressee_id)', [ana, carla])
    await expect(respond(carla, shared, true)).rejects.toThrow(/only friends/)
    await q(ana, 'select public.remove_collaborator($1, $2)', [shared, carla])
    await befriend(ana, carla)

    await respond(rafa, shared, true)
    expect(await rows(db, 'select status, responded_at is not null as answered from public.track_collaborators where track_id = $1 and user_id = $2', [shared, rafa]))
      .toEqual([{ status: 'accepted', answered: true }])
    // lu joins too, for the rest of the file.
    await invite(ana, shared, lu)
    await respond(lu, shared, true)
  })
})

describe('reading by role', () => {
  it('an accepted collaborator reads the private trail, its structure and the owner\'s evidence', async () => {
    expect(await q(rafa, 'select title from public.tracks where id = $1', [shared])).toEqual([{ title: 'Shared trail' }])
    expect(await q(rafa, 'select count(*)::int as n from public.phases where track_id = $1', [shared])).toEqual([{ n: 2 }])
    expect(await q(rafa, 'select count(*)::int as n from public.milestones where track_id = $1', [shared])).toEqual([{ n: 3 }])
    expect(await q(rafa, 'select e.body from public.evidences e where e.milestone_id = $1', [doneM])).toEqual([{ body: 'owner proof' }])
    expect(await q(rafa, 'select public.can_view_track($1) as ok', [shared])).toEqual([{ ok: true }])
    // Not the owner's other private trail.
    expect(await q(rafa, 'select id from public.tracks where id = $1', [other])).toEqual([])
  })

  it('a friend who was not invited, a stranger and a visitor see nothing of it', async () => {
    for (const who of [carla, bruno]) {
      expect(await q(who, 'select id from public.tracks where id = $1', [shared])).toEqual([])
      expect(await q(who, 'select id from public.milestones where track_id = $1', [shared])).toEqual([])
      for (const table of NEW_TABLES) expect(await q(who, `select * from public.${table}`)).toEqual([])
      expect(await q(who, 'select * from public.track_members_progress($1)', [shared])).toEqual([])
    }
    expect(await q(null, 'select id from public.tracks where id = $1', [shared])).toEqual([])
    for (const table of NEW_TABLES) await expect(q(null, `select * from public.${table}`)).rejects.toThrow(/permission denied/)
    await expect(q(null, 'select * from public.my_collab_invites()')).rejects.toThrow(/permission denied/)
  })

  it('membership rows: the owner sees everyone, a collaborator sees the accepted ones', async () => {
    await invite(ana, shared, carla)
    expect((await q(ana, 'select user_id from public.track_collaborators where track_id = $1', [shared])).length).toBe(3)
    const seenByRafa = await q(rafa, 'select user_id, status from public.track_collaborators where track_id = $1 order by user_id', [shared])
    expect(seenByRafa).toEqual([{ user_id: rafa, status: 'accepted' }, { user_id: lu, status: 'accepted' }])
    expect(await q(carla, 'select user_id from public.track_collaborators')).toEqual([{ user_id: carla }])
    await q(ana, 'select public.remove_collaborator($1, $2)', [shared, carla])
  })
})

describe('writes go through the functions only', () => {
  it('no one inserts, updates or deletes the new tables directly', async () => {
    for (const who of [ana, rafa]) {
      await expect(q(who, 'insert into public.track_collaborators (track_id, user_id, invited_by) values ($1, $2, $3)', [shared, carla, ana])).rejects.toThrow(/permission denied/)
      await expect(q(who, `update public.track_collaborators set status = 'accepted'`)).rejects.toThrow(/permission denied/)
      await expect(q(who, 'delete from public.track_collaborators')).rejects.toThrow(/permission denied/)
      await expect(q(who, `insert into public.track_suggestions (track_id, author_id, kind, payload) values ($1, $2, 'add_phase', '{"title":"x"}')`, [shared, who])).rejects.toThrow(/permission denied/)
      await expect(q(who, `update public.track_suggestions set status = 'accepted'`)).rejects.toThrow(/permission denied/)
      await expect(q(who, 'delete from public.track_suggestions')).rejects.toThrow(/permission denied/)
      await expect(q(who, 'insert into public.collab_progress (milestone_id, user_id, track_id) values ($1, $2, $3)', [openM, who, shared])).rejects.toThrow(/permission denied/)
      await expect(q(who, 'update public.collab_progress set learned = $1', ['x'])).rejects.toThrow(/permission denied/)
      await expect(q(who, 'delete from public.collab_progress')).rejects.toThrow(/permission denied/)
    }
  })

  it('a collaborator cannot edit the structure nor touch the owner\'s progress', async () => {
    const [phase] = (await milestones(shared)).map(m => m.phase_id)
    await expect(q(rafa, 'select public.update_track($1, $2)', [shared, JSON.stringify({ title: 'Hijack', phases: [{ id: phase, title: 'Base', milestones: [] }] })]))
      .rejects.toThrow(/trail not found/)
    await expect(q(rafa, 'select public.complete_milestone($1, null, null, null)', [openM])).rejects.toThrow(/milestone not found/)
    await expect(q(rafa, 'select public.reopen_milestone($1)', [doneM])).rejects.toThrow(/milestone not found/)
    await as(rafa, async (tx) => {
      expect((await tx.query(`update public.milestones set title = 'x' where id = $1`, [openM])).affectedRows).toBe(0)
      expect((await tx.query('delete from public.milestones where id = $1', [openM])).affectedRows).toBe(0)
      expect((await tx.query('delete from public.tracks where id = $1', [shared])).affectedRows).toBe(0)
    })
    await expect(q(rafa, `insert into public.milestones (track_id, phase_id, title) values ($1, $2, 'x')`, [shared, phase])).rejects.toThrow(/row-level security/)
    expect(await milestones(shared)).toHaveLength(3)
  })
})

describe('suggestions', () => {
  it('a collaborator suggests the three kinds; bad payloads and foreign targets are refused', async () => {
    const add = await suggest(rafa, shared, 'add_milestone', basePhase, null, {
      title: '  Read the RFC  ', tag: 'study', notes: 'Section 3', practice: 'Summarize it', done_when: 'You can explain it',
      resources: [{ title: 'RFC', url: 'https://example.com/rfc', kind: 'docs', cost: 'free' }],
    }, '  Worth adding  ')
    const edit = await suggest(rafa, shared, 'edit_milestone', null, openM, { practice: 'Do it twice', notes: null })
    const phase = await suggest(rafa, shared, 'add_phase', null, null, { title: 'Review' })
    expect(await rows(db, 'select kind, message, status from public.track_suggestions where id = $1', [add])).toEqual([{ kind: 'add_milestone', message: 'Worth adding', status: 'pending' }])
    expect(edit).toBeTruthy()
    expect(phase).toBeTruthy()

    for (const [kind, ph, ms, payload] of [
      ['add_milestone', basePhase, null, { title: '   ' }],
      ['add_milestone', basePhase, null, { title: 'x'.repeat(141) }],
      ['add_milestone', basePhase, null, { tag: 'no title' }],
      ['add_milestone', basePhase, null, { title: 'ok', due_date: '2026-10-01' }],
      ['add_milestone', basePhase, null, { title: 'ok', resources: [{ title: 'x', url: 'http://insecure.example', kind: 'docs', cost: 'free' }] }],
      ['add_milestone', basePhase, null, { title: 'ok', notes: 'n'.repeat(4001) }],
      ['add_milestone', basePhase, null, { title: 'ok', tag: 't'.repeat(25) }],
      ['edit_milestone', null, openM, {}],
      ['edit_milestone', null, openM, { title: null }],
      ['add_phase', null, null, { title: 'p'.repeat(61) }],
      ['add_phase', null, null, { title: 'ok', notes: 'no' }],
      ['remove_milestone', null, openM, { title: 'x' }],
    ] as const) {
      await expect(suggest(rafa, shared, kind, ph, ms, payload)).rejects.toThrow(/invalid suggestion|unknown suggestion kind/)
    }
    await expect(suggest(rafa, shared, 'add_milestone', otherPhase, null, { title: 'x' })).rejects.toThrow(/phase not found/)
    await expect(suggest(rafa, shared, 'edit_milestone', null, otherM, { title: 'x' })).rejects.toThrow(/milestone not found/)
    await expect(suggest(rafa, shared, 'add_phase', basePhase, null, { title: 'x' })).rejects.toThrow(/no target/)
    await expect(q(rafa, 'select public.suggest_change($1, $2, $3, null, $4, $5)', [shared, 'add_milestone', basePhase, JSON.stringify({ title: 'x' }), 'm'.repeat(501)]))
      .rejects.toThrow(/track_suggestions_message/)
  })

  it('only accepted collaborators suggest: not the owner, a stranger or a visitor', async () => {
    await expect(suggest(ana, shared, 'add_phase', null, null, { title: 'X' })).rejects.toThrow(/trail not found/)
    await expect(suggest(bruno, shared, 'add_phase', null, null, { title: 'X' })).rejects.toThrow(/trail not found/)
    await expect(suggest(carla, shared, 'add_phase', null, null, { title: 'X' })).rejects.toThrow(/trail not found/)
    await expect(q(null, 'select public.suggest_change($1, $2, null, null, $3, null)', [shared, 'add_phase', '{"title":"x"}'])).rejects.toThrow(/permission denied/)
  })

  it('the owner sees every suggestion; a collaborator only their own', async () => {
    const byLu = await suggest(lu, shared, 'add_phase', null, null, { title: 'Lu phase' })
    expect((await q(ana, 'select id from public.track_suggestions where track_id = $1', [shared])).length).toBe(4)
    expect((await q(rafa, 'select author_id from public.track_suggestions')).every(r => (r as { author_id: string }).author_id === rafa)).toBe(true)
    expect(await q(lu, 'select id from public.track_suggestions')).toEqual([{ id: byLu }])
    expect(await q(carla, 'select id from public.track_suggestions')).toEqual([])
    expect(await q(ana, 'select * from public.collab_badges()')).toEqual([{ invites: 0, suggestions: 4, requests: 0 }])

    // Withdrawing: only the author, only while pending.
    await expect(q(rafa, 'select public.withdraw_suggestion($1)', [byLu])).rejects.toThrow(/suggestion not found/)
    await expect(q(ana, 'select public.withdraw_suggestion($1)', [byLu])).rejects.toThrow(/suggestion not found/)
    await q(lu, 'select public.withdraw_suggestion($1)', [byLu])
    expect(await rows(db, 'select id from public.track_suggestions where id = $1', [byLu])).toEqual([])
  })

  it('rejecting records who and when; deciding twice is refused; only the owner decides', async () => {
    const id = await suggest(rafa, shared, 'add_phase', null, null, { title: 'Nope' })
    await expect(decide(rafa, id, true)).rejects.toThrow(/suggestion not found/)
    await expect(decide(carla, id, false)).rejects.toThrow(/suggestion not found/)
    await decide(ana, id, false)
    const row = (await suggestionRow(id))!
    expect(row.status).toBe('rejected')
    expect(row.decided_by).toBe(ana)
    expect(row.decided_at).not.toBeNull()
    await expect(decide(ana, id, true)).rejects.toThrow(/already decided/)
    await expect(q(rafa, 'select public.withdraw_suggestion($1)', [id])).rejects.toThrow(/suggestion not found/)
    // A decided suggestion stays readable to its author.
    expect(await q(rafa, 'select status from public.track_suggestions where id = $1', [id])).toEqual([{ status: 'rejected' }])
  })

  it('accepting a new milestone appends it to its phase, trimmed, with its content', async () => {
    const id = (await rows<{ id: string }>(db, `select id from public.track_suggestions where kind = 'add_milestone' and track_id = $1`, [shared]))[0]!.id
    const before = (await rows<{ updated_at: string }>(db, 'select updated_at from public.tracks where id = $1', [shared]))[0]!.updated_at
    const [{ id: created }] = await decide(ana, id, true) as [{ id: string }]
    const ms = await milestones(shared)
    const added = ms.find(m => m.id === created)!
    expect(added).toMatchObject({
      title: 'Read the RFC', tag: 'study', notes: 'Section 3', practice: 'Summarize it', done_when: 'You can explain it',
      phase_id: basePhase, position: 2, completed_at: null,
      resources: [{ title: 'RFC', url: 'https://example.com/rfc', kind: 'docs', cost: 'free' }],
    })
    expect(ms.map(m => m.title)).toEqual(['Open one', 'Done one', 'Read the RFC', 'Later'])
    expect((await suggestionRow(id))!).toMatchObject({ status: 'accepted', decided_by: ana, applied_payload: null })
    const after = (await rows<{ updated_at: string }>(db, 'select updated_at from public.tracks where id = $1', [shared]))[0]!.updated_at
    expect(new Date(after).getTime()).toBeGreaterThanOrEqual(new Date(before).getTime())
  })

  it('edit then accept applies the owner\'s version and keeps the collaborator\'s', async () => {
    const id = (await rows<{ id: string }>(db, `select id from public.track_suggestions where kind = 'edit_milestone' and track_id = $1`, [shared]))[0]!.id
    // Absent keys keep, null clears, present sets.
    await decide(ana, id, true, { practice: 'Do it three times', tag: null })
    const open = (await milestones(shared)).find(m => m.id === openM)!
    expect(open).toMatchObject({ title: 'Open one', practice: 'Do it three times', tag: null, notes: null })
    const row = (await suggestionRow(id))!
    expect(row.payload).toEqual({ practice: 'Do it twice', notes: null })
    expect(row.applied_payload).toEqual({ practice: 'Do it three times', tag: null })
  })

  it('editing a completed milestone keeps the owner\'s completion and evidence', async () => {
    const id = await suggest(rafa, shared, 'edit_milestone', null, doneM, { title: 'Done one, renamed', notes: '  Better notes  ' })
    await decide(ana, id, true)
    const done = (await milestones(shared)).find(m => m.id === doneM)!
    expect(done).toMatchObject({ title: 'Done one, renamed', notes: 'Better notes' })
    expect(done.completed_at).not.toBeNull()
    expect(await rows(db, 'select body from public.evidences where milestone_id = $1', [doneM])).toEqual([{ body: 'owner proof' }])
  })

  it('accepting a new phase puts it at the end', async () => {
    const id = (await rows<{ id: string }>(db, `select id from public.track_suggestions where kind = 'add_phase' and status = 'pending' and track_id = $1`, [shared]))[0]!.id
    await decide(ana, id, true)
    expect(await rows(db, 'select title, position from public.phases where track_id = $1 order by position', [shared]))
      .toEqual([{ title: 'Base', position: 0 }, { title: 'Next', position: 1 }, { title: 'Review', position: 2 }])
  })

  it('an edited payload is validated again; nothing changes when it is bad', async () => {
    const id = await suggest(rafa, shared, 'edit_milestone', null, laterM, { title: 'Later, renamed' })
    await expect(decide(ana, id, true, { title: '' })).rejects.toThrow(/invalid suggestion/)
    await expect(decide(ana, id, true, { title: 'ok', bogus: 1 })).rejects.toThrow(/invalid suggestion/)
    expect((await milestones(shared)).find(m => m.id === laterM)!.title).toBe('Later')
    expect((await suggestionRow(id))!.status).toBe('pending')
    await decide(ana, id, false)
  })

  it('a target that is gone is a clear error, and the suggestion waits for a decision', async () => {
    const t = await create(ana, 'Short lived', 'private', [{ title: 'P', milestones: [{ title: 'Gone soon' }, { title: 'Stays' }] }, { title: 'Q', milestones: [{ title: 'Q1' }] }])
    await invite(ana, t, rafa)
    await respond(rafa, t, true)
    const [gone, stays, q1] = await milestones(t)
    const edit = await suggest(rafa, t, 'edit_milestone', null, gone!.id, { title: 'Too late' })
    const add = await suggest(rafa, t, 'add_milestone', q1!.phase_id, null, { title: 'In Q' })
    // The owner's editor drops the milestone and the phase Q.
    await q(ana, 'select public.update_track($1, $2)', [t, JSON.stringify({
      title: 'Short lived', phases: [{ id: stays!.phase_id, title: 'P', milestones: [{ id: stays!.id, title: 'Stays' }] }],
    })])
    await expect(decide(ana, edit, true)).rejects.toThrow(/milestone of this suggestion no longer exists/)
    await expect(decide(ana, add, true)).rejects.toThrow(/phase of this suggestion no longer exists/)
    expect((await suggestionRow(edit))!.status).toBe('pending')
    await decide(ana, edit, false)
    expect((await suggestionRow(edit))!.status).toBe('rejected')
    await q(ana, 'delete from public.tracks where id = $1', [t])
  })

  it('accepting respects the trail size caps, atomically', async () => {
    const full = await create(ana, 'Full', 'private', [{ title: 'All', milestones: Array.from({ length: 200 }, (_, i) => ({ title: `M${i}` })) }])
    await invite(ana, full, rafa)
    await respond(rafa, full, true)
    const phase = (await milestones(full))[0]!.phase_id
    const id = await suggest(rafa, full, 'add_milestone', phase, null, { title: 'One too many' })
    await expect(decide(ana, id, true)).rejects.toThrow(/at most 200 milestones/)
    expect(await milestones(full)).toHaveLength(200)
    expect((await suggestionRow(id))!.status).toBe('pending')
    await q(ana, 'delete from public.tracks where id = $1', [full])
  })

  it('caps a trail at 50 pending suggestions', async () => {
    const t = await create(ana, 'Busy', 'private', [{ title: 'P', milestones: [{ title: 'A' }] }])
    await invite(ana, t, rafa)
    await respond(rafa, t, true)
    for (let i = 0; i < 50; i++) await suggest(rafa, t, 'add_phase', null, null, { title: `Phase ${i}` })
    await expect(suggest(rafa, t, 'add_phase', null, null, { title: 'One more' })).rejects.toThrow(/at most 50 pending/)
    await q(ana, 'delete from public.tracks where id = $1', [t])
  })
})

describe('each collaborator\'s own progress', () => {
  it('is stored per person and leaves the owner\'s progress alone', async () => {
    const ownerBefore = await milestones(shared)
    expect(await completeShared(rafa, openM, { minutes: 30, evidence: { kind: 'link', url: ' https://example.com/rafa ', learned: ' a lot ' } })).toBe(true)
    expect(await completeShared(rafa, openM)).toBe(false)
    expect(await completeShared(lu, laterM, { evidence: { kind: 'note', body: 'lu note' } })).toBe(true)

    expect(await rows(db, 'select user_id, evidence_kind, evidence_url, learned, time_spent_minutes from public.collab_progress where milestone_id = $1', [openM]))
      .toEqual([{ user_id: rafa, evidence_kind: 'link', evidence_url: 'https://example.com/rafa', learned: 'a lot', time_spent_minutes: 30 }])
    expect((await milestones(shared)).map(m => m.completed_at)).toEqual(ownerBefore.map(m => m.completed_at))
    expect(await rows(db, 'select count(*)::int as n from public.evidences where milestone_id = $1', [openM])).toEqual([{ n: 0 }])

    // Each reads only their own rows; the owner reads none.
    expect(await q(rafa, 'select milestone_id from public.collab_progress')).toEqual([{ milestone_id: openM }])
    expect(await q(lu, 'select milestone_id from public.collab_progress')).toEqual([{ milestone_id: laterM }])
    expect(await q(ana, 'select * from public.collab_progress')).toEqual([])
  })

  it('shows each member\'s counts to members only', async () => {
    const total = (await milestones(shared)).length
    const expected = [
      { user_id: ana, role: 'owner', done: 1, total },
      { user_id: rafa, role: 'collaborator', done: 1, total },
      { user_id: lu, role: 'collaborator', done: 1, total },
    ]
    const sort = (r: unknown[]) => [...r].sort((a, b) => String((a as { user_id: string }).user_id).localeCompare((b as { user_id: string }).user_id))
    for (const who of [ana, rafa, lu]) expect(sort(await q(who, 'select * from public.track_members_progress($1)', [shared]))).toEqual(sort(expected))
  })

  it('refuses files, future dates, bad time and non-members', async () => {
    await expect(completeShared(rafa, laterM, { evidence: { kind: 'file', storage_path: `${rafa}/${laterM}/x.pdf` } })).rejects.toThrow(/link or a note/)
    await expect(completeShared(rafa, laterM, { evidence: { kind: 'certificate', url: 'https://x.example' } })).rejects.toThrow(/link or a note/)
    await expect(completeShared(rafa, laterM, { at: new Date(Date.now() + 3 * 86_400_000).toISOString() })).rejects.toThrow(/future/)
    await expect(completeShared(rafa, laterM, { minutes: -1 })).rejects.toThrow(/collab_progress_minutes/)
    await expect(completeShared(rafa, laterM, { evidence: { kind: 'link', url: 'ftp://x' } })).rejects.toThrow(/collab_progress_url/)
    await expect(completeShared(rafa, laterM, { evidence: { kind: 'note', body: '  ' } })).rejects.toThrow(/collab_progress_evidence/)
    await expect(completeShared(ana, laterM)).rejects.toThrow(/milestone not found/)
    await expect(completeShared(carla, laterM)).rejects.toThrow(/milestone not found/)
    await expect(completeShared(rafa, otherM)).rejects.toThrow(/milestone not found/)
    await expect(q(carla, 'select public.reopen_shared_milestone($1)', [laterM])).rejects.toThrow(/milestone not found/)
  })

  it('a completion reaches the members\' feed, and the owner reopening theirs keeps it', async () => {
    expect(await completeShared(rafa, doneM)).toBe(true)
    const act = (await rows<{ id: string }>(db, `select id from public.activities where actor_id = $1 and milestone_id = $2 and type = 'milestone_completed'`, [rafa, doneM]))[0]!.id
    // lu is a member but not rafa's friend; carla is ana's friend but not a member nor rafa's friend.
    expect(await q(lu, 'select id from public.activities where id = $1', [act])).toEqual([{ id: act }])
    expect(await q(ana, 'select id from public.activities where id = $1', [act])).toEqual([{ id: act }])
    expect(await q(carla, 'select id from public.activities where id = $1', [act])).toEqual([])

    await q(ana, 'select public.reopen_milestone($1)', [doneM])
    expect(await rows(db, 'select id from public.activities where id = $1', [act])).toEqual([{ id: act }])
    expect(await rows(db, `select id from public.activities where actor_id = $1 and milestone_id = $2`, [ana, doneM])).toEqual([])
    expect(await rows(db, 'select user_id from public.collab_progress where milestone_id = $1', [doneM])).toEqual([{ user_id: rafa }])
    await q(ana, 'select public.complete_milestone($1, null, null, null)', [doneM])
  })

  it('reopening removes the row and its feed item', async () => {
    await q(rafa, 'select public.reopen_shared_milestone($1)', [doneM])
    expect(await rows(db, 'select user_id from public.collab_progress where milestone_id = $1', [doneM])).toEqual([])
    expect(await rows(db, `select id from public.activities where actor_id = $1 and milestone_id = $2`, [rafa, doneM])).toEqual([])
  })
})

describe('AI tokens', () => {
  it('cannot call any collaboration function', async () => {
    const pending = await suggest(rafa, shared, 'add_phase', null, null, { title: 'AI bait' })
    for (const [user, sql, params] of [
      [ana, 'select public.invite_collaborator($1, $2)', [shared, carla]],
      [ana, 'select public.remove_collaborator($1, $2)', [shared, rafa]],
      [ana, 'select public.end_collaboration($1)', [shared]],
      [ana, 'select public.decide_suggestion($1, true, null)', [pending]],
      [ana, 'select public.decide_suggestion($1, false, null)', [pending]],
      [rafa, 'select public.respond_collab_invite($1, true)', [shared]],
      [rafa, 'select public.remove_collaborator($1, $2)', [shared, rafa]],
      [rafa, 'select public.suggest_change($1, $2, null, null, $3, null)', [shared, 'add_phase', '{"title":"AI"}']],
      [rafa, 'select public.withdraw_suggestion($1)', [pending]],
      [rafa, 'select public.complete_shared_milestone($1, null, null, null)', [laterM]],
      [rafa, 'select public.reopen_shared_milestone($1)', [openM]],
    ] as const) {
      await expect(asAi(user, tx => tx.query(sql, [...params]))).rejects.toThrow(/AI app cannot/)
    }
    expect((await suggestionRow(pending))!.status).toBe('pending')
    expect(await rows(db, 'select count(*)::int as n from public.track_collaborators where track_id = $1', [shared])).toEqual([{ n: 2 }])
    await decide(ana, pending, false)
  })

  it('cannot write the new tables directly, and still reads them as the person', async () => {
    await expect(asAi(rafa, tx => tx.query('insert into public.collab_progress (milestone_id, user_id, track_id) values ($1, $2, $3)', [laterM, rafa, shared])))
      .rejects.toThrow(/permission denied|row-level security/)
    await expect(asAi(ana, tx => tx.query('delete from public.track_collaborators'))).rejects.toThrow(/permission denied|row-level security/)
    await expect(asAi(ana, tx => tx.query(`update public.track_suggestions set status = 'accepted'`))).rejects.toThrow(/permission denied|row-level security/)
    expect(await asAi(rafa, tx => rows(tx, 'select milestone_id from public.collab_progress'))).toEqual([{ milestone_id: openM }])
    expect((await asAi(ana, tx => rows(tx, 'select * from public.track_members_progress($1)', [shared]))).length).toBe(3)
  })

  it('every restrictive policy on the new tables refuses a client_id', async () => {
    const r = await rows<{ tablename: string, cmd: string, qual: string | null, with_check: string | null }>(db,
      `select tablename, cmd, qual, with_check from pg_policies where schemaname = 'public' and permissive = 'RESTRICTIVE' and tablename = any($1) order by 1, 2`, [[...NEW_TABLES]])
    expect(r).toHaveLength(9)
    const deny = /auth\.jwt\(\) ->> 'client_id'::text\)\) IS NULL/
    for (const table of NEW_TABLES) {
      const mine = r.filter(x => x.tablename === table)
      expect(new Set(mine.map(x => x.cmd))).toEqual(new Set(['INSERT', 'UPDATE', 'DELETE']))
      for (const p of mine) {
        // INSERT has only WITH CHECK, DELETE only USING, UPDATE both: each is the deny expression.
        if (p.cmd !== 'INSERT') expect(p.qual).toMatch(deny)
        if (p.cmd !== 'DELETE') expect(p.with_check).toMatch(deny)
      }
    }
  })

  it('the restrictive layer alone still refuses an AI token when writing is granted', async () => {
    // Opens the tables for a moment (privilege and a permissive policy, rolled back): the
    // person's own session can then write, and an AI token still cannot.
    const attempt = async (user: string, ai: boolean, sql: string, params: unknown[]) => {
      await db.exec('savepoint attempt')
      try {
        await db.query(`select set_config('request.jwt.claim.sub', $1, true)`, [user])
        await db.query(`select set_config('request.jwt.claims', $1, true)`, [ai ? JSON.stringify({ sub: user, role: 'authenticated', client_id: 'claude-ai' }) : ''])
        await db.exec('set local role authenticated')
        const res = await db.query(sql, params)
        return { affected: res.affectedRows ?? 0, error: null as string | null }
      }
      catch (e) {
        return { affected: 0, error: (e as Error).message }
      }
      finally {
        await db.exec('rollback to savepoint attempt')
        await db.exec('reset role')
      }
    }
    const writes: [string, string, unknown[]][] = [
      [ana, 'insert into public.track_collaborators (track_id, user_id, invited_by) values ($1, $2, $3)', [shared, carla, ana]],
      [rafa, `insert into public.track_suggestions (track_id, author_id, kind, payload) values ($1, $2, 'add_phase', '{"title":"x"}')`, [shared, rafa]],
      [rafa, 'insert into public.collab_progress (milestone_id, user_id, track_id) values ($1, $2, $3)', [laterM, rafa, shared]],
    ]
    for (const table of NEW_TABLES) {
      writes.push([ana, `update public.${table} set created_at = created_at where track_id = $1`, [shared]])
      writes.push([ana, `delete from public.${table} where track_id = $1`, [shared]])
    }
    await db.exec('begin')
    try {
      for (const table of NEW_TABLES) {
        await db.exec(`grant insert, update, delete on public.${table} to authenticated`)
        await db.exec(`create policy "test: open" on public.${table} for all to authenticated using (true) with check (true)`)
      }
      for (const [user, sql, params] of writes) {
        const person = await attempt(user, false, sql, params)
        expect(person.error, sql).toBeNull()
        expect(person.affected, sql).toBeGreaterThan(0)
        const ai = await attempt(user, true, sql, params)
        // Insert's and update's WITH CHECK raise; update's and delete's USING hide every row.
        if (ai.error) expect(ai.error, sql).toMatch(/row-level security/)
        else expect(ai.affected, sql).toBe(0)
      }
    }
    finally {
      await db.exec('rollback')
    }
    expect(await rows(db, `select count(*)::int as n from pg_policies where policyname = 'test: open'`)).toEqual([{ n: 0 }])
  })

  it('no new function turns the RPC flag on: still only the five write RPCs call set_config', async () => {
    const r = await rows<{ proname: string }>(db, `select p.proname from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prosrc ilike '%set_config%' order by 1`)
    expect(r.map(x => x.proname)).toEqual(['complete_milestone', 'create_track', 'reopen_milestone', 'save_course', 'update_track'])
  })
})

describe('leaving, removal and the end of a collaboration', () => {
  it('a removed collaborator loses access at once, with their progress, pending suggestions and feed items', async () => {
    expect(await completeShared(rafa, laterM)).toBe(true)
    const pending = await suggest(rafa, shared, 'add_phase', null, null, { title: 'Pending' })
    const decidedBefore = (await rows<{ n: number }>(db, `select count(*)::int as n from public.track_suggestions where author_id = $1 and status <> 'pending'`, [rafa]))[0]!.n
    expect(decidedBefore).toBeGreaterThan(0)

    await expect(q(lu, 'select public.remove_collaborator($1, $2)', [shared, rafa])).rejects.toThrow(/collaborator not found/)
    await expect(q(carla, 'select public.remove_collaborator($1, $2)', [shared, rafa])).rejects.toThrow(/collaborator not found/)
    await q(ana, 'select public.remove_collaborator($1, $2)', [shared, rafa])

    expect(await q(rafa, 'select id from public.tracks where id = $1', [shared])).toEqual([])
    expect(await q(rafa, 'select id from public.milestones where track_id = $1', [shared])).toEqual([])
    expect(await q(rafa, 'select id from public.track_suggestions')).toEqual([])
    expect(await rows(db, 'select * from public.collab_progress where user_id = $1', [rafa])).toEqual([])
    expect(await rows(db, 'select id from public.track_suggestions where id = $1', [pending])).toEqual([])
    expect(await rows(db, `select count(*)::int as n from public.track_suggestions where author_id = $1`, [rafa])).toEqual([{ n: decidedBefore }])
    expect(await rows(db, `select id from public.activities where actor_id = $1 and track_id = $2`, [rafa, shared])).toEqual([])
    await expect(suggest(rafa, shared, 'add_phase', null, null, { title: 'Back?' })).rejects.toThrow(/trail not found/)
    await expect(completeShared(rafa, openM)).rejects.toThrow(/milestone not found/)
  })

  it('a collaborator leaves on their own', async () => {
    await q(lu, 'select public.remove_collaborator($1, $2)', [shared, lu])
    expect(await q(lu, 'select id from public.tracks where id = $1', [shared])).toEqual([])
    expect(await rows(db, 'select * from public.collab_progress where user_id = $1', [lu])).toEqual([])
  })

  it('ending the collaboration removes everyone and the pending suggestions', async () => {
    await invite(ana, shared, rafa)
    await respond(rafa, shared, true)
    await invite(ana, shared, lu)
    const pending = await suggest(rafa, shared, 'add_phase', null, null, { title: 'Soon gone' })
    await expect(q(rafa, 'select public.end_collaboration($1)', [shared])).rejects.toThrow(/trail not found/)
    await q(ana, 'select public.end_collaboration($1)', [shared])
    expect(await rows(db, 'select * from public.track_collaborators where track_id = $1', [shared])).toEqual([])
    expect(await rows(db, 'select id from public.track_suggestions where id = $1', [pending])).toEqual([])
    expect(await q(lu, 'select * from public.my_collab_invites()')).toEqual([])
  })
})

describe('copies and deletes', () => {
  it('copy_track copies structure only, never the collaboration', async () => {
    await invite(ana, shared, rafa)
    await respond(rafa, shared, true)
    await completeShared(rafa, openM)
    await suggest(rafa, shared, 'add_phase', null, null, { title: 'Copied?' })
    const [{ id: copy }] = await q(rafa, 'select public.copy_track($1) as id', [shared]) as [{ id: string }]
    expect(await rows(db, 'select owner_id, visibility from public.tracks where id = $1', [copy])).toEqual([{ owner_id: rafa, visibility: 'private' }])
    for (const table of NEW_TABLES) expect(await rows(db, `select * from public.${table} where track_id = $1`, [copy])).toEqual([])
    expect(await rows(db, 'select count(*)::int as n from public.track_collaborators where track_id = $1', [shared])).toEqual([{ n: 1 }])
  })

  it('deleting the trail takes every collaboration row with it', async () => {
    await q(ana, 'delete from public.tracks where id = $1', [shared])
    for (const table of NEW_TABLES) expect(await rows(db, `select * from public.${table} where track_id = $1`, [shared])).toEqual([])
    expect(await q(rafa, 'select * from public.collab_badges()')).toEqual([{ invites: 0, suggestions: 0, requests: 0 }])
  })
})

describe('after the review: stored payloads, removal races, follows, evidence and the feed', () => {
  let t: string
  let tPhase: string
  let m1: string, m2: string

  beforeAll(async () => {
    t = await create(ana, 'Review trail', 'private', [{ title: 'P', milestones: [{ title: 'One' }, { title: 'Two' }] }])
    const ms = await milestones(t)
    ;[m1, m2] = [ms[0]!.id, ms[1]!.id]
    tPhase = ms[0]!.phase_id
    for (const who of [rafa, lu]) {
      await invite(ana, t, who)
      await respond(who, t, true)
    }
  })

  const stored = async (id: string) => (await rows<{ payload: unknown, applied_payload: unknown }>(db, 'select payload, applied_payload from public.track_suggestions where id = $1', [id]))[0]!

  it('a whitespace-padded payload is stored trimmed, blank optional text as null', async () => {
    const id = await suggest(rafa, t, 'add_milestone', tPhase, null, {
      title: `  ${'t'.repeat(140)}${' '.repeat(3000)}`,
      tag: '   ',
      notes: `\n\n  Read it  \n${' '.repeat(5000)}`,
      practice: ' \t ',
      done_when: '  Explained  ',
      resources: [{ title: '  RFC  ', url: '  https://example.com/rfc  ', kind: 'docs', cost: 'free' }],
    })
    expect((await stored(id)).payload).toEqual({
      title: 't'.repeat(140),
      tag: null,
      notes: 'Read it',
      practice: null,
      done_when: 'Explained',
      resources: [{ title: 'RFC', url: 'https://example.com/rfc', kind: 'docs', cost: 'free' }],
    })
    // The owner's edited version is stored trimmed too.
    await decide(ana, id, true, { title: '  Edited  ', notes: `  ${' '.repeat(2000)}` })
    expect((await stored(id)).applied_payload).toEqual({ title: 'Edited', notes: null })
  })

  it('an oversize raw payload is refused before anything is stored', async () => {
    const count = async () => (await rows<{ n: number }>(db, 'select count(*)::int as n from public.track_suggestions where track_id = $1', [t]))[0]!.n
    const before = await count()
    await expect(suggest(rafa, t, 'add_milestone', tPhase, null, { title: 'ok', notes: `${' '.repeat(70_000)}x` })).rejects.toThrow(/invalid suggestion/)
    await expect(suggest(rafa, t, 'add_milestone', tPhase, null, { title: 'ok', notes: 'n'.repeat(4001) })).rejects.toThrow(/invalid suggestion/)
    expect(await count()).toBe(before)
    const id = await suggest(rafa, t, 'add_phase', null, null, { title: 'Edit me' })
    await expect(decide(ana, id, true, { title: `${' '.repeat(70_000)}x` })).rejects.toThrow(/invalid suggestion/)
    expect((await suggestionRow(id))!.status).toBe('pending')
    await decide(ana, id, false)
    // The table itself caps both payloads.
    expect((await rows<{ conname: string }>(db, `select conname from pg_constraint where conrelid = 'public.track_suggestions'::regclass and conname like '%size' order by 1`)).map(r => r.conname))
      .toEqual(['track_suggestions_applied_size', 'track_suggestions_payload_size'])
  })

  it('collab_progress needs a membership (foreign key, cascade on removal)', async () => {
    const fk = await rows<{ ref: string, del: string, cols: string }>(db, `
      select confrelid::regclass::text as ref, confdeltype::text as del,
             (select string_agg(a.attname, ',' order by k.n) from unnest(conkey) with ordinality k(attnum, n) join pg_attribute a on a.attrelid = conrelid and a.attnum = k.attnum) as cols
        from pg_constraint where conname = 'collab_progress_member'`)
    expect(fk).toEqual([{ ref: 'track_collaborators', del: 'c', cols: 'track_id,user_id' }])
    // Even past every RPC (as the database owner), a non-member's row cannot exist.
    await expect(db.query('insert into public.collab_progress (milestone_id, user_id, track_id) values ($1, $2, $3)', [m1, carla, t]))
      .rejects.toThrow(/collab_progress_member/)
  })

  it('every collaborator write and every removal takes the trail and membership locks, in that order', async () => {
    const src = async (name: string) => (await rows<{ s: string }>(db, 'select prosrc as s from pg_proc where proname = $1', [name]))[0]!.s.toLowerCase()
    const inOrder = (s: string, a: RegExp, b: RegExp) => {
      const i = s.search(a)
      const j = s.search(b)
      expect(i, String(a)).toBeGreaterThanOrEqual(0)
      expect(j, String(b)).toBeGreaterThan(i)
    }
    inOrder(await src('suggest_change'), /public\.tracks where id = p_track for update/, /track_collaborators[\s\S]*?for share/)
    for (const f of ['complete_shared_milestone', 'reopen_shared_milestone']) inOrder(await src(f), /for key share of t/, /for share of c/)
    inOrder(await src('remove_collaborator'), /public\.tracks where id = p_track for update/, /perform public\.collab_drop_member/)
    inOrder(await src('end_collaboration'), /public\.tracks where id = p_track and owner_id = v_me for update/, /perform public\.collab_drop_member/)
    inOrder(await src('collab_drop_member'), /track_collaborators where track_id = p_track and user_id = p_user for update/, /delete from public\.collab_progress/)
    inOrder(await src('decide_suggestion'), /public\.tracks where id = v_track and owner_id = v_me for update/, /track_suggestions where id = p_id and track_id = v_track for update/)
  })

  it('the owner deleting a milestone takes collaborators\' progress, feed items and cheers with it', async () => {
    expect(await completeShared(rafa, m2, { evidence: { kind: 'note', body: 'mine' } })).toBe(true)
    const act = (await rows<{ id: string }>(db, `select id from public.activities where actor_id = $1 and milestone_id = $2`, [rafa, m2]))[0]!.id
    await q(ana, 'insert into public.kudos (activity_id, user_id) values ($1, $2)', [act, ana])
    const keep = (await milestones(t)).filter(m => m.id !== m2)
    await q(ana, 'select public.update_track($1, $2)', [t, JSON.stringify({
      title: 'Review trail', phases: [{ id: tPhase, title: 'P', milestones: keep.map(m => ({ id: m.id, title: m.title })) }],
    })])
    expect(await rows(db, 'select * from public.collab_progress where milestone_id = $1', [m2])).toEqual([])
    expect(await rows(db, 'select id from public.activities where id = $1', [act])).toEqual([])
    expect(await rows(db, 'select * from public.kudos where activity_id = $1', [act])).toEqual([])
  })

  it('a member who is not the author\'s friend sees the completion and can cheer it; others cannot', async () => {
    expect(await completeShared(rafa, m1)).toBe(true)
    const act = (await rows<{ id: string }>(db, `select id from public.activities where actor_id = $1 and milestone_id = $2`, [rafa, m1]))[0]!.id
    // lu and rafa are not friends; carla is ana's friend but not a member.
    expect(await q(lu, 'select id from public.activities where id = $1', [act])).toEqual([{ id: act }])
    await q(lu, 'insert into public.kudos (activity_id, user_id) values ($1, $2)', [act, lu])
    await q(ana, 'insert into public.kudos (activity_id, user_id) values ($1, $2)', [act, ana])
    expect((await q(lu, 'select user_id from public.kudos where activity_id = $1', [act])).length).toBe(2)
    await expect(q(carla, 'insert into public.kudos (activity_id, user_id) values ($1, $2)', [act, carla])).rejects.toThrow(/row-level security/)
    await expect(q(bruno, 'insert into public.kudos (activity_id, user_id) values ($1, $2)', [act, bruno])).rejects.toThrow(/row-level security/)
    await expect(q(rafa, 'insert into public.kudos (activity_id, user_id) values ($1, $2)', [act, rafa])).rejects.toThrow(/row-level security/)
  })

  it('an accepted collaborator cannot add evidence or files to the owner\'s milestone', async () => {
    for (const owner of [ana, rafa]) {
      await expect(q(rafa, `insert into public.evidences (milestone_id, owner_id, kind, body) values ($1, $2, 'note', 'sneaky')`, [m1, owner]))
        .rejects.toThrow(/row-level security/)
    }
    await expect(q(rafa, `insert into storage.objects (bucket_id, name) values ('evidence', $1)`, [`${ana}/${m1}/proof.pdf`])).rejects.toThrow(/row-level security/)
    expect(await rows(db, 'select count(*)::int as n from public.evidences where milestone_id = $1', [m1])).toEqual([{ n: 0 }])
  })

  it('removal leaves nothing of the member: progress, pending suggestions, feed items, cheers, and a follow of a trail they can no longer see', async () => {
    // rafa follows the private trail while a member (can_view_track lets him).
    await q(rafa, 'insert into public.track_follows (user_id, track_id) values ($1, $2)', [rafa, t])
    const pending = await suggest(rafa, t, 'add_phase', null, null, { title: 'Pending' })
    await q(ana, 'select public.remove_collaborator($1, $2)', [t, rafa])
    expect(await rows(db, 'select * from public.collab_progress where track_id = $1 and user_id = $2', [t, rafa])).toEqual([])
    expect(await rows(db, 'select id from public.track_suggestions where id = $1', [pending])).toEqual([])
    expect(await rows(db, 'select type from public.activities where track_id = $1 and actor_id = $2', [t, rafa])).toEqual([])
    expect(await rows(db, 'select * from public.track_follows where track_id = $1 and user_id = $2', [t, rafa])).toEqual([])
    expect(await rows(db, 'select k.* from public.kudos k join public.activities a on a.id = k.activity_id where a.track_id = $1 and a.actor_id = $2', [t, rafa])).toEqual([])
    // Back to nothing: no write lands for a non-member.
    await expect(suggest(rafa, t, 'add_phase', null, null, { title: 'Back?' })).rejects.toThrow(/trail not found/)
    await expect(completeShared(rafa, m1)).rejects.toThrow(/milestone not found/)
    await expect(q(rafa, 'select public.reopen_shared_milestone($1)', [m1])).rejects.toThrow(/milestone not found/)
  })

  it('a follow survives removal when the trail is still visible to the person', async () => {
    await q(ana, 'update public.tracks set visibility = $1 where id = $2', ['friends', t])
    await invite(ana, t, rafa)
    await respond(rafa, t, true)
    await q(rafa, 'insert into public.track_follows (user_id, track_id) values ($1, $2)', [rafa, t])
    await q(rafa, 'select public.remove_collaborator($1, $2)', [t, rafa])
    expect(await rows(db, 'select user_id from public.track_follows where track_id = $1 and user_id = $2', [t, rafa])).toEqual([{ user_id: rafa }])
    expect(await rows(db, 'select type from public.activities where track_id = $1 and actor_id = $2', [t, rafa])).toEqual([{ type: 'track_followed' }])
    await q(ana, 'delete from public.tracks where id = $1', [t])
  })
})
