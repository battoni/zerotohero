// @vitest-environment node
// The shared-link choice screen for courses (docs/spec-join.md, "Cursos"; migration
// 20261211000900_course_join.sql): follow a course (and its visible trails, the trails added
// later, the unfollow rule), use it as a template (only visible trails, the original
// untouched), ask to collaborate (one approval, every trail; silent decline), the choice
// screen's options, and AI tokens and anonymous callers that never write.
import { beforeAll, describe, expect, it } from 'vitest'
import { asAiClient, asUser, createDb, createUser, rows, type Db } from './harness'

let db: Db
let ana: string, rafa: string, carla: string, dora: string, eli: string
let pubT: string, frT: string, privT: string
let pubCourse: string, frCourse: string, privCourse: string

const NEW_TABLES = ['course_follows', 'course_follow_trails', 'course_join_requests', 'course_join_choices', 'course_join_asks'] as const

async function befriend(a: string, b: string, status = 'accepted') {
  await db.query(`insert into public.friendships (requester_id, addressee_id, status, responded_at) values ($1, $2, $3, $4)`, [a, b, status, status === 'accepted' ? new Date().toISOString() : null])
}

async function createTrack(user: string, title: string, visibility = 'private') {
  const r = await asUser(db, user, tx => rows<{ id: string }>(tx, 'select public.create_track($1) as id', [JSON.stringify({
    title, visibility, phases: [{ title: 'Base', milestones: [{ title: 'One', completed_at: '2026-09-10T10:00:00Z', notes: 'Read this' }, { title: 'Two' }] }],
  })]))
  return r[0]!.id
}

const payload = (title: string, visibility: string, trackIds: string[]) =>
  JSON.stringify({ title, visibility, emoji: '🧭', color: 'sky', goal: 'A goal', track_ids: trackIds })
async function save(user: string, id: string | null, title: string, visibility: string, trackIds: string[]) {
  const r = await asUser(db, user, tx => rows<{ id: string }>(tx, 'select public.save_course($1, $2) as id', [id, payload(title, visibility, trackIds)]))
  return r[0]!.id
}

const as = <T>(user: string | null, fn: (tx: Db) => Promise<T>) => asUser(db, user, fn)
const asAi = <T>(user: string, fn: (tx: Db) => Promise<T>) => asAiClient(db, user, 'claude-ai', fn)
const q = (user: string | null, sql: string, params: unknown[] = []) => as(user, tx => rows(tx, sql, params))

const follow = (user: string | null, course: string) => q(user, 'select public.follow_course($1)', [course])
const unfollow = (user: string, course: string, trails = true) => q(user, 'select public.unfollow_course($1, $2)', [course, trails])
const copy = (user: string | null, course: string) =>
  as(user, tx => rows<{ course_id: string, copied: number, skipped: number }>(tx, 'select * from public.copy_course($1)', [course])).then(r => r[0]!)
const ask = (user: string | null, course: string) => q(user, 'select public.ask_to_join_course($1)', [course])
const withdraw = (user: string, course: string) => q(user, 'select public.withdraw_course_join_request($1)', [course])
const decide = (owner: string, course: string, user: string, accept: boolean) =>
  as(owner, tx => rows<{ n: number }>(tx, 'select public.decide_course_join_request($1, $2, $3) as n', [course, user, accept])).then(r => r[0]!.n)
const options = (user: string | null, course: string) => q(user, 'select * from public.course_join_options($1)', [course])
const followsOf = async (user: string) =>
  (await rows<{ track_id: string }>(db, 'select track_id from public.track_follows where user_id = $1 order by track_id', [user])).map(r => r.track_id)
const sorted = (ids: string[]) => [...ids].sort()
const notes = (recipient: string, kind: string) =>
  rows<{ actor_id: string | null, course_id: string | null, track_id: string | null, read_at: string | null }>(db,
    'select actor_id, course_id, track_id, read_at from public.notifications where recipient_id = $1 and kind = $2', [recipient, kind])
const membership = (track: string, user: string) =>
  rows<{ status: string }>(db, 'select status from public.track_collaborators where track_id = $1 and user_id = $2', [track, user])
const areFriends = async (a: string, b: string) =>
  (await rows<{ ok: boolean }>(db, `select exists (select 1 from public.friendships where status = 'accepted' and ((requester_id = $1 and addressee_id = $2) or (requester_id = $2 and addressee_id = $1))) as ok`, [a, b]))[0]!.ok

