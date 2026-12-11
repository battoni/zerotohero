// @vitest-environment node
// The notification center (docs/spec-notifications.md; migration 20261211000500_notifications.sql).
// Every event writes one notification for the right person only, never for the actor; noisy
// kinds collapse; titles hide when access is lost; the tick's nudges are idempotent and
// bounded; retention and the per-person cap; RLS for other people, anonymous callers and AI
// tokens.
import { beforeAll, describe, expect, it } from 'vitest'
import { asAiClient, asService, asUser, createDb, createUser, rows, type Db } from './harness'

let db: Db
let ana: string, rafa: string, bruno: string, carla: string, dora: string

interface Notif { id: string, kind: string, actor_id: string | null, actor_count: number, track_id: string | null, track_title: string | null, hidden: boolean, subject: string | null, event_count: number, read_at: string | null }

async function befriend(a: string, b: string, status = 'accepted') {
  await db.query(`insert into public.friendships (requester_id, addressee_id, status, responded_at) values ($1, $2, $3, $4)`, [a, b, status, status === 'accepted' ? new Date().toISOString() : null])
}

async function create(user: string, title: string, visibility = 'private', milestones: Record<string, unknown>[] = [{ title: 'One' }, { title: 'Two' }]) {
  const r = await asUser(db, user, tx => rows<{ id: string }>(tx, 'select public.create_track($1) as id', [JSON.stringify({
    title, visibility, phases: [{ title: 'Base', milestones }],
  })]))
  return r[0]!.id
}

const as = <T>(user: string | null, fn: (tx: Db) => Promise<T>) => asUser(db, user, fn)
const q = (user: string | null, sql: string, params: unknown[] = []) => as(user, tx => rows(tx, sql, params))
const list = (user: string, unread = false) => as(user, tx => rows<Notif>(tx, 'select * from public.my_notifications($1, null, null, 50)', [unread]))
const of = async (user: string, kind: string) => (await list(user)).filter(n => n.kind === kind)
const raw = (user: string) => rows<{ kind: string, actor_ids: string[], read_at: string | null, group_key: string }>(db, 'select kind, actor_ids, read_at, group_key from public.notifications where recipient_id = $1 order by updated_at desc', [user])
const unread = async (user: string) => (await q(user, 'select public.notifications_unread() as n'))[0]!.n as number
const milestonesOf = (track: string) => rows<{ id: string, title: string }>(db, 'select m.id, m.title from public.milestones m join public.phases p on p.id = m.phase_id where m.track_id = $1 order by p.position, m.position', [track])
const clear = () => db.query('delete from public.notifications')
const tick = (batch = 500) => asService(db, tx => rows<{ overdue: number, idle: number, removed: number }>(tx, 'select * from public.notifications_tick($1)', [batch]))

beforeAll(async () => {
  db = await createDb()
  ana = await createUser(db, 'ana')
  rafa = await createUser(db, 'rafa')
  bruno = await createUser(db, 'bruno')
  carla = await createUser(db, 'carla')
  dora = await createUser(db, 'dora')
  await befriend(ana, rafa)
  await befriend(ana, carla)
}, 60_000)

describe('friends', () => {
  it('a request goes to the addressee only; accepting tells the requester and reads the request', async () => {
    await clear()
    await q(bruno, `insert into public.friendships (requester_id, addressee_id) values ($1, $2)`, [bruno, dora])
    expect(await of(dora, 'friend_request')).toMatchObject([{ actor_id: bruno, read_at: null }])
    expect(await raw(bruno)).toEqual([])
    await q(dora, `update public.friendships set status = 'accepted', responded_at = now() where requester_id = $1 and addressee_id = $2`, [bruno, dora])
    expect(await of(bruno, 'friend_accepted')).toMatchObject([{ actor_id: dora }])
    expect((await of(dora, 'friend_request'))[0]!.read_at).not.toBeNull()
    expect(await of(dora, 'friend_accepted')).toEqual([])
  })

  it('a request cancelled or declined while pending takes its notification with it', async () => {
    await clear()
    await q(carla, `insert into public.friendships (requester_id, addressee_id) values ($1, $2)`, [carla, bruno])
    expect(await of(bruno, 'friend_request')).toHaveLength(1)
    await q(carla, 'delete from public.friendships where requester_id = $1 and addressee_id = $2', [carla, bruno])
    expect(await of(bruno, 'friend_request')).toEqual([])
  })
})

