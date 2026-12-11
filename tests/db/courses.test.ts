// @vitest-environment node
// Courses (migration 20261211000200_courses.sql, docs/spec-courses.md): owner-only writes,
// visibility per course and per trail (K2), only own trails (K1), caps, slugs and history,
// and AI tokens that read but never write.
import { beforeAll, describe, expect, it } from 'vitest'
import { asAiClient, asUser, createDb, createUser, rows, type Db } from './harness'

let db: Db
let ana: string, rafa: string, lu: string
let pub: string, fr: string, priv: string, arch: string, rafaPub: string
let pubCourse: string, frCourse: string, privCourse: string

const CLIENT = 'claude-ai'
const asAi = <T>(user: string, fn: (tx: Db) => Promise<T>) => asAiClient(db, user, CLIENT, fn)

async function changed(tx: Db, sql: string, params: unknown[] = []) {
  const r = await tx.query(sql, params)
  return r.affectedRows ?? 0
}

async function createTrack(user: string, title: string, visibility = 'private') {
  const r = await asUser(db, user, tx => rows<{ id: string }>(tx, 'select public.create_track($1) as id', [JSON.stringify({
    title, visibility, phases: [{ title: 'Base', milestones: [{ title: 'One', completed_at: '2026-09-10T10:00:00Z' }, { title: 'Two' }] }],
  })]))
  return r[0]!.id
}

const payload = (title: string, visibility: string, trackIds: string[], extra: Record<string, unknown> = {}) =>
  JSON.stringify({ title, visibility, emoji: '📚', color: 'sky', track_ids: trackIds, ...extra })

async function save(user: string, id: string | null, title: string, visibility: string, trackIds: string[]) {
  const r = await asUser(db, user, tx => rows<{ id: string }>(tx, 'select public.save_course($1, $2) as id', [id, payload(title, visibility, trackIds)]))
  return r[0]!.id
}

/** The trails of a course this caller sees, in order. */
const trailsSeen = (user: string | null, course: string) =>
  asUser(db, user, tx => rows<{ track_id: string }>(tx, 'select track_id from public.course_tracks where course_id = $1 order by position', [course]))
    .then(r => r.map(x => x.track_id))

const coursesSeen = (user: string | null) =>
  asUser(db, user, tx => rows<{ id: string }>(tx, 'select id from public.courses order by created_at')).then(r => r.map(x => x.id))

const resolve = (user: string | null, handle: string, slug: string) =>
  asUser(db, user, tx => rows<{ course_id: string, handle: string, slug: string }>(tx, 'select * from public.resolve_course($1, $2)', [handle, slug]))

beforeAll(async () => {
  db = await createDb()
  ana = await createUser(db, 'ana')
  rafa = await createUser(db, 'rafa')
  lu = await createUser(db, 'luiza')
  // ana <-> rafa are friends; lu is a stranger to both.
  await asUser(db, ana, tx => tx.query('insert into public.friendships (requester_id, addressee_id) values ($1, $2)', [ana, rafa]))
  await asUser(db, rafa, tx => tx.query(`update public.friendships set status = 'accepted', responded_at = now() where requester_id = $1`, [ana]))

  pub = await createTrack(ana, 'Public trail', 'public')
  fr = await createTrack(ana, 'Friends trail', 'friends')
  priv = await createTrack(ana, 'Secret trail', 'private')
  arch = await createTrack(ana, 'Archived trail', 'public')
  await asUser(db, ana, tx => tx.query('update public.tracks set archived_at = now() where id = $1', [arch]))
  rafaPub = await createTrack(rafa, 'Rafa trail', 'public')

  pubCourse = await save(ana, null, 'Become a developer', 'public', [priv, pub, fr, arch])
  frCourse = await save(ana, null, 'For friends', 'friends', [fr, pub])
  privCourse = await save(ana, null, 'Just me', 'private', [pub])
}, 60_000)

