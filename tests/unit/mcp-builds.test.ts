// MCP tools for saved builds (docs/spec-ai-builds.md, B14): list_builds, get_build,
// get_about_me and create_trail's build_id, over the fake Supabase client.
import { beforeEach, describe, expect, it } from 'vitest'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { FILE_LINK_SECONDS, INLINE_LIMITS, runTool, type ToolContext, type ToolResult } from '../../server/mcp/tools'
import { createMcpServer, repositoryFor } from '../../server/mcp/server'
import { fakeClient, fakeDb, type FakeDb } from './fake-supabase'

const ME = '00000000-0000-4000-8000-000000000001'
const OTHER = '00000000-0000-4000-8000-000000000002'
const B1 = '40000000-0000-4000-8000-000000000001'
const B2 = '40000000-0000-4000-8000-000000000002'
const B_OTHER = '40000000-0000-4000-8000-000000000003'
const NEW_TRACK = '10000000-0000-4000-8000-0000000000aa'
const BUCKET = 'ai-build-files'

let db: FakeDb
let ctx: ToolContext

const file = (id: string, build: string, name: string, type: string, size: number, user = ME) => ({
  id, build_id: build, user_id: user, name, mime_type: type, size_bytes: size, storage_path: `${user}/${build}/${id}`, created_at: `2026-12-11T00:00:0${id.at(-1)}Z`,
})

function seed() {
  db = fakeDb({
    profiles: [
      { id: ME, handle: 'ana', display_name: 'Ana', avatar_url: null, locale: 'en', onboarded_at: '2026-10-01T00:00:00Z', created_at: '' },
      { id: OTHER, handle: 'rafa', display_name: null, avatar_url: null, locale: 'en', onboarded_at: '2026-10-01T00:00:00Z', created_at: '' },
    ],
    ai_builds: [
      { id: B1, user_id: ME, goal: 'Rust for backend', research: 'Rustlings looks good.', track_id: null, linked_at: null, created_at: '2026-12-10T00:00:00Z', updated_at: '2026-12-11T00:00:00Z' },
      { id: B2, user_id: ME, goal: 'Go', research: '', track_id: null, linked_at: null, created_at: '2026-12-01T00:00:00Z', updated_at: '2026-12-01T00:00:00Z' },
      // RLS hides other people's rows; the fake mimics it by filtering on user_id below.
    ],
    ai_build_files: [
      file('f1', B1, 'notes.md', 'text/markdown', 7),
      file('f2', B1, 'diagram.png', 'image/png', 4),
      file('f3', B1, 'syllabus.pdf', 'application/pdf', 5),
      file('f4', B1, 'huge.pdf', 'application/pdf', INLINE_LIMITS.pdf + 1),
    ],
    profile_private: [{ user_id: ME, about_me: 'Five years of Python.', updated_at: '' }],
    tracks: [],
  })
  db.objects.set(`${BUCKET}/${ME}/${B1}/f1`, new Blob(['# Notes']))
  db.objects.set(`${BUCKET}/${ME}/${B1}/f2`, new Blob([new Uint8Array([137, 80, 78, 71])]))
  db.objects.set(`${BUCKET}/${ME}/${B1}/f3`, new Blob(['%PDF-']))
  const client = fakeClient(db) as unknown as ToolContext['client']
  ctx = {
    client,
    repo: repositoryFor(client, ME),
    userId: ME,
    clientId: 'claude-client',
    clientName: async () => 'Claude',
    siteUrl: 'https://zth.test',
    now: () => new Date('2026-12-11T12:00:00Z'),
  }
}

const json = (r: ToolResult, i = 0) => JSON.parse((r.content[i] as { text: string }).text)

beforeEach(seed)