describe('cheers, follows and copies', () => {
  it('cheers go to whoever did the activity, never to the one cheering, and collapse within an hour', async () => {
    await clear()
    const t = await create(ana, 'Cheered trail', 'friends')
    const [m] = await milestonesOf(t)
    await q(ana, 'select public.complete_milestone($1, null, null, null)', [m!.id])
    const [act] = await rows<{ id: string }>(db, `select id from public.activities where milestone_id = $1 and type = 'milestone_completed'`, [m!.id])
    await q(rafa, 'insert into public.kudos (activity_id, user_id) values ($1, $2)', [act!.id, rafa])
    await q(carla, 'insert into public.kudos (activity_id, user_id) values ($1, $2)', [act!.id, carla])
    const k = await of(ana, 'kudos')
    expect(k).toHaveLength(1)
    expect(k[0]).toMatchObject({ actor_id: carla, actor_count: 2, track_title: 'Cheered trail', subject: 'One' })
    expect(await raw(rafa)).toEqual([])
    expect(await raw(carla)).toEqual([])
    // Taking a cheer back takes the actor out; nobody left, the row goes.
    await q(carla, 'delete from public.kudos where activity_id = $1 and user_id = $2', [act!.id, carla])
    expect(await of(ana, 'kudos')).toMatchObject([{ actor_id: rafa, actor_count: 1 }])
    await q(rafa, 'delete from public.kudos where activity_id = $1 and user_id = $2', [act!.id, rafa])
    expect(await of(ana, 'kudos')).toEqual([])
  })

  it('a cheer after the hour starts a new row; the same person again inside it changes nothing', async () => {
    await clear()
    const t = await create(ana, 'Hourly', 'friends')
    const [m] = await milestonesOf(t)
    await q(ana, 'select public.complete_milestone($1, null, null, null)', [m!.id])
    const [act] = await rows<{ id: string }>(db, `select id from public.activities where milestone_id = $1 and type = 'milestone_completed'`, [m!.id])
    await q(rafa, 'insert into public.kudos (activity_id, user_id) values ($1, $2)', [act!.id, rafa])
    await q(ana, 'select public.mark_notifications_read(null)')
    // Rafa takes it back and gives it again: back in quietly, still read (one row, N28).
    await q(rafa, 'delete from public.kudos where activity_id = $1 and user_id = $2', [act!.id, rafa])
    await q(rafa, 'insert into public.kudos (activity_id, user_id) values ($1, $2)', [act!.id, rafa])
    expect(await of(ana, 'kudos')).toHaveLength(1)
    await db.query(`update public.notifications set created_at = now() - interval '2 hours' where recipient_id = $1`, [ana])
    await q(carla, 'insert into public.kudos (activity_id, user_id) values ($1, $2)', [act!.id, carla])
    expect(await of(ana, 'kudos')).toHaveLength(2)
  })

  it('a follow tells the owner (collapsing per trail); an unfollow takes it back; following your own trail is silent', async () => {
    await clear()
    const t = await create(ana, 'Followed', 'public')
    await q(rafa, 'insert into public.track_follows (user_id, track_id) values ($1, $2)', [rafa, t])
    await q(dora, 'insert into public.track_follows (user_id, track_id) values ($1, $2)', [dora, t])
    await q(ana, 'insert into public.track_follows (user_id, track_id) values ($1, $2)', [ana, t])
    expect(await of(ana, 'track_followed')).toMatchObject([{ actor_id: dora, actor_count: 2 }])
    await q(dora, 'delete from public.track_follows where user_id = $1 and track_id = $2', [dora, t])
    expect(await of(ana, 'track_followed')).toMatchObject([{ actor_id: rafa, actor_count: 1 }])
  })

  it('a copy tells the source owner once per person; copying your own trail is silent', async () => {
    await clear()
    const t = await create(ana, 'Template', 'public')
    await q(dora, 'select public.copy_track($1)', [t])
    await q(dora, 'select public.copy_track($1)', [t])
    await q(ana, 'select public.copy_track($1)', [t])
    await q(bruno, 'select public.copy_track($1)', [t])
    const c = await of(ana, 'track_copied')
    expect(c).toHaveLength(1)
    expect(c[0]).toMatchObject({ actor_id: bruno, actor_count: 2, track_title: 'Template' })
    await db.query(`update public.notifications set created_at = now() - interval '2 hours'`)
    await q(dora, 'select public.copy_track($1)', [t])
    expect(await of(ana, 'track_copied')).toHaveLength(1)
  })
})

