// @vitest-environment node
// Sharing a trail or a course with friends (docs/spec-notifications.md, N20+; migration
// 20261211000600_share.sql): only accepted friends, only what each recipient can see (never
// a private title through the notification), dedupe within 24 hours, the hourly limit, the
// friend list of the dialog, AI tokens refused.
import { beforeAll, describe, expect, it } from 'vitest'
import { asAiClient, asUser, createDb, createUser, rows, type Db } from './harness'

let db: Db
let ana: string, rafa: string, bruno: string, carla: string, dora: string
let pub: string, friendsOnly: string, priv: string, course: string, privCourse: string

async function befriend(a: string, b: string, status = 'accepted') {
  await db.query(`insert into public.friendships (requester_id, addressee_id, status, responded_at) values ($1, $2, $3, $4)`, [a, b, status, status === 'accepted' ? new Date().toISOString() : null])
}

async function create(user: string, title: string, visibility = 'private') {
  const r = await asUser(db, user, tx => rows<{ id: string }>(tx, 'select public.create_track($1) as id', [JSON.stringify({
    title, visibility, phases: [{ title: 'Base', milestones: [{ title: 'One' }] }],
  })]))
  return r[0]!.id
}

async function createCourse(user: string, title: string, visibility: string, tracks: string[]) {
  const r = await asUser(db, user, tx => rows<{ id: string }>(tx, 'select public.save_course(null, $1) as id', [JSON.stringify({ title, visibility, emoji: '📚', color: 'sky', track_ids: tracks })]))
  return r[0]!.id
}

const q = (user: string | null, sql: string, params: unknown[] = []) => asUser(db, user, tx => rows(tx, sql, params))
const share = async (user: string, kind: string, id: string, to: string[], message: string | null = null) =>
  ((await q(user, 'select public.share_with_friends($1, $2, $3, $4) as n', [kind, id, to, message]))[0] as { n: number }).n
const shared = (user: string) => q(user, `select kind, actor_id, track_id, track_title, course_id, course_title, hidden, message from public.my_notifications(false, null, null, 50) where kind in ('track_shared', 'course_shared')`)
const targets = (user: string, kind: string, id: string) => q(user, 'select handle, can_see, shared, member from public.share_targets($1, $2)', [kind, id])
const clear = () => db.exec('delete from public.notifications; delete from public.shares;')

beforeAll(async () => {
  db = await createDb()
  ana = await createUser(db, 'ana')
  rafa = await createUser(db, 'rafa')
  bruno = await createUser(db, 'bruno')
  carla = await createUser(db, 'carla')
  dora = await createUser(db, 'dora')
  // ana ↔ rafa, ana ↔ carla, rafa ↔ bruno are friends; dora asked ana (pending).
  await befriend(ana, rafa)
  await befriend(ana, carla)
  await befriend(rafa, bruno)
  await befriend(dora, ana, 'pending')
  pub = await create(ana, 'Public trail', 'public')
  friendsOnly = await create(ana, 'Friends trail', 'friends')
  priv = await create(ana, 'Secret trail', 'private')
  course = await createCourse(ana, 'Friends course', 'friends', [friendsOnly])
  privCourse = await createCourse(ana, 'Secret course', 'private', [priv])
}, 60_000)

