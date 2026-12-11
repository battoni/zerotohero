// @vitest-environment node
// Ideas & bug reports (docs/spec-ideas.md; migration 20261211000800_ideas.sql). Ideas are read by
// every signed-in person, bug reports (and their screenshots and comments) only by the reporter
// and the admins; votes are unique and counted by the database; official replies, status, merge
// and hiding are the admins' only; app_admins is closed to clients; throttles; AI tokens read and
// never write; the idea-files bucket follows the idea; each notification kind reaches the right
// people only.
import { beforeAll, describe, expect, it } from 'vitest'
import { asAiClient, asService, asUser, createDb, createUser, rows, type Db } from './harness'

let db: Db
let owner: string, admin2: string, ana: string, rafa: string, bruno: string, carla: string

const as = <T>(user: string | null, fn: (tx: Db) => Promise<T>) => asUser(db, user, fn)
const q = <T = Record<string, unknown>>(user: string | null, sql: string, params: unknown[] = []) => as(user, tx => rows<T>(tx, sql, params))
const ai = <T = Record<string, unknown>>(user: string, sql: string, params: unknown[] = []) => asAiClient(db, user, 'claude-ai', tx => rows<T>(tx, sql, params))
const changed = async (tx: Db, sql: string, params: unknown[] = []) => (await tx.query(sql, params)).affectedRows ?? 0

async function submit(user: string, title: string, type: 'idea' | 'bug' = 'idea', extra: { description?: string, area?: string | null } = {}): Promise<string> {
  const r = await q<{ id: string }>(user, `insert into public.ideas (type, title, description, area) values ($1, $2, $3, $4) returning id`, [type, title, extra.description ?? 'Because.', extra.area ?? null])
  return r[0]!.id
}
const visibleIds = async (user: string | null, type?: string) =>
  (await q<{ id: string }>(user, `select id from public.ideas ${type ? 'where type = $1' : ''} order by created_at`, type ? [type] : [])).map(r => r.id)
const idea = (id: string) => rows<{ votes_count: number, comments_count: number, status: string, admin_note: string | null, merged_into: string | null, hidden_at: string | null, delivered_at: string | null, status_changed_at: string | null }>(db, 'select * from public.ideas where id = $1', [id]).then(r => r[0]!)
const vote = (user: string, id: string) => q(user, 'insert into public.idea_votes (idea_id) values ($1)', [id])
const unvote = (user: string, id: string) => q(user, 'delete from public.idea_votes where idea_id = $1', [id])
const comment = (user: string, id: string, body = 'Nice', official = false) =>
  q<{ id: string }>(user, 'insert into public.idea_comments (idea_id, body, is_official) values ($1, $2, $3) returning id', [id, body, official]).then(r => r[0]!.id)
/** Registers a screenshot: the database picks the id and writes the path {idea}/{id} (I24). */
const register = (user: string, ideaId: string, opts: { mime?: string, size?: number } = {}) => as(user, async (tx) => {
  const r = await rows<{ id: string, storage_path: string }>(tx, 'insert into public.idea_attachments (idea_id, mime_type, size_bytes) values ($1, $2, $3) returning id, storage_path',
    [ideaId, opts.mime ?? 'image/png', opts.size ?? 1000])
  expect(r[0]!.storage_path).toBe(`${ideaId}/${r[0]!.id}`)
  return r[0]!.id
})
const upload = (user: string | null, path: string) => as(user, tx => tx.query(`insert into storage.objects (bucket_id, name) values ('idea-files', $1)`, [path]))
const readObject = (user: string | null, path: string) => q(user, `select name from storage.objects where bucket_id = 'idea-files' and name = $1`, [path])

interface Notif { kind: string, actor_id: string | null, actor_count: number, hidden: boolean, idea_id: string | null, idea_title: string | null, idea_type: string | null, idea_status: string | null, event_count: number, read_at: string | null }
const notifs = (user: string) => q<Notif>(user, 'select * from public.my_notifications(false, null, null, 50)')
const ofKind = async (user: string, kind: string) => (await notifs(user)).filter(n => n.kind === kind)
const clearNotifs = () => db.query('delete from public.notifications')
/** Moves a person's throttle log back (it counts the last hour and day), and their ideas with it. */
const ageLog = (user: string, by: string, kind?: string) =>
  db.query(`update public.idea_rate_log set at = now() - $2::interval where user_id = $1 ${kind ? 'and kind = $3' : ''}`, kind ? [user, by, kind] : [user, by])
/** Lets a test submit freely: the throttle counts the last hour and day. */
const age = async (user: string) => {
  await db.query(`update public.ideas set created_at = now() - interval '2 days' where author_id = $1`, [user])
  await ageLog(user, '2 days')
}
/** As many throttled acts as given, already in the log (as if made in the last minutes). */
const logged = (user: string, kind: string, n: number) =>
  db.query(`insert into public.idea_rate_log (user_id, kind, at) select $1, $2, now() - interval '1 minute' from generate_series(1, $3::int)`, [user, kind, n])

beforeAll(async () => {
  db = await createDb()
  owner = await createUser(db, 'owner')
  admin2 = await createUser(db, 'helper')
  ana = await createUser(db, 'ana')
  rafa = await createUser(db, 'rafa')
  bruno = await createUser(db, 'bruno')
  carla = await createUser(db, 'carla')
  await db.query('insert into public.app_admins (user_id) values ($1), ($2)', [owner, admin2])
}, 60_000)

describe('app_admins', () => {
  it('is closed to clients: nobody reads, adds or removes an admin through the API', async () => {
    await expect(q(ana, 'select * from public.app_admins')).rejects.toThrow(/permission denied/)
    await expect(q(owner, 'select * from public.app_admins')).rejects.toThrow(/permission denied/)
    await expect(q(ana, 'insert into public.app_admins (user_id) values ($1)', [ana])).rejects.toThrow(/permission denied/)
    await expect(q(owner, 'delete from public.app_admins where user_id = $1', [admin2])).rejects.toThrow(/permission denied/)
    await expect(q(null, 'select * from public.app_admins')).rejects.toThrow(/permission denied/)
    expect(await rows(db, 'select count(*)::int as n from public.app_admins')).toEqual([{ n: 2 }])
  })

  it('is_app_admin answers for the caller only; anonymous callers cannot ask', async () => {
    expect(await q(owner, 'select public.is_app_admin() as a')).toEqual([{ a: true }])
    expect(await q(ana, 'select public.is_app_admin() as a')).toEqual([{ a: false }])
    await expect(q(null, 'select public.is_app_admin()')).rejects.toThrow(/permission denied/)
  })
})