describe('collaboration', () => {
  it('an invite goes to the friend with its title even on a private trail; a declined invite takes it back', async () => {
    await clear()
    const t = await create(ana, 'Secret plan')
    await q(ana, 'select public.invite_collaborator($1, $2)', [t, rafa])
    expect(await of(rafa, 'collab_invite')).toMatchObject([{ actor_id: ana, track_title: 'Secret plan', hidden: false }])
    expect(await raw(ana)).toEqual([])
    await q(rafa, 'select public.respond_collab_invite($1, false)', [t])
    expect(await of(rafa, 'collab_invite')).toEqual([])
  })

  it('accepting an invite reads it and tells nobody else; removal later hides the private title', async () => {
    await clear()
    const t = await create(ana, 'Private together')
    await q(ana, 'select public.invite_collaborator($1, $2)', [t, rafa])
    await q(rafa, 'select public.respond_collab_invite($1, true)', [t])
    const [n] = await of(rafa, 'collab_invite')
    expect(n!.read_at).not.toBeNull()
    expect(await of(rafa, 'join_accepted')).toEqual([])
    expect(await raw(ana)).toEqual([])
    await q(ana, 'select public.remove_collaborator($1, $2)', [t, rafa])
    expect(await of(rafa, 'collab_invite')).toMatchObject([{ track_id: null, track_title: null, hidden: true }])
  })

  it('a suggestion tells the owner; deciding reads it and tells the author, accepted or declined', async () => {
    await clear()
    const t = await create(ana, 'Suggested')
    await q(ana, 'select public.invite_collaborator($1, $2)', [t, rafa])
    await q(rafa, 'select public.respond_collab_invite($1, true)', [t])
    const [phase] = await rows<{ id: string }>(db, 'select id from public.phases where track_id = $1', [t])
    const mk = async (title: string) => (await q(rafa, 'select public.suggest_change($1, $2, $3, null, $4, null) as id', [t, 'add_milestone', phase!.id, JSON.stringify({ title })]))[0]!.id as string
    const s1 = await mk('Idea one')
    const s2 = await mk('Idea two')
    expect(await of(ana, 'suggestion_received')).toHaveLength(2)
    expect((await of(ana, 'suggestion_received')).map(n => n.subject).sort()).toEqual(['Idea one', 'Idea two'])
    await q(ana, 'select public.decide_suggestion($1, true, null)', [s1])
    await q(ana, 'select public.decide_suggestion($1, false, null)', [s2])
    expect(await of(rafa, 'suggestion_accepted')).toMatchObject([{ actor_id: ana, subject: 'Idea one' }])
    expect(await of(rafa, 'suggestion_declined')).toMatchObject([{ actor_id: ana, subject: 'Idea two' }])
    expect((await of(ana, 'suggestion_received')).every(n => n.read_at !== null)).toBe(true)
    // A withdrawn suggestion takes its notification with it.
    const s3 = await mk('Idea three')
    await q(rafa, 'select public.withdraw_suggestion($1)', [s3])
    expect((await of(ana, 'suggestion_received')).map(n => n.subject)).not.toContain('Idea three')
  })

  it("a collaborator's completions tell the owner, collapsing into a count; the owner's own are silent", async () => {
    await clear()
    const t = await create(ana, 'Studying together')
    await q(ana, 'select public.invite_collaborator($1, $2)', [t, carla])
    await q(carla, 'select public.respond_collab_invite($1, true)', [t])
    const [m1, m2] = await milestonesOf(t)
    await q(carla, 'select public.complete_shared_milestone($1, null, null, null)', [m1!.id])
    await q(carla, 'select public.complete_shared_milestone($1, null, null, null)', [m2!.id])
    await q(ana, 'select public.complete_milestone($1, null, null, null)', [m1!.id])
    const c = await of(ana, 'collab_milestone')
    expect(c).toMatchObject([{ actor_id: carla, event_count: 2, subject: 'Two' }])
    expect((await raw(carla)).map(n => n.kind)).toEqual(['collab_invite'])
  })
})

describe('requests to join', () => {
  it('a request tells the owner; withdrawing deletes it; accepting tells the person and reads it', async () => {
    await clear()
    const t = await create(ana, 'Open door', 'public')
    await q(dora, 'select public.ask_to_join($1)', [t])
    expect(await of(ana, 'join_request')).toMatchObject([{ actor_id: dora, read_at: null }])
    await q(dora, 'select public.withdraw_join_request($1)', [t])
    expect(await of(ana, 'join_request')).toEqual([])
    await q(dora, 'select public.ask_to_join($1)', [t])
    expect(await of(ana, 'join_request')).toHaveLength(1)
    await q(ana, 'select public.decide_join_request($1, $2, true)', [t, dora])
    expect(await of(dora, 'join_accepted')).toMatchObject([{ actor_id: ana, track_title: 'Open door' }])
    expect((await of(ana, 'join_request'))[0]!.read_at).not.toBeNull()
    expect(await of(ana, 'join_accepted')).toEqual([])
  })

  it('a decline is never told to the person (J5), and asking again inside 30 days tells the owner nothing', async () => {
    await clear()
    const t = await create(ana, 'Closed door', 'public')
    await q(bruno, 'select public.ask_to_join($1)', [t])
    await q(ana, 'select public.decide_join_request($1, $2, false)', [t, bruno])
    expect(await raw(bruno)).toEqual([])
    expect((await of(ana, 'join_request'))[0]!.read_at).not.toBeNull()
    await q(bruno, 'select public.withdraw_join_request($1)', [t])
    await q(bruno, 'select public.ask_to_join($1)', [t])
    expect(await raw(bruno)).toEqual([])
    expect(await of(ana, 'join_request')).toHaveLength(1)
    expect(await unread(ana)).toBe(0)
  })
})