describe('sending', () => {
  it('tells each chosen friend, with the message, linking to the trail; nothing for the sender', async () => {
    await clear()
    expect(await share(ana, 'track', pub, [rafa, carla], '  Look at this one  ')).toBe(2)
    expect(await shared(rafa)).toMatchObject([{ kind: 'track_shared', actor_id: ana, track_id: pub, track_title: 'Public trail', hidden: false, message: 'Look at this one' }])
    expect(await shared(carla)).toHaveLength(1)
    expect(await shared(ana)).toEqual([])
  })

  it('a course too', async () => {
    await clear()
    expect(await share(ana, 'course', course, [rafa])).toBe(1)
    expect(await shared(rafa)).toMatchObject([{ kind: 'course_shared', course_id: course, course_title: 'Friends course', message: null }])
  })

  it('only to accepted friends: a pending request or a stranger fails the whole call', async () => {
    await clear()
    await expect(share(ana, 'track', pub, [dora])).rejects.toThrow(/only share with your friends/)
    await expect(share(ana, 'track', pub, [rafa, bruno])).rejects.toThrow(/only share with your friends/)
    expect(await shared(rafa)).toEqual([])
  })

  it('a private trail or course is never told: the recipient cannot see it, so they are skipped', async () => {
    await clear()
    expect(await share(ana, 'track', priv, [rafa])).toBe(0)
    expect(await share(ana, 'course', privCourse, [rafa])).toBe(0)
    expect(await rows(db, `select 1 from public.notifications`)).toEqual([])
  })

  it('only the owner sends what is not public (N26): a non-owner is refused, even to a friend who would see it', async () => {
    await clear()
    // rafa sees ana's friends-only trail and course; carla (his friend for now) is ana's friend too.
    await befriend(rafa, carla)
    await expect(share(rafa, 'track', friendsOnly, [carla])).rejects.toThrow(/only the owner/)
    await expect(share(rafa, 'track', friendsOnly, [bruno])).rejects.toThrow(/only the owner/)
    await expect(share(rafa, 'course', course, [carla])).rejects.toThrow(/only the owner/)
    // A collaborator of a private trail is not its owner either.
    await q(ana, 'select public.invite_collaborator($1, $2)', [priv, rafa])
    await q(rafa, 'select public.respond_collab_invite($1, true)', [priv])
    await expect(share(rafa, 'track', priv, [carla])).rejects.toThrow(/only the owner/)
    expect(await rows(db, 'select 1 from public.notifications where kind in ($1, $2)', ['track_shared', 'course_shared'])).toEqual([])
    expect(await rows(db, 'select 1 from public.shares')).toEqual([])
    // A public trail is anyone's to send.
    expect(await share(rafa, 'track', pub, [bruno, carla])).toBe(2)
    expect(await shared(bruno)).toMatchObject([{ actor_id: rafa, track_title: 'Public trail' }])
    // The owner is unchanged.
    expect(await share(ana, 'track', friendsOnly, [carla])).toBe(1)
    await q(ana, 'select public.remove_collaborator($1, $2)', [priv, rafa])
    await db.query('delete from public.friendships where requester_id = $1 and addressee_id = $2', [rafa, carla])
  })

  it('a collaborator of a private trail can be told about it', async () => {
    await clear()
    await q(ana, 'select public.invite_collaborator($1, $2)', [priv, carla])
    await q(carla, 'select public.respond_collab_invite($1, true)', [priv])
    expect(await share(ana, 'track', priv, [carla, rafa])).toBe(1)
    expect(await shared(carla)).toMatchObject([{ track_title: 'Secret trail' }])
    await q(ana, 'select public.remove_collaborator($1, $2)', [priv, carla])
    // Out of it: the notification stays, the title does not.
    expect(await shared(carla)).toMatchObject([{ track_id: null, track_title: null, hidden: true, message: null }])
  })

  it('a recipient who stops being the owner\'s friend loses the title and the message; back as friends, both come back', async () => {
    await clear()
    expect(await share(ana, 'track', friendsOnly, [carla], 'For you')).toBe(1)
    expect(await shared(carla)).toMatchObject([{ track_title: 'Friends trail', message: 'For you', hidden: false }])
    await db.query('delete from public.friendships where requester_id = $1 and addressee_id = $2', [ana, carla])
    expect(await shared(carla)).toEqual([{ kind: 'track_shared', actor_id: ana, track_id: null, track_title: null, course_id: null, course_title: null, hidden: true, message: null }])
    await befriend(ana, carla)
    expect(await shared(carla)).toMatchObject([{ track_title: 'Friends trail', message: 'For you', hidden: false }])
  })

  it('a course that turns private after a share hides its title and the message', async () => {
    await clear()
    const c = await createCourse(ana, 'Turning course', 'public', [pub])
    expect(await share(ana, 'course', c, [rafa], 'Take this course')).toBe(1)
    expect(await shared(rafa)).toMatchObject([{ course_title: 'Turning course', message: 'Take this course', hidden: false }])
    await db.query(`update public.courses set visibility = 'private' where id = $1`, [c])
    expect(await shared(rafa)).toMatchObject([{ course_id: null, course_title: null, hidden: true, message: null }])
    await db.query(`update public.courses set visibility = 'friends' where id = $1`, [c])
    expect(await shared(rafa)).toMatchObject([{ course_title: 'Turning course', hidden: false }])
  })

  it('an item the sender cannot see is not found', async () => {
    await expect(share(rafa, 'track', priv, [bruno])).rejects.toThrow(/not found/)
    await expect(share(carla, 'course', privCourse, [ana])).rejects.toThrow(/not found/)
  })

  it('the same sender, item and friend within 24 hours tells nothing new; after a day it does', async () => {
    await clear()
    expect(await share(ana, 'track', pub, [rafa])).toBe(1)
    expect(await share(ana, 'track', pub, [rafa, carla])).toBe(1)
    expect(await shared(rafa)).toHaveLength(1)
    await db.query(`update public.shares set created_at = now() - interval '25 hours'`)
    expect(await share(ana, 'track', pub, [rafa])).toBe(1)
    expect(await shared(rafa)).toHaveLength(2)
  })

  it('validates the kind, the list and the message', async () => {
    await expect(share(ana, 'idea', pub, [rafa])).rejects.toThrow(/unknown kind/)
    await expect(share(ana, 'track', pub, [])).rejects.toThrow(/between 1 and 50/)
    await expect(share(ana, 'track', pub, [ana])).rejects.toThrow(/between 1 and 50/)
    await expect(share(ana, 'track', pub, [rafa], 'x'.repeat(281))).rejects.toThrow(/280/)
  })

  it('at most 50 recipients per sender per hour', async () => {
    await clear()
    const many: string[] = []
    for (let i = 0; i < 50; i++) {
      const u = await createUser(db, `fan${i}`)
      await befriend(ana, u)
      many.push(u)
    }
    expect(await share(ana, 'track', pub, many.slice(0, 49))).toBe(49)
    await expect(share(ana, 'track', pub, many.slice(49).concat(rafa))).rejects.toThrow(/too many shares this hour/)
    expect(await share(ana, 'track', pub, [rafa])).toBe(1)
    await expect(share(ana, 'track', pub, [many[49]!])).rejects.toThrow(/too many shares this hour/)
    await db.query(`update public.shares set created_at = now() - interval '61 minutes'`)
    expect(await share(ana, 'track', pub, [many[49]!])).toBe(1)
    await db.query('delete from public.friendships where requester_id = $1 and addressee_id = any($2)', [ana, many])
  })
})