describe('list_builds and get_about_me', () => {
  it('list my builds, newest first, with status and counts', async () => {
    const r = json(await runTool('list_builds', ctx, {}))
    expect(r.map((b: { id: string }) => b.id)).toEqual([B1, B2])
    expect(r[0]).toMatchObject({ goal: 'Rust for backend', status: 'open', trail_url: null, files: 4, research_characters: 21 })
  })

  it('get_about_me reads the private "About me"', async () => {
    expect(json(await runTool('get_about_me', ctx, {}))).toEqual({ about_me: 'Five years of Python.' })
    db.tables.profile_private = []
    expect(json(await runTool('get_about_me', ctx, {}))).toEqual({ about_me: null })
  })
})

describe('get_build', () => {
  it('returns the JSON first, then each file in the form a model reads', async () => {
    const r = await runTool('get_build', ctx, { build_id: B1 })
    expect(r.isError).toBeFalsy()
    const head = json(r)
    expect(head).toMatchObject({ id: B1, goal: 'Rust for backend', research: 'Rustlings looks good.', about_me: 'Five years of Python.', status: 'open' })
    expect(head.files.map((f: { name: string, delivery: string }) => [f.name, f.delivery])).toEqual([
      ['notes.md', 'inline'], ['diagram.png', 'inline'], ['syllabus.pdf', 'inline'], ['huge.pdf', 'link'],
    ])
    expect(r.content.slice(1)).toEqual([
      { type: 'text', text: '--- File: notes.md ---\n# Notes' },
      { type: 'image', data: Buffer.from([137, 80, 78, 71]).toString('base64'), mimeType: 'image/png' },
      { type: 'resource', resource: { uri: `zerotohero://builds/${B1}/files/f3`, mimeType: 'application/pdf', blob: Buffer.from('%PDF-').toString('base64') } },
    ])
    // The big one is a short-lived link signed with the person's own token, with its name.
    const big = head.files[3]
    expect(big.url).toContain(`${ME}/${B1}/f4`)
    expect(db.calls.find(c => c.kind === 'sign')!.payload).toEqual({ path: `${ME}/${B1}/f4`, ttl: FILE_LINK_SECONDS, download: 'huge.pdf' })
  })

  it('keeps the inline total under the budget, sending the rest as links', async () => {
    const half = Math.floor(INLINE_LIMITS.total / 2) + 10
    db.tables.ai_build_files = [file('f1', B2, 'a.png', 'image/png', half), file('f2', B2, 'b.png', 'image/png', half)]
    db.objects.set(`${BUCKET}/${ME}/${B2}/f1`, new Blob([new Uint8Array(half)]))
    db.objects.set(`${BUCKET}/${ME}/${B2}/f2`, new Blob([new Uint8Array(half)]))
    const head = json(await runTool('get_build', ctx, { build_id: B2 }))
    expect(head.files.map((f: { delivery: string }) => f.delivery)).toEqual(['inline', 'link'])
  })

  it('trusts the real size, not the declared one: a file that lied goes as a link and the budget holds (B26)', async () => {
    const real = INLINE_LIMITS.total - 100
    db.tables.ai_build_files = [
      file('f1', B2, 'liar.png', 'image/png', 10),
      file('f2', B2, 'liar.txt', 'text/plain', 10),
      file('f3', B2, 'small.png', 'image/png', 200),
    ]
    db.objects.set(`${BUCKET}/${ME}/${B2}/f1`, new Blob([new Uint8Array(INLINE_LIMITS.image + 1)]))
    db.objects.set(`${BUCKET}/${ME}/${B2}/f2`, new Blob([new Uint8Array(real)]))
    db.objects.set(`${BUCKET}/${ME}/${B2}/f3`, new Blob([new Uint8Array(200)]))
    const r = await runTool('get_build', ctx, { build_id: B2 })
    const head = json(r)
    // The lying image is not inlined (link, with its real size). The lying text still fits the
    // whole budget, so it goes inline and counts by its real bytes: the next image no longer fits.
    expect(head.files.map((f: { name: string, delivery: string, size: number }) => [f.name, f.delivery, f.size])).toEqual([
      ['liar.png', 'link', INLINE_LIMITS.image + 1], ['liar.txt', 'inline', real], ['small.png', 'link', 200],
    ])
    expect(r.content.filter(c => c.type === 'image')).toEqual([])
  })

  it('cuts a very long text file and says so; an unreadable file is reported, not fatal', async () => {
    const long = 'x'.repeat(INLINE_LIMITS.textChars + 5)
    db.tables.ai_build_files = [file('f1', B2, 'long.txt', 'text/plain', long.length), file('f2', B2, 'gone.md', 'text/markdown', 3)]
    db.objects.set(`${BUCKET}/${ME}/${B2}/f1`, new Blob([long]))
    const r = await runTool('get_build', ctx, { build_id: B2 })
    const head = json(r)
    expect(head.files[0].note).toMatch(/first 200000 characters/)
    expect(head.files[1]).toMatchObject({ delivery: 'unavailable', note: expect.stringMatching(/could not be read/) })
    expect((r.content[1] as { text: string }).text.length).toBe('--- File: long.txt ---\n'.length + INLINE_LIMITS.textChars)
  })

  it('answers "not found" for a build that is not mine or not there', async () => {
    db.tables.ai_builds!.push({ id: B_OTHER, user_id: OTHER, goal: 'secret', research: 'secret', track_id: null, linked_at: null, created_at: '', updated_at: '' })
    // RLS would hide it; the fake returns every row, so emulate the policy for this check.
    db.tables.ai_builds = db.tables.ai_builds!.filter(b => b.user_id === ME)
    const r = await runTool('get_build', ctx, { build_id: B_OTHER })
    expect(r.isError).toBe(true)
    expect((r.content[0] as { text: string }).text).toMatch(/not found/)
    expect((await runTool('get_build', ctx, { build_id: 'nope' })).isError).toBe(true)
  })

  it('reaches an MCP client as text, image and resource content', async () => {
    const server = createMcpServer(ctx)
    const [a, b] = InMemoryTransport.createLinkedPair()
    const client = new Client({ name: 'test', version: '1' })
    await Promise.all([server.connect(a), client.connect(b)])
    const res = await client.callTool({ name: 'get_build', arguments: { build_id: B1 } })
    expect((res.content as { type: string }[]).map(c => c.type)).toEqual(['text', 'text', 'image', 'resource'])
    const { tools } = await client.listTools()
    for (const name of ['list_builds', 'get_build', 'get_about_me']) expect(tools.find(t => t.name === name)?.annotations?.readOnlyHint).toBe(true)
    await client.close()
  })
})