describe('privacy', () => {
  it('a trail that turns private hides its title from someone who no longer sees it, and comes back when visible', async () => {
    await clear()
    const t = await create(ana, 'Public then private', 'public')
    await q(dora, 'insert into public.track_follows (user_id, track_id) values ($1, $2)', [dora, t])
    // Dora gets nothing about Ana's trail, so make her the recipient of a kudos on her own follow activity.
    const [act] = await rows<{ id: string }>(db, `select id from public.activities where actor_id = $1 and track_id = $2 and type = 'track_followed'`, [dora, t])
    await db.query('insert into public.kudos (activity_id, user_id) values ($1, $2)', [act!.id, bruno])
    expect(await of(dora, 'kudos')).toMatchObject([{ track_title: 'Public then private', hidden: false }])
    await db.query(`update public.tracks set visibility = 'private' where id = $1`, [t])
    expect(await of(dora, 'kudos')).toMatchObject([{ track_id: null, track_title: null, subject: null, hidden: true }])
    await db.query(`update public.tracks set visibility = 'public' where id = $1`, [t])
    expect(await of(dora, 'kudos')).toMatchObject([{ track_title: 'Public then private', hidden: false }])
  })

  it('deleting the trail deletes what was about it', async () => {
    await clear()
    const t = await create(ana, 'Short lived', 'public')
    await q(rafa, 'insert into public.track_follows (user_id, track_id) values ($1, $2)', [rafa, t])
    expect(await of(ana, 'track_followed')).toHaveLength(1)
    await q(ana, 'delete from public.tracks where id = $1', [t])
    expect(await of(ana, 'track_followed')).toEqual([])
  })
})

describe('reading and marking read', () => {
  it('pages by (at, id), filters unread, counts unread and marks some or all read', async () => {
    await clear()
    const t = await create(ana, 'Busy', 'public')
    for (const u of [rafa, bruno, carla, dora]) {
      await db.query(`insert into public.notifications (recipient_id, kind, actor_id, actor_ids, track_id, group_key) values ($1, 'track_followed', $2, array[$2]::uuid[], $3, $4)`, [ana, u, t, `t:${u}`])
    }
    expect(await unread(ana)).toBe(4)
    const page1 = await as(ana, tx => rows<Notif & { at: string }>(tx, 'select * from public.my_notifications(false, null, null, 2)'))
    expect(page1).toHaveLength(2)
    const last = page1.at(-1)!
    const page2 = await as(ana, tx => rows<Notif>(tx, 'select * from public.my_notifications(false, $1, $2, 2)', [last.at, last.id]))
    expect(page2).toHaveLength(2)
    expect(new Set([...page1, ...page2].map(n => n.id)).size).toBe(4)
    expect(await q(ana, 'select public.mark_notifications_read($1) as n', [[page1[0]!.id]])).toEqual([{ n: 1 }])
    expect(await list(ana, true)).toHaveLength(3)
    expect(await q(ana, 'select public.mark_notifications_read(null) as n')).toEqual([{ n: 3 }])
    expect(await unread(ana)).toBe(0)
    await expect(q(ana, 'select public.mark_notifications_read($1)', [Array.from({ length: 101 }, () => page1[0]!.id)])).rejects.toThrow(/at most 100/)
  })

  it('the unread count stops at 100', async () => {
    await clear()
    await db.query(`insert into public.notifications (recipient_id, kind, group_key) select $1, 'trail_stale', 'x' || g from generate_series(1, 120) g`, [rafa])
    expect(await unread(rafa)).toBe(100)
  })
})

