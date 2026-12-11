// @vitest-environment node
// Courses (migration 20261211000200_courses.sql, docs/spec-courses.md): owner-only writes,
// visibility per course and per trail (K2), only own trails (K1), caps, slugs and history,
// and AI tokens that read, write only through save_course and never delete.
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

/** The trails of a course this caller sees, in order, and the place each is given (K19). */
const placesSeen = (user: string | null, course: string) =>
  asUser(db, user, tx => rows<{ track_id: string, position: number }>(tx, 'select track_id, position from public.course_trails($1)', [[course]]))
    .then(r => r.map(x => [x.track_id, x.position] as const))

/** The trails of a course this caller sees, in order. */
const trailsSeen = (user: string | null, course: string) => placesSeen(user, course).then(r => r.map(x => x[0]))

/** The error a statement raises, as message and SQLSTATE. */
async function errorOf(user: string | null, sql: string, params: unknown[] = []) {
  try {
    await asUser(db, user, tx => tx.query(sql, params))
  }
  catch (e) {
    return { message: (e as Error).message, code: (e as { code?: string }).code }
  }
  throw new Error('no error')
}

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
        .rejects.toThrow(/not allowed to change this course/)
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

describe('the order never betrays a hidden trail (K19)', () => {
  it('no API role reads the raw position, not even the owner', async () => {
    for (const viewer of [ana, rafa, lu, null]) {
      await expect(asUser(db, viewer, tx => tx.query('select position from public.course_tracks'))).rejects.toThrow(/permission denied/)
      await expect(asUser(db, viewer, tx => tx.query('select * from public.course_tracks'))).rejects.toThrow(/permission denied/)
    }
  })

  it('each viewer gets the trails they see numbered 1..n; the owner keeps the full order', async () => {
    // pubCourse is [priv, pub, fr, arch]: hidden trails before, between and after the visible ones.
    expect(await placesSeen(ana, pubCourse)).toEqual([[priv, 1], [pub, 2], [fr, 3], [arch, 4]])
    expect(await placesSeen(rafa, pubCourse)).toEqual([[pub, 1], [fr, 2]])
    for (const viewer of [lu, null]) expect(await placesSeen(viewer, pubCourse)).toEqual([[pub, 1]])
    // The same visible trails with or without hidden ones around them read exactly alike.
    const bare = await save(ana, null, 'Bare', 'public', [pub, fr])
    for (const viewer of [rafa, lu, null]) expect(await placesSeen(viewer, bare)).toEqual(await placesSeen(viewer, pubCourse))
    // A course the caller may not see gives nothing, whatever ids they pass.
    for (const viewer of [lu, null]) expect(await placesSeen(viewer, frCourse)).toEqual([])
    expect(await placesSeen(rafa, privCourse)).toEqual([])
  })

  it('a gap left by a deleted trail does not show either, for the owner too', async () => {
    const gone = await createTrack(ana, 'Gone soon', 'public')
    const id = await save(ana, null, 'Gap', 'public', [pub, gone, fr])
    await asUser(db, ana, tx => tx.query('delete from public.tracks where id = $1', [gone]))
    expect(await placesSeen(ana, id)).toEqual([[pub, 1], [fr, 2]])
    expect(await placesSeen(lu, id)).toEqual([[pub, 1]])
  })

  it('one trail per place: a duplicate position is refused; save_course numbers 0..n-1', async () => {
    const id = await save(ana, null, 'Places', 'private', [pub])
    await expect(asUser(db, ana, tx => tx.query('insert into public.course_tracks (course_id, track_id, position) values ($1, $2, 0)', [id, fr])))
      .rejects.toThrow(/course_tracks_position_key/)
    await save(ana, id, 'Places', 'private', [fr, priv, pub])
    expect(await rows(db, 'select track_id, position from public.course_tracks where course_id = $1 order by position', [id]))
      .toEqual([{ track_id: fr, position: 0 }, { track_id: priv, position: 1 }, { track_id: pub, position: 2 }])
  })

  it('the API may insert only course, trail and position', async () => {
    await expect(asUser(db, ana, tx => tx.query(`insert into public.course_tracks (course_id, track_id, position, created_at) values ($1, $2, 5, now() - interval '1 year')`, [privCourse, fr])))
      .rejects.toThrow(/permission denied/)
  })
})