describe('who reads what (I1)', () => {
  it('an idea is read by every signed-in person; a bug report only by its reporter and the admins; anonymous callers nothing', async () => {
    const i = await submit(ana, 'Dark mode for the cards')
    const b = await submit(ana, 'The bell shows 0 after reading', 'bug')
    expect(await visibleIds(rafa)).toContain(i)
    expect(await visibleIds(rafa)).not.toContain(b)
    expect(await visibleIds(ana)).toEqual(expect.arrayContaining([i, b]))
    expect(await visibleIds(owner)).toEqual(expect.arrayContaining([i, b]))
    expect(await visibleIds(admin2)).toEqual(expect.arrayContaining([i, b]))
    await expect(q(null, 'select id from public.ideas')).rejects.toThrow(/permission denied/)
    expect(await q(rafa, 'select public.can_view_idea($1) as ok', [b])).toEqual([{ ok: false }])
    expect(await q(ana, 'select public.can_view_idea($1) as ok', [b])).toEqual([{ ok: true }])
    await expect(q(null, 'select public.can_view_idea($1)', [i])).rejects.toThrow(/permission denied/)
    await age(ana)
  })

  it('a hidden idea is read only by the admins, its author included', async () => {
    const i = await submit(bruno, 'Buy cheap followers')
    await q(owner, 'select public.admin_set_idea_hidden($1, true)', [i])
    expect(await visibleIds(bruno)).not.toContain(i)
    expect(await visibleIds(rafa)).not.toContain(i)
    expect(await visibleIds(owner)).toContain(i)
    await q(owner, 'select public.admin_set_idea_hidden($1, false)', [i])
    expect(await visibleIds(rafa)).toContain(i)
    await age(bruno)
  })
})

describe('submitting', () => {
  it('writes only type, title, description and area, as oneself; the rest belongs to the database and the admins', async () => {
    await expect(q(ana, `insert into public.ideas (type, title, author_id) values ('idea', 'Spoofed', $1)`, [rafa])).rejects.toThrow(/permission denied/)
    await expect(q(ana, `insert into public.ideas (type, title, status) values ('idea', 'Planned already', 'planned')`)).rejects.toThrow(/permission denied/)
    await expect(q(ana, `insert into public.ideas (type, title, votes_count) values ('idea', 'Popular', 99)`)).rejects.toThrow(/permission denied/)
    // The id is the database's (I24).
    await expect(q(ana, `insert into public.ideas (id, type, title) values ($1, 'idea', 'My own id')`, [crypto.randomUUID()])).rejects.toThrow(/permission denied/)
    const i = await submit(ana, '   Trimmed title   ', 'idea', { area: 'trails' })
    expect(await rows(db, 'select author_id, title, status, votes_count from public.ideas where id = $1', [i])).toEqual([{ author_id: ana, title: 'Trimmed title', status: 'received', votes_count: 0 }])
    await expect(q(ana, `update public.ideas set title = 'Changed' where id = $1`, [i])).rejects.toThrow(/permission denied/)
    await expect(q(owner, `update public.ideas set status = 'planned' where id = $1`, [i])).rejects.toThrow(/permission denied/)
    await age(ana)
  })

  it('checks type, title (3–120), description (≤ 5000) and area', async () => {
    await expect(submit(ana, 'Hi')).rejects.toThrow(/ideas_title/)
    await expect(submit(ana, 'x'.repeat(121))).rejects.toThrow(/ideas_title/)
    await expect(submit(ana, 'Long story', 'idea', { description: 'x'.repeat(5001) })).rejects.toThrow(/ideas_description/)
    await expect(q(ana, `insert into public.ideas (type, title) values ('rant', 'Not a kind')`)).rejects.toThrow(/ideas_type/)
    await expect(submit(ana, 'Somewhere', 'idea', { area: 'kitchen' })).rejects.toThrow(/ideas_area/)
  })

  it('throttles: the sixth submission within the hour is refused; the admins are not throttled', async () => {
    for (let k = 1; k <= 5; k++) await submit(carla, `Carla idea ${k}`, k % 2 ? 'idea' : 'bug')
    await expect(submit(carla, 'Carla idea 6')).rejects.toThrow(/too many ideas this hour/)
    await ageLog(carla, '2 hours')
    await submit(carla, 'Carla after an hour')
    for (let k = 1; k <= 7; k++) await submit(owner, `Owner note ${k}`)
    await age(carla)
    await age(owner)
  })

  it('throttles to 20 a day', async () => {
    await age(carla)
    // 20 submissions earlier today (withdrawn or not: only the log counts, I21).
    await logged(carla, 'idea', 20)
    await ageLog(carla, '3 hours')
    await expect(submit(carla, 'One more today')).rejects.toThrow(/too many ideas today/)
    await ageLog(carla, '25 hours')
    await submit(carla, 'A day later')
    await age(carla)
  })

  it('withdrawing gives no room back: submit, withdraw, submit hits the hourly limit (I21)', async () => {
    await age(rafa)
    for (let k = 1; k <= 5; k++) {
      const id = await submit(rafa, `Withdrawn ${k}`)
      expect(await as(rafa, tx => changed(tx, 'delete from public.ideas where id = $1', [id]))).toBe(1)
    }
    expect(await rows(db, 'select count(*)::int as n from public.ideas where author_id = $1 and title like $2', [rafa, 'Withdrawn %'])).toEqual([{ n: 0 }])
    await expect(submit(rafa, 'Withdrawn 6')).rejects.toThrow(/too many ideas this hour/)
    await age(rafa)
  })

  it('the throttle log is closed to clients, trimmed by the secret key only; admins are not logged', async () => {
    await expect(q(ana, 'select * from public.idea_rate_log')).rejects.toThrow(/permission denied/)
    await expect(q(ana, `insert into public.idea_rate_log (user_id, kind) values ($1, 'idea')`, [ana])).rejects.toThrow(/permission denied/)
    await expect(q(ana, 'delete from public.idea_rate_log')).rejects.toThrow(/permission denied/)
    await expect(q(owner, 'select public.idea_rate_log_trim()')).rejects.toThrow(/permission denied/)
    await db.query(`insert into public.idea_rate_log (user_id, kind, at) values ($1, 'comment', now() - interval '3 days'), ($2, 'idea', now() - interval '3 days')`, [bruno, carla])
    const trimmed = await asService(db, tx => rows<{ n: number }>(tx, 'select public.idea_rate_log_trim() as n'))
    expect(trimmed[0]!.n).toBeGreaterThanOrEqual(2)
    expect(await rows(db, `select count(*)::int as n from public.idea_rate_log where at < now() - interval '1 day'`)).toEqual([{ n: 0 }])
    await submit(owner, 'Admin, unlogged')
    expect(await rows(db, 'select count(*)::int as n from public.idea_rate_log where user_id = $1', [owner])).toEqual([{ n: 0 }])
    await age(owner)
  })

  it('the author withdraws an untouched submission; after a vote or a comment only an admin removes it', async () => {
    const a = await submit(rafa, 'Withdraw me')
    expect(await as(rafa, tx => changed(tx, 'delete from public.ideas where id = $1', [a]))).toBe(1)
    const b = await submit(rafa, 'Voted on')
    await vote(ana, b)
    expect(await as(rafa, tx => changed(tx, 'delete from public.ideas where id = $1', [b]))).toBe(0)
    expect(await as(ana, tx => changed(tx, 'delete from public.ideas where id = $1', [b]))).toBe(0)
    expect(await as(owner, tx => changed(tx, 'delete from public.ideas where id = $1', [b]))).toBe(1)
    await age(rafa)
  })
})