describe('RLS', () => {
  it('other people read nothing and mark nothing; anonymous callers cannot call anything', async () => {
    await clear()
    await db.query(`insert into public.notifications (recipient_id, kind, group_key) values ($1, 'trail_stale', 'x')`, [ana])
    expect(await q(rafa, 'select * from public.notifications')).toEqual([])
    expect(await list(rafa)).toEqual([])
    expect(await q(rafa, 'select public.mark_notifications_read(null) as n')).toEqual([{ n: 0 }])
    expect(await unread(ana)).toBe(1)
    expect(await q(ana, 'select kind from public.notifications')).toEqual([{ kind: 'trail_stale' }])
    await expect(q(null, 'select * from public.notifications')).rejects.toThrow(/permission denied/)
    await expect(q(null, 'select * from public.my_notifications()')).rejects.toThrow(/permission denied/)
    await expect(q(null, 'select public.notifications_unread()')).rejects.toThrow(/permission denied/)
    await expect(q(null, 'select public.mark_notifications_read(null)')).rejects.toThrow(/permission denied/)
  })

  it('nobody writes directly, nor calls the helpers or the tick', async () => {
    await expect(q(ana, `insert into public.notifications (recipient_id, kind, group_key) values ($1, 'trail_stale', 'y')`, [ana])).rejects.toThrow(/permission denied/)
    await expect(q(ana, 'update public.notifications set read_at = now()')).rejects.toThrow(/permission denied/)
    await expect(q(ana, 'delete from public.notifications')).rejects.toThrow(/permission denied/)
    await expect(q(ana, `select public.notify($1, 'kudos', $2, 'g', null)`, [rafa, ana])).rejects.toThrow(/permission denied/)
    await expect(q(ana, `select public.notify_retract('kudos', 'g', $1)`, [ana])).rejects.toThrow(/permission denied/)
    await expect(q(ana, 'select * from public.notifications_tick(10)')).rejects.toThrow(/permission denied/)
  })

  it('an AI token reads, but never marks read nor writes, even with the write opened up', async () => {
    await clear()
    await db.query(`insert into public.notifications (recipient_id, kind, group_key) values ($1, 'trail_stale', 'x')`, [ana])
    const asAi = <T>(fn: (tx: Db) => Promise<T>) => asAiClient(db, ana, 'claude-ai', fn)
    expect(await asAi(tx => rows(tx, 'select kind from public.my_notifications()'))).toEqual([{ kind: 'trail_stale' }])
    expect(await asAi(tx => rows(tx, 'select public.notifications_unread() as n'))).toEqual([{ n: 1 }])
    await expect(asAi(tx => tx.query('select public.mark_notifications_read(null)'))).rejects.toThrow(/AI app/)
    // Open the write for a moment (rolled back): the person writes, the AI token does not.
    await db.exec('begin')
    try {
      await db.exec('grant insert, update, delete on public.notifications to authenticated')
      await db.exec(`create policy "tmp all" on public.notifications for all to authenticated using (recipient_id = (select auth.uid())) with check (recipient_id = (select auth.uid()))`)
      await db.query(`select set_config('request.jwt.claim.sub', $1, true)`, [ana])
      await db.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ sub: ana, client_id: 'claude-ai' })])
      await db.exec('set local role authenticated')
      await db.exec('savepoint ins')
      await expect(db.query(`insert into public.notifications (recipient_id, kind, group_key) values ($1, 'trail_stale', 'z')`, [ana])).rejects.toThrow(/row-level security/)
      await db.exec('rollback to savepoint ins')
      const upd = await db.query('update public.notifications set read_at = now()')
      expect(upd.affectedRows).toBe(0)
      const del = await db.query('delete from public.notifications')
      expect(del.affectedRows).toBe(0)
      await db.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ sub: ana })])
      const own = await db.query('update public.notifications set read_at = now()')
      expect(own.affectedRows).toBe(1)
    }
    finally {
      await db.exec('rollback')
    }
    const policies = await rows<{ cmd: string, qual: string | null, with_check: string | null }>(db,
      `select cmd, qual, with_check from pg_policies where tablename = 'notifications' and permissive = 'RESTRICTIVE' order by cmd`)
    expect(policies.map(p => p.cmd)).toEqual(['DELETE', 'INSERT', 'UPDATE'])
    for (const p of policies) expect(`${p.qual ?? ''} ${p.with_check ?? ''}`).toMatch(/client_id/)
  })

  it('no new function calls set_config (the five of ai-token-guard stay five)', async () => {
    const r = await rows<{ proname: string }>(db, `select p.proname from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prosrc ilike '%set_config%' order by 1`)
    expect(r.map(x => x.proname)).toEqual(['complete_milestone', 'create_track', 'reopen_milestone', 'save_course', 'update_track'])
  })
})

