// Saved builds (docs/spec-ai-builds.md): the pure rules, the demo repository and the
// Supabase repository's mapping, with the fake client.
import { describe, expect, it } from 'vitest'
import {
  BUILD_LIMITS, buildFileIssue, buildFileType, buildStatus, buildsToShow, formatBytes, latestOpenBuild, pasteBuildOffer, storagePathOf,
} from '../../shared/utils/ai-build'
import type { AiBuild } from '../../shared/types/domain'
import { createDemoRepository } from '../../app/repositories/demo'
import { BUILD_BUCKET, createSupabaseRepository } from '../../app/repositories/supabase'
import { RepoError } from '../../app/repositories/types'
import { fakeClient, fakeDb } from './fake-supabase'

const ME = '00000000-0000-4000-8000-000000000001'
const B1 = '40000000-0000-4000-8000-000000000001'
const B2 = '40000000-0000-4000-8000-000000000002'
const NOW = new Date('2026-12-11T12:00:00Z')

const build = (over: Partial<AiBuild>): AiBuild => ({
  id: B1, goal: 'Rust', research: '', trackId: null, trackPath: null, linkedAt: null,
  createdAt: '2026-12-01T00:00:00Z', updatedAt: '2026-12-01T00:00:00Z', files: [], ...over,
})

describe('file rules (B8, B21)', () => {
  it('keeps a listed type and falls back to the extension when the browser reports none', () => {
    expect(buildFileType('a.png', 'image/png')).toBe('image/png')
    expect(buildFileType('notes.md', '')).toBe('text/markdown')
    expect(buildFileType('notes.md', 'text/x-markdown')).toBe('text/markdown')
    expect(buildFileType('NOTES.MARKDOWN', 'application/octet-stream')).toBe('text/markdown')
    expect(buildFileType('log.txt', 'text/plain; charset=utf-8')).toBe('text/plain')
    expect(buildFileType('scan.pdf', 'application/pdf')).toBe('application/pdf')
  })

  it('refuses anything else, and never lets an extension relabel a known binary', () => {
    expect(buildFileType('a.zip', 'application/zip')).toBeNull()
    expect(buildFileType('evil.md', 'application/zip')).toBeNull()
    expect(buildFileType('a.svg', 'image/svg+xml')).toBeNull()
    expect(buildFileType('noext', '')).toBeNull()
  })

  it('names the reason a file cannot be attached', () => {
    const ok = { name: 'a.pdf', type: 'application/pdf', size: 1000 }
    expect(buildFileIssue(ok, 0)).toBeNull()
    expect(buildFileIssue(ok, BUILD_LIMITS.files)).toBe('count')
    expect(buildFileIssue({ ...ok, type: 'application/zip', name: 'a.zip' }, 0)).toBe('type')
    expect(buildFileIssue({ ...ok, size: 0 }, 0)).toBe('empty')
    expect(buildFileIssue({ ...ok, size: BUILD_LIMITS.fileBytes + 1 }, 0)).toBe('size')
    expect(buildFileIssue({ ...ok, size: BUILD_LIMITS.fileBytes }, 9)).toBeNull()
  })

  it('stores a file at {user}/{build}/{file id}, never under its own name', () => {
    expect(storagePathOf('u', 'b', 'f')).toBe('u/b/f')
  })

  it('formats sizes', () => {
    expect(formatBytes(900, 'en')).toBe('900 B')
    expect(formatBytes(1536, 'en')).toBe('1.5 KB')
    expect(formatBytes(10 * 1024 * 1024, 'pt-BR')).toBe('10 MB')
  })
})