describe('votes', () => {
  it('one per person and idea; the count follows every vote and unvote', async () => {
    const i = await submit(ana, 'Votable')
    await vote(rafa, i)
    await expect(vote(rafa, i)).rejects.toThrow(/duplicate key/)
    await vote(bruno, i)
    await vote(ana, i)
    expect((await idea(i)).votes_count).toBe(3)
    await unvote(bruno, i)
    expect((await idea(i)).votes_count).toBe(2)
    expect(await rows(db, 'select count(*)::int as n from public.idea_votes where idea_id = $1', [i])).toEqual([{ n: 2 }])
    await age(ana)
  })

  it('who voted is private: each person reads only their own votes, and removes only their own', async () => {
    const i = await submit(ana, 'Private votes')
    await vote(rafa, i)
    expect(await q(bruno, 'select user_id from public.idea_votes where idea_id = $1', [i])).toEqual([])
    expect(await q(rafa, 'select user_id from public.idea_votes where idea_id = $1', [i])).toEqual([{ user_id: rafa }])
    expect(await as(bruno, tx => changed(tx, 'delete from public.idea_votes where idea_id = $1', [i]))).toBe(0)
    await expect(q(bruno, 'insert into public.idea_votes (idea_id, user_id) values ($1, $2)', [i, rafa])).rejects.toThrow(/permission denied/)
    await expect(q(null, 'select * from public.idea_votes')).rejects.toThrow(/permission denied/)
    await age(ana)
  })

  it('bugs, hidden and merged ideas take no votes', async () => {
    const b = await submit(ana, 'A bug', 'bug')
    await expect(vote(ana, b)).rejects.toThrow(/row-level security/)
    await expect(vote(owner, b)).rejects.toThrow(/row-level security/)
    const h = await submit(ana, 'Hidden one')
    await q(owner, 'select public.admin_set_idea_hidden($1, true)', [h])
    await expect(vote(owner, h)).rejects.toThrow(/row-level security/)
    const dup = await submit(ana, 'Duplicate one')
    const orig = await submit(rafa, 'Original one')
    await q(owner, 'select public.admin_merge_idea($1, $2)', [dup, orig])
    await expect(vote(bruno, dup)).rejects.toThrow(/row-level security/)
    await age(ana)
    await age(rafa)
  })

  it('a vote that raced a merge or a hide is refused under the row lock (I25)', async () => {
    // The insert policy read the idea before the merge committed; sequentially, that is a vote
    // written past the policy (as the superuser here), which the trigger still refuses.
    const dup = await submit(ana, 'Raced duplicate')
    const orig = await submit(rafa, 'Raced original')
    await q(owner, 'select public.admin_merge_idea($1, $2)', [dup, orig])
    await expect(db.query('insert into public.idea_votes (idea_id, user_id) values ($1, $2)', [dup, bruno])).rejects.toThrow(/no longer takes votes/)
    const h = await submit(ana, 'Raced hide')
    await q(owner, 'select public.admin_set_idea_hidden($1, true)', [h])
    await expect(db.query('insert into public.idea_votes (idea_id, user_id) values ($1, $2)', [h, bruno])).rejects.toThrow(/no longer takes votes/)
    expect((await idea(dup)).votes_count).toBe(0)
    // Taking a vote back is never refused.
    await vote(carla, orig)
    await q(owner, 'select public.admin_set_idea_hidden($1, true)', [orig])
    expect(await as(carla, tx => changed(tx, 'delete from public.idea_votes where idea_id = $1', [orig]))).toBe(1)
    expect((await idea(orig)).votes_count).toBe(0)
    await age(ana)
    await age(rafa)
  })
})