describe('create_trail with build_id', () => {
  beforeEach(() => {
    db.rpc.create_track = () => ({ data: NEW_TRACK, error: null })
  })

  it('links the build after creating the trail', async () => {
    db.rpc.link_ai_build = () => ({ data: null, error: null })
    const r = json(await runTool('create_trail', ctx, { list: '# Rust\n- [ ] One', build_id: B1 }))
    expect(r).toMatchObject({ id: NEW_TRACK, build: { id: B1, linked: true } })
    expect(db.calls.find(c => c.name === 'link_ai_build')!.payload).toEqual({ p_build: B1, p_track: NEW_TRACK })
  })

  it('keeps the trail and explains when the build cannot be linked', async () => {
    db.rpc.link_ai_build = () => ({ data: null, error: { code: 'P0002', message: 'build not found' } })
    const r = await runTool('create_trail', ctx, { list: '# Rust\n- [ ] One', build_id: B_OTHER })
    expect(r.isError).toBeFalsy()
    expect(json(r)).toMatchObject({ id: NEW_TRACK, build: { linked: false, note: expect.stringMatching(/not found/) } })
    db.rpc.link_ai_build = () => ({ data: null, error: { code: '22023', message: 'already linked' } })
    expect(json(await runTool('create_trail', ctx, { list: '# Rust\n- [ ] One', build_id: B1 })).build.note).toMatch(/already linked/)
  })

  it('without build_id, links nothing', async () => {
    await runTool('create_trail', ctx, { list: '# Rust\n- [ ] One' })
    expect(db.calls.some(c => c.name === 'link_ai_build')).toBe(false)
  })
})
