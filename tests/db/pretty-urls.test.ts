// @vitest-environment node
// Pretty trail URLs (migration 20261210000600_pretty_urls.sql, docs/spec-pretty-urls.md):
// slugs by trigger, slug and handle history, and resolve_track, which never reveals a
// trail the caller may not open by pretty URL (U4, U5).
import { beforeAll, describe, expect, it } from 'vitest'
import { applyMigrationsFrom, asAiClient, asUser, createDb, createUser, rows, type Db } from './harness'

let db: Db
let ana: string, rafa: string, lu: string, stranger: string
let pub: string, friendsOnly: string, priv: string, archived: string

type Resolved = { track_id: string, handle: string, slug: string }

const payload = (title: string, visibility = 'private') => JSON.stringify({
  title, visibility, phases: [{ title: 'Base', milestones: [{ title: 'One' }] }],
})

async function create(user: string, title: string, visibility = 'private') {
  const [r] = await asUser(db, user, tx => rows<{ id: string }>(tx, 'select public.create_track($1) as id', [payload(title, visibility)]))
  return r!.id
}

const slugOf = async (id: string) => (await rows<{ slug: string }>(db, 'select slug from public.tracks where id = $1', [id]))[0]!.slug

const resolve = (user: string | null, handle: string, slug: string) =>
  asUser(db, user, tx => rows<Resolved>(tx, 'select * from public.resolve_track($1, $2)', [handle, slug]))

const rename = (user: string, id: string, title: string, visibility = 'public') =>
  asUser(db, user, async (tx) => {
    const ms = await rows<{ id: string, phase_id: string }>(tx, 'select id, phase_id from public.milestones where track_id = $1', [id])
    const [p] = await rows<{ id: string }>(tx, 'select id from public.phases where track_id = $1', [id])
    await tx.query('select public.update_track($1, $2)', [id, JSON.stringify({
      title, visibility, phases: [{ id: p!.id, title: 'Base', milestones: ms.map(m => ({ id: m.id, title: 'One' })) }],
    })])
  })

beforeAll(async () => {
  db = await createDb()
  ana = await createUser(db, 'ana')
  rafa = await createUser(db, 'rafa')
  lu = await createUser(db, 'luiza')
  stranger = await createUser(db, 'stranger')
  // ana <-> rafa are friends.
  await asUser(db, ana, tx => tx.query('insert into public.friendships (requester_id, addressee_id) values ($1, $2)', [ana, rafa]))
  await asUser(db, rafa, tx => tx.query(`update public.friendships set status = 'accepted', responded_at = now() where requester_id = $1`, [ana]))

  pub = await create(ana, 'Learn Rust', 'public')
  friendsOnly = await create(ana, 'Friends Only', 'friends')
  priv = await create(ana, 'Secret Plan', 'private')
  archived = await create(ana, 'Old Public', 'public')
  await asUser(db, ana, tx => tx.query('update public.tracks set archived_at = now() where id = $1', [archived]))
}, 60_000)

describe('slugs', () => {
  it('are generated from the title on insert, unique per owner', async () => {
    expect(await slugOf(pub)).toBe('learn-rust')
    const again = await create(ana, 'Learn Rust!')
    const third = await create(ana, '🦀 learn rust')
    expect(await slugOf(again)).toBe('learn-rust-2')
    expect(await slugOf(third)).toBe('learn-rust-3')
    // Another owner may use the same slug.
    expect(await slugOf(await create(rafa, 'Learn Rust'))).toBe('learn-rust')
  })

  it('skip the reserved word and fall back for emoji-only titles', async () => {
    expect(await slugOf(await create(lu, 'Edit'))).toBe('edit-2')
    expect(await slugOf(await create(lu, '🚀🔥'))).toBe('trilha')
  })

  it('cannot be set directly: the trigger keeps the title rule', async () => {
    await asUser(db, ana, tx => tx.query(`update public.tracks set slug = 'hacked' where id = $1`, [pub]))
    expect(await slugOf(pub)).toBe('learn-rust')
    await expect(asUser(db, ana, tx => tx.query(`insert into public.tracks (title, slug) values ('Mine', 'whatever') returning slug`)))
      .resolves.toMatchObject({ rows: [{ slug: 'mine' }] })
  })

  it('are given to copies', async () => {
    const [r] = await asUser(db, lu, tx => rows<{ id: string }>(tx, 'select public.copy_track($1) as id', [pub]))
    expect(await slugOf(r!.id)).toBe('learn-rust')
  })

  it('stay the same when a rename does not change the slug', async () => {
    const id = await create(lu, 'Same Slug', 'public')
    await rename(lu, id, 'Same slug!')
    expect(await slugOf(id)).toBe('same-slug')
    expect(await rows(db, 'select * from public.track_slugs_old where track_id = $1', [id])).toEqual([])
  })
})