beforeAll(async () => {
  db = await createDb()
  ana = await createUser(db, 'ana')
  rafa = await createUser(db, 'rafa')
  carla = await createUser(db, 'carla')
  dora = await createUser(db, 'dora')
  eli = await createUser(db, 'eli')
  // ana is friends with rafa; carla, dora and eli are strangers to her.
  await befriend(ana, rafa)
  pubT = await createTrack(ana, 'Public trail', 'public')
  frT = await createTrack(ana, 'Friends trail', 'friends')
  privT = await createTrack(ana, 'Secret private trail', 'private')
  // A public course with a private trail first, a friends-only one and a public one.
  pubCourse = await save(ana, null, 'Become a developer', 'public', [privT, frT, pubT])
  frCourse = await save(ana, null, 'Friends course', 'friends', [frT, pubT])
  privCourse = await save(ana, null, 'Private course', 'private', [pubT])
}, 60_000)

describe('the choice screen options', () => {
  it('shows a stranger the trails they see and how many they do not, nothing for the owner, anon or a hidden course', async () => {
    expect((await options(carla, pubCourse))[0]).toMatchObject({
      choice: null, following: false, copy_id: null, requested: false, collaborator: false, friends: false, full: false, trails: 1, hidden: 2,
    })
    expect((await options(rafa, pubCourse))[0]).toMatchObject({ friends: true, trails: 2, hidden: 1 })
    expect(await options(ana, pubCourse)).toEqual([])
    expect(await options(carla, privCourse)).toEqual([])
    expect(await options(carla, frCourse)).toEqual([])
    await expect(options(null, pubCourse)).rejects.toThrow(/permission denied/)
  })

  it('never names a hidden trail: the options carry only counts', async () => {
    const text = JSON.stringify(await options(carla, pubCourse))
    expect(text).not.toMatch(/Secret|Friends trail/)
  })

  it('remembers a choice for the person only; refuses the owner, a hidden course, anon and AI', async () => {
    await q(carla, 'select public.set_course_join_choice($1, $2)', [pubCourse, 'look'])
    expect((await options(carla, pubCourse))[0]).toMatchObject({ choice: 'look' })
    expect(await q(rafa, 'select * from public.course_join_choices')).toEqual([])
    await expect(q(ana, 'select public.set_course_join_choice($1, $2)', [pubCourse, 'follow'])).rejects.toThrow(/course not found/)
    await expect(q(carla, 'select public.set_course_join_choice($1, $2)', [privCourse, 'follow'])).rejects.toThrow(/course not found/)
    await expect(q(carla, 'select public.set_course_join_choice($1, $2)', [pubCourse, 'nope'])).rejects.toThrow(/unknown choice/)
    await expect(q(null, 'select public.set_course_join_choice($1, $2)', [pubCourse, 'look'])).rejects.toThrow(/permission denied/)
    await expect(asAi(carla, tx => tx.query('select public.set_course_join_choice($1, $2)', [pubCourse, 'follow']))).rejects.toThrow(/AI app/)
  })
})

