// @vitest-environment node
// Saved builds, their files, the private "About me" and the dictation quota
// (migration 20261211000100_ai_builds.sql, docs/spec-ai-builds.md).
import { beforeAll, describe, expect, it } from 'vitest'
import { asAiClient, asUser, createDb, createUser, rows, type Db } from './harness'

let db: Db
let ana: string, rafa: string
let anaTrack: string, anaTrack2: string, rafaTrack: string

const CLIENT = 'claude-ai'
const asAi = <T>(user: string, fn: (tx: Db) => Promise<T>) => asAiClient(db, user, CLIENT, fn)

async function changed(tx: Db, sql: string, params: unknown[] = []) {
  const r = await tx.query(sql, params)
  return r.affectedRows ?? 0
}

async function createTrack(user: string, title: string, visibility = 'private') {
  const r = await asUser(db, user, tx => rows<{ id: string }>(tx, 'select public.create_track($1) as id', [JSON.stringify({
    title, visibility, phases: [{ title: 'Base', milestones: [{ title: 'One' }] }],
  })]))
  return r[0]!.id
}

async function newBuild(user: string, goal = 'Rust', research = '') {
  const r = await asUser(db, user, tx => rows<{ id: string }>(tx, 'insert into public.ai_builds (goal, research) values ($1, $2) returning id', [goal, research]))
  return r[0]!.id
}

let fileSeq = 0
async function registerFile(tx: Db, user: string, build: string, opts: { mime?: string, size?: number, path?: string } = {}) {
  fileSeq += 1
  const id = `f0000000-0000-4000-8000-${String(fileSeq).padStart(12, '0')}`
  await tx.query(
    'insert into public.ai_build_files (id, build_id, name, mime_type, size_bytes, storage_path) values ($1, $2, $3, $4, $5, $6)',
    [id, build, `notes-${fileSeq}.md`, opts.mime ?? 'text/markdown', opts.size ?? 100, opts.path ?? `${user}/${build}/${id}`],
  )
  return id
}

beforeAll(async () => {
  db = await createDb()
  ana = await createUser(db, 'ana')
  rafa = await createUser(db, 'rafa')
  anaTrack = await createTrack(ana, 'Ana trail')
  anaTrack2 = await createTrack(ana, 'Ana second')
  rafaTrack = await createTrack(rafa, 'Rafa trail', 'public')
}, 60_000)

describe('profile_private ("About me")', () => {
  it('is written and read only by its owner', async () => {
    await asUser(db, ana, tx => tx.query(`insert into public.profile_private (about_me) values ('Five years of Python')`))
    expect(await asUser(db, ana, tx => rows(tx, 'select user_id, about_me from public.profile_private'))).toEqual([{ user_id: ana, about_me: 'Five years of Python' }])
    await asUser(db, ana, async (tx) => {
      expect(await changed(tx, `update public.profile_private set about_me = 'Six years' where user_id = $1`, [ana])).toBe(1)
    })
  })

  it('is never readable by another user or anonymously, and cannot be written for someone else', async () => {
    expect(await asUser(db, rafa, tx => rows(tx, 'select * from public.profile_private'))).toEqual([])
    await expect(asUser(db, null, tx => rows(tx, 'select * from public.profile_private'))).rejects.toThrow(/permission denied/)
    await asUser(db, rafa, async (tx) => {
      expect(await changed(tx, `update public.profile_private set about_me = 'x' where user_id = $1`, [ana])).toBe(0)
      expect(await changed(tx, 'delete from public.profile_private where user_id = $1', [ana])).toBe(0)
    })
    await expect(asUser(db, rafa, tx => tx.query(`insert into public.profile_private (user_id, about_me) values ($1, 'x')`, [ana])))
      .rejects.toThrow(/row-level security/)
    // Not a profiles column: the public profile never carries it.
    const cols = await rows<{ column_name: string }>(db, `select column_name from information_schema.columns where table_schema = 'public' and table_name = 'profiles'`)
    expect(cols.map(c => c.column_name)).not.toContain('about_me')
  })

  it('caps the text at 4000 characters', async () => {
    await expect(asUser(db, ana, tx => tx.query('update public.profile_private set about_me = $1 where user_id = $2', ['é'.repeat(4001), ana])))
      .rejects.toThrow(/check constraint/)
  })

  it('an AI token reads it but never writes it', async () => {
    expect(await asAi(ana, tx => rows(tx, 'select about_me from public.profile_private'))).toEqual([{ about_me: 'Six years' }])
    await asAi(ana, async (tx) => {
      expect(await changed(tx, `update public.profile_private set about_me = 'hacked'`)).toBe(0)
      expect(await changed(tx, 'delete from public.profile_private')).toBe(0)
    })
    await expect(asAi(rafa, tx => tx.query(`insert into public.profile_private (about_me) values ('x')`))).rejects.toThrow(/row-level security/)
  })
})