describe('who sees a course (K2)', () => {
  it('the owner sees every course and every trail in it, in order', async () => {
    expect(await coursesSeen(ana)).toEqual([pubCourse, frCourse, privCourse])
    expect(await trailsSeen(ana, pubCourse)).toEqual([priv, pub, fr, arch])
  })

  it('a friend sees public and friends-only courses, with only the trails they may see', async () => {
    expect(await coursesSeen(rafa)).toEqual([pubCourse, frCourse])
    expect(await trailsSeen(rafa, pubCourse)).toEqual([pub, fr])
    expect(await trailsSeen(rafa, frCourse)).toEqual([fr, pub])
    expect(await trailsSeen(rafa, privCourse)).toEqual([])
  })

  it('a stranger and a signed-out visitor see only the public course and its public trails', async () => {
    for (const viewer of [lu, null]) {
      expect(await coursesSeen(viewer)).toEqual([pubCourse])
      expect(await trailsSeen(viewer, pubCourse)).toEqual([pub])
      expect(await trailsSeen(viewer, frCourse)).toEqual([])
      expect(await trailsSeen(viewer, privCourse)).toEqual([])
    }
  })

  it('a private trail inside a public course is never counted nor named for others', async () => {
    for (const [viewer, seen] of [[rafa, { done: 2, total: 4 }], [lu, { done: 1, total: 2 }], [null, { done: 1, total: 2 }]] as const) {
      const r = await asUser(db, viewer, tx => rows<{ n: number }>(tx, 'select count(*)::int as n from public.course_tracks where track_id = $1', [priv]))
      expect(r).toEqual([{ n: 0 }])
      // Combined progress for a viewer adds up only what they see: the friend gets the public and
      // friends-only trails, everyone else the public one.
      const progress = await asUser(db, viewer, tx => rows<{ done: number, total: number }>(tx, `
        select coalesce(sum(p.done), 0)::int as done, coalesce(sum(p.total), 0)::int as total
        from public.course_tracks ct join public.track_progress p on p.track_id = ct.track_id
        where ct.course_id = $1`, [pubCourse]))
      expect(progress).toEqual([seen])
    }
    const owner = await asUser(db, ana, tx => rows<{ total: number }>(tx, `
      select coalesce(sum(p.total), 0)::int as total from public.course_tracks ct join public.track_progress p on p.track_id = ct.track_id where ct.course_id = $1`, [pubCourse]))
    expect(owner).toEqual([{ total: 8 }])
  })

  it('a signed-out visitor reads the profile of someone with a public course, account columns excluded', async () => {
    const carla = await createUser(db, 'carla')
    const trail = await createTrack(carla, 'Carla private', 'private')
    expect(await asUser(db, null, tx => rows(tx, 'select id from public.profiles where id = $1', [carla]))).toEqual([])
    await save(carla, null, 'Carla course', 'public', [trail])
    expect(await asUser(db, null, tx => rows(tx, 'select handle from public.profiles where id = $1', [carla]))).toEqual([{ handle: 'carla' }])
    await expect(asUser(db, null, tx => tx.query('select locale from public.profiles where id = $1', [carla]))).rejects.toThrow(/permission denied/)
    // The course shows with no trail at all: its only trail is private.
    expect(await trailsSeen(null, (await rows<{ id: string }>(db, 'select id from public.courses where owner_id = $1', [carla]))[0]!.id)).toEqual([])
  })
})