describe('the tick', () => {
  it('nudges an overdue milestone once per due date, only for open milestones of active trails, bounded by the batch', async () => {
    await clear()
    const past = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10)
    const t = await create(rafa, 'Deadlines', 'private', [
      { title: 'Late A', due_date: past(2) },
      { title: 'Late B', due_date: past(3) },
      { title: 'Done late', due_date: past(2), completed_at: new Date().toISOString() },
      { title: 'Ancient', due_date: past(40) },
      { title: 'Today', due_date: past(0) },
    ])
    const archived = await create(rafa, 'Archived', 'private', [{ title: 'Late archived', due_date: past(2) }])
    await db.query('update public.tracks set archived_at = now() where id = $1', [archived])
    expect((await tick(1))[0]).toMatchObject({ overdue: 1 })
    expect((await tick())[0]).toMatchObject({ overdue: 1 })
    expect((await tick())[0]).toMatchObject({ overdue: 0 })
    const o = await of(rafa, 'milestone_overdue')
    expect(o.map(n => n.subject).sort()).toEqual(['Late A', 'Late B'])
    expect(o.every(n => n.actor_id === null && n.track_title === 'Deadlines')).toBe(true)
    // A new due date that passes again nudges again, once.
    const [lateA] = (await milestonesOf(t)).filter(m => m.title === 'Late A')
    await db.query('update public.milestones set due_date = $1 where id = $2', [past(1), lateA!.id])
    expect((await tick())[0]).toMatchObject({ overdue: 1 })
    expect((await tick())[0]).toMatchObject({ overdue: 0 })
  })

  it('nudges an idle trail at most once every 14 days', async () => {
    await clear()
    const idle = await create(bruno, 'Idle', 'private')
    const fresh = await create(bruno, 'Fresh', 'private')
    const done = await create(bruno, 'Done', 'private', [{ title: 'Only', completed_at: new Date(Date.now() - 30 * 86_400_000).toISOString() }])
    const busy = await create(bruno, 'Busy idle', 'private')
    await db.query(`update public.tracks set created_at = now() - interval '30 days' where id = any($1)`, [[idle, done, busy]])
    const [m] = await milestonesOf(busy)
    await db.query(`update public.milestones set completed_at = now() - interval '3 days' where id = $1`, [m!.id])
    expect((await tick())[0]).toMatchObject({ idle: 1 })
    expect((await tick())[0]).toMatchObject({ idle: 0 })
    expect((await of(bruno, 'trail_stale')).map(n => n.track_title)).toEqual(['Idle'])
    expect(fresh).toBeTruthy()
    await db.query(`update public.notifications set created_at = now() - interval '15 days' where kind = 'trail_stale'`)
    expect((await tick())[0]).toMatchObject({ idle: 1 })
  })

  it('removes read ones after 90 days, anything after a year, and keeps each person\'s newest 500', async () => {
    await clear()
    await db.query(`insert into public.notifications (recipient_id, kind, group_key, read_at, updated_at) values
      ($1, 'trail_stale', 'old-read', now() - interval '91 days', now() - interval '91 days'),
      ($1, 'trail_stale', 'old-unread', null, now() - interval '91 days'),
      ($1, 'trail_stale', 'ancient', null, now() - interval '366 days'),
      ($1, 'trail_stale', 'recent-read', now(), now() - interval '10 days')`, [carla])
    await db.query(`insert into public.notifications (recipient_id, kind, group_key, updated_at) select $1, 'trail_stale', 'n' || g, now() - g * interval '1 minute' from generate_series(1, 505) g`, [dora])
    const [r] = await tick()
    expect(r!.removed).toBe(2 + 5)
    expect((await raw(carla)).map(n => n.group_key).sort()).toEqual(['old-unread', 'recent-read'])
    const left = await rows<{ n: number }>(db, 'select count(*)::int as n from public.notifications where recipient_id = $1', [dora])
    expect(left).toEqual([{ n: 500 }])
    expect(await rows(db, `select 1 from public.notifications where recipient_id = $1 and group_key in ('n501','n505')`, [dora])).toEqual([])
  })
})

// Review fixes (20261211000700_notifications_fixes.sql, N27-N30).
describe('a state that ends and begins again is told again (N27)', () => {
  it('a re-invite after removal resurfaces the read invite', async () => {
    await clear()
    const t = await create(ana, 'Invite twice')
    await q(ana, 'select public.invite_collaborator($1, $2)', [t, rafa])
    await q(rafa, 'select public.respond_collab_invite($1, true)', [t])
    await q(ana, 'select public.remove_collaborator($1, $2)', [t, rafa])
    expect(await unread(rafa)).toBe(0)
    await q(ana, 'select public.invite_collaborator($1, $2)', [t, rafa])
    expect(await of(rafa, 'collab_invite')).toMatchObject([{ actor_id: ana, track_title: 'Invite twice', read_at: null }])
    expect(await unread(rafa)).toBe(1)
  })

  it('a friend request after an unfriend resurfaces, and so does the accept', async () => {
    await clear()
    await q(bruno, `insert into public.friendships (requester_id, addressee_id) values ($1, $2)`, [bruno, carla])
    await q(carla, `update public.friendships set status = 'accepted', responded_at = now() where requester_id = $1 and addressee_id = $2`, [bruno, carla])
    await q(bruno, 'select public.mark_notifications_read(null)')
    await q(carla, 'delete from public.friendships where requester_id = $1 and addressee_id = $2', [bruno, carla])
    expect(await unread(carla)).toBe(0)
    await q(bruno, `insert into public.friendships (requester_id, addressee_id) values ($1, $2)`, [bruno, carla])
    expect(await of(carla, 'friend_request')).toMatchObject([{ actor_id: bruno, read_at: null }])
    await q(carla, `update public.friendships set status = 'accepted', responded_at = now() where requester_id = $1 and addressee_id = $2`, [bruno, carla])
    expect(await of(bruno, 'friend_accepted')).toMatchObject([{ actor_id: carla, read_at: null }])
    await q(carla, 'delete from public.friendships where requester_id = $1 and addressee_id = $2', [bruno, carla])
  })

  it('a request to join after removal, and its accept, are told again', async () => {
    await clear()
    const t = await create(ana, 'Door again', 'public')
    await q(dora, 'select public.ask_to_join($1)', [t])
    await q(ana, 'select public.decide_join_request($1, $2, true)', [t, dora])
    await q(dora, 'select public.mark_notifications_read(null)')
    await q(ana, 'select public.remove_collaborator($1, $2)', [t, dora])
    expect(await unread(ana)).toBe(0)
    await q(dora, 'select public.ask_to_join($1)', [t])
    expect(await of(ana, 'join_request')).toMatchObject([{ actor_id: dora, read_at: null }])
    await q(ana, 'select public.decide_join_request($1, $2, true)', [t, dora])
    expect(await of(dora, 'join_accepted')).toMatchObject([{ actor_id: ana, read_at: null }])
    expect(await unread(dora)).toBe(1)
  })

  it('the additive kinds still ignore the same actor again', async () => {
    await clear()
    const t = await create(ana, 'Copy twice', 'public')
    await q(dora, 'select public.copy_track($1)', [t])
    await q(ana, 'select public.mark_notifications_read(null)')
    // A second "first copy" by the same person (the first one deleted) inside the hour is not news.
    await db.query('delete from public.tracks where owner_id = $1 and source_track_id = $2', [dora, t])
    await q(dora, 'select public.copy_track($1)', [t])
    expect(await unread(ana)).toBe(0)
  })
})