describe('comments', () => {
  it('anyone signed in comments on an idea; the count follows; oldest first', async () => {
    const i = await submit(ana, 'Discuss me')
    await comment(rafa, i, 'First')
    await comment(bruno, i, 'Second')
    expect((await idea(i)).comments_count).toBe(2)
    expect((await q<{ body: string }>(carla, 'select body from public.idea_comments where idea_id = $1 order by created_at', [i])).map(r => r.body)).toEqual(['First', 'Second'])
    await expect(comment(rafa, i, '   ')).rejects.toThrow(/idea_comments_body/)
    await expect(comment(rafa, i, 'x'.repeat(2001))).rejects.toThrow(/idea_comments_body/)
    await expect(q(rafa, 'insert into public.idea_comments (idea_id, body, author_id) values ($1, $2, $3)', [i, 'as ana', ana])).rejects.toThrow(/permission denied/)
    await expect(q(null, 'select * from public.idea_comments')).rejects.toThrow(/permission denied/)
    await age(ana)
  })

  it('only an admin writes an official reply', async () => {
    const i = await submit(ana, 'Needs an answer')
    await expect(comment(rafa, i, 'Official!', true)).rejects.toThrow(/row-level security/)
    await expect(comment(ana, i, 'Official!', true)).rejects.toThrow(/row-level security/)
    await comment(owner, i, 'We are on it.', true)
    expect(await q(rafa, 'select body, is_official from public.idea_comments where idea_id = $1', [i])).toEqual([{ body: 'We are on it.', is_official: true }])
    await age(ana)
  })

  it('a bug\'s thread is read and written only by the reporter and the admins', async () => {
    const b = await submit(ana, 'Crash on save', 'bug')
    await comment(ana, b, 'Happens on my phone')
    await comment(owner, b, 'Thanks, looking', true)
    await expect(comment(rafa, b, 'Me too')).rejects.toThrow(/row-level security/)
    expect(await q(rafa, 'select id from public.idea_comments where idea_id = $1', [b])).toEqual([])
    expect(await q(ana, 'select id from public.idea_comments where idea_id = $1', [b])).toHaveLength(2)
    expect(await q(admin2, 'select id from public.idea_comments where idea_id = $1', [b])).toHaveLength(2)
    await age(ana)
  })

  it('hidden comments leave the count and are read only by the admins; people delete only their own', async () => {
    const i = await submit(ana, 'Moderated thread')
    const spam = await comment(bruno, i, 'Buy now')
    const ok = await comment(rafa, i, 'Good idea')
    await expect(q(rafa, 'select public.admin_set_comment_hidden($1, true)', [spam])).rejects.toThrow(/admins only/)
    await q(owner, 'select public.admin_set_comment_hidden($1, true)', [spam])
    expect((await idea(i)).comments_count).toBe(1)
    expect((await q<{ id: string }>(carla, 'select id from public.idea_comments where idea_id = $1', [i])).map(r => r.id)).toEqual([ok])
    expect(await q(bruno, 'select id from public.idea_comments where id = $1', [spam])).toEqual([])
    expect(await q(owner, 'select id from public.idea_comments where id = $1', [spam])).toEqual([{ id: spam }])
    await q(owner, 'select public.admin_set_comment_hidden($1, false)', [spam])
    expect((await idea(i)).comments_count).toBe(2)
    expect(await as(bruno, tx => changed(tx, 'delete from public.idea_comments where id = $1', [ok]))).toBe(0)
    expect(await as(rafa, tx => changed(tx, 'delete from public.idea_comments where id = $1', [ok]))).toBe(1)
    expect(await as(owner, tx => changed(tx, 'delete from public.idea_comments where id = $1', [spam]))).toBe(1)
    expect((await idea(i)).comments_count).toBe(0)
    await expect(q(rafa, `update public.idea_comments set body = 'edited'`)).rejects.toThrow(/permission denied/)
    await age(ana)
  })

  it('no comments on hidden or merged ideas', async () => {
    const h = await submit(ana, 'Hidden thread')
    await q(owner, 'select public.admin_set_idea_hidden($1, true)', [h])
    await expect(comment(owner, h, 'Hm')).rejects.toThrow(/row-level security/)
    const dup = await submit(ana, 'Merged thread')
    const orig = await submit(rafa, 'Main thread')
    await q(owner, 'select public.admin_merge_idea($1, $2)', [dup, orig])
    await expect(comment(rafa, dup, 'Late')).rejects.toThrow(/row-level security/)
    await age(ana)
    await age(rafa)
  })

  it('throttles: at most 30 comments an hour per person; the admins are not throttled', async () => {
    const i = await submit(ana, 'Busy thread')
    await db.query(`insert into public.idea_comments (idea_id, author_id, body) select $1, $2, 'c' || g from generate_series(1, 30) g`, [i, carla])
    await expect(comment(carla, i, 'One too many')).rejects.toThrow(/too many comments this hour/)
    await db.query(`insert into public.idea_comments (idea_id, author_id, body) select $1, $2, 'c' || g from generate_series(1, 30) g`, [i, owner])
    await comment(owner, i, 'Still fine')
    await db.query('delete from public.idea_comments where idea_id = $1', [i])
    // Deleted, they still count (I21).
    await expect(comment(carla, i, 'After the cleanup')).rejects.toThrow(/too many comments this hour/)
    await age(carla)
    await age(ana)
  })

  it('comment, delete, comment: still counted by the throttle, and the author\'s bell does not ring again (I21, I22)', async () => {
    const i = await submit(ana, 'Comment loop')
    await clearNotifs()
    const c1 = await comment(bruno, i, 'First try')
    await db.query('update public.notifications set read_at = now() where recipient_id = $1', [ana])
    // The deleted comment leaves the bell: the row had only it, so the row goes.
    expect(await as(bruno, tx => changed(tx, 'delete from public.idea_comments where id = $1', [c1]))).toBe(1)
    expect(await ofKind(ana, 'idea_comment')).toEqual([])
    // Commenting again within the hour puts it back quietly: the same row, still read.
    await comment(bruno, i, 'Second try')
    const back = await ofKind(ana, 'idea_comment')
    expect(back).toMatchObject([{ actor_id: bruno, actor_count: 1, event_count: 1 }])
    expect(back[0]!.read_at).not.toBeNull()
    // The loop is bounded: 28 more in the log make 30 this hour, deleted or not.
    await logged(bruno, 'comment', 28)
    await expect(comment(bruno, i, 'Third try')).rejects.toThrow(/too many comments this hour/)
    await age(bruno)
    await age(ana)
  })

  it('a deleted comment leaves the collapsed row: the count goes down, the author leaves only with no other comment there; an official reply takes its row (I22)', async () => {
    const i = await submit(ana, 'Retract from the row')
    await clearNotifs()
    const r1 = await comment(rafa, i, 'One')
    await comment(rafa, i, 'Two')
    const b3 = await comment(bruno, i, 'Three')
    expect(await ofKind(ana, 'idea_comment')).toMatchObject([{ actor_id: bruno, actor_count: 2, event_count: 3 }])
    await q(rafa, 'delete from public.idea_comments where id = $1', [r1])
    expect(await ofKind(ana, 'idea_comment')).toMatchObject([{ actor_count: 2, event_count: 2 }])
    await q(owner, 'delete from public.idea_comments where id = $1', [b3])
    expect(await ofKind(ana, 'idea_comment')).toMatchObject([{ actor_id: rafa, actor_count: 1, event_count: 1 }])
    const reply = await comment(owner, i, 'Official', true)
    expect(await ofKind(ana, 'idea_reply')).toHaveLength(1)
    await q(owner, 'delete from public.idea_comments where id = $1', [reply])
    expect(await ofKind(ana, 'idea_reply')).toEqual([])
    // On a bug, the reporter's deleted comment leaves the admins' rows too.
    const bug = await submit(ana, 'Retract on a bug', 'bug')
    await clearNotifs()
    const mine = await comment(ana, bug, 'Extra detail')
    expect(await ofKind(owner, 'idea_comment')).toHaveLength(1)
    await q(ana, 'delete from public.idea_comments where id = $1', [mine])
    expect(await ofKind(owner, 'idea_comment')).toEqual([])
    expect(await ofKind(admin2, 'idea_comment')).toEqual([])
    await age(rafa)
    await age(ana)
  })
})