describe('backfill', () => {
  it('gives existing trails a slug per owner, in creation order, without touching updated_at', async () => {
    const old = await createDb({ before: '20261210000600' })
    const u = await createUser(old, 'zed')
    const v = await createUser(old, 'yan')
    await old.query(`insert into public.tracks (owner_id, title, created_at, updated_at) values
      ($1, 'Ação', '2026-01-03', '2026-02-01'), ($1, 'acao', '2026-01-01', '2026-02-01'), ($1, 'Edit', '2026-01-02', '2026-02-01'),
      ($2, 'Ação', '2026-01-05', '2026-02-01')`, [u, v])
    await applyMigrationsFrom(old, '20261210000600')
    const r = await rows<{ owner_id: string, title: string, slug: string, updated_at: string }>(old,
      'select owner_id, title, slug, updated_at::date::text as updated_at from public.tracks order by created_at')
    expect(r.map(x => [x.owner_id === u ? 'zed' : 'yan', x.title, x.slug])).toEqual([
      ['zed', 'acao', 'acao'], ['zed', 'Edit', 'edit-2'], ['zed', 'Ação', 'acao-2'], ['yan', 'Ação', 'acao'],
    ])
    expect(new Set(r.map(x => x.updated_at))).toEqual(new Set(['2026-02-01']))
  }, 60_000)
})

describe('history', () => {
  it('a rename through update_track keeps the old slug resolving to the new address', async () => {
    const id = await create(rafa, 'Kubernetes basics', 'public')
    await rename(rafa, id, 'Kubernetes in depth')
    expect(await slugOf(id)).toBe('kubernetes-in-depth')
    expect(await resolve(null, 'rafa', 'kubernetes-basics')).toEqual([{ track_id: id, handle: 'rafa', slug: 'kubernetes-in-depth' }])
    expect(await resolve(stranger, 'rafa', 'kubernetes-in-depth')).toEqual([{ track_id: id, handle: 'rafa', slug: 'kubernetes-in-depth' }])
  })

  it('an old slug taken by another trail of the same owner goes to the new one', async () => {
    const first = await create(rafa, 'Terraform', 'public')
    await rename(rafa, first, 'Terraform advanced')
    const second = await create(rafa, 'Terraform', 'public')
    expect(await slugOf(second)).toBe('terraform')
    expect(await rows(db, `select * from public.track_slugs_old where owner_id = $1 and slug = 'terraform'`, [rafa])).toEqual([])
    expect((await resolve(null, 'rafa', 'terraform'))[0]!.track_id).toBe(second)
  })

  it('a handle change keeps the old handle resolving until someone takes it', async () => {
    const u = await createUser(db, 'oldname')
    const id = await create(u, 'Go Lang', 'public')
    await asUser(db, u, tx => tx.query(`update public.profiles set handle = 'newname' where id = $1`, [u]))
    expect(await resolve(null, 'oldname', 'go-lang')).toEqual([{ track_id: id, handle: 'newname', slug: 'go-lang' }])
    expect(await resolve(null, 'OldName', 'Go-Lang')).toEqual([{ track_id: id, handle: 'newname', slug: 'go-lang' }])

    // Someone else picks the old handle: it is theirs now.
    const other = await createUser(db, 'someone')
    await asUser(db, other, tx => tx.query(`update public.profiles set handle = 'oldname' where id = $1`, [other]))
    expect(await rows(db, `select * from public.profile_handles_old where handle = 'oldname'`)).toEqual([])
    expect(await resolve(null, 'oldname', 'go-lang')).toEqual([])
  })

  it('old slug and old handle together still resolve', async () => {
    const u = await createUser(db, 'mover')
    const id = await create(u, 'First Title', 'public')
    await rename(u, id, 'Second Title')
    await asUser(db, u, tx => tx.query(`update public.profiles set handle = 'moved' where id = $1`, [u]))
    expect(await resolve(null, 'mover', 'first-title')).toEqual([{ track_id: id, handle: 'moved', slug: 'second-title' }])
  })

  it('history tables are closed to direct reads and writes', async () => {
    for (const user of [null, ana]) {
      await expect(asUser(db, user, tx => tx.query('select * from public.track_slugs_old'))).rejects.toThrow(/permission denied/)
      await expect(asUser(db, user, tx => tx.query('select * from public.profile_handles_old'))).rejects.toThrow(/permission denied/)
      await expect(asUser(db, user, tx => tx.query(`insert into public.profile_handles_old (handle, profile_id) values ('zzz', $1)`, [ana])))
        .rejects.toThrow(/permission denied/)
    }
  })
})