describe('the friend list of the dialog', () => {
  it('lists my friends with can_see, shared and member, and nothing for an item I cannot see', async () => {
    await clear()
    await share(ana, 'track', pub, [rafa])
    expect(await targets(ana, 'track', pub)).toEqual([
      { handle: 'carla', can_see: true, shared: false, member: false },
      { handle: 'rafa', can_see: true, shared: true, member: false },
    ])
    expect(await targets(rafa, 'track', priv)).toEqual([])
    expect(await targets(ana, 'course', privCourse)).toEqual([
      { handle: 'carla', can_see: false, shared: false, member: false },
      { handle: 'rafa', can_see: false, shared: false, member: false },
    ])
  })

  it('a non-owner gets no friend rows for what is not public, and never `member`; the owner still does', async () => {
    // Before N26 this answered which of rafa's friends were ana's friends (an oracle).
    expect(await targets(rafa, 'track', friendsOnly)).toEqual([])
    expect(await targets(rafa, 'course', course)).toEqual([])
    await q(ana, 'select public.invite_collaborator($1, $2)', [priv, rafa])
    await q(rafa, 'select public.respond_collab_invite($1, true)', [priv])
    expect(await targets(rafa, 'track', priv)).toEqual([])
    // A public trail: every friend, all can see, nobody marked as a member, not even its owner or
    // a collaborator (carla, rafa's friend for a moment).
    await q(ana, 'select public.invite_collaborator($1, $2)', [pub, carla])
    await q(carla, 'select public.respond_collab_invite($1, true)', [pub])
    await befriend(rafa, carla)
    expect(await targets(rafa, 'track', pub)).toEqual([
      { handle: 'ana', can_see: true, shared: false, member: false },
      { handle: 'bruno', can_see: true, shared: false, member: false },
      { handle: 'carla', can_see: true, shared: false, member: false },
    ])
    // The owner: collaborators are members.
    expect(await targets(ana, 'track', pub)).toMatchObject([{ handle: 'carla', member: true }, { handle: 'rafa', member: false }])
    expect(await targets(ana, 'track', priv)).toEqual([
      { handle: 'carla', can_see: false, shared: false, member: false },
      { handle: 'rafa', can_see: true, shared: false, member: true },
    ])
    await q(ana, 'select public.remove_collaborator($1, $2)', [priv, rafa])
    await q(ana, 'select public.remove_collaborator($1, $2)', [pub, carla])
    await db.query('delete from public.friendships where requester_id = $1 and addressee_id = $2', [rafa, carla])
  })
})