describe('follow a course (CJ-c)', () => {
  it('follows the course and each trail the follower can see, never a hidden one', async () => {
    await follow(carla, pubCourse)
    expect(await followsOf(carla)).toEqual([pubT])
    await follow(rafa, pubCourse)
    expect(await followsOf(rafa)).toEqual(sorted([frT, pubT]))
    expect((await options(rafa, pubCourse))[0]).toMatchObject({ following: true })
    // Following again is harmless.
    await follow(rafa, pubCourse)
    expect(await rows(db, 'select 1 from public.course_follows where user_id = $1', [rafa])).toHaveLength(1)
  })

  it('tells the owner once, about the course; no per-trail follow notification', async () => {
    const n = await notes(ana, 'course_followed')
    expect(n).toHaveLength(1)
    expect(n[0]).toMatchObject({ course_id: pubCourse })
    expect(await notes(ana, 'track_followed')).toEqual([])
    // The owner reads who follows; nobody else does.
    expect((await q(ana, 'select user_id from public.course_follows where course_id = $1', [pubCourse])).length).toBe(2)
    expect(await q(dora, 'select * from public.course_follows')).toEqual([])
    await expect(q(carla, 'select * from public.course_follow_trails')).rejects.toThrow(/permission denied/)
  })

  it('a private course, the owner, anon and an AI token cannot follow', async () => {
    await expect(follow(carla, privCourse)).rejects.toThrow(/course not found/)
    await expect(follow(ana, pubCourse)).rejects.toThrow(/your own course/)
    await expect(follow(null, pubCourse)).rejects.toThrow(/permission denied/)
    await expect(asAi(dora, tx => tx.query('select public.follow_course($1)', [pubCourse]))).rejects.toThrow(/AI app/)
    expect(await followsOf(dora)).toEqual([])
  })

  it('a trail the owner adds later is followed automatically when the follower can see it', async () => {
    const later = await createTrack(ana, 'Added later', 'public')
    const laterPriv = await createTrack(ana, 'Added later private', 'private')
    await save(ana, pubCourse, 'Become a developer', 'public', [privT, frT, pubT, later, laterPriv])
    expect(await followsOf(carla)).toEqual(sorted([pubT, later]))
    expect(await followsOf(rafa)).toEqual(sorted([frT, pubT, later]))
  })

  it('a trail unfollowed on its own is not followed again when the owner saves the course again', async () => {
    await as(carla, tx => tx.query('delete from public.track_follows where user_id = $1 and track_id = $2', [carla, pubT]))
    const [, , , later] = (await q(ana, 'select track_id from public.course_trails($1) order by position', [[pubCourse]])).map(r => (r as { track_id: string }).track_id)
    await save(ana, pubCourse, 'Become a developer', 'public', [pubT, privT, frT, later!])
    expect(await followsOf(carla)).toEqual([later])
  })

  it('unfollowing takes back the trails the course followed, keeps those followed before and those another followed course holds', async () => {
    // dora follows the public trail on her own first, then two courses holding it.
    await as(dora, tx => tx.query('insert into public.track_follows (user_id, track_id) values ($1, $2)', [dora, pubT]))
    const extra = await createTrack(ana, 'Extra public', 'public')
    const other = await save(ana, null, 'Other course', 'public', [extra, pubT])
    await follow(dora, pubCourse)
    await follow(dora, other)
    const before = await followsOf(dora)
    expect(before).toContain(extra)
    expect(before).toContain(pubT)
    const later = before.find(t => t !== pubT && t !== extra)!
    // Unfollowing the first course: its own "later" goes; pubT was followed before and stays.
    await unfollow(dora, pubCourse)
    expect(await followsOf(dora)).toEqual(sorted([pubT, extra]))
    expect((await options(dora, pubCourse))[0]).toMatchObject({ following: false })
    // A trail two followed courses hold stays while the other one is followed.
    await follow(eli, pubCourse)
    await follow(eli, other)
    await unfollow(eli, pubCourse)
    expect(await followsOf(eli)).toEqual(sorted([pubT, extra]))
    await unfollow(eli, other)
    expect(await followsOf(eli)).toEqual([])
    // Keeping the trails: only the course goes.
    await follow(eli, other)
    await unfollow(eli, other, false)
    expect(await followsOf(eli)).toEqual(sorted([pubT, extra]))
    expect(later).toBeTruthy()
  })

  it('an unfollow takes the owner notification back; an AI token cannot unfollow', async () => {
    await expect(asAi(rafa, tx => tx.query('select public.unfollow_course($1)', [pubCourse]))).rejects.toThrow(/AI app/)
    await unfollow(carla, pubCourse)
    await unfollow(rafa, pubCourse)
    const n = await rows<{ actor_ids: string[] }>(db, `select actor_ids from public.notifications where recipient_id = $1 and kind = 'course_followed' and course_id = $2`, [ana, pubCourse])
    for (const r of n) {
      expect(r.actor_ids).not.toContain(carla)
      expect(r.actor_ids).not.toContain(rafa)
    }
  })
})