describe('undo and redo is not news (N28)', () => {
  async function activityOf(owner: string, title: string) {
    const t = await create(owner, title, 'friends')
    const [m] = await milestonesOf(t)
    await q(owner, 'select public.complete_milestone($1, null, null, null)', [m!.id])
    return (await rows<{ id: string }>(db, `select id from public.activities where milestone_id = $1 and type = 'milestone_completed'`, [m!.id]))[0]!.id
  }
  const kudosRows = () => rows<{ id: string, updated_at: string, read_at: string | null, actor_ids: string[] }>(db, `select id, updated_at, read_at, actor_ids from public.notifications where kind = 'kudos' and recipient_id = $1`, [ana])

  it('cheer, take back, cheer again: one row, as it was (read stays read, unread stays unread)', async () => {
    await clear()
    const act = await activityOf(ana, 'Cheer undo')
    await q(rafa, 'insert into public.kudos (activity_id, user_id) values ($1, $2)', [act, rafa])
    const [before] = await kudosRows()
    await q(ana, 'select public.mark_notifications_read(null)')
    await q(rafa, 'delete from public.kudos where activity_id = $1 and user_id = $2', [act, rafa])
    expect(await of(ana, 'kudos')).toEqual([])
    await q(rafa, 'insert into public.kudos (activity_id, user_id) values ($1, $2)', [act, rafa])
    const k = await kudosRows()
    expect(k).toHaveLength(1)
    expect(k[0]).toMatchObject({ id: before!.id, actor_ids: [rafa] })
    expect(k[0]!.read_at).not.toBeNull()
    expect(new Date(k[0]!.updated_at).getTime()).toBe(new Date(before!.updated_at).getTime())
    expect(await unread(ana)).toBe(0)
    // Someone new is news; their own undo and redo is not news twice.
    await q(carla, 'insert into public.kudos (activity_id, user_id) values ($1, $2)', [act, carla])
    expect(await unread(ana)).toBe(1)
    await q(carla, 'delete from public.kudos where activity_id = $1 and user_id = $2', [act, carla])
    await q(carla, 'insert into public.kudos (activity_id, user_id) values ($1, $2)', [act, carla])
    expect(await unread(ana)).toBe(1)
    expect(await of(ana, 'kudos')).toMatchObject([{ actor_count: 2 }])
  })

  it('follow, unfollow, follow: the bell does not ring again; after the window it does', async () => {
    await clear()
    const t = await create(ana, 'Follow undo', 'public')
    await q(rafa, 'insert into public.track_follows (user_id, track_id) values ($1, $2)', [rafa, t])
    await q(ana, 'select public.mark_notifications_read(null)')
    for (let i = 0; i < 3; i++) {
      await q(rafa, 'delete from public.track_follows where user_id = $1 and track_id = $2', [rafa, t])
      await q(rafa, 'insert into public.track_follows (user_id, track_id) values ($1, $2)', [rafa, t])
    }
    expect(await unread(ana)).toBe(0)
    expect(await of(ana, 'track_followed')).toMatchObject([{ actor_id: rafa, actor_count: 1 }])
    // Taken back more than an hour ago: a fresh follow is news again.
    await q(rafa, 'delete from public.track_follows where user_id = $1 and track_id = $2', [rafa, t])
    await db.query(`update public.notification_retractions set retracted_at = now() - interval '2 hours'`)
    await db.query(`update public.notifications set created_at = now() - interval '2 hours' where recipient_id = $1`, [ana])
    await q(rafa, 'insert into public.track_follows (user_id, track_id) values ($1, $2)', [rafa, t])
    expect(await unread(ana)).toBe(1)
  })

  it('nobody reads or writes the retraction log', async () => {
    await expect(q(ana, 'select * from public.notification_retractions')).rejects.toThrow(/permission denied/)
    await expect(q(ana, 'delete from public.notification_retractions')).rejects.toThrow(/permission denied/)
    const policies = await rows<{ cmd: string }>(db, `select cmd from pg_policies where tablename = 'notification_retractions' and permissive = 'RESTRICTIVE' order by cmd`)
    expect(policies.map(p => p.cmd)).toEqual(['DELETE', 'INSERT', 'UPDATE'])
  })
})