describe('writes', () => {
  it('only the owner changes or deletes a course; others change nothing', async () => {
    for (const other of [rafa, lu]) {
      await asUser(db, other, async (tx) => {
        expect(await changed(tx, `update public.courses set title = 'x' where id = $1`, [pubCourse])).toBe(0)
        expect(await changed(tx, 'delete from public.courses where id = $1', [pubCourse])).toBe(0)
        expect(await changed(tx, 'delete from public.course_tracks where course_id = $1', [pubCourse])).toBe(0)
      })
      await expect(asUser(db, other, tx => tx.query('select public.save_course($1, $2)', [pubCourse, payload('Taken', 'public', [])]))).rejects.toThrow(/course not found/)
      await expect(asUser(db, other, tx => tx.query('insert into public.course_tracks (course_id, track_id, position) values ($1, $2, 9)', [pubCourse, pub])))
        .rejects.toThrow(/row-level security/)
    }
    expect(await trailsSeen(ana, pubCourse)).toEqual([priv, pub, fr, arch])
  })

  it('signed-out callers write nothing', async () => {
    await expect(asUser(db, null, tx => tx.query('select public.save_course(null, $1)', [payload('Anon', 'public', [])]))).rejects.toThrow(/permission denied/)
    await expect(asUser(db, null, tx => tx.query(`insert into public.courses (title) values ('Anon')`))).rejects.toThrow(/permission denied/)
    await expect(asUser(db, null, tx => tx.query('delete from public.courses'))).rejects.toThrow(/permission denied/)
  })

  it('owner, slug and dates are the database\'s: a client cannot set them', async () => {
    await expect(asUser(db, ana, tx => tx.query(`insert into public.courses (title, owner_id) values ('Mine', $1)`, [rafa]))).rejects.toThrow(/permission denied/)
    await expect(asUser(db, ana, tx => tx.query(`update public.courses set slug = 'hack' where id = $1`, [pubCourse]))).rejects.toThrow(/permission denied/)
    await expect(asUser(db, ana, tx => tx.query(`update public.course_tracks set position = 7 where course_id = $1`, [pubCourse]))).rejects.toThrow(/permission denied/)
  })

  it('only the owner\'s own trails go in (K1)', async () => {
    await expect(save(ana, null, 'Borrowed', 'public', [pub, rafaPub])).rejects.toThrow(/own trails/)
    await expect(asUser(db, ana, tx => tx.query('insert into public.course_tracks (course_id, track_id, position) values ($1, $2, 9)', [privCourse, rafaPub])))
      .rejects.toThrow(/own trails/)
    // Nothing half-made: the failed save left no course behind.
    expect(await rows(db, `select id from public.courses where title = 'Borrowed'`)).toEqual([])
  })

  it('updates replace the order; a trail appears once; titles are checked', async () => {
    const id = await save(ana, null, 'Reorder', 'private', [pub, fr])
    await save(ana, id, 'Reorder', 'private', [fr, priv, pub])
    expect(await trailsSeen(ana, id)).toEqual([fr, priv, pub])
    await expect(save(ana, id, 'Reorder', 'private', [fr, fr])).rejects.toThrow(/only once/)
    await expect(save(ana, id, '   ', 'private', [fr])).rejects.toThrow(/check constraint/)
    await expect(asUser(db, ana, tx => tx.query('select public.save_course(null, $1)', [JSON.stringify({ title: 'x' })]))).rejects.toThrow(/track_ids/)
    expect(await trailsSeen(ana, id)).toEqual([fr, priv, pub])
  })

  it('a trail may be in several courses (K4); deleting a course keeps its trails (K5)', async () => {
    const a = await save(ana, null, 'A', 'private', [pub])
    const b = await save(ana, null, 'B', 'private', [pub])
    await asUser(db, ana, tx => tx.query('delete from public.courses where id = $1', [a]))
    expect(await rows(db, 'select id from public.tracks where id = $1', [pub])).toHaveLength(1)
    expect(await trailsSeen(ana, b)).toEqual([pub])
    expect(await rows(db, 'select * from public.course_tracks where course_id = $1', [a])).toEqual([])
  })

  it('deleting a trail takes it out of every course (K6)', async () => {
    const gone = await createTrack(ana, 'Short lived', 'public')
    const c1 = await save(ana, null, 'C1', 'public', [gone, pub])
    const c2 = await save(ana, null, 'C2', 'private', [pub, gone])
    await asUser(db, ana, tx => tx.query('delete from public.tracks where id = $1', [gone]))
    expect(await trailsSeen(ana, c1)).toEqual([pub])
    expect(await trailsSeen(ana, c2)).toEqual([pub])
  })

  it('at most 30 trails per course and 50 courses per account (K7)', async () => {
    const many: string[] = []
    for (let i = 0; i < 31; i++) many.push(await createTrack(lu, `T${i}`))
    await expect(save(lu, null, 'Too big', 'private', many)).rejects.toThrow(/at most 30/)
    const full = await save(lu, null, 'Full', 'private', many.slice(0, 30))
    await expect(asUser(db, lu, tx => tx.query('insert into public.course_tracks (course_id, track_id, position) values ($1, $2, 30)', [full, many[30]])))
      .rejects.toThrow(/at most 30/)
    await asUser(db, lu, tx => tx.query(`insert into public.courses (title) select 'C' || g from generate_series(1, 49) g`))
    await expect(asUser(db, lu, tx => tx.query(`insert into public.courses (title) values ('One too many')`))).rejects.toThrow(/at most 50/)
  })
})

describe('AI tokens read but never write (K9)', () => {
  it('read the person\'s courses like the person', async () => {
    expect(await asAi(ana, tx => rows(tx, 'select id from public.courses where id = $1', [privCourse]))).toHaveLength(1)
    expect(await asAi(rafa, tx => rows<{ track_id: string }>(tx, 'select track_id from public.course_tracks where course_id = $1 order by position', [pubCourse])).then(r => r.map(x => x.track_id)))
      .toEqual([pub, fr])
  })

  it('cannot create, change or delete a course or its trails', async () => {
    await expect(asAi(ana, tx => tx.query('select public.save_course(null, $1)', [payload('AI', 'private', [pub])]))).rejects.toThrow(/AI apps cannot change courses/)
    await expect(asAi(ana, tx => tx.query('select public.save_course($1, $2)', [privCourse, payload('AI', 'private', [])]))).rejects.toThrow(/AI apps cannot change courses/)
    await expect(asAi(ana, tx => tx.query(`insert into public.courses (title) values ('AI')`))).rejects.toThrow(/row-level security/)
    await expect(asAi(ana, tx => tx.query('insert into public.course_tracks (course_id, track_id, position) values ($1, $2, 5)', [privCourse, fr]))).rejects.toThrow(/row-level security/)
    await asAi(ana, async (tx) => {
      expect(await changed(tx, `update public.courses set title = 'AI' where id = $1`, [privCourse])).toBe(0)
      expect(await changed(tx, 'delete from public.courses where id = $1', [privCourse])).toBe(0)
      expect(await changed(tx, 'delete from public.course_tracks where course_id = $1', [privCourse])).toBe(0)
    })
    expect(await trailsSeen(ana, privCourse)).toEqual([pub])
  })

  it('every restrictive policy on the two tables refuses a client_id', async () => {
    const r = await rows<{ tablename: string, cmd: string, qual: string | null, with_check: string | null }>(db,
      `select tablename, cmd, qual, with_check from pg_policies where schemaname = 'public' and permissive = 'RESTRICTIVE' and tablename in ('courses', 'course_tracks') order by 1, 2`)
    expect(r).toHaveLength(6)
    for (const p of r) {
      if (p.cmd !== 'INSERT') expect(p.qual).toBe('ai_write_allowed()')
      if (p.cmd !== 'DELETE') expect(p.with_check).toBe('ai_write_allowed()')
    }
  })

  it('no new function turns the RPC flag on: still only the four write RPCs call set_config', async () => {
    const r = await rows<{ proname: string }>(db, `select p.proname from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prosrc ilike '%set_config%' order by 1`)
    expect(r.map(x => x.proname)).toEqual(['complete_milestone', 'create_track', 'reopen_milestone', 'update_track'])
  })
})