describe('admin acts', () => {
  it('status with its note, delivered_at set and walked back; only admins, never an AI token', async () => {
    const i = await submit(ana, 'Status me')
    await expect(q(ana, `select public.admin_set_idea_status($1, 'planned', 'mine')`, [i])).rejects.toThrow(/admins only/)
    await expect(q(null, `select public.admin_set_idea_status($1, 'planned', null)`, [i])).rejects.toThrow(/permission denied/)
    await expect(ai(owner, `select public.admin_set_idea_status($1, 'planned', null)`, [i])).rejects.toThrow(/AI app/)
    await expect(q(owner, `select public.admin_set_idea_status($1, 'merged', null)`, [i])).rejects.toThrow(/unknown status/)
    await expect(q(owner, `select public.admin_set_idea_status($1, 'done', null)`, [i])).rejects.toThrow(/unknown status/)
    await expect(q(owner, `select public.admin_set_idea_status($1, 'planned', $2)`, [i, 'x'.repeat(2001)])).rejects.toThrow(/2000/)
    await expect(q(owner, `select public.admin_set_idea_status($1, 'planned', null)`, [crypto.randomUUID()])).rejects.toThrow(/not found/)
    await q(owner, `select public.admin_set_idea_status($1, 'planned', '  January  ')`, [i])
    expect(await idea(i)).toMatchObject({ status: 'planned', admin_note: 'January', delivered_at: null })
    await q(owner, `select public.admin_set_idea_status($1, 'delivered', 'Shipped')`, [i])
    const delivered = (await idea(i)).delivered_at
    expect(delivered).not.toBeNull()
    await q(owner, `select public.admin_set_idea_status($1, 'delivered', 'Shipped, really')`, [i])
    expect((await idea(i)).delivered_at).toEqual(delivered)
    await q(owner, `select public.admin_set_idea_status($1, 'in_progress', '')`, [i])
    expect(await idea(i)).toMatchObject({ status: 'in_progress', admin_note: null, delivered_at: null })
    await age(ana)
  })

  it('merge moves the votes (someone on both counts once) and points the duplicate at the original', async () => {
    const dup = await submit(ana, 'Export to PDF')
    const orig = await submit(rafa, 'Print a trail')
    await vote(bruno, dup)
    await vote(carla, dup)
    await vote(carla, orig)
    await expect(q(ana, 'select public.admin_merge_idea($1, $2)', [dup, orig])).rejects.toThrow(/admins only/)
    await expect(q(owner, 'select public.admin_merge_idea($1, $1)', [dup])).rejects.toThrow(/itself/)
    await q(owner, 'select public.admin_merge_idea($1, $2)', [dup, orig])
    expect(await idea(dup)).toMatchObject({ status: 'merged', merged_into: orig, votes_count: 0 })
    expect((await idea(orig)).votes_count).toBe(2)
    await expect(q(owner, 'select public.admin_merge_idea($1, $2)', [dup, orig])).rejects.toThrow(/already merged/)
    const other = await submit(bruno, 'Into a merged one')
    await expect(q(owner, 'select public.admin_merge_idea($1, $2)', [other, dup])).rejects.toThrow(/unmerged target/)
    const bug = await submit(bruno, 'A bug, not an idea', 'bug')
    await expect(q(owner, 'select public.admin_merge_idea($1, $2)', [bug, orig])).rejects.toThrow(/same kind/)
    // Unmerge: any other status clears the pointer.
    await q(owner, `select public.admin_set_idea_status($1, 'received', null)`, [dup])
    expect(await idea(dup)).toMatchObject({ status: 'received', merged_into: null })
    for (const u of [ana, rafa, bruno]) await age(u)
  })

  it('never a chain: merging an original that has duplicates takes them along; its comments stay on it (I10, I26)', async () => {
    const a = await submit(ana, 'Chain A')
    const c = await submit(bruno, 'Chain C, duplicate of A')
    const b = await submit(rafa, 'Chain B, the one to keep')
    await vote(carla, c)
    await q(owner, 'select public.admin_merge_idea($1, $2)', [c, a])
    await comment(carla, a, 'A comment on A')
    await q(owner, 'select public.admin_merge_idea($1, $2)', [a, b])
    expect(await idea(a)).toMatchObject({ status: 'merged', merged_into: b })
    expect(await idea(c)).toMatchObject({ status: 'merged', merged_into: b })
    expect((await idea(b)).votes_count).toBe(1)
    expect(await rows(db, 'select idea_id from public.idea_comments where body = $1', ['A comment on A'])).toEqual([{ idea_id: a }])
    await expect(q(owner, 'select public.admin_merge_idea($1, $2)', [b, a])).rejects.toThrow(/unmerged target/)
    for (const u of [ana, rafa, bruno, carla]) await age(u)
  })

  it('hide is admins only', async () => {
    const i = await submit(ana, 'Hide attempt')
    await expect(q(ana, 'select public.admin_set_idea_hidden($1, true)', [i])).rejects.toThrow(/admins only/)
    await expect(ai(owner, 'select public.admin_set_idea_hidden($1, true)', [i])).rejects.toThrow(/AI app/)
    expect((await idea(i)).hidden_at).toBeNull()
    await age(ana)
  })
})

