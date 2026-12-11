// The keep-alive tick's sweep of the ai-build-files bucket (docs/spec-ai-builds.md, B25, B26),
// over the fake Supabase client: the database lists, Storage removes, oversized rows go after.
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { SWEEP_BATCH, SWEEP_BUCKET, sweepBuildFiles } from '../../server/sweep/build-files'
import { fakeClient, fakeDb, type FakeDb } from './fake-supabase'

const U = '00000000-0000-4000-8000-000000000001'
const B = '40000000-0000-4000-8000-000000000001'

function setup(list: { name: string, file_id: string | null, reason: 'orphan' | 'size' }[]) {
  const db = fakeDb({
    ai_build_files: [
      { id: 'liar', build_id: B, user_id: U, storage_path: `${U}/${B}/liar`, size_bytes: 10 },
      { id: 'kept', build_id: B, user_id: U, storage_path: `${U}/${B}/kept`, size_bytes: 10 },
    ],
  })
  for (const n of ['orphan', 'liar', 'kept']) db.objects.set(`${SWEEP_BUCKET}/${U}/${B}/${n}`, new Blob(['x']))
  db.rpc.ai_build_files_to_sweep = () => ({ data: list, error: null })
  const client = fakeClient(db) as unknown as Parameters<typeof sweepBuildFiles>[0]
  return { db, client }
}

const removed = (db: FakeDb) => db.calls.filter(c => c.kind === 'remove').map(c => c.payload)

describe('sweepBuildFiles', () => {
  it('removes orphaned and oversized objects, then the oversized rows, and leaves the rest', async () => {
    const { db, client } = setup([
      { name: `${U}/${B}/orphan`, file_id: null, reason: 'orphan' },
      { name: `${U}/${B}/liar`, file_id: 'liar', reason: 'size' },
    ])
    expect(await sweepBuildFiles(client)).toEqual({ objects: 2, rows: 1 })
    expect(db.calls.find(c => c.kind === 'rpc')).toMatchObject({ name: 'ai_build_files_to_sweep', payload: { p_limit: SWEEP_BATCH } })
    expect(removed(db)).toEqual([[`${U}/${B}/orphan`, `${U}/${B}/liar`]])
    expect([...db.objects.keys()]).toEqual([`${SWEEP_BUCKET}/${U}/${B}/kept`])
    expect(db.tables.ai_build_files!.map(r => r.id)).toEqual(['kept'])
    // Objects before rows: the delete guard refuses a row whose object is still there.
    const order = db.calls.filter(c => c.kind === 'remove' || c.kind === 'delete').map(c => c.kind)
    expect(order).toEqual(['remove', 'delete'])
  })

  it('does nothing when there is nothing to sweep, and never more than the batch', async () => {
    const { db, client } = setup([])
    expect(await sweepBuildFiles(client)).toEqual({ objects: 0, rows: 0 })
    expect(removed(db)).toEqual([])
    const many = setup(Array.from({ length: 5 }, (_, i) => ({ name: `${U}/${B}/o${i}`, file_id: null, reason: 'orphan' as const })))
    expect(await sweepBuildFiles(many.client, 3)).toEqual({ objects: 3, rows: 0 })
    expect(removed(many.db)[0]).toHaveLength(3)
  })

  it('keeps the rows when Storage fails, and fails out loud', async () => {
    const { db, client } = setup([{ name: `${U}/${B}/liar`, file_id: 'liar', reason: 'size' }])
    db.storageFail.remove = 'storage down'
    await expect(sweepBuildFiles(client)).rejects.toThrow(/storage down/)
    expect(db.tables.ai_build_files!.map(r => r.id)).toEqual(['liar', 'kept'])
    const broken = setup([])
    broken.db.rpc.ai_build_files_to_sweep = () => ({ data: null, error: { code: '42501', message: 'permission denied' } })
    await expect(sweepBuildFiles(broken.client)).rejects.toThrow(/permission denied/)
  })

  it('runs from the keep-alive tick, after the heartbeat and without failing it', () => {
    const tick = readFileSync(join(__dirname, '..', '..', 'server/api/tick.get.ts'), 'utf8')
    expect(tick).toContain('sweepBuildFiles(client)')
    expect(tick.indexOf('heartbeat')).toBeLessThan(tick.indexOf('sweepBuildFiles(client)'))
    expect(tick).toMatch(/sweepBuildFiles\(client\)\.catch/)
  })
})