describe('use as template (CJ-a)', () => {
  it('copies the course and only the trails the caller sees, in order, private, at zero; the original is untouched', async () => {
    const t1 = await createTrack(ana, 'T one', 'public')
    const t2 = await createTrack(ana, 'T two hidden', 'private')
    const t3 = await createTrack(ana, 'T three', 'friends')
    const t4 = await createTrack(ana, 'T four', 'public')
    const src = await save(ana, null, 'Template course', 'public', [t1, t2, t3, t4])
    const before = await rows(db, 'select * from public.course_tracks where course_id = $1 order by position', [src])
    const origMilestones = await rows(db, 'select id, completed_at from public.milestones where track_id = any($1) order by id', [[t1, t2, t3, t4]])

    const r = await copy(carla, src)
    expect(r).toMatchObject({ copied: 2, skipped: 2 })
    const course = (await rows<{ owner_id: string, visibility: string, title: string, source_course_id: string }>(db, 'select * from public.courses where id = $1', [r.course_id]))[0]!
    expect(course).toMatchObject({ owner_id: carla, visibility: 'private', title: 'Template course', source_course_id: src })
    const copies = await q(carla, 'select t.title, t.visibility, t.source_track_id, p.done, p.total from public.course_trails($1) ct join public.tracks t on t.id = ct.track_id join public.track_progress p on p.track_id = t.id order by ct.position', [[r.course_id]])
    expect(copies).toEqual([
      { title: 'T one', visibility: 'private', source_track_id: t1, done: 0, total: 2 },
      { title: 'T four', visibility: 'private', source_track_id: t4, done: 0, total: 2 },
    ])
    // Rich content comes along, as copy_track does.
    expect(await rows(db, `select m.notes from public.milestones m join public.course_tracks ct on ct.track_id = m.track_id where ct.course_id = $1 and m.notes is not null`, [r.course_id])).toHaveLength(2)
    // The original: same rows, same progress.
    expect(await rows(db, 'select * from public.course_tracks where course_id = $1 order by position', [src])).toEqual(before)
    expect(await rows(db, 'select id, completed_at from public.milestones where track_id = any($1) order by id', [[t1, t2, t3, t4]])).toEqual(origMilestones)
    // Each trail counts as copied (copies_count, track_copied notification).
    expect(await rows(db, 'select copies_count from public.tracks where id = any($1) order by copies_count', [[t1, t4]])).toEqual([{ copies_count: 1 }, { copies_count: 1 }])
    expect((await notes(ana, 'track_copied')).map(n => n.track_id).sort()).toEqual(sorted([t1, t4]))
    // The options point at the copy now.
    expect((await options(carla, src))[0]).toMatchObject({ copy_id: r.course_id })
    // A friend sees the friends-only trail too.
    expect(await copy(rafa, src)).toMatchObject({ copied: 3, skipped: 1 })
  })

  it('a private course, the owner, anon and an AI token cannot copy; nothing is left behind', async () => {
    const count = async () => (await rows<{ n: number }>(db, 'select count(*)::int as n from public.courses'))[0]!.n
    const n = await count()
    await expect(copy(carla, privCourse)).rejects.toThrow(/course not found/)
    await expect(copy(ana, pubCourse)).rejects.toThrow(/your own course/)
    await expect(copy(null, pubCourse)).rejects.toThrow(/permission denied/)
    await expect(asAi(carla, tx => tx.query('select * from public.copy_course($1)', [pubCourse]))).rejects.toThrow(/AI app/)
    expect(await count()).toBe(n)
  })

  it('respects the 50-course cap in one transaction', async () => {
    const tracksBefore = (await rows<{ n: number }>(db, 'select count(*)::int as n from public.tracks where owner_id = $1', [eli]))[0]!.n
    await db.query(`insert into public.courses (owner_id, title) select $1, 'Filler ' || g from generate_series(1, 50) g`, [eli])
    await expect(copy(eli, pubCourse)).rejects.toThrow(/at most 50 courses/)
    expect((await rows<{ n: number }>(db, 'select count(*)::int as n from public.tracks where owner_id = $1', [eli]))[0]!.n).toBe(tracksBefore)
    await db.query(`delete from public.courses where owner_id = $1 and title like 'Filler %'`, [eli])
  })
})