describe('screenshots and the idea-files bucket (I2)', () => {
  it('only the author registers, at the fixed path, images only, up to 5 MB, at most 5 per submission', async () => {
    const i = await submit(ana, 'With screenshots')
    await expect(register(rafa, i)).rejects.toThrow(/row-level security/)
    // Neither the id nor the path is the client's (I24).
    await expect(q(ana, `insert into public.idea_attachments (idea_id, mime_type, size_bytes, storage_path) values ($1, 'image/png', 1, $2)`, [i, `${i}/../x`])).rejects.toThrow(/permission denied/)
    await expect(q(ana, `insert into public.idea_attachments (id, idea_id, mime_type, size_bytes) values ($1, $2, 'image/png', 1)`, [crypto.randomUUID(), i])).rejects.toThrow(/permission denied/)
    await expect(register(ana, i, { mime: 'image/svg+xml' })).rejects.toThrow(/check constraint/)
    await expect(register(ana, i, { mime: 'application/pdf' })).rejects.toThrow(/check constraint/)
    await expect(register(ana, i, { size: 5 * 1024 * 1024 + 1 })).rejects.toThrow(/check constraint/)
    await expect(ai(ana, `insert into public.idea_attachments (idea_id, mime_type, size_bytes) values ($1, 'image/png', 1)`, [i])).rejects.toThrow(/row-level security/)
    for (const mime of ['image/png', 'image/jpeg', 'image/webp', 'image/gif']) await register(ana, i, { mime, size: 5 * 1024 * 1024 })
    await register(ana, i)
    await expect(register(ana, i)).rejects.toThrow(/at most 5 screenshots/)
    await age(ana)
  })

  it('screenshots count in the throttle: 25 an hour, 100 a day, withdrawn or not (I21)', async () => {
    await age(bruno)
    const i = await submit(bruno, 'Upload loop')
    await logged(bruno, 'upload', 25)
    await expect(register(bruno, i)).rejects.toThrow(/too many screenshots this hour/)
    await ageLog(bruno, '2 hours', 'upload')
    await logged(bruno, 'upload', 75)
    await ageLog(bruno, '3 hours', 'upload')
    await expect(register(bruno, i)).rejects.toThrow(/too many screenshots today/)
    await age(bruno)
  })

  it('no screenshots once someone acted on it (status moved)', async () => {
    const i = await submit(ana, 'Triaged')
    await q(owner, `select public.admin_set_idea_status($1, 'planned', null)`, [i])
    await expect(register(ana, i)).rejects.toThrow(/row-level security/)
    await age(ana)
  })

  it('Storage takes only a registered path, from the person who registered it', async () => {
    const i = await submit(ana, 'Upload rules', 'bug')
    const f = await register(ana, i)
    await expect(upload(ana, `${i}/${crypto.randomUUID()}`)).rejects.toThrow(/row-level security/)
    await expect(upload(rafa, `${i}/${f}`)).rejects.toThrow(/row-level security/)
    await expect(upload(owner, `${i}/${f}`)).rejects.toThrow(/row-level security/)
    await expect(upload(null, `${i}/${f}`)).rejects.toThrow(/row-level security/)
    await upload(ana, `${i}/${f}`)
    await age(ana)
  })

  it('an idea\'s screenshots are read by every signed-in person; a bug\'s only by the reporter and the admins', async () => {
    const i = await submit(ana, 'Public screenshot')
    const fi = await register(ana, i)
    await upload(ana, `${i}/${fi}`)
    const b = await submit(ana, 'Private screenshot', 'bug')
    const fb = await register(ana, b)
    await upload(ana, `${b}/${fb}`)
    expect(await readObject(rafa, `${i}/${fi}`)).toHaveLength(1)
    expect(await readObject(null, `${i}/${fi}`)).toEqual([])
    expect(await readObject(rafa, `${b}/${fb}`)).toEqual([])
    expect(await readObject(null, `${b}/${fb}`)).toEqual([])
    expect(await readObject(ana, `${b}/${fb}`)).toHaveLength(1)
    expect(await readObject(owner, `${b}/${fb}`)).toHaveLength(1)
    expect(await q(rafa, 'select id from public.idea_attachments where idea_id = $1', [b])).toEqual([])
    expect(await q(admin2, 'select id from public.idea_attachments where idea_id = $1', [b])).toEqual([{ id: fb }])
    // Nobody else removes it; the AI token of the reporter reads it but never removes it.
    expect(await as(rafa, tx => changed(tx, `delete from storage.objects where bucket_id = 'idea-files' and name = $1`, [`${b}/${fb}`]))).toBe(0)
    expect(await ai(ana, `select name from storage.objects where bucket_id = 'idea-files' and name = $1`, [`${b}/${fb}`])).toHaveLength(1)
    expect(await asAiClient(db, ana, 'claude-ai', tx => changed(tx, `delete from storage.objects where bucket_id = 'idea-files' and name = $1`, [`${b}/${fb}`]))).toBe(0)
    await expect(asAiClient(db, ana, 'claude-ai', tx => tx.query(`insert into storage.objects (bucket_id, name) values ('idea-files', $1)`, [`${b}/${fb}`]))).rejects.toThrow(/row-level security/)
    // A hidden idea's screenshots follow it.
    await q(owner, 'select public.admin_set_idea_hidden($1, true)', [i])
    expect(await readObject(rafa, `${i}/${fi}`)).toEqual([])
    expect(await readObject(ana, `${i}/${fi}`)).toEqual([])
    expect(await readObject(owner, `${i}/${fi}`)).toHaveLength(1)
    await age(ana)
  })

  it('once the admins acted on it, the uploader can no longer swap the picture; an admin still removes it (I23)', async () => {
    const b = await submit(ana, 'Evidence stays', 'bug')
    const f = await register(ana, b)
    const path = `${b}/${f}`
    await upload(ana, path)
    // While received, the uploader may replace it (delete, upload again).
    expect(await as(ana, tx => changed(tx, `delete from storage.objects where bucket_id = 'idea-files' and name = $1`, [path]))).toBe(1)
    await upload(ana, path)
    await q(owner, `select public.admin_set_idea_status($1, 'under_review', null)`, [b])
    expect(await as(ana, tx => changed(tx, `delete from storage.objects where bucket_id = 'idea-files' and name = $1`, [path]))).toBe(0)
    expect(await readObject(owner, path)).toHaveLength(1)
    // Hidden: no upload either.
    const g = await submit(ana, 'Hidden evidence', 'bug')
    const gf = await register(ana, g)
    await q(owner, 'select public.admin_set_idea_hidden($1, true)', [g])
    await expect(upload(ana, `${g}/${gf}`)).rejects.toThrow(/row-level security/)
    // Registered, never uploaded, and the status moved: the path is closed for good.
    const h = await submit(ana, 'Late upload', 'bug')
    const hf = await register(ana, h)
    await q(owner, `select public.admin_set_idea_status($1, 'planned', null)`, [h])
    await expect(upload(ana, `${h}/${hf}`)).rejects.toThrow(/row-level security/)
    // The admin removes the object whatever the status.
    expect(await as(owner, tx => changed(tx, `delete from storage.objects where bucket_id = 'idea-files' and name = $1`, [path]))).toBe(1)
    await age(ana)
  })

  it('a row whose object is stored is not deleted alone: the object first (uploader or admin), or a cascade', async () => {
    const i = await submit(ana, 'Guarded screenshot')
    const f = await register(ana, i)
    const path = `${i}/${f}`
    await upload(ana, path)
    await expect(q(ana, 'delete from public.idea_attachments where id = $1', [f])).rejects.toThrow(/remove the stored file/)
    await as(owner, async (tx) => {
      expect(await changed(tx, `delete from storage.objects where bucket_id = 'idea-files' and name = $1`, [path])).toBe(1)
      expect(await changed(tx, 'delete from public.idea_attachments where id = $1', [f])).toBe(1)
    })
    // Deleting the idea takes the rows along; the object is left for the sweep.
    const g = await register(ana, i)
    await upload(ana, `${i}/${g}`)
    expect(await as(ana, tx => changed(tx, 'delete from public.ideas where id = $1', [i]))).toBe(1)
    expect(await rows(db, 'select id from public.idea_attachments where idea_id = $1', [i])).toEqual([])
    await age(ana)
  })

  it('the sweep lists orphans and files bigger than declared, older than an hour, for the secret key only', async () => {
    const i = await submit(ana, 'Sweep me')
    const f = await register(ana, i, { size: 100 })
    await upload(ana, `${i}/${f}`)
    await db.query(`update storage.objects set created_at = now() - interval '2 hours', metadata = '{"size": 5000}' where name = $1`, [`${i}/${f}`])
    await db.query(`insert into storage.objects (bucket_id, name, created_at) values ('idea-files', 'gone/orphan', now() - interval '2 hours'), ('idea-files', 'gone/fresh', now())`)
    const r = await asService(db, tx => rows<{ name: string, reason: string }>(tx, 'select name, reason from public.idea_files_to_sweep(100) order by name'))
    expect(r).toEqual(expect.arrayContaining([{ name: 'gone/orphan', reason: 'orphan' }, { name: `${i}/${f}`, reason: 'size' }]))
    expect(r.map(x => x.name)).not.toContain('gone/fresh')
    await expect(q(owner, 'select * from public.idea_files_to_sweep(10)')).rejects.toThrow(/permission denied/)
    await db.query(`delete from storage.objects where name like 'gone/%'`)
    await age(ana)
  })
})