describe('which builds "In progress with AI" shows (B12, B13)', () => {
  it('open ones and the ones linked in the last 7 days, newest first', () => {
    const list = [
      build({ id: 'old-open', updatedAt: '2026-11-01T00:00:00Z' }),
      build({ id: 'linked-recent', trackId: 't', linkedAt: '2026-12-09T00:00:00Z', updatedAt: '2026-12-09T00:00:00Z' }),
      build({ id: 'linked-old', trackId: 't', linkedAt: '2026-11-20T00:00:00Z', updatedAt: '2026-11-20T00:00:00Z' }),
      build({ id: 'new-open', updatedAt: '2026-12-10T00:00:00Z' }),
    ]
    expect(buildsToShow(list, NOW).map(b => b.id)).toEqual(['new-open', 'linked-recent', 'old-open'])
    expect(buildStatus(list[1]!)).toBe('linked')
    expect(buildStatus(list[0]!)).toBe('open')
  })

  it('"Paste a list" offers the most recent open build with a goal', () => {
    expect(latestOpenBuild([
      build({ id: 'a', updatedAt: '2026-12-01T00:00:00Z' }),
      build({ id: 'no-goal', goal: '  ', updatedAt: '2026-12-10T00:00:00Z' }),
      build({ id: 'linked', trackId: 't', updatedAt: '2026-12-11T00:00:00Z' }),
      build({ id: 'b', updatedAt: '2026-12-05T00:00:00Z' }),
    ])?.id).toBe('b')
    expect(latestOpenBuild([])).toBeNull()
  })

  it('"Paste a list" ticks the box only for the build the person came from (B33)', () => {
    const list = [
      build({ id: 'came-from', updatedAt: '2026-12-01T00:00:00Z' }),
      build({ id: 'latest', updatedAt: '2026-12-10T00:00:00Z' }),
      build({ id: 'linked', trackId: 't', updatedAt: '2026-12-11T00:00:00Z' }),
    ]
    expect(pasteBuildOffer(list, 'came-from')).toEqual({ build: list[0], checked: true })
    expect(pasteBuildOffer(list, null)).toEqual({ build: list[1], checked: false })
    // Unknown, or already linked: the latest open one, unticked.
    expect(pasteBuildOffer(list, 'not-saved-yet')).toEqual({ build: list[1], checked: false })
    expect(pasteBuildOffer(list, 'linked')).toEqual({ build: list[1], checked: false })
    expect(pasteBuildOffer([], 'x')).toBeNull()
  })
})

describe('demo repository (B16)', () => {
  const repo = () => createDemoRepository({ files: {}, now: () => NOW })

  it('keeps "About me" per person, private to the signed-in one', async () => {
    const r = repo()
    expect(await r.aboutMe()).toBe('')
    await r.setAboutMe('  Five years of Python  ')
    expect(await r.aboutMe()).toBe('Five years of Python')
    r.switchUser('u-ana')
    expect(await r.aboutMe()).toBe('')
    await expect(r.setAboutMe('x'.repeat(BUILD_LIMITS.aboutMe + 1))).rejects.toThrow(RepoError)
  })

  it('saves, lists, links and deletes builds; files are off', async () => {
    const r = repo()
    await r.saveBuild({ id: B1, goal: 'Rust', research: 'notes' })
    await r.saveBuild({ id: B1, goal: 'Rust for backend', research: 'more notes' })
    expect((await r.listBuilds()).map(b => [b.goal, b.research])).toEqual([['Rust for backend', 'more notes']])
    await expect(r.addBuildFile(B1, new File(['x'], 'a.txt', { type: 'text/plain' }))).rejects.toMatchObject({ code: 'forbidden' })

    const track = await r.createTrack({ title: 'Rust', goal: null, shareText: null, emoji: '🦀', color: 'sky', targetDate: null, visibility: 'private', phases: [{ title: 'P', milestones: [{ title: 'M', tag: null, dueDate: null }] }] })
    await r.linkBuild(B1, track)
    const linked = (await r.getBuild(B1))!
    expect(linked.trackId).toBe(track)
    expect(linked.trackPath).toBe(`/tracks/${track}`)
    expect(linked.linkedAt).toBeTruthy()
    // Another person's build or trail is not theirs to link; a linked build does not move.
    r.switchUser('u-ana')
    expect(await r.getBuild(B1)).toBeNull()
    await expect(r.linkBuild(B1, track)).rejects.toMatchObject({ code: 'not_found' })
    r.switchUser('u-alex')
    const other = await r.createTrack({ title: 'Other', goal: null, shareText: null, emoji: '🎯', color: 'sky', targetDate: null, visibility: 'private', phases: [{ title: 'P', milestones: [{ title: 'M', tag: null, dueDate: null }] }] })
    await expect(r.linkBuild(B1, other)).rejects.toMatchObject({ code: 'invalid' })
    // Unlinking opens it again (B29); then it can be linked again.
    await r.unlinkBuild(B1)
    expect(await r.getBuild(B1)).toMatchObject({ trackId: null, linkedAt: null })
    await r.linkBuild(B1, track)
    // Deleting the trail opens the build again.
    await r.deleteTrack(track)
    expect((await r.getBuild(B1))!.trackId).toBeNull()
    await r.deleteBuild(B1)
    expect(await r.listBuilds()).toEqual([])
    await expect(r.deleteBuild(B1)).rejects.toMatchObject({ code: 'not_found' })
  })

  it('keeps at most 50 builds per person', async () => {
    const r = repo()
    for (let i = 0; i < BUILD_LIMITS.builds; i++) await r.saveBuild({ id: `b-${i}`, goal: `g${i}`, research: '' })
    await expect(r.saveBuild({ id: 'one-more', goal: 'x', research: '' })).rejects.toMatchObject({ code: 'invalid' })
  })
})