describe('ask to collaborate on a course (CJ-b)', () => {
  let c: string, a1: string, a2: string, a3: string
  beforeAll(async () => {
    a1 = await createTrack(ana, 'Collab public', 'public')
    a2 = await createTrack(ana, 'Collab private', 'private')
    a3 = await createTrack(ana, 'Collab archived', 'public')
    await db.query('update public.tracks set archived_at = now() where id = $1', [a3])
    c = await save(ana, null, 'Collab course', 'public', [a1, a2, a3])
  })

  it('a stranger asks; the owner reads it, the asker does not; the counter and the notification count it', async () => {
    await ask(carla, c)
    await ask(carla, c)
    expect(await q(ana, 'select user_id from public.course_join_requests where course_id = $1', [c])).toEqual([{ user_id: carla }])
    expect(await q(carla, 'select * from public.course_join_requests')).toEqual([])
    expect((await options(carla, c))[0]).toMatchObject({ requested: true })
    expect((await q(ana, 'select * from public.collab_badges()'))[0]).toMatchObject({ requests: 1 })
    expect(await notes(ana, 'course_join_request')).toMatchObject([{ actor_id: carla, course_id: c, read_at: null }])
  })

  it('the owner, a private course, anon and an AI token cannot ask', async () => {
    await expect(ask(ana, c)).rejects.toThrow(/your own course/)
    await expect(ask(carla, privCourse)).rejects.toThrow(/course not found/)
    await expect(ask(null, c)).rejects.toThrow(/permission denied/)
    await expect(asAi(dora, tx => tx.query('select public.ask_to_join_course($1)', [c]))).rejects.toThrow(/AI app/)
    expect(await q(ana, 'select user_id from public.course_join_requests where course_id = $1 and user_id = $2', [c, dora])).toEqual([])
  })

  it('withdrawing takes the notification away; asking again reopens', async () => {
    await withdraw(carla, c)
    expect(await q(ana, 'select user_id from public.course_join_requests where course_id = $1', [c])).toEqual([])
    expect(await notes(ana, 'course_join_request')).toEqual([])
    await ask(carla, c)
    expect(await notes(ana, 'course_join_request')).toHaveLength(1)
  })

  it('only the owner decides; an AI token cannot', async () => {
    await expect(decide(rafa, c, carla, true)).rejects.toThrow(/course not found/)
    await expect(asAi(ana, tx => tx.query('select public.decide_course_join_request($1, $2, true)', [c, carla]))).rejects.toThrow(/AI app/)
  })

  it('approval makes them a collaborator on every trail (not archived) and a friend; one course notification, none per trail', async () => {
    expect(await areFriends(ana, carla)).toBe(false)
    expect(await decide(ana, c, carla, true)).toBe(2)
    expect(await membership(a1, carla)).toEqual([{ status: 'accepted' }])
    expect(await membership(a2, carla)).toEqual([{ status: 'accepted' }])
    expect(await membership(a3, carla)).toEqual([])
    expect(await areFriends(ana, carla)).toBe(true)
    expect(await rows(db, 'select 1 from public.course_join_requests where course_id = $1', [c])).toEqual([])
    expect(await notes(carla, 'course_join_accepted')).toMatchObject([{ actor_id: ana, course_id: c }])
    expect(await notes(carla, 'join_accepted')).toEqual([])
    expect((await notes(ana, 'course_join_request'))[0]!.read_at).not.toBeNull()
    // Now they see the private trail and are a collaborator on the whole course.
    expect((await options(carla, c))[0]).toMatchObject({ collaborator: true, requested: false, full: true, hidden: 1 })
    // Asking again is harmless.
    await ask(carla, c)
    expect(await rows(db, 'select 1 from public.course_join_requests where course_id = $1', [c])).toEqual([])
    // A trail added later is not joined automatically (CJ5).
    const a4 = await createTrack(ana, 'Collab later', 'public')
    await save(ana, c, 'Collab course', 'public', [a1, a2, a3, a4])
    expect(await membership(a4, carla)).toEqual([])
    expect((await options(carla, c))[0]).toMatchObject({ collaborator: false })
  })

  it('the trail-level join_accepted is still told when a trail request is accepted on its own', async () => {
    const t = await createTrack(ana, 'Solo public', 'public')
    await q(dora, 'select public.ask_to_join($1)', [t])
    await q(ana, 'select public.decide_join_request($1, $2, true)', [t, dora])
    expect(await notes(dora, 'join_accepted')).toHaveLength(1)
  })

  it('a decline is silent: the asker keeps seeing "sent", is told nothing, and withdrawing and asking again does not reopen it', async () => {
    await ask(eli, c)
    expect(await decide(ana, c, eli, false)).toBe(0)
    expect((await options(eli, c))[0]).toMatchObject({ requested: true })
    expect(await rows(db, `select kind from public.notifications where recipient_id = $1 and kind like 'course_join%'`, [eli])).toEqual([])
    await withdraw(eli, c)
    await ask(eli, c)
    expect((await options(eli, c))[0]).toMatchObject({ requested: true })
    expect(await q(ana, 'select user_id from public.course_join_requests where course_id = $1 and user_id = $2', [c, eli])).toEqual([])
    expect(await membership(a1, eli)).toEqual([])
  })

  it('skips a trail that already has 20 people', async () => {
    const full = await createTrack(ana, 'Full trail', 'public')
    const room = await createTrack(ana, 'Room trail', 'public')
    for (let i = 0; i < 20; i++) {
      const u = await createUser(db, `filler${i}`)
      await db.query(`insert into public.track_collaborators (track_id, user_id, invited_by, status) values ($1, $2, $3, 'pending')`, [full, u, ana])
    }
    const fc = await save(ana, null, 'Full course', 'public', [full, room])
    const who = await createUser(db, 'who')
    await ask(who, fc)
    expect(await decide(ana, fc, who, true)).toBe(1)
    expect(await membership(full, who)).toEqual([])
    expect(await membership(room, who)).toEqual([{ status: 'accepted' }])
  })

  it('caps: at most 10 open requests over trails and courses together, the declined ones included', async () => {
    const asker = await createUser(db, 'asker')
    const courses: string[] = []
    for (let i = 0; i < 11; i++) courses.push(await save(ana, null, `Cap course ${i}`, 'public', [pubT]))
    for (let i = 0; i < 9; i++) await ask(asker, courses[i]!)
    // One trail request makes ten.
    await q(asker, 'select public.ask_to_join($1)', [pubT])
    await expect(ask(asker, courses[9]!)).rejects.toThrow(/at most 10 open requests/)
    // A decline still counts (it looks the same to them).
    await decide(ana, courses[0]!, asker, false)
    await expect(ask(asker, courses[10]!)).rejects.toThrow(/at most 10 open requests/)
  })
})