describe('AI tokens (read-only)', () => {
  it('read what their person reads, and never submit, vote, comment or moderate', async () => {
    const i = await submit(rafa, 'Readable by AI')
    const b = await submit(rafa, 'AI reads own bug', 'bug')
    expect((await ai<{ id: string }>(rafa, 'select id from public.ideas')).map(r => r.id)).toEqual(expect.arrayContaining([i, b]))
    expect((await ai<{ id: string }>(ana, 'select id from public.ideas')).map(r => r.id)).not.toContain(b)
    await expect(ai(rafa, `insert into public.ideas (type, title) values ('idea', 'From the AI')`)).rejects.toThrow(/row-level security/)
    await expect(ai(ana, 'insert into public.idea_votes (idea_id) values ($1)', [i])).rejects.toThrow(/row-level security/)
    await expect(ai(ana, `insert into public.idea_comments (idea_id, body) values ($1, 'From the AI')`, [i])).rejects.toThrow(/row-level security/)
    await vote(ana, i)
    await comment(ana, i, 'Mine')
    expect(await asAiClient(db, ana, 'claude-ai', tx => changed(tx, 'delete from public.idea_votes where idea_id = $1', [i]))).toBe(0)
    expect(await asAiClient(db, ana, 'claude-ai', tx => changed(tx, 'delete from public.idea_comments where idea_id = $1', [i]))).toBe(0)
    const untouched = await submit(rafa, 'Untouched for AI')
    expect(await asAiClient(db, rafa, 'claude-ai', tx => changed(tx, 'delete from public.ideas where id = $1', [untouched]))).toBe(0)
    await expect(ai(owner, 'select public.admin_set_comment_hidden(id, true) from public.idea_comments limit 1')).rejects.toThrow(/AI app/)
    await expect(ai(owner, 'select public.admin_merge_idea($1, $2)', [untouched, i])).rejects.toThrow(/AI app/)
    await age(rafa)
  })

  it('every new table has the three restrictive policies on client_id, and so does the bucket', async () => {
    const tables = ['app_admins', 'ideas', 'idea_votes', 'idea_comments', 'idea_attachments', 'idea_rate_log']
    const r = await rows<{ tablename: string, cmd: string, qual: string | null, with_check: string | null }>(db,
      `select tablename, cmd, qual, with_check from pg_policies where schemaname = 'public' and permissive = 'RESTRICTIVE' and tablename = any($1) order by 1, 2`, [tables])
    for (const t of tables) {
      const mine = r.filter(x => x.tablename === t)
      expect(mine.map(x => x.cmd)).toEqual(['DELETE', 'INSERT', 'UPDATE'])
      for (const p of mine) expect(`${p.qual ?? ''} ${p.with_check ?? ''}`).toMatch(/client_id/)
    }
    const s = await rows<{ cmd: string }>(db, `select cmd from pg_policies where schemaname = 'storage' and permissive = 'RESTRICTIVE' and policyname like 'idea files:%' order by cmd`)
    expect(s.map(x => x.cmd)).toEqual(['DELETE', 'INSERT', 'UPDATE'])
  })

  it('no new function calls set_config (the five of ai-token-guard stay five)', async () => {
    const r = await rows<{ proname: string }>(db, `select p.proname from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prosrc ilike '%set_config%' order by 1`)
    expect(r.map(x => x.proname)).toEqual(['complete_milestone', 'create_track', 'reopen_milestone', 'save_course', 'update_track'])
  })

  it('the internal functions are closed to the API roles', async () => {
    for (const fn of ['notify_idea(uuid, text, uuid, uuid, text, interval, jsonb)', 'require_app_admin()', 'idea_files_to_sweep(integer)', 'enforce_idea_limits()', 'drop_bug_reports()', 'idea_throttle(uuid, text)', 'idea_rate_log_trim()', 'notify_idea_comment_deleted()']) {
      expect(await rows(db, `select has_function_privilege('authenticated', 'public.${fn}', 'execute') as ok`)).toEqual([{ ok: false }])
      expect(await rows(db, `select has_function_privilege('anon', 'public.${fn}', 'execute') as ok`)).toEqual([{ ok: false }])
    }
  })
})