describe('Supabase repository', () => {
  function setup() {
    const db = fakeDb({
      profiles: [{ id: ME, handle: 'ana', display_name: null, avatar_url: null, locale: 'en', onboarded_at: '2026-10-01T00:00:00Z', created_at: '' }],
      tracks: [{ id: 'T1', owner_id: ME, title: 'Rust', slug: 'rust', visibility: 'public', archived_at: null }],
      ai_builds: [
        { id: B1, user_id: ME, goal: 'Rust', research: 'r', track_id: 'T1', linked_at: '2026-12-10T00:00:00Z', created_at: '2026-12-01T00:00:00Z', updated_at: '2026-12-10T00:00:00Z' },
        { id: B2, user_id: ME, goal: 'Go', research: '', track_id: null, linked_at: null, created_at: '2026-12-02T00:00:00Z', updated_at: '2026-12-02T00:00:00Z' },
      ],
      ai_build_files: [
        { id: 'F1', build_id: B2, user_id: ME, name: 'notes.md', mime_type: 'text/markdown', size_bytes: 12, storage_path: `${ME}/${B2}/F1`, created_at: '2026-12-02T00:00:00Z' },
      ],
      profile_private: [],
    })
    db.objects.set(`${BUILD_BUCKET}/${ME}/${B2}/F1`, new Blob(['# notes']))
    const client = fakeClient(db) as unknown as Parameters<typeof createSupabaseRepository>[0]
    ;(client as unknown as { auth: { getUser: () => Promise<unknown> } }).auth.getUser = async () => ({ data: { user: { id: ME } }, error: null })
    return { db, client, repo: createSupabaseRepository(client) }
  }

  it('maps builds with their files and the trail\'s current path', async () => {
    const { repo } = setup()
    const list = await repo.listBuilds()
    expect(list.map(b => b.id)).toEqual([B1, B2])
    expect(list[0]!.trackPath).toBe('/u/ana/rust')
    expect(list[1]!.files).toEqual([{ id: 'F1', buildId: B2, name: 'notes.md', mimeType: 'text/markdown', size: 12, createdAt: '2026-12-02T00:00:00Z' }])
    expect(await repo.getBuild('not-a-uuid')).toBeNull()
  })

  it('saves by updating first and inserting only a new build (B6)', async () => {
    const { db, repo } = setup()
    await repo.saveBuild({ id: B2, goal: ' Go for APIs ', research: 'x' })
    expect(db.tables.ai_builds!.find(b => b.id === B2)).toMatchObject({ goal: 'Go for APIs', research: 'x' })
    const fresh = '40000000-0000-4000-8000-000000000009'
    await repo.saveBuild({ id: fresh, goal: 'Elixir', research: '' })
    expect(db.calls.filter(c => c.kind === 'insert' && c.name === 'ai_builds')).toHaveLength(1)
    expect(db.tables.ai_builds!.some(b => b.id === fresh)).toBe(true)
  })

  it('when the insert races another tab (23505), updates again, and refuses an id that is someone else\'s (B32)', async () => {
    const { db, client, repo } = setup()
    const id = '40000000-0000-4000-8000-0000000000ee'
    // The 2nd ai_builds query (the insert) collides. Once another tab's row is there; once it is not visible (someone else's).
    const race = (otherTab: boolean) => {
      const from = client.from.bind(client)
      let n = 0
      ;(client as unknown as { from: (t: string) => unknown }).from = (t: string) => {
        if (t === 'ai_builds' && ++n === 2) {
          db.failNext.ai_builds = { code: '23505', message: 'duplicate key value' }
          if (otherTab) db.tables.ai_builds!.push({ id, user_id: ME, goal: 'first', research: '', track_id: null, linked_at: null, created_at: '', updated_at: '' })
        }
        return from(t as never)
      }
    }
    race(true)
    await repo.saveBuild({ id, goal: 'second', research: '' })
    expect(db.tables.ai_builds!.find(b => b.id === id)).toMatchObject({ goal: 'second' })
    const other = '40000000-0000-4000-8000-0000000000ef'
    race(false)
    await expect(repo.saveBuild({ id: other, goal: 'x', research: '' })).rejects.toMatchObject({ code: 'forbidden' })
  })

  it('unlinks through the same RPC with a null trail (B29)', async () => {
    const { db, repo } = setup()
    db.rpc.link_ai_build = () => ({ data: null, error: null })
    await repo.unlinkBuild(B1)
    expect(db.calls.find(c => c.kind === 'rpc')!).toMatchObject({ name: 'link_ai_build', payload: { p_build: B1, p_track: null } })
    db.rpc.link_ai_build = () => ({ data: null, error: { code: '42501', message: 'only the person unlinks a build, in the app' } })
    await expect(repo.unlinkBuild(B1)).rejects.toMatchObject({ code: 'forbidden' })
  })

  it('a failed upload removes the object too, in case the bytes landed, before dropping the row (B28)', async () => {
    const { db, repo } = setup()
    db.storageFail.upload = 'timeout'
    await expect(repo.addBuildFile(B1, new File(['x'], 'b.txt', { type: 'text/plain' }))).rejects.toMatchObject({ code: 'network' })
    const steps = db.calls.filter(c => ['upload', 'remove'].includes(c.kind) || (c.kind === 'delete' && c.name === 'ai_build_files')).map(c => c.kind)
    expect(steps).toEqual(['upload', 'remove', 'delete'])
    const removed = db.calls.find(c => c.kind === 'remove')!.payload as string[]
    expect(removed).toHaveLength(1)
    expect(removed[0]).toMatch(new RegExp(`^${ME}/${B1}/`))
    expect(db.tables.ai_build_files!.filter(r => r.build_id === B1)).toEqual([])
  })

  it('registers a file before uploading it, and drops the row when the upload fails (B8)', async () => {
    const { db, repo } = setup()
    const f = await repo.addBuildFile(B1, new File(['hello'], 'notes.md', { type: '' }))
    expect(f).toMatchObject({ buildId: B1, name: 'notes.md', mimeType: 'text/markdown', size: 5 })
    const row = db.tables.ai_build_files!.find(r => r.id === f.id)!
    expect(row.storage_path).toBe(`${ME}/${B1}/${f.id}`)
    const kinds = db.calls.filter(c => (c.kind === 'insert' && c.name === 'ai_build_files') || c.kind === 'upload').map(c => c.kind)
    expect(kinds).toEqual(['insert', 'upload'])

    db.storageFail.upload = 'boom'
    await expect(repo.addBuildFile(B1, new File(['x'], 'b.txt', { type: 'text/plain' }))).rejects.toMatchObject({ code: 'network' })
    expect(db.tables.ai_build_files!.filter(r => r.build_id === B1)).toHaveLength(1)
    await expect(repo.addBuildFile(B1, new File(['x'], 'b.zip', { type: 'application/zip' }))).rejects.toMatchObject({ code: 'invalid', message: 'type' })
  })

  it('deletes the files from storage before the build, and keeps everything when that fails (B9)', async () => {
    const { db, repo } = setup()
    db.storageFail.remove = 'down'
    await expect(repo.deleteBuild(B2)).rejects.toMatchObject({ code: 'network' })
    expect(db.tables.ai_builds!.some(b => b.id === B2)).toBe(true)
    await repo.deleteBuild(B2)
    expect(db.objects.has(`${BUILD_BUCKET}/${ME}/${B2}/F1`)).toBe(false)
    expect(db.tables.ai_builds!.some(b => b.id === B2)).toBe(false)
  })

  it('signs a short download link with the original name (B22) and links through the RPC', async () => {
    const { db, repo } = setup()
    expect(await repo.buildFileUrl('F1')).toContain(`${ME}/${B2}/F1`)
    expect(db.calls.find(c => c.kind === 'sign')!.payload).toEqual({ path: `${ME}/${B2}/F1`, ttl: 300, download: 'notes.md' })
    db.rpc.link_ai_build = () => ({ data: null, error: null })
    await repo.linkBuild(B2, 'T1')
    expect(db.calls.find(c => c.kind === 'rpc')!).toMatchObject({ name: 'link_ai_build', payload: { p_build: B2, p_track: 'T1' } })
  })

  it('reads and writes "About me" in profile_private, not in profiles', async () => {
    const { db, repo } = setup()
    expect(await repo.aboutMe()).toBe('')
    await repo.setAboutMe('  Five years of Python ')
    expect(db.calls.find(c => c.kind === 'upsert')).toMatchObject({ name: 'profile_private', payload: { user_id: ME, about_me: 'Five years of Python' } })
    expect(await repo.aboutMe()).toBe('Five years of Python')
  })
})