describe('ai_builds', () => {
  it('belong to their owner: others and anonymous see nothing and change nothing', async () => {
    const id = await newBuild(ana, 'Rust for backend', 'my research')
    expect(await asUser(db, ana, tx => rows(tx, 'select goal, research, track_id from public.ai_builds where id = $1', [id])))
      .toEqual([{ goal: 'Rust for backend', research: 'my research', track_id: null }])
    expect(await asUser(db, rafa, tx => rows(tx, 'select id from public.ai_builds'))).toEqual([])
    await expect(asUser(db, null, tx => rows(tx, 'select id from public.ai_builds'))).rejects.toThrow(/permission denied/)
    await asUser(db, rafa, async (tx) => {
      expect(await changed(tx, `update public.ai_builds set goal = 'x' where id = $1`, [id])).toBe(0)
      expect(await changed(tx, 'delete from public.ai_builds where id = $1', [id])).toBe(0)
    })
    await expect(asUser(db, rafa, tx => tx.query(`insert into public.ai_builds (user_id, goal) values ($1, 'x')`, [ana])))
      .rejects.toThrow(/permission denied|row-level security/)
  })

  it('the owner edits goal and research, never the link columns directly', async () => {
    const id = await newBuild(ana)
    await asUser(db, ana, async (tx) => {
      expect(await changed(tx, `update public.ai_builds set goal = 'Go', research = 'r' where id = $1`, [id])).toBe(1)
    })
    await expect(asUser(db, ana, tx => tx.query('update public.ai_builds set track_id = $1 where id = $2', [anaTrack, id]))).rejects.toThrow(/permission denied/)
    await expect(asUser(db, ana, tx => tx.query('insert into public.ai_builds (goal, track_id) values ($1, $2)', ['x', anaTrack]))).rejects.toThrow(/permission denied/)
  })

  it('enforces the sizes: goal 500, research 100,000', async () => {
    await expect(newBuild(ana, 'g'.repeat(501))).rejects.toThrow(/check constraint/)
    await expect(newBuild(ana, 'ok', 'r'.repeat(100_001))).rejects.toThrow(/check constraint/)
    const id = await newBuild(ana, 'ok', 'r'.repeat(100_000))
    expect(id).toBeTruthy()
  })

  it('keeps at most 50 per account', async () => {
    const other = await createUser(db, 'many')
    await asUser(db, other, tx => tx.query(`insert into public.ai_builds (goal) select 'g' || i from generate_series(1, 50) i`))
    await expect(newBuild(other)).rejects.toThrow(/at most 50 builds/)
  })

  it('an AI token reads its owner\'s builds but cannot insert, update or delete them', async () => {
    const id = await newBuild(ana, 'AI reads this')
    expect(await asAi(ana, tx => rows(tx, 'select goal from public.ai_builds where id = $1', [id]))).toEqual([{ goal: 'AI reads this' }])
    expect(await asAi(rafa, tx => rows(tx, 'select goal from public.ai_builds where id = $1', [id]))).toEqual([])
    await asAi(ana, async (tx) => {
      expect(await changed(tx, `update public.ai_builds set goal = 'x' where id = $1`, [id])).toBe(0)
      expect(await changed(tx, 'delete from public.ai_builds where id = $1', [id])).toBe(0)
    })
    await expect(asAi(ana, tx => tx.query(`insert into public.ai_builds (goal) values ('x')`))).rejects.toThrow(/row-level security/)
  })
})