describe('the database rules', () => {
  it('no direct write: the API roles have no insert, update or delete, and anon reads nothing', async () => {
    for (const table of NEW_TABLES) {
      await expect(q(dora, `insert into public.${table} (user_id) values ($1)`, [dora])).rejects.toThrow(/permission denied/)
      await expect(q(null, `select * from public.${table}`)).rejects.toThrow(/permission denied/)
    }
    await expect(q(ana, 'update public.courses set source_course_id = null')).rejects.toThrow(/permission denied/)
  })

  it('15 restrictive policies refuse an AI token on the new tables', async () => {
    const r = await rows<{ tablename: string, cmd: string, qual: string | null, with_check: string | null }>(db,
      `select tablename, cmd, qual, with_check from pg_policies where schemaname = 'public' and permissive = 'RESTRICTIVE' and tablename = any($1) order by 1, 2`, [[...NEW_TABLES]])
    expect(r).toHaveLength(15)
    for (const p of r) expect(`${p.qual ?? ''} ${p.with_check ?? ''}`).toMatch(/client_id/)
  })

  it('every new writing function refuses an AI token, and nothing changes', async () => {
    const t = await createTrack(ana, 'AI guard trail', 'public')
    const c = await save(ana, null, 'AI guard course', 'public', [t])
    const u = await createUser(db, 'aiguard')
    await follow(u, c)
    await ask(u, c)
    const calls: [string, string, unknown[]][] = [
      [u, 'select public.follow_course($1)', [c]],
      [u, 'select public.unfollow_course($1)', [c]],
      [u, 'select public.unfollow_course($1, false)', [c]],
      [u, 'select * from public.copy_course($1)', [c]],
      [u, 'select public.ask_to_join_course($1)', [c]],
      [u, 'select public.withdraw_course_join_request($1)', [c]],
      [u, 'select public.set_course_join_choice($1, $2)', [c, 'look']],
      [ana, 'select public.decide_course_join_request($1, $2, true)', [c, u]],
      [ana, 'select public.decide_course_join_request($1, $2, false)', [c, u]],
    ]
    for (const [who, sql, params] of calls) await expect(asAi(who, tx => tx.query(sql, params))).rejects.toThrow(/AI app/)
    expect(await rows(db, 'select 1 from public.course_follows where user_id = $1 and course_id = $2', [u, c])).toHaveLength(1)
    expect(await rows(db, `select status, withdrawn_at from public.course_join_requests where user_id = $1 and course_id = $2`, [u, c])).toEqual([{ status: 'pending', withdrawn_at: null }])
    expect(await rows(db, 'select 1 from public.courses where owner_id = $1', [u])).toEqual([])
    expect(await rows(db, 'select 1 from public.course_join_choices where user_id = $1', [u])).toEqual([])
    expect(await membership(t, u)).toEqual([])
  })

  it('still only the five write RPCs turn the AI flag on', async () => {
    const r = await rows<{ proname: string }>(db, `select p.proname from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prosrc ilike '%set_config%' order by 1`)
    expect(r.map(x => x.proname)).toEqual(['complete_milestone', 'create_track', 'reopen_milestone', 'save_course', 'update_track'])
  })

  it('deleting a course takes its follows, requests and choices; the trail follows stay', async () => {
    const t = await createTrack(ana, 'Stays followed', 'public')
    const gone = await save(ana, null, 'Gone course', 'public', [t])
    const u = await createUser(db, 'goner')
    await follow(u, gone)
    await q(u, 'select public.set_course_join_choice($1, $2)', [gone, 'follow'])
    await as(ana, tx => tx.query('delete from public.courses where id = $1', [gone]))
    expect(await rows(db, 'select 1 from public.course_follows where course_id = $1', [gone])).toEqual([])
    expect(await rows(db, 'select 1 from public.course_join_choices where course_id = $1', [gone])).toEqual([])
    expect(await followsOf(u)).toEqual([t])
  })
})