describe('adding a trail to someone else\'s course answers nothing (K20)', () => {
  it('a non-owner gets one and the same error whatever the course or trail', async () => {
    const full = (await rows<{ id: string }>(db, `select id from public.courses where owner_id = $1 and title = 'Full'`, [lu]))[0]!.id
    const lusTrail = (await rows<{ id: string }>(db, 'select id from public.tracks where owner_id = $1 limit 1', [lu]))[0]!.id
    const missing = '00000000-0000-4000-8000-00000000dead'
    const insert = 'insert into public.course_tracks (course_id, track_id, position) values ($1, $2, 29)'
    const cases = [
      [pubCourse, rafaPub], // own trail
      [pubCourse, lusTrail], // someone else's trail
      [pubCourse, missing], // no such trail
      [missing, rafaPub], // no such course
      [full, rafaPub], // a full course
      [privCourse, pub], // a course rafa cannot even see
    ]
    const errors = []
    for (const [course, trail] of cases) errors.push(await errorOf(rafa, insert, [course, trail]))
    expect(errors[0]).toEqual({ message: 'not allowed to change this course', code: '42501' })
    for (const e of errors) expect(e).toEqual(errors[0])
  })

  it('the owner still gets the specific answers', async () => {
    expect(await errorOf(ana, 'insert into public.course_tracks (course_id, track_id, position) values ($1, $2, 9)', [privCourse, rafaPub]))
      .toMatchObject({ code: '42501', message: expect.stringMatching(/own trails/) })
    const full = (await rows<{ id: string }>(db, `select id from public.courses where owner_id = $1 and title = 'Full'`, [lu]))[0]!.id
    const spare = await createTrack(lu, 'Spare')
    expect(await errorOf(lu, 'insert into public.course_tracks (course_id, track_id, position) values ($1, $2, 30)', [full, spare]))
      .toMatchObject({ code: '23514', message: expect.stringMatching(/at most 30/) })
  })
})