describe('link_ai_build', () => {
  it('links the owner\'s build to the owner\'s trail, from the app or from an AI token', async () => {
    const a = await newBuild(ana, 'From the app')
    await asUser(db, ana, tx => tx.query('select public.link_ai_build($1, $2)', [a, anaTrack]))
    const b = await newBuild(ana, 'From the AI')
    await asAi(ana, tx => tx.query('select public.link_ai_build($1, $2)', [b, anaTrack2]))
    const linked = await rows<{ id: string, track_id: string, linked: boolean }>(db,
      'select id, track_id, linked_at is not null as linked from public.ai_builds where id in ($1, $2) order by goal desc', [a, b])
    expect(linked).toEqual([{ id: a, track_id: anaTrack, linked: true }, { id: b, track_id: anaTrack2, linked: true }])
    // Calling again with the same trail is harmless.
    await asUser(db, ana, tx => tx.query('select public.link_ai_build($1, $2)', [a, anaTrack]))
  })

  it('refuses someone else\'s trail or build, a build already linked elsewhere, and anonymous callers', async () => {
    const id = await newBuild(ana, 'Guarded')
    await expect(asUser(db, ana, tx => tx.query('select public.link_ai_build($1, $2)', [id, rafaTrack]))).rejects.toThrow(/trail not found/)
    await expect(asUser(db, rafa, tx => tx.query('select public.link_ai_build($1, $2)', [id, rafaTrack]))).rejects.toThrow(/build not found/)
    await expect(asAi(rafa, tx => tx.query('select public.link_ai_build($1, $2)', [id, rafaTrack]))).rejects.toThrow(/build not found/)
    await expect(asUser(db, null, tx => tx.query('select public.link_ai_build($1, $2)', [id, anaTrack]))).rejects.toThrow(/permission denied/)
    await asAi(ana, tx => tx.query('select public.link_ai_build($1, $2)', [id, anaTrack]))
    await expect(asAi(ana, tx => tx.query('select public.link_ai_build($1, $2)', [id, anaTrack2]))).rejects.toThrow(/already linked/)
  })

  it('a deleted trail leaves the build open again', async () => {
    const track = await createTrack(ana, 'Short lived')
    const id = await newBuild(ana, 'Reopens')
    await asUser(db, ana, tx => tx.query('select public.link_ai_build($1, $2)', [id, track]))
    await asUser(db, ana, tx => tx.query('delete from public.tracks where id = $1', [track]))
    expect(await rows(db, 'select track_id from public.ai_builds where id = $1', [id])).toEqual([{ track_id: null }])
  })

  it('does not turn the RPC flag on: still only the four write RPCs call set_config', async () => {
    const r = await rows<{ proname: string }>(db, `select p.proname from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prosrc ilike '%set_config%' order by 1`)
    expect(r.map(x => x.proname)).toEqual(['complete_milestone', 'create_track', 'reopen_milestone', 'update_track'])
  })
})