describe('resolve_track visibility', () => {
  // Who may open which trail by pretty URL: public and not archived for anyone; anything
  // else only for its owner (U5: friends use /tracks/<id>).
  const cases: [string, () => string, () => string | null, boolean][] = [
    ['public / anon', () => pub, () => null, true],
    ['public / stranger', () => pub, () => stranger, true],
    ['public / friend', () => pub, () => rafa, true],
    ['public / owner', () => pub, () => ana, true],
    ['friends / anon', () => friendsOnly, () => null, false],
    ['friends / stranger', () => friendsOnly, () => stranger, false],
    ['friends / friend', () => friendsOnly, () => rafa, false],
    ['friends / owner', () => friendsOnly, () => ana, true],
    ['private / anon', () => priv, () => null, false],
    ['private / stranger', () => priv, () => stranger, false],
    ['private / friend', () => priv, () => rafa, false],
    ['private / owner', () => priv, () => ana, true],
    ['archived / anon', () => archived, () => null, false],
    ['archived / stranger', () => archived, () => stranger, false],
    ['archived / friend', () => archived, () => rafa, false],
    ['archived / owner', () => archived, () => ana, true],
  ]

  it.each(cases)('%s', async (_name, track, who, visible) => {
    const slug = await slugOf(track())
    const r = await resolve(who(), 'ana', slug)
    expect(r).toEqual(visible ? [{ track_id: track(), handle: 'ana', slug }] : [])
  })

  it('old slugs and old handles leak nothing either', async () => {
    const u = await createUser(db, 'hider')
    await asUser(db, u, tx => tx.query('insert into public.friendships (requester_id, addressee_id) values ($1, $2)', [u, rafa]))
    await asUser(db, rafa, tx => tx.query(`update public.friendships set status = 'accepted', responded_at = now() where requester_id = $1`, [u]))
    const f = await create(u, 'Hidden One', 'friends')
    const p = await create(u, 'Private One', 'private')
    await rename(u, f, 'Hidden Two', 'friends')
    await rename(u, p, 'Private Two', 'private')
    await asUser(db, u, tx => tx.query(`update public.profiles set handle = 'hider2' where id = $1`, [u]))
    for (const [handle, slug] of [['hider', 'hidden-one'], ['hider2', 'hidden-one'], ['hider', 'hidden-two'], ['hider', 'private-one'], ['hider2', 'private-one']] as const) {
      for (const who of [null, stranger, rafa]) expect(await resolve(who, handle, slug)).toEqual([])
      expect((await resolve(u, handle, slug)).length).toBe(1)
    }
  })

  it('a trail made public later resolves at once; made private again, it stops', async () => {
    const id = await create(lu, 'Going Public')
    expect(await resolve(null, 'luiza', 'going-public')).toEqual([])
    await rename(lu, id, 'Going Public', 'public')
    expect(await resolve(null, 'luiza', 'going-public')).toEqual([{ track_id: id, handle: 'luiza', slug: 'going-public' }])
    await rename(lu, id, 'Going Public', 'private')
    expect(await resolve(null, 'luiza', 'going-public')).toEqual([])
  })

  it('unknown handles and slugs give nothing', async () => {
    expect(await resolve(null, 'nobody-here', 'learn-rust')).toEqual([])
    expect(await resolve(null, 'ana', 'no-such-trail')).toEqual([])
  })
})

describe('AI tokens (guard of 20261210000400)', () => {
  const asAi = <T>(user: string, fn: (tx: Db) => Promise<T>) => asAiClient(db, user, 'claude-ai', fn)

  it('create_track still works and gets a slug', async () => {
    const [r] = await asAi(lu, tx => rows<{ id: string }>(tx, 'select public.create_track($1) as id', [payload('AI made this', 'public')]))
    expect(await slugOf(r!.id)).toBe('ai-made-this')
  })

  it('update_track still works, and a slug change records history', async () => {
    const [r] = await asAi(lu, tx => rows<{ id: string }>(tx, 'select public.create_track($1) as id', [payload('AI before', 'public')]))
    const id = r!.id
    await asAi(lu, async (tx) => {
      const ms = await rows<{ id: string }>(tx, 'select id from public.milestones where track_id = $1', [id])
      const [p] = await rows<{ id: string }>(tx, 'select id from public.phases where track_id = $1', [id])
      await tx.query('select public.update_track($1, $2)', [id, JSON.stringify({
        title: 'AI after', visibility: 'public', phases: [{ id: p!.id, title: 'Base', milestones: ms.map(m => ({ id: m.id, title: 'One' })) }],
      })])
    })
    expect(await slugOf(id)).toBe('ai-after')
    expect(await rows(db, 'select slug from public.track_slugs_old where track_id = $1', [id])).toEqual([{ slug: 'ai-before' }])
    expect(await resolve(null, 'luiza', 'ai-before')).toEqual([{ track_id: id, handle: 'luiza', slug: 'ai-after' }])
  })

  it('cannot write the slug directly', async () => {
    // The restrictive policy hides the row from the update: nothing changes.
    const r = await asAi(ana, tx => tx.query(`update public.tracks set slug = 'x' where id = $1`, [pub]))
    expect(r.affectedRows ?? 0).toBe(0)
    expect(await slugOf(pub)).toBe('learn-rust')
  })
})
