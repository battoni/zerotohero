// @vitest-environment node
// Sign-up trigger: every provider profile becomes a valid row in public.profiles.
import { beforeAll, describe, expect, it } from 'vitest'
import { asUser, createDb, createUser, rows, type Db } from './harness'

let db: Db
beforeAll(async () => {
  db = await createDb()
})

describe('handle_new_user', () => {
  it('keeps the first 60 characters of a long provider name', async () => {
    const id = 'a0000000-0000-4000-8000-000000000000'
    const name = 'N'.repeat(80)
    await db.query('insert into auth.users (id, email, raw_user_meta_data) values ($1, $2, $3)', [id, 'long@test.local', JSON.stringify({ full_name: name })])
    const [p] = await rows<{ display_name: string }>(db, 'select display_name from public.profiles where id = $1', [id])
    expect(p!.display_name).toBe('N'.repeat(60))
  })

  it('falls back to name and accepts no name at all', async () => {
    const a = 'b0000000-0000-4000-8000-000000000000'
    const b = 'c0000000-0000-4000-8000-000000000000'
    await db.query('insert into auth.users (id, email, raw_user_meta_data) values ($1, $2, $3)', [a, 'a@test.local', JSON.stringify({ name: 'octocat' })])
    await db.query('insert into auth.users (id, email) values ($1, $2)', [b, 'b@test.local'])
    const got = await rows<{ id: string, display_name: string | null }>(db, 'select id, display_name from public.profiles where id in ($1, $2) order by id', [a, b])
    expect(got.map(r => r.display_name)).toEqual(['octocat', null])
  })
})

describe('heartbeat', () => {
  it('is out of reach for signed-in and anonymous users', async () => {
    const user = await createUser(db, 'beat_reader')
    for (const who of [user, null]) {
      await expect(asUser(db, who, tx => rows(tx, 'select * from public.heartbeat'))).rejects.toThrow(/permission denied/)
      await expect(asUser(db, who, tx => rows(tx, 'insert into public.heartbeat (id) values (1)'))).rejects.toThrow(/permission denied/)
    }
  })

  it('holds a single row', async () => {
    await db.query('insert into public.heartbeat (id) values (1) on conflict (id) do update set beat_at = now()')
    await db.query('insert into public.heartbeat (id) values (1) on conflict (id) do update set beat_at = now()')
    await expect(db.query('insert into public.heartbeat (id) values (2)')).rejects.toThrow(/check/)
    expect(await rows(db, 'select id from public.heartbeat')).toHaveLength(1)
  })
})