describe('parity with the read rules', () => {
  it('share_visible_to and the notification read agree with can_view_track and the courses policy, for every person and item', async () => {
    await clear()
    // A mix of states: an accepted and a pending collaborator, a pending friendship (dora → ana),
    // an archived trail (never shared, still readable).
    await q(ana, 'select public.invite_collaborator($1, $2)', [priv, carla])
    await q(carla, 'select public.respond_collab_invite($1, true)', [priv])
    await q(ana, 'select public.invite_collaborator($1, $2)', [friendsOnly, rafa])
    const archived = await create(ana, 'Archived trail', 'public')
    await db.query('update public.tracks set archived_at = now() where id = $1', [archived])
    const people = [ana, rafa, bruno, carla, dora]
    const tracks = (await rows<{ id: string, archived: boolean }>(db, 'select id, archived_at is not null as archived from public.tracks')).filter(t => [pub, friendsOnly, priv, archived].includes(t.id))
    const courses = (await rows<{ id: string }>(db, 'select id from public.courses')).map(c => c.id)
    for (const user of people) {
      for (const t of tracks) {
        await db.query(`insert into public.notifications (recipient_id, kind, actor_id, actor_ids, track_id, group_key) values ($1, 'track_shared', null, '{}', $2, 'parity')`, [user, t.id])
      }
      for (const c of courses) {
        await db.query(`insert into public.notifications (recipient_id, kind, actor_id, actor_ids, course_id, group_key) values ($1, 'course_shared', null, '{}', $2, 'parity')`, [user, c])
      }
    }
    for (const user of people) {
      const read = await shared(user) as { track_id: string | null, course_id: string | null, hidden: boolean }[]
      for (const t of tracks) {
        const canView = ((await q(user, 'select public.can_view_track($1) as ok', [t.id]))[0] as { ok: boolean }).ok
        const visible = (await rows<{ ok: boolean }>(db, `select public.share_visible_to('track', $1, $2) as ok`, [t.id, user]))[0]!.ok
        expect({ user, t: t.id, visible }).toEqual({ user, t: t.id, visible: canView && !t.archived })
        // The notification shows the trail exactly when can_view_track says so.
        expect(read.filter(n => n.track_id === t.id).length).toBe(canView ? 1 : 0)
      }
      for (const c of courses) {
        const policy = (await q(user, 'select id from public.courses where id = $1', [c])).length === 1
        const visible = (await rows<{ ok: boolean }>(db, `select public.share_visible_to('course', $1, $2) as ok`, [c, user]))[0]!.ok
        expect({ user, c, visible }).toEqual({ user, c, visible: policy })
        expect(read.filter(n => n.course_id === c).length).toBe(policy ? 1 : 0)
      }
      // Nothing visible is marked hidden, and every hidden row is one of the invisible ones.
      const hidden = read.filter(n => n.hidden).length
      expect(read.length).toBe(tracks.length + courses.length)
      expect(read.filter(n => n.track_id || n.course_id).length + hidden).toBe(read.length)
    }
    await q(ana, 'select public.remove_collaborator($1, $2)', [priv, carla])
    await q(ana, 'select public.remove_collaborator($1, $2)', [friendsOnly, rafa])
  })
})

describe('access', () => {
  it('anonymous callers cannot call anything; nobody reads or writes the log or calls the helper', async () => {
    await expect(q(null, 'select public.share_with_friends($1, $2, $3, null)', ['track', pub, [rafa]])).rejects.toThrow(/permission denied/)
    await expect(q(null, 'select * from public.share_targets($1, $2)', ['track', pub])).rejects.toThrow(/permission denied/)
    await expect(q(ana, 'select * from public.shares')).rejects.toThrow(/permission denied/)
    await expect(q(ana, `insert into public.shares (sender_id, recipient_id, kind, item_id) values ($1, $2, 'track', $3)`, [ana, rafa, pub])).rejects.toThrow(/permission denied/)
    await expect(q(ana, 'select public.share_visible_to($1, $2, $3)', ['track', priv, rafa])).rejects.toThrow(/permission denied/)
  })

  it('an AI token cannot share, and the restrictive policies say so', async () => {
    await clear()
    await expect(asAiClient(db, ana, 'claude-ai', tx => tx.query('select public.share_with_friends($1, $2, $3, null)', ['track', pub, [rafa]]))).rejects.toThrow(/AI app/)
    await expect(asAiClient(db, ana, 'claude-ai', tx => tx.query('select * from public.share_targets($1, $2)', ['track', pub]))).rejects.toThrow(/AI app/)
    await expect(asAiClient(db, rafa, 'claude-ai', tx => tx.query('select * from public.share_targets($1, $2)', ['track', friendsOnly]))).rejects.toThrow(/AI app/)
    expect(await shared(rafa)).toEqual([])
    const policies = await rows<{ cmd: string, qual: string | null, with_check: string | null }>(db,
      `select cmd, qual, with_check from pg_policies where tablename = 'shares' and permissive = 'RESTRICTIVE' order by cmd`)
    expect(policies.map(p => p.cmd)).toEqual(['DELETE', 'INSERT', 'UPDATE'])
    for (const p of policies) expect(`${p.qual ?? ''} ${p.with_check ?? ''}`).toMatch(/client_id/)
  })

  it('no new function calls set_config', async () => {
    const r = await rows<{ proname: string }>(db, `select p.proname from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prosrc ilike '%set_config%' order by 1`)
    expect(r.map(x => x.proname)).toEqual(['complete_milestone', 'create_track', 'reopen_milestone', 'save_course', 'update_track'])
  })

  it('deleting the course or the trail deletes the notifications about it', async () => {
    await clear()
    const t = await create(ana, 'Gone soon', 'public')
    await share(ana, 'track', t, [rafa])
    await q(ana, 'delete from public.tracks where id = $1', [t])
    expect(await shared(rafa)).toEqual([])
  })
})