describe('review fixes (CJ13-CJ18)', () => {
  let n = 0
  const user = () => createUser(db, `rv${n++}`)
  async function fill(track: string) {
    for (let i = 0; i < 20; i++) {
      await db.query(`insert into public.track_collaborators (track_id, user_id, invited_by, status) values ($1, $2, $3, 'pending')`, [track, await user(), ana])
    }
  }
  const unfriend = (a: string, b: string) => db.query('delete from public.friendships where (requester_id = $1 and addressee_id = $2) or (requester_id = $2 and addressee_id = $1)', [a, b])

  it('unfollowing "only the course" hands nothing over: unfollowing the other course later keeps the trail (CJ3)', async () => {
    const t = await createTrack(ana, 'Shared by two', 'public')
    const a = await save(ana, null, 'Course A', 'public', [t])
    const b = await save(ana, null, 'Course B', 'public', [t])
    const u = await user()
    await follow(u, a)
    await follow(u, b)
    await unfollow(u, a, false)
    await unfollow(u, b)
    expect(await followsOf(u)).toEqual([t])
  })

  it('"only the course" keeps the owner notification; the default takes it back (CJ3, CJ16)', async () => {
    const t = await createTrack(ana, 'Notif trail', 'public')
    const c = await save(ana, null, 'Notif course', 'public', [t])
    const u = await user()
    const actors = async () => (await rows<{ actor_ids: string[] }>(db, `select actor_ids from public.notifications where recipient_id = $1 and kind = 'course_followed' and course_id = $2`, [ana, c])).flatMap(r => r.actor_ids)
    await follow(u, c)
    await unfollow(u, c, false)
    expect(await actors()).toContain(u)
    await follow(u, c)
    await unfollow(u, c)
    expect(await actors()).not.toContain(u)
  })

  it('course_followed is additive: unfollowing and following again inside the window puts it back quietly (CJ16)', async () => {
    const t = await createTrack(ana, 'Loop trail', 'public')
    const c = await save(ana, null, 'Loop course', 'public', [t])
    const u = await user()
    await follow(u, c)
    await db.query(`update public.notifications set read_at = now() where recipient_id = $1 and kind = 'course_followed' and course_id = $2`, [ana, c])
    for (let i = 0; i < 3; i++) {
      await unfollow(u, c)
      await follow(u, c)
    }
    const r = await rows<{ actor_ids: string[], read_at: string | null }>(db, `select actor_ids, read_at from public.notifications where recipient_id = $1 and kind = 'course_followed' and course_id = $2`, [ana, c])
    expect(r).toHaveLength(1)
    expect(r[0]!.actor_ids).toEqual([u])
    expect(r[0]!.read_at).not.toBeNull()
  })

  it('a follower who can no longer see the course does not follow trails added later (CJ14)', async () => {
    const t1 = await createTrack(ana, 'Vis one', 'public')
    const t2 = await createTrack(ana, 'Vis two', 'public')
    const t3 = await createTrack(ana, 'Vis three', 'public')
    const c = await save(ana, null, 'Turns private', 'public', [t1])
    const u = await user()
    await follow(u, c)
    await save(ana, c, 'Turns private', 'private', [t1, t2])
    expect(await followsOf(u)).toEqual([t1])
    // Friends-only, then no longer friends.
    const f = await user()
    await befriend(ana, f)
    const fc = await save(ana, null, 'Friends only', 'friends', [t1])
    await follow(f, fc)
    await unfriend(ana, f)
    await save(ana, fc, 'Friends only', 'friends', [t1, t3])
    expect(await followsOf(f)).toEqual([t1])
  })

  it('a request from someone who can no longer see the course is not shown, counted or decided; it comes back with the access (CJ15)', async () => {
    const t = await createTrack(ana, 'Req vis', 'public')
    const c = await save(ana, null, 'Req vis course', 'public', [t])
    const u = await user()
    await ask(u, c)
    const badge = async () => ((await q(ana, 'select * from public.collab_badges()'))[0] as { requests: number }).requests
    const shown = () => q(ana, 'select user_id from public.course_join_requests where course_id = $1', [c])
    const before = await badge()
    await save(ana, c, 'Req vis course', 'private', [t])
    expect(await shown()).toEqual([])
    expect(await badge()).toBe(before - 1)
    await expect(decide(ana, c, u, true)).rejects.toThrow(/request not found/)
    expect(await membership(t, u)).toEqual([])
    expect(await areFriends(ana, u)).toBe(false)
    await save(ana, c, 'Req vis course', 'public', [t])
    expect(await shown()).toEqual([{ user_id: u }])
  })

  it('nothing to join: asking is refused when every trail is full, archived, or there is none (CJ13)', async () => {
    const full = await createTrack(ana, 'All full', 'public')
    await fill(full)
    const archived = await createTrack(ana, 'All archived', 'public')
    await db.query('update public.tracks set archived_at = now() where id = $1', [archived])
    const u = await user()
    for (const ids of [[full], [archived], [full, archived], []]) {
      const c = await save(ana, null, `Nothing ${ids.length}`, 'public', ids)
      await expect(ask(u, c)).rejects.toThrow(/nothing in this course to join/)
      expect(await rows(db, 'select 1 from public.course_join_requests where course_id = $1', [c])).toEqual([])
    }
  })

  it('nothing to join at approval: refused before the friendship, the request stays; declining still works (CJ13)', async () => {
    const cases: ((t: string, c: string) => Promise<unknown>)[] = [
      t => fill(t),
      t => db.query('update public.tracks set archived_at = now() where id = $1', [t]),
      (_t, c) => save(ana, c, 'Emptied', 'public', []),
    ]
    for (const make of cases) {
      const t = await createTrack(ana, 'Will close', 'public')
      const c = await save(ana, null, 'Will close course', 'public', [t])
      const u = await user()
      await ask(u, c)
      await make(t, c)
      await expect(decide(ana, c, u, true)).rejects.toThrow(/nothing in this course to join/)
      expect(await areFriends(ana, u)).toBe(false)
      expect(await notes(u, 'course_join_accepted')).toEqual([])
      expect(await q(ana, 'select user_id from public.course_join_requests where course_id = $1', [c])).toEqual([{ user_id: u }])
      expect(await decide(ana, c, u, false)).toBe(0)
    }
  })

  it('withdrawing and asking again on one course cannot reset the daily cap (CJ17)', async () => {
    const t = await createTrack(ana, 'Loop ask', 'public')
    const c = await save(ana, null, 'Loop ask course', 'public', [t])
    const u = await user()
    for (let i = 0; i < 20; i++) {
      await ask(u, c)
      await withdraw(u, c)
    }
    await expect(ask(u, c)).rejects.toThrow(/too many requests to join today/)
    // Older than a day, the asks no longer count.
    await db.query(`update public.course_join_asks set asked_at = now() - interval '25 hours' where user_id = $1`, [u])
    await ask(u, c)
    expect(await q(ana, 'select user_id from public.course_join_requests where course_id = $1', [c])).toEqual([{ user_id: u }])
  })

  it('the options look only at the trails the viewer sees (CJ18)', async () => {
    const seen = await createTrack(ana, 'Seen', 'public')
    const unseen = await createTrack(ana, 'Unseen', 'private')
    const c = await save(ana, null, 'Seen and unseen', 'public', [seen, unseen])
    const u = await user()
    // In the only trail they see: a collaborator with nothing left to join, whatever the hidden one is.
    await db.query(`insert into public.track_collaborators (track_id, user_id, invited_by, status, responded_at) values ($1, $2, $3, 'accepted', now())`, [seen, u, ana])
    expect((await options(u, c))[0]).toMatchObject({ collaborator: true, full: true, trails: 1, hidden: 1 })
    // The trail they see is full: full, though the hidden one has room.
    const v = await user()
    const seenFull = await createTrack(ana, 'Seen full', 'public')
    await fill(seenFull)
    const c2 = await save(ana, null, 'Seen full course', 'public', [seenFull, unseen])
    expect((await options(v, c2))[0]).toMatchObject({ collaborator: false, full: true, trails: 1, hidden: 1 })
  })
})

describe('the notification center (my_notifications of 20261211000800)', () => {
  it('carries the course of each course kind, and hides it when the recipient can no longer see the course', async () => {
    const t = await createTrack(ana, 'Center trail', 'public')
    const c = await save(ana, null, 'Center course', 'public', [t])
    const u = await createUser(db, 'centeruser')
    await follow(u, c)
    await ask(u, c)
    await decide(ana, c, u, true)
    const center = (who: string) => q(who, 'select kind, course_id, course_title, hidden from public.my_notifications(false, null, null, 50) where course_id is not null or hidden')
    const owner = await center(ana)
    for (const kind of ['course_followed', 'course_join_request']) {
      expect(owner).toContainEqual({ kind, course_id: c, course_title: 'Center course', hidden: false })
    }
    expect(await center(u)).toContainEqual({ kind: 'course_join_accepted', course_id: c, course_title: 'Center course', hidden: false })
    await save(ana, c, 'Center course', 'private', [t])
    expect(await center(u)).toContainEqual({ kind: 'course_join_accepted', course_id: null, course_title: null, hidden: true })
  })
})