describe('ai_build_files and the ai-build-files bucket', () => {
  it('registers files only into the owner\'s own build, at the fixed path', async () => {
    const build = await newBuild(ana, 'With files')
    await asUser(db, ana, tx => registerFile(tx, ana, build))
    // Someone else's build, or a path outside the {user}/{build}/{id} shape, is refused.
    await expect(asUser(db, rafa, tx => registerFile(tx, rafa, build))).rejects.toThrow(/row-level security/)
    await expect(asUser(db, ana, tx => registerFile(tx, ana, build, { path: `${ana}/${build}/../other` }))).rejects.toThrow(/ai_build_files_path/)
    expect(await asUser(db, rafa, tx => rows(tx, 'select id from public.ai_build_files where build_id = $1', [build]))).toEqual([])
  })

  it('accepts only the allowed types, up to 10 MB, and at most 10 files per build', async () => {
    const build = await newBuild(ana, 'Limits')
    await expect(asUser(db, ana, tx => registerFile(tx, ana, build, { mime: 'application/zip' }))).rejects.toThrow(/check constraint/)
    await expect(asUser(db, ana, tx => registerFile(tx, ana, build, { size: 10 * 1024 * 1024 + 1 }))).rejects.toThrow(/check constraint/)
    for (const mime of ['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'application/pdf', 'text/plain', 'text/markdown']) {
      await asUser(db, ana, tx => registerFile(tx, ana, build, { mime, size: 10 * 1024 * 1024 }))
    }
    await asUser(db, ana, tx => registerFile(tx, ana, build))
    await asUser(db, ana, tx => registerFile(tx, ana, build))
    await asUser(db, ana, tx => registerFile(tx, ana, build))
    await expect(asUser(db, ana, tx => registerFile(tx, ana, build))).rejects.toThrow(/at most 10 files/)
  })

  it('Storage accepts only a registered path in the person\'s own folder', async () => {
    const build = await newBuild(ana, 'Upload')
    const file = await asUser(db, ana, tx => registerFile(tx, ana, build))
    await asUser(db, ana, tx => tx.query(`insert into storage.objects (bucket_id, name) values ('ai-build-files', $1)`, [`${ana}/${build}/${file}`]))
    // Not registered, or registered by someone else: refused.
    await expect(asUser(db, ana, tx => tx.query(`insert into storage.objects (bucket_id, name) values ('ai-build-files', $1)`, [`${ana}/${build}/unregistered`])))
      .rejects.toThrow(/row-level security/)
    await expect(asUser(db, rafa, tx => tx.query(`insert into storage.objects (bucket_id, name) values ('ai-build-files', $1)`, [`${ana}/${build}/${file}`])))
      .rejects.toThrow(/row-level security/)
    await expect(asUser(db, null, tx => tx.query(`insert into storage.objects (bucket_id, name) values ('ai-build-files', $1)`, [`${ana}/${build}/${file}`])))
      .rejects.toThrow(/row-level security/)
  })

  it('folders are isolated: only the owner reads or deletes them', async () => {
    const build = await newBuild(ana, 'Isolation')
    const file = await asUser(db, ana, tx => registerFile(tx, ana, build))
    const path = `${ana}/${build}/${file}`
    await asUser(db, ana, tx => tx.query(`insert into storage.objects (bucket_id, name) values ('ai-build-files', $1)`, [path]))
    expect(await asUser(db, rafa, tx => rows(tx, `select name from storage.objects where bucket_id = 'ai-build-files' and name = $1`, [path]))).toEqual([])
    expect(await asUser(db, null, tx => rows(tx, `select name from storage.objects where bucket_id = 'ai-build-files' and name = $1`, [path]))).toEqual([])
    await asUser(db, rafa, async (tx) => {
      expect(await changed(tx, `delete from storage.objects where bucket_id = 'ai-build-files' and name = $1`, [path])).toBe(0)
    })
    expect(await asUser(db, ana, tx => rows(tx, `select name from storage.objects where bucket_id = 'ai-build-files' and name = $1`, [path]))).toEqual([{ name: path }])
    // The owner deletes the file and its row; deleting the build takes the rows along.
    await asUser(db, ana, async (tx) => {
      expect(await changed(tx, `delete from storage.objects where bucket_id = 'ai-build-files' and name = $1`, [path])).toBe(1)
      expect(await changed(tx, 'delete from public.ai_builds where id = $1', [build])).toBe(1)
    })
    expect(await rows(db, 'select id from public.ai_build_files where build_id = $1', [build])).toEqual([])
  })

  it('an AI token reads its owner\'s files but never registers, uploads, replaces or deletes one', async () => {
    const build = await newBuild(ana, 'AI files')
    const file = await asUser(db, ana, tx => registerFile(tx, ana, build))
    const path = `${ana}/${build}/${file}`
    await asUser(db, ana, tx => tx.query(`insert into storage.objects (bucket_id, name) values ('ai-build-files', $1)`, [path]))
    expect(await asAi(ana, tx => rows(tx, 'select id from public.ai_build_files where id = $1', [file]))).toEqual([{ id: file }])
    expect(await asAi(ana, tx => rows(tx, `select name from storage.objects where bucket_id = 'ai-build-files' and name = $1`, [path]))).toEqual([{ name: path }])
    expect(await asAi(rafa, tx => rows(tx, `select name from storage.objects where bucket_id = 'ai-build-files' and name = $1`, [path]))).toEqual([])
    await asAi(ana, async (tx) => {
      expect(await changed(tx, 'delete from public.ai_build_files where id = $1', [file])).toBe(0)
      expect(await changed(tx, `delete from storage.objects where bucket_id = 'ai-build-files' and name = $1`, [path])).toBe(0)
      expect(await changed(tx, `update storage.objects set name = name || '.x' where bucket_id = 'ai-build-files'`)).toBe(0)
    })
    await expect(asAi(ana, tx => registerFile(tx, ana, build))).rejects.toThrow(/row-level security/)
    await expect(asAi(ana, tx => tx.query(`insert into storage.objects (bucket_id, name) values ('ai-build-files', $1)`, [path]))).rejects.toThrow(/row-level security/)
  })

  it('the bucket is private, with the table\'s size and type limits', async () => {
    expect(await rows(db, `select public, file_size_limit, allowed_mime_types from storage.buckets where id = 'ai-build-files'`)).toEqual([{
      public: false,
      file_size_limit: 10485760,
      allowed_mime_types: ['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'application/pdf', 'text/plain', 'text/markdown'],
    }])
  })
})

describe('take_transcribe_slot', () => {
  it('gives each person 20 per hour, and refuses AI tokens and anonymous callers', async () => {
    const who = await createUser(db, 'talker')
    const take = () => asUser(db, who, tx => rows<{ ok: boolean }>(tx, 'select public.take_transcribe_slot() as ok'))
    for (let i = 0; i < 20; i++) expect(await take()).toEqual([{ ok: true }])
    expect(await take()).toEqual([{ ok: false }])
    // Someone else still has their own quota.
    expect(await asUser(db, rafa, tx => rows(tx, 'select public.take_transcribe_slot() as ok'))).toEqual([{ ok: true }])
    await expect(asAi(rafa, tx => tx.query('select public.take_transcribe_slot()'))).rejects.toThrow(/not available to AI apps/)
    await expect(asUser(db, null, tx => tx.query('select public.take_transcribe_slot()'))).rejects.toThrow(/permission denied/)
  })

  it('stops the whole app at 200 per hour', async () => {
    await db.query(`insert into public.transcribe_usage (user_id, window_start, requests) values ($1, date_trunc('hour', now()), 0)
      on conflict (user_id, window_start) do update set requests = 0`, [ana])
    const used = await rows<{ n: number }>(db, `select coalesce(sum(requests), 0)::int as n from public.transcribe_usage where window_start = date_trunc('hour', now())`)
    await db.query(`update public.transcribe_usage set requests = requests + $1 where user_id = $2 and window_start = date_trunc('hour', now())`, [200 - used[0]!.n, ana])
    const fresh = await createUser(db, 'fresh')
    expect(await asUser(db, fresh, tx => rows(tx, 'select public.take_transcribe_slot() as ok'))).toEqual([{ ok: false }])
  })

  it('is not readable or writable through the API', async () => {
    await expect(asUser(db, ana, tx => rows(tx, 'select * from public.transcribe_usage'))).rejects.toThrow(/permission denied/)
    await expect(asUser(db, ana, tx => tx.query(`insert into public.transcribe_usage (user_id, window_start) values ($1, now())`, [ana]))).rejects.toThrow(/permission denied/)
  })
})