describe('notifications (I4)', () => {
  it('a new bug report goes to every admin, never to the reporter or anyone else; an admin reporting does not hear about it', async () => {
    await clearNotifs()
    const b = await submit(ana, 'Avatar is blurry', 'bug')
    for (const a of [owner, admin2]) expect(await ofKind(a, 'bug_report')).toMatchObject([{ actor_id: ana, idea_id: b, idea_title: 'Avatar is blurry', idea_type: 'bug', hidden: false }])
    expect(await notifs(ana)).toEqual([])
    expect(await notifs(rafa)).toEqual([])
    const own = await submit(owner, 'Found it myself', 'bug')
    expect((await ofKind(owner, 'bug_report')).map(n => n.idea_id)).not.toContain(own)
    expect((await ofKind(admin2, 'bug_report')).map(n => n.idea_id)).toContain(own)
    // An idea is not announced to anyone.
    await submit(rafa, 'Just an idea')
    expect((await ofKind(owner, 'bug_report'))).toHaveLength(1)
    await age(ana)
    await age(owner)
    await age(rafa)
  })

  it('a status change tells the author, with the new status, once per change; nobody else', async () => {
    const i = await submit(ana, 'Status news')
    await vote(rafa, i)
    await clearNotifs()
    await q(owner, `select public.admin_set_idea_status($1, 'planned', 'Soon')`, [i])
    await q(owner, `select public.admin_set_idea_status($1, 'planned', 'Sooner')`, [i])
    await q(owner, `select public.admin_set_idea_status($1, 'delivered', null)`, [i])
    const s = await ofKind(ana, 'idea_status')
    expect(s.map(n => n.idea_status)).toEqual(['delivered', 'planned'])
    expect(s[0]).toMatchObject({ actor_id: owner, idea_title: 'Status news', idea_type: 'idea' })
    expect(await notifs(rafa)).toEqual([])
    expect(await notifs(owner)).toEqual([])
    // An admin changing their own idea's status hears nothing.
    const mine = await submit(owner, 'Admin own idea')
    await q(owner, `select public.admin_set_idea_status($1, 'planned', null)`, [mine])
    expect(await ofKind(owner, 'idea_status')).toEqual([])
    // A merge is a status change too.
    const dup = await submit(bruno, 'Status dup')
    await q(owner, 'select public.admin_merge_idea($1, $2)', [dup, i])
    expect((await ofKind(bruno, 'idea_status'))[0]).toMatchObject({ idea_status: 'merged', idea_id: dup })
    for (const u of [ana, owner, bruno]) await age(u)
  })

  it('an official reply tells the author on its own; comments tell the author, collapsing within the hour; never the commenter', async () => {
    const i = await submit(ana, 'Chatty idea')
    await clearNotifs()
    await comment(owner, i, 'Thanks!', true)
    expect(await ofKind(ana, 'idea_reply')).toMatchObject([{ actor_id: owner, idea_title: 'Chatty idea' }])
    await comment(rafa, i, 'Love it')
    await comment(bruno, i, 'Me too')
    await comment(rafa, i, 'Again')
    const c = await ofKind(ana, 'idea_comment')
    expect(c).toHaveLength(1)
    expect(c[0]).toMatchObject({ actor_id: rafa, actor_count: 2, event_count: 3, read_at: null })
    await comment(ana, i, 'Thanks all')
    expect((await ofKind(ana, 'idea_comment'))[0]!.event_count).toBe(3)
    for (const u of [owner, admin2, rafa, bruno, carla]) expect(await notifs(u)).toEqual([])
    await age(ana)
  })

  it('on a bug, the reporter\'s comment tells the admins; an admin\'s comment tells the reporter; nobody else ever sees the title', async () => {
    const b = await submit(ana, 'Secret trail visible in screenshot', 'bug')
    await clearNotifs()
    await comment(ana, b, 'More details')
    for (const a of [owner, admin2]) expect(await ofKind(a, 'idea_comment')).toMatchObject([{ actor_id: ana, idea_title: 'Secret trail visible in screenshot' }])
    await comment(owner, b, 'Can you try again?')
    expect(await ofKind(ana, 'idea_comment')).toMatchObject([{ actor_id: owner }])
    await q(owner, `select public.admin_set_idea_status($1, 'in_progress', null)`, [b])
    expect(await ofKind(ana, 'idea_status')).toHaveLength(1)
    for (const u of [rafa, bruno, carla]) expect(await notifs(u)).toEqual([])
    const all = await rows<{ recipient_id: string }>(db, 'select distinct recipient_id from public.notifications where idea_id = $1', [b])
    expect(all.map(r => r.recipient_id).sort()).toEqual([owner, admin2, ana].sort())
    await age(ana)
  })

  it('the title follows access: a hidden idea\'s notification says "an idea", and the title comes back when it is shown again', async () => {
    const i = await submit(ana, 'Will be hidden')
    await clearNotifs()
    await comment(rafa, i, 'Hm')
    await q(owner, 'select public.admin_set_idea_hidden($1, true)', [i])
    expect((await ofKind(ana, 'idea_comment'))[0]).toMatchObject({ hidden: true, idea_id: null, idea_title: null, idea_type: null })
    await q(owner, 'select public.admin_set_idea_hidden($1, false)', [i])
    expect((await ofKind(ana, 'idea_comment'))[0]).toMatchObject({ hidden: false, idea_title: 'Will be hidden' })
    // An admin who stops being one loses the bug titles too.
    const b = await submit(bruno, 'Admin leaves', 'bug')
    expect((await ofKind(admin2, 'bug_report')).find(n => n.idea_id === b)).toBeTruthy()
    await db.query('delete from public.app_admins where user_id = $1', [admin2])
    expect((await ofKind(admin2, 'bug_report')).every(n => n.hidden && n.idea_title === null)).toBe(true)
    await db.query('insert into public.app_admins (user_id) values ($1)', [admin2])
    // Deleting the idea takes its notifications along.
    await q(owner, 'delete from public.ideas where id = $1', [b])
    expect(await rows(db, 'select id from public.notifications where idea_id = $1', [b])).toEqual([])
    await age(ana)
    await age(bruno)
  })

  it('a read notification resurfaces on the next event (N27): status and official reply as new rows, a comment by the same person again', async () => {
    const i = await submit(ana, 'Resurfacing')
    await clearNotifs()
    const readAll = () => db.query('update public.notifications set read_at = now() where recipient_id = $1', [ana])
    await q(owner, `select public.admin_set_idea_status($1, 'planned', null)`, [i])
    await comment(owner, i, 'On it', true)
    await comment(rafa, i, 'First')
    await readAll()
    await q(owner, `select public.admin_set_idea_status($1, 'in_progress', null)`, [i])
    await comment(owner, i, 'Halfway', true)
    await comment(rafa, i, 'Same person again')
    const all = await notifs(ana)
    expect(all.filter(n => n.kind === 'idea_status').map(n => [n.idea_status, !!n.read_at])).toEqual([['in_progress', false], ['planned', true]])
    expect(all.filter(n => n.kind === 'idea_reply').map(n => !!n.read_at)).toEqual([false, true])
    expect(all.filter(n => n.kind === 'idea_comment')).toMatchObject([{ actor_id: rafa, actor_count: 1, event_count: 2, read_at: null }])
    await age(ana)
  })

  it('a deleted commenter leaves the collapsed row (N29); a row left with nobody goes', async () => {
    const i = await submit(ana, 'Who commented')
    const j = await submit(ana, 'Lonely comment')
    const eve = await createUser(db, 'eve')
    await clearNotifs()
    await comment(eve, i, 'Hi')
    await comment(rafa, i, 'Hello')
    await comment(eve, j, 'Only me')
    await db.query('delete from auth.users where id = $1', [eve])
    const c = await ofKind(ana, 'idea_comment')
    expect(c).toMatchObject([{ idea_id: i, actor_id: rafa, actor_count: 1 }])
    await age(ana)
  })
})

describe('accounts', () => {
  it('a deleted account takes its bug reports along and leaves its ideas, authorless, with their votes', async () => {
    const dora = await createUser(db, 'dora')
    const i = await submit(dora, 'Dora idea')
    const b = await submit(dora, 'Dora bug', 'bug')
    await vote(rafa, i)
    await db.query('delete from auth.users where id = $1', [dora])
    expect(await rows(db, 'select author_id, votes_count from public.ideas where id = $1', [i])).toEqual([{ author_id: null, votes_count: 1 }])
    expect(await rows(db, 'select id from public.ideas where id = $1', [b])).toEqual([])
  })
})
