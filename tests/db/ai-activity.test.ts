// @vitest-environment node
import { beforeAll, describe, expect, it } from 'vitest'
import { asUser, createDb, createUser, rows, type Db } from './harness'

let db: Db
let ana: string, rafa: string

/** Runs as `user` with the claims of a token issued to OAuth client `clientId` (or an app session when null). */
function asClient<T>(user: string, clientId: string | null, fn: (tx: Db) => Promise<T>) {
  return asUser(db, user, async (tx) => {
    const claims = clientId ? { sub: user, role: 'authenticated', client_id: clientId } : { sub: user, role: 'authenticated' }
    await tx.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify(claims)])
    return fn(tx)
  })
}

const insert = (tx: Db, clientId: string, extra = '') =>
  tx.query(`insert into public.ai_activity (client_id, tool, target_title${extra ? ', user_id' : ''}) values ($1, 'create_trail', 'T'${extra ? `, '${extra}'` : ''})`, [clientId])

beforeAll(async () => {
  db = await createDb()
  ana = await createUser(db, 'ana')
  rafa = await createUser(db, 'rafa')
}, 60_000)

describe('ai_activity', () => {
  it('an OAuth client writes a row for its own person and client id', async () => {
    await asClient(ana, 'client-a', tx => insert(tx, 'client-a'))
    const mine = await asClient(ana, null, tx => rows<{ user_id: string, client_id: string }>(tx, 'select user_id, client_id from public.ai_activity'))
    expect(mine).toEqual([{ user_id: ana, client_id: 'client-a' }])
  })

  it('nobody reads another person\'s history', async () => {
    expect(await asClient(rafa, null, tx => rows(tx, 'select * from public.ai_activity'))).toEqual([])
    await expect(asUser(db, null, tx => rows(tx, 'select * from public.ai_activity'))).rejects.toThrow(/permission denied/)
  })

  it('refuses rows from an app session, under another client id or for someone else', async () => {
    await expect(asClient(ana, null, tx => insert(tx, 'client-a'))).rejects.toThrow(/row-level security/)
    await expect(asClient(ana, 'client-a', tx => insert(tx, 'client-b'))).rejects.toThrow(/row-level security/)
    await expect(asClient(ana, 'client-a', tx => insert(tx, 'client-a', rafa))).rejects.toThrow(/row-level security/)
  })

  it('only accepts write tools', async () => {
    await expect(asClient(ana, 'client-a', tx => tx.query(`insert into public.ai_activity (client_id, tool) values ('client-a', 'delete_trail')`))).rejects.toThrow(/check/)
    await expect(asClient(ana, 'client-a', tx => tx.query(`insert into public.ai_activity (client_id, tool) values ('client-a', 'delete_course')`))).rejects.toThrow(/check/)
    for (const tool of ['create_course', 'update_course']) {
      await asClient(ana, 'client-a', tx => tx.query(`insert into public.ai_activity (client_id, tool, target_title) values ('client-a', $1, 'C')`, [tool]))
    }
  })

  it('is append-only through the API', async () => {
    await expect(asClient(ana, 'client-a', tx => tx.query(`update public.ai_activity set target_title = 'x'`))).rejects.toThrow(/permission denied/)
    await expect(asClient(ana, 'client-a', tx => tx.query('delete from public.ai_activity'))).rejects.toThrow(/permission denied/)
    await expect(asUser(db, null, tx => tx.query(`insert into public.ai_activity (client_id, tool) values ('c', 'create_trail')`))).rejects.toThrow(/permission denied/)
  })
})