describe('AI tokens read courses, write them only through save_course, never delete (K9, K24)', () => {
  it('read the person\'s courses like the person', async () => {
    expect(await asAi(ana, tx => rows(tx, 'select id from public.courses where id = $1', [privCourse]))).toHaveLength(1)
    expect(await asAi(rafa, tx => rows<{ track_id: string }>(tx, 'select track_id from public.course_trails($1)', [[pubCourse]])).then(r => r.map(x => x.track_id)))
      .toEqual([pub, fr])
  })

  it('create and change a course through save_course, and the flag is off again afterwards', async () => {
    const [{ id }] = await asAi(ana, tx => rows<{ id: string }>(tx, 'select public.save_course(null, $1) as id', [payload('AI course', 'friends', [fr, pub])]))
    expect(await trailsSeen(ana, id!)).toEqual([fr, pub])
    await asAi(ana, async (tx) => {
      await tx.query('select public.save_course($1, $2)', [id, payload('AI course 2', 'private', [pub, priv])])
      expect(await rows(tx, 'select public.ai_write_allowed() as ok')).toEqual([{ ok: false }])
    })
    expect(await rows(db, 'select title, visibility from public.courses where id = $1', [id])).toEqual([{ title: 'AI course 2', visibility: 'private' }])
    expect(await trailsSeen(ana, id!)).toEqual([pub, priv])
    // Leaving a trail out of the list only takes it out of the course.
    expect(await rows(db, 'select id from public.tracks where id = $1', [fr])).toHaveLength(1)
  })

  it('save_course still holds K1 and the owner check for an AI token', async () => {
    await expect(asAi(ana, tx => tx.query('select public.save_course(null, $1)', [payload('AI', 'private', [rafaPub])]))).rejects.toThrow(/own trails/)
    await expect(asAi(rafa, tx => tx.query('select public.save_course($1, $2)', [privCourse, payload('AI', 'private', [rafaPub])]))).rejects.toThrow(/course not found/)
    expect(await trailsSeen(ana, privCourse)).toEqual([pub])
  })

  it('an AI token cannot empty a course through the RPC; the person still can', async () => {
    await expect(asAi(ana, tx => tx.query('select public.save_course($1, $2)', [privCourse, payload('AI', 'private', [])]))).rejects.toThrow(/at least one trail/)
    await expect(asAi(ana, tx => tx.query('select public.save_course(null, $1)', [payload('AI', 'private', [])]))).rejects.toThrow(/at least one trail/)
    expect(await trailsSeen(ana, privCourse)).toEqual([pub])
    const empty = await save(ana, null, 'Empty by hand', 'private', [])
    expect(await trailsSeen(ana, empty)).toEqual([])
  })

  it('cannot write a course or its trails directly, nor delete a course', async () => {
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

  it('save_course is the only new function that turns the RPC flag on: the five write RPCs call set_config', async () => {
    const r = await rows<{ proname: string }>(db, `select p.proname from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prosrc ilike '%set_config%' order by 1`)
    expect(r.map(x => x.proname)).toEqual(['complete_milestone', 'create_track', 'reopen_milestone', 'save_course', 'update_track'])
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

  it('an exposed slug is picked under the owner\'s lock, the one courses_count takes (K22)', async () => {
    const r = await rows<{ proname: string, prosrc: string }>(db,
      `select proname, prosrc from pg_proc where pronamespace = 'public'::regnamespace and proname in ('set_course_slug', 'enforce_course_count') order by 1`)
    expect(r).toHaveLength(2)
    for (const f of r) expect(f.prosrc).toContain(`pg_advisory_xact_lock(hashtext('courses:' || new.owner_id::text))`)
    // Two public courses with one title still get two addresses.
    const a = await save(ana, null, 'Same name', 'public', [])
    const b = await save(ana, null, 'Same name', 'public', [])
    expect(await rows(db, 'select slug from public.courses where id in ($1, $2) order by slug', [a, b])).toEqual([{ slug: 'same-name' }, { slug: 'same-name-2' }])
  })

  it('the history table is closed to the API roles', async () => {
    await expect(asUser(db, ana, tx => tx.query('select * from public.course_slugs_old'))).rejects.toThrow(/permission denied/)
    await expect(asUser(db, null, tx => tx.query('select * from public.course_slugs_old'))).rejects.toThrow(/permission denied/)
  })
})

describe('collaborators and courses (K1, K11)', () => {
  let mia: string, noa: string, pair: string, withPartner: string

  beforeAll(async () => {
    mia = await createUser(db, 'mia')
    noa = await createUser(db, 'noa')
    for (const u of [mia, noa]) await db.query(`insert into public.friendships (requester_id, addressee_id, status, responded_at) values ($1, $2, 'accepted', now())`, [ana, u])
    pair = await createTrack(ana, 'Pair trail', 'private')
    const q = (user: string, sql: string, params: unknown[]) => asUser(db, user, tx => tx.query(sql, params))
    // mia accepted; rafa's invite is still pending; noa accepted and was then removed.
    await q(ana, 'select public.invite_collaborator($1, $2)', [pair, mia])
    await q(mia, 'select public.respond_collab_invite($1, true)', [pair])
    await q(ana, 'select public.invite_collaborator($1, $2)', [pair, rafa])
    await q(ana, 'select public.invite_collaborator($1, $2)', [pair, noa])
    await q(noa, 'select public.respond_collab_invite($1, true)', [pair])
    await q(ana, 'select public.remove_collaborator($1, $2)', [pair, noa])
    withPartner = await save(ana, null, 'With a partner', 'public', [pair, pub])
  }, 60_000)

  it('an accepted collaborator of a private trail sees it in the course; pending and removed ones do not', async () => {
    expect(await placesSeen(mia, withPartner)).toEqual([[pair, 1], [pub, 2]])
    for (const viewer of [rafa, noa, lu, null]) expect(await placesSeen(viewer, withPartner)).toEqual([[pub, 1]])
  })

  it('a collaborator cannot put a trail shared with them in a course of their own (K1)', async () => {
    await expect(save(mia, null, 'Borrowed pair', 'private', [pair])).rejects.toThrow(/own trails/)
    const own = await save(mia, null, 'Mia course', 'private', [])
    await expect(asUser(db, mia, tx => tx.query('insert into public.course_tracks (course_id, track_id, position) values ($1, $2, 0)', [own, pair])))
      .rejects.toThrow(/own trails/)
    expect(await trailsSeen(mia, own)).toEqual([])
  })

  it('course_trails gives every viewer exactly the rows the course_tracks policies let them see', async () => {
    const all = (await rows<{ id: string }>(db, 'select id from public.courses')).map(r => r.id)
    for (const viewer of [ana, rafa, lu, mia, noa, null]) {
      const direct = await asUser(db, viewer, tx => rows(tx, 'select course_id, track_id from public.course_tracks order by 1, 2'))
      const ordered = await asUser(db, viewer, tx => rows(tx, 'select course_id, track_id from public.course_trails($1) order by 1, 2', [all]))
      expect(ordered).toEqual(direct)
    }
    const direct = await asAi(rafa, tx => rows(tx, 'select course_id, track_id from public.course_tracks order by 1, 2'))
    expect(await asAi(rafa, tx => rows(tx, 'select course_id, track_id from public.course_trails($1) order by 1, 2', [all]))).toEqual(direct)
  })
})

describe('the public profile of someone with only a public course (K23)', () => {
  it('a visitor reads the profile, the public courses and only their public trails', async () => {
    const kim = await createUser(db, 'kim')
    const secret = await createTrack(kim, 'Kim secret', 'private')
    const open = await createTrack(kim, 'Kim open', 'friends')
    const shown = await save(kim, null, 'Kim course', 'public', [secret, open])
    await save(kim, null, 'Kim hidden course', 'private', [secret])
    // No public trail at all, yet the profile and its public course read for a visitor.
    expect(await asUser(db, null, tx => rows(tx, 'select id from public.tracks where owner_id = $1', [kim]))).toEqual([])
    expect(await asUser(db, null, tx => rows(tx, 'select handle from public.profiles where handle = $1', ['kim']))).toEqual([{ handle: 'kim' }])
    expect(await asUser(db, null, tx => rows(tx, `select id from public.courses where owner_id = $1 and visibility = 'public'`, [kim]))).toEqual([{ id: shown }])
    expect(await asUser(db, null, tx => rows(tx, 'select track_id from public.course_trails($1)', [[shown]]))).toEqual([])
    await asUser(db, kim, tx => tx.query(`update public.tracks set visibility = 'public' where id = $1`, [open]))
    expect(await asUser(db, null, tx => rows(tx, 'select track_id, position from public.course_trails($1)', [[shown]]))).toEqual([{ track_id: open, position: 1 }])
  })
})