describe('slugs and pretty URLs (K8)', () => {
  const slugOf = async (id: string) => (await rows<{ slug: string }>(db, 'select slug from public.courses where id = $1', [id]))[0]!.slug

  it('follow the title, with a suffix only among public courses', async () => {
    expect(await slugOf(pubCourse)).toBe('become-a-developer')
    const hidden = await save(ana, null, 'Become a developer', 'private', [])
    expect(await slugOf(hidden)).toBe('become-a-developer')
    const second = await save(ana, null, 'Become a Developer!', 'public', [])
    expect(await slugOf(second)).toBe('become-a-developer-2')
    expect(await slugOf(await save(ana, null, '🚀🔥', 'public', []))).toBe('curso')
    expect(await slugOf(await save(ana, null, 'Edit', 'public', []))).toBe('edit-2')
  })

  it('resolve a public course for anyone and a hidden one only for its owner', async () => {
    expect(await resolve(null, 'ana', 'become-a-developer')).toEqual([{ course_id: pubCourse, handle: 'ana', slug: 'become-a-developer' }])
    expect(await resolve(lu, 'ANA', 'Become-A-Developer')).toEqual([{ course_id: pubCourse, handle: 'ana', slug: 'become-a-developer' }])
    expect(await resolve(rafa, 'ana', 'for-friends')).toEqual([])
    expect(await resolve(null, 'ana', 'just-me')).toEqual([])
    expect(await resolve(ana, 'ana', 'just-me')).toEqual([{ course_id: privCourse, handle: 'ana', slug: 'just-me' }])
  })

  it('old slugs and handles keep working; a slug used only while hidden is not kept', async () => {
    const id = await save(ana, null, 'Cloud path', 'public', [pub])
    await save(ana, id, 'Cloud journey', 'public', [pub])
    expect(await resolve(null, 'ana', 'cloud-path')).toEqual([{ course_id: id, handle: 'ana', slug: 'cloud-journey' }])
    // Hidden: the old link stops working for others, still opens for the owner.
    await save(ana, id, 'Cloud journey', 'private', [pub])
    expect(await resolve(null, 'ana', 'cloud-path')).toEqual([])
    expect(await resolve(ana, 'ana', 'cloud-path')).toEqual([{ course_id: id, handle: 'ana', slug: 'cloud-journey' }])
    // Renamed while hidden: that slug was never a working link, so it is not kept (as for trails).
    await save(ana, id, 'Cloud secret', 'private', [pub])
    await save(ana, id, 'Cloud secret', 'public', [pub])
    expect(await rows(db, `select slug from public.course_slugs_old where course_id = $1 order by slug`, [id])).toEqual([{ slug: 'cloud-path' }])
    expect(await resolve(null, 'ana', 'cloud-path')).toEqual([{ course_id: id, handle: 'ana', slug: 'cloud-secret' }])

    await asUser(db, rafa, tx => tx.query(`update public.profiles set handle = 'rafael' where id = $1`, [rafa]))
    const rc = await save(rafa, null, 'Rafa course', 'public', [rafaPub])
    expect(await resolve(null, 'rafa', 'rafa-course')).toEqual([{ course_id: rc, handle: 'rafael', slug: 'rafa-course' }])
  })

  it('the history table is closed to the API roles', async () => {
    await expect(asUser(db, ana, tx => tx.query('select * from public.course_slugs_old'))).rejects.toThrow(/permission denied/)
    await expect(asUser(db, null, tx => tx.query('select * from public.course_slugs_old'))).rejects.toThrow(/permission denied/)
  })
})