describe('deletes keep collapsed rows right (N29)', () => {
  it('a deleted profile leaves the rows it acted in; a row left with nobody goes; its cheers do not break the delete', async () => {
    await clear()
    const t = await create(ana, 'Fans', 'public')
    const [m] = await milestonesOf(t)
    await q(ana, 'select public.complete_milestone($1, null, null, null)', [m!.id])
    const [act] = await rows<{ id: string }>(db, `select id from public.activities where milestone_id = $1 and type = 'milestone_completed'`, [m!.id])
    const gone = await createUser(db, 'gone')
    const alone = await createUser(db, 'alone')
    await q(rafa, 'insert into public.track_follows (user_id, track_id) values ($1, $2)', [rafa, t])
    await q(gone, 'insert into public.track_follows (user_id, track_id) values ($1, $2)', [gone, t])
    await db.query('insert into public.kudos (activity_id, user_id) values ($1, $2)', [act!.id, alone])
    expect(await of(ana, 'track_followed')).toMatchObject([{ actor_id: gone, actor_count: 2 }])
    await db.query('delete from auth.users where id = $1', [gone])
    expect(await of(ana, 'track_followed')).toMatchObject([{ actor_id: rafa, actor_count: 1 }])
    expect(await of(ana, 'kudos')).toMatchObject([{ actor_id: alone, actor_count: 1 }])
    await db.query('delete from auth.users where id = $1', [alone])
    expect(await rows(db, `select 1 from public.notifications where kind = 'kudos' and recipient_id = $1`, [ana])).toEqual([])
    expect(await rows(db, 'select 1 from public.notification_retractions where actor_id = any($1)', [[gone, alone]])).toEqual([])
  })

  it('the prune also works without the cascades of the event tables (a row only the profile trigger sees)', async () => {
    await clear()
    const ghost = await createUser(db, 'ghost')
    await db.query(`insert into public.notifications (recipient_id, kind, actor_id, actor_ids, group_key) values
      ($1, 'track_followed', $2, array[$2, $3]::uuid[], 'a'), ($1, 'track_followed', $2, array[$2]::uuid[], 'b')`, [ana, ghost, rafa])
    await db.query('delete from auth.users where id = $1', [ghost])
    expect(await raw(ana)).toMatchObject([{ group_key: 'a', actor_ids: [rafa] }])
    expect((await of(ana, 'track_followed'))[0]).toMatchObject({ actor_id: rafa, actor_count: 1 })
  })

  it('a deleted milestone keeps a collaborator\'s count and drops only its overdue nudge', async () => {
    await clear()
    const past = new Date(Date.now() - 2 * 86_400_000).toISOString().slice(0, 10)
    const t = await create(ana, 'Pruned', 'private', [{ title: 'One' }, { title: 'Two' }, { title: 'Late', due_date: past }])
    await q(ana, 'select public.invite_collaborator($1, $2)', [t, carla])
    await q(carla, 'select public.respond_collab_invite($1, true)', [t])
    const [m1, m2, late] = await milestonesOf(t)
    await q(carla, 'select public.complete_shared_milestone($1, null, null, null)', [m1!.id])
    await q(carla, 'select public.complete_shared_milestone($1, null, null, null)', [m2!.id])
    await tick()
    expect(await of(ana, 'milestone_overdue')).toHaveLength(1)
    await db.query('delete from public.milestones where id = any($1)', [[m2!.id, late!.id]])
    expect(await of(ana, 'collab_milestone')).toMatchObject([{ actor_id: carla, event_count: 2, subject: null }])
    expect(await of(ana, 'milestone_overdue')).toEqual([])
  })
})

describe('the tick prunes the logs (N30)', () => {
  it('shares older than 2 days and retractions older than a day go; newer ones stay', async () => {
    await clear()
    await db.exec('delete from public.shares; delete from public.notification_retractions;')
    const t = await create(ana, 'Logs', 'public')
    await db.query(`insert into public.shares (sender_id, recipient_id, kind, item_id, created_at) values
      ($1, $2, 'track', $3, now() - interval '3 days'), ($1, $2, 'track', $3, now() - interval '1 day')`, [ana, rafa, t])
    await db.query(`insert into public.notification_retractions (recipient_id, kind, group_key, actor_id, notification_id, row_created_at, row_updated_at, retracted_at) values
      ($1, 'kudos', 'old', $2, gen_random_uuid(), now(), now(), now() - interval '2 days'),
      ($1, 'kudos', 'new', $2, gen_random_uuid(), now(), now(), now() - interval '1 hour')`, [ana, rafa])
    expect((await tick())[0]).toMatchObject({ removed: 0 })
    expect(await rows(db, 'select count(*)::int as n from public.shares')).toEqual([{ n: 1 }])
    expect(await rows(db, 'select group_key from public.notification_retractions')).toEqual([{ group_key: 'new' }])
  })
})
