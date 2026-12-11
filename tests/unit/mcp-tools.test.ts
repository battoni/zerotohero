import { beforeEach, describe, expect, it } from 'vitest'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { TOOL_NAMES, runTool, type ToolContext } from '../../server/mcp/tools'
import { createMcpServer, repositoryFor } from '../../server/mcp/server'
import { fakeClient, fakeDb, type FakeDb } from './fake-supabase'
import { localIsoDate } from '../../shared/utils/dates'

const ME = '00000000-0000-4000-8000-000000000001'
const OTHER = '00000000-0000-4000-8000-000000000002'
const T1 = '10000000-0000-4000-8000-000000000001'
const T2 = '10000000-0000-4000-8000-000000000002'
const P1 = '20000000-0000-4000-8000-000000000001'
const P2 = '20000000-0000-4000-8000-000000000002'
const M1 = '30000000-0000-4000-8000-000000000001'
const M2 = '30000000-0000-4000-8000-000000000002'
const M3 = '30000000-0000-4000-8000-000000000003'
const NOW = new Date('2026-12-10T12:00:00Z')

const track = (id: string, owner: string, title: string, visibility = 'private') => ({
  id, owner_id: owner, title, goal: null, share_text: null as string | null, emoji: '🎯', color: 'violet', target_date: null, visibility,
  source_track_id: null, copies_count: 0, created_at: '2026-10-01T00:00:00Z', updated_at: '2026-10-01T00:00:00Z', archived_at: null,
  slug: title.toLowerCase(),
})

let db: FakeDb
let ctx: ToolContext

function seed(onboarded = true) {
  db = fakeDb({
    profiles: [
      { id: ME, handle: 'ana', display_name: 'Ana', avatar_url: null, locale: 'pt-BR', onboarded_at: onboarded ? '2026-10-01T00:00:00Z' : null, created_at: '' },
      { id: OTHER, handle: 'rafa', display_name: null, avatar_url: null, locale: 'en', onboarded_at: '2026-10-01T00:00:00Z', created_at: '' },
    ],
    tracks: [track(T1, ME, 'Cloud'), track(T2, OTHER, 'Rust', 'public')],
    phases: [{ id: P1, track_id: T1, title: 'Base', position: 0 }, { id: P2, track_id: T2, title: 'Intro', position: 0 }],
    milestones: [
      { id: M1, track_id: T1, phase_id: P1, title: 'Linux', tag: null, position: 0, due_date: null, completed_at: '2026-12-08T10:00:00Z', time_spent_minutes: null },
      { id: M2, track_id: T1, phase_id: P1, title: 'Networking', tag: 'net', position: 1, due_date: '2027-01-10', completed_at: null, time_spent_minutes: null },
      { id: M3, track_id: T2, phase_id: P2, title: 'Ownership', tag: null, position: 0, due_date: null, completed_at: null, time_spent_minutes: null },
    ],
    evidences: [
      { id: 'e1', milestone_id: M1, owner_id: ME, kind: 'note', url: null, body: 'shell basics', learned: null, storage_path: null, created_at: '2026-12-08T10:00:00Z' },
      { id: 'e2', milestone_id: M1, owner_id: ME, kind: 'file', url: null, body: null, learned: null, storage_path: 'x/y/z.pdf', created_at: '2026-12-08T10:00:00Z' },
    ],
  })
  const client = fakeClient(db) as unknown as ToolContext['client']
  ctx = {
    client,
    repo: repositoryFor(client, ME),
    userId: ME,
    clientId: 'claude-client',
    clientName: async () => 'Claude',
    siteUrl: 'https://zth.test',
    now: () => NOW,
  }
}

const text = (r: { content: { text: string }[] }) => r.content[0]!.text
const json = (r: { content: { text: string }[] }) => JSON.parse(text(r))
const history = () => db.tables.ai_activity!

beforeEach(() => seed())

describe('tool list', () => {
  it('is exactly the closed list of the spec', () => {
    expect([...TOOL_NAMES].sort()).toEqual([
      'complete_milestone', 'copy_public_trail', 'create_course', 'create_trail', 'explore_public_trails', 'get_about_me', 'get_build', 'get_course', 'get_my_week',
      'get_trail', 'get_trail_as_list', 'list_builds', 'list_my_courses', 'list_my_trails', 'reopen_milestone', 'update_course', 'update_trail',
    ])
  })

  it('has nothing that deletes, removes or archives', () => {
    for (const name of TOOL_NAMES) expect(name).not.toMatch(/delete|remove|archive/i)
  })

  it('is what the MCP server exposes, with the review prompt', async () => {
    const server = createMcpServer(ctx)
    const [a, b] = InMemoryTransport.createLinkedPair()
    const client = new Client({ name: 'test', version: '1' })
    await Promise.all([server.connect(a), client.connect(b)])
    const { tools } = await client.listTools()
    expect(tools.map(t => t.name).sort()).toEqual([...TOOL_NAMES].sort())
    const destructive = tools.filter(t => t.annotations?.destructiveHint).map(t => t.name).sort()
    expect(destructive).toEqual(['reopen_milestone', 'update_course', 'update_trail'])
    expect(tools.find(t => t.name === 'update_trail')?.description).toMatch(/open milestones left out of it are removed/)
    const { prompts } = await client.listPrompts()
    expect(prompts.map(p => p.name)).toEqual(['review_trail'])
    const prompt = await client.getPrompt({ name: 'review_trail', arguments: { trail_id: T1 } })
    expect(JSON.stringify(prompt.messages)).toContain('Networking')
    const called = await client.callTool({ name: 'list_my_trails', arguments: {} })
    expect(called.isError).toBeFalsy()
    await client.close()
  })
})

describe('every tool', () => {
  it('asks to finish onboarding first', async () => {
    seed(false)
    const r = await runTool('list_my_trails', ctx, {})
    expect(r.isError).toBe(true)
    expect(text(r)).toMatch(/welcome/)
  })

  it('refuses unknown arguments', async () => {
    const r = await runTool('list_my_trails', ctx, { owner: 'x' })
    expect(r.isError).toBe(true)
  })
})

describe('read tools', () => {
  it('list_my_trails lists only my trails with progress', async () => {
    const r = json(await runTool('list_my_trails', ctx, {}))
    expect(r).toHaveLength(1)
    expect(r[0]).toMatchObject({ id: T1, title: 'Cloud', progress: { done: 1, total: 2, percent: 50 }, next_milestone: 'Networking' })
  })

  it('get_trail returns milestones, pace and text evidence, never files', async () => {
    const r = json(await runTool('get_trail', ctx, { trail_id: T1 }))
    expect(r.is_mine).toBe(true)
    expect(r.pace.completed_last_28_days).toBe(1)
    expect(r.phases[0].milestones[0]).toMatchObject({ id: M1, done: true, evidence: [{ kind: 'note', note: 'shell basics' }] })
    expect(JSON.stringify(r)).not.toContain('z.pdf')
  })

  it('links a public trail by its pretty URL and a private one by id (U5)', async () => {
    expect(json(await runTool('get_trail', ctx, { trail_id: T1 })).url).toBe(`https://zth.test/tracks/${T1}`)
    expect(json(await runTool('get_trail', ctx, { trail_id: T2 })).url).toBe('https://zth.test/u/rafa/rust')
  })

  it('get_trail returns the share text', async () => {
    expect(json(await runTool('get_trail', ctx, { trail_id: T1 })).share_text).toBeNull()
    db.tables.tracks!.find(t => t.id === T1)!.share_text = 'Cloud, for real'
    expect(json(await runTool('get_trail', ctx, { trail_id: T1 })).share_text).toBe('Cloud, for real')
  })

  it('get_trail rejects a bad id and reports a missing trail', async () => {
    expect((await runTool('get_trail', ctx, { trail_id: 'nope' })).isError).toBe(true)
    const r = await runTool('get_trail', ctx, { trail_id: '10000000-0000-4000-8000-000000000099' })
    expect(r.isError).toBe(true)
    expect(text(r)).toMatch(/not found/i)
  })

  it('get_trail turns a database failure into a clear error', async () => {
    db.failNext.tracks = { code: '08006', message: 'connection lost' }
    const r = await runTool('get_trail', ctx, { trail_id: T1 })
    expect(r.isError).toBe(true)
    expect(text(r)).toMatch(/could not be reached/)
  })

  it('get_trail_as_list gives the app list format', async () => {
    const r: string = json(await runTool('get_trail_as_list', ctx, { trail_id: T1 }))
    expect(r).toContain('# Cloud')
    // Completion day on the local calendar, the same rule the app uses when it writes the date.
    expect(r).toContain(`- [x] Linux @${localIsoDate(new Date('2026-12-08T10:00:00Z'))}`)
    expect(r).toContain('- [ ] Networking #net @2027-01-10')
  })

  it('explore_public_trails shows other people\'s shared trails', async () => {
    const r = json(await runTool('explore_public_trails', ctx, { sort: 'recent' }))
    expect(r.map((t: { title: string }) => t.title)).toEqual(['Rust'])
    expect((await runTool('explore_public_trails', ctx, { sort: 'everything' })).isError).toBe(true)
  })

  it('get_my_week lists this week\'s completions and stalled trails', async () => {
    const r = json(await runTool('get_my_week', ctx, {}))
    expect(r.completed_last_7_days).toEqual([expect.objectContaining({ milestone: 'Linux', trail: 'Cloud' })])
    expect(r.stalled_trails).toEqual([])
  })
})

describe('create_trail', () => {
  beforeEach(() => {
    db.rpc.create_track = () => ({ data: '10000000-0000-4000-8000-0000000000aa', error: null })
  })

  it('creates a private trail from the list and records it', async () => {
    const r = await runTool('create_trail', ctx, { list: '# Test\n- [ ] One\n- [x] Two @2026-12-01' })
    expect(r.isError).toBeFalsy()
    const call = db.calls.find(c => c.name === 'create_track')!.payload as { payload: { visibility: string, phases: { title: string, milestones: { completed_at?: string }[] }[] } }
    expect(call.payload.visibility).toBe('private')
    expect(call.payload.phases[0]!.title).toBe('Geral')
    expect(call.payload.phases[0]!.milestones[1]!.completed_at).toBeTruthy()
    expect(history()).toEqual([expect.objectContaining({ client_id: 'claude-client', client_name: 'Claude', tool: 'create_trail', target_title: 'Test' })])
  })

  it('stores share_text, trimmed; empty or absent sends null', async () => {
    const sent = () => (db.calls.filter(c => c.name === 'create_track').at(-1)!.payload as { payload: { share_text: string | null } }).payload.share_text
    await runTool('create_trail', ctx, { list: '# T\n- [ ] One', share_text: '  Cloud, one week at a time ' })
    expect(sent()).toBe('Cloud, one week at a time')
    await runTool('create_trail', ctx, { list: '# T\n- [ ] One', share_text: '' })
    expect(sent()).toBeNull()
    await runTool('create_trail', ctx, { list: '# T\n- [ ] One' })
    expect(sent()).toBeNull()
  })

  it('refuses a share_text over 200 characters, counting emoji as one', async () => {
    expect((await runTool('create_trail', ctx, { list: '# T\n- [ ] One', share_text: 'x'.repeat(201) })).isError).toBe(true)
    expect((await runTool('create_trail', ctx, { list: '# T\n- [ ] One', share_text: '🎯'.repeat(200) })).isError).toBeFalsy()
  })

  it('mentions share_text in its description and input schema', async () => {
    const server = createMcpServer(ctx)
    const [a, b] = InMemoryTransport.createLinkedPair()
    const client = new Client({ name: 'test', version: '1' })
    await Promise.all([server.connect(a), client.connect(b)])
    const { tools } = await client.listTools()
    for (const name of ['create_trail', 'update_trail']) {
      const tool = tools.find(t => t.name === name)!
      expect(tool.description).toMatch(/share/i)
      expect(Object.keys(tool.inputSchema.properties ?? {})).toContain('share_text')
    }
    await client.close()
  })

  it('refuses a list with problems or without a title', async () => {
    expect((await runTool('create_trail', ctx, { list: '- [ ] One' })).isError).toBe(true)
    const bad = await runTool('create_trail', ctx, { list: '# T\ncolor: pink\n- [ ] One' })
    expect(bad.isError).toBe(true)
    expect(text(bad)).toMatch(/invalid_color/)
    expect(db.calls.some(c => c.kind === 'rpc')).toBe(false)
  })

  it('reports a database refusal and writes no history', async () => {
    db.rpc.create_track = () => ({ data: null, error: { code: '23514', message: 'a trail has at most 200 milestones' } })
    const r = await runTool('create_trail', ctx, { list: '# T\n- [ ] One' })
    expect(r.isError).toBe(true)
    expect(text(r)).toMatch(/200 milestones/)
    expect(history()).toEqual([])
  })
})

describe('update_trail', () => {
  beforeEach(() => {
    db.rpc.update_track = () => ({ data: null, error: null })
  })
  const payload = () => (db.calls.find(c => c.name === 'update_track')!.payload as { payload: { title: string, visibility: string, phases: { id?: string, milestones: { id?: string, title: string }[] }[] } }).payload

  it('changes fields and keeps every milestone id', async () => {
    const r = await runTool('update_trail', ctx, { trail_id: T1, title: 'Cloud 2', visibility: 'public' })
    expect(r.isError).toBeFalsy()
    expect(payload()).toMatchObject({ title: 'Cloud 2', visibility: 'public' })
    expect(payload().phases[0]!.milestones.map(m => m.id)).toEqual([M1, M2])
    expect(history()[0]).toMatchObject({ tool: 'update_trail', track_id: T1 })
  })

  it('answers with the address the trail has after the write', async () => {
    // The fake RPC does not run the database triggers: apply what they would.
    db.rpc.update_track = () => {
      Object.assign(db.tables.tracks!.find(t => t.id === T1)!, { visibility: 'public', slug: 'cloud-2' })
      return { data: null, error: null }
    }
    const r = json(await runTool('update_trail', ctx, { trail_id: T1, title: 'Cloud 2', visibility: 'public' }))
    expect(r.url).toBe('https://zth.test/u/ana/cloud-2')
  })

  it('matches a new list by title, so progress stays', async () => {
    await runTool('update_trail', ctx, { trail_id: T1, list: '# Cloud\n## Base\n- [ ] networking\n- [x] Linux\n- [ ] Docker' })
    const ms = payload().phases[0]!.milestones
    expect(ms.map(m => m.id)).toEqual([M2, M1, undefined])
    expect(payload().phases[0]!.id).toBe(P1)
  })

  it('refuses a list that drops a completed milestone', async () => {
    const r = await runTool('update_trail', ctx, { trail_id: T1, list: '# Cloud\n- [ ] Networking' })
    expect(r.isError).toBe(true)
    expect(text(r)).toMatch(/Linux/)
    expect(db.calls.some(c => c.name === 'update_track')).toBe(false)
  })

  it('sets, keeps and clears share_text', async () => {
    db.tables.tracks!.find(t => t.id === T1)!.share_text = 'Old text'
    const sent = () => (db.calls.filter(c => c.name === 'update_track').at(-1)!.payload as { payload: { share_text: string | null } }).payload.share_text
    await runTool('update_trail', ctx, { trail_id: T1, title: 'Cloud 2' })
    expect(sent()).toBe('Old text')
    await runTool('update_trail', ctx, { trail_id: T1, share_text: ' New text ' })
    expect(sent()).toBe('New text')
    await runTool('update_trail', ctx, { trail_id: T1, share_text: '' })
    expect(sent()).toBeNull()
    await runTool('update_trail', ctx, { trail_id: T1, share_text: null })
    expect(sent()).toBeNull()
    expect((await runTool('update_trail', ctx, { trail_id: T1, share_text: 'x'.repeat(201) })).isError).toBe(true)
  })

  it('refuses someone else\'s trail and bad input', async () => {
    expect(text(await runTool('update_trail', ctx, { trail_id: T2, title: 'Mine' }))).toMatch(/someone else/)
    expect((await runTool('update_trail', ctx, { trail_id: T1, color: 'pink' })).isError).toBe(true)
    expect((await runTool('update_trail', ctx, { trail_id: T1, target_date: '2027-02-30' })).isError).toBe(true)
    expect((await runTool('update_trail', ctx, { trail_id: T1, title: 'x'.repeat(81) })).isError).toBe(true)
  })
})

describe('complete_milestone and reopen_milestone', () => {
  beforeEach(() => {
    db.rpc.complete_milestone = () => ({ data: true, error: null })
    db.rpc.reopen_milestone = () => ({ data: [], error: null })
  })

  it('completes with a note and a link', async () => {
    const r = await runTool('complete_milestone', ctx, { milestone_id: M2, note: 'done it', link: 'https://example.com/x', completed_on: '2026-12-09' })
    expect(r.isError).toBeFalsy()
    const args = db.calls.find(c => c.name === 'complete_milestone')!.payload as { p_evidence: { kind: string, url: string, body: string }, p_completed_at: string }
    expect(args.p_evidence).toMatchObject({ kind: 'link', url: 'https://example.com/x', body: 'done it' })
    // The completion day is on the local calendar, like the app (UTC slicing breaks east of UTC).
    expect(localIsoDate(new Date(args.p_completed_at))).toBe('2026-12-09')
    expect(history()[0]).toMatchObject({ tool: 'complete_milestone', track_id: T1, target_title: 'Cloud › Networking' })
  })

  it('refuses a future day, a non-http link, and another person\'s milestone', async () => {
    expect((await runTool('complete_milestone', ctx, { milestone_id: M2, completed_on: '2027-01-01' })).isError).toBe(true)
    expect((await runTool('complete_milestone', ctx, { milestone_id: M2, link: 'javascript:alert(1)' })).isError).toBe(true)
    expect(text(await runTool('complete_milestone', ctx, { milestone_id: M3 }))).toMatch(/someone else/)
    expect(history()).toEqual([])
  })

  it('maps a database error', async () => {
    db.rpc.complete_milestone = () => ({ data: null, error: { code: 'P0002', message: 'milestone not found' } })
    const r = await runTool('complete_milestone', ctx, { milestone_id: M2 })
    expect(r.isError).toBe(true)
    expect(text(r)).toMatch(/not found/i)
  })

  it('refuses to reopen a milestone whose evidence has an uploaded file', async () => {
    const r = await runTool('reopen_milestone', ctx, { milestone_id: M1 })
    expect(r.isError).toBe(true)
    expect(text(r)).toMatch(/uploaded file/)
    expect(db.calls.some(c => c.name === 'reopen_milestone')).toBe(false)
    expect(history()).toEqual([])
  })

  it('reopens a completed milestone and records it; an open one is left alone', async () => {
    db.tables.evidences = db.tables.evidences!.filter(e => !e.storage_path)
    expect(json(await runTool('reopen_milestone', ctx, { milestone_id: M1 }))).toMatchObject({ done: false, milestone: 'Linux' })
    expect(history()).toHaveLength(1)
    expect(json(await runTool('reopen_milestone', ctx, { milestone_id: M2 }))).toMatchObject({ already: true })
    expect(history()).toHaveLength(1)
    expect((await runTool('reopen_milestone', ctx, { milestone_id: 42 })).isError).toBe(true)
  })

  it('reopen reports a database error', async () => {
    db.tables.evidences = db.tables.evidences!.filter(e => !e.storage_path)
    db.rpc.reopen_milestone = () => ({ data: null, error: { code: '42501', message: 'denied' } })
    expect(text(await runTool('reopen_milestone', ctx, { milestone_id: M1 }))).toMatch(/Not allowed/)
  })
})

describe('copy_public_trail', () => {
  it('copies and records the new trail', async () => {
    db.rpc.copy_track = () => {
      db.tables.tracks!.push(track('10000000-0000-4000-8000-0000000000bb', ME, 'Rust'))
      return { data: '10000000-0000-4000-8000-0000000000bb', error: null }
    }
    const r = json(await runTool('copy_public_trail', ctx, { trail_id: T2 }))
    expect(r).toMatchObject({ title: 'Rust' })
    expect(history()[0]).toMatchObject({ tool: 'copy_public_trail', target_title: 'Rust' })
  })

  it('reports a trail that is not visible, and bad input', async () => {
    db.rpc.copy_track = () => ({ data: null, error: { code: 'P0002', message: 'not found' } })
    expect((await runTool('copy_public_trail', ctx, { trail_id: T2 })).isError).toBe(true)
    expect((await runTool('copy_public_trail', ctx, {})).isError).toBe(true)
    expect(history()).toEqual([])
  })
})

describe('milestone content (docs/spec-ai-trails.md, feature 1)', () => {
  const VIDEO = { title: 'Intro', url: 'https://www.youtube.com/watch?v=abc', kind: 'video', cost: 'free' }
  const RICH = '# Cloud\n## Base\n- [x] Linux\n  Learn the **shell**.\n\n  Then permissions.\n  > [video, free] Intro — https://www.youtube.com/watch?v=abc\n  practice: Write a backup script.\n  done when: The script runs from cron.\n- [ ] Networking #net @2027-01-10\n'
  type Ms = { id?: string, title: string, notes?: string | null, practice?: string | null, done_when?: string | null, resources?: unknown[] }
  const sentPhases = (name: string) => (db.calls.filter(c => c.name === name).at(-1)!.payload as { payload: { phases: { milestones: Ms[] }[] } }).payload.phases

  beforeEach(() => {
    Object.assign(db.tables.milestones!.find(m => m.id === M1)!, { notes: 'Learn the **shell**.\n\nThen permissions.', practice: 'Write a backup script.', done_when: 'The script runs from cron.', resources: [VIDEO] })
    db.rpc.create_track = () => ({ data: '10000000-0000-4000-8000-0000000000aa', error: null })
    db.rpc.update_track = () => ({ data: null, error: null })
  })

  it('get_trail returns notes, resources, practice and done_when per milestone', async () => {
    const r = json(await runTool('get_trail', ctx, { trail_id: T1 }))
    expect(r.phases[0].milestones[0]).toMatchObject({ id: M1, notes: 'Learn the **shell**.\n\nThen permissions.', practice: 'Write a backup script.', done_when: 'The script runs from cron.', resources: [VIDEO] })
    expect(r.phases[0].milestones[1]).toMatchObject({ id: M2, notes: null, practice: null, done_when: null, resources: [] })
  })

  it('get_trail_as_list writes the content in the list format', async () => {
    const r: string = json(await runTool('get_trail_as_list', ctx, { trail_id: T1 }))
    expect(r).toContain(`- [x] Linux @${localIsoDate(new Date('2026-12-08T10:00:00Z'))}\n  Learn the **shell**.\n\n  Then permissions.\n  > [video, free] Intro — https://www.youtube.com/watch?v=abc\n  practice: Write a backup script.\n  done when: The script runs from cron.\n- [ ] Networking #net @2027-01-10`)
  })

  it('create_trail sends the content from the list to create_track', async () => {
    const r = await runTool('create_trail', ctx, { list: RICH.replace('- [x] Linux', '- [ ] Linux') })
    expect(r.isError).toBeFalsy()
    const call = db.calls.find(c => c.name === 'create_track')!.payload as { payload: { phases: { milestones: Ms[] }[] } }
    expect(call.payload.phases[0]!.milestones[0]).toMatchObject({ title: 'Linux', notes: 'Learn the **shell**.\n\nThen permissions.', practice: 'Write a backup script.', done_when: 'The script runs from cron.', resources: [VIDEO] })
    // A milestone without content sends no content keys (nothing to store).
    expect(Object.keys(call.payload.phases[0]!.milestones[1]!)).not.toContain('notes')
  })

  it('create_trail refuses a list with a bad resource, saying which line', async () => {
    const r = await runTool('create_trail', ctx, { list: '# T\n- [ ] One\n  > [video, free] Plain http — http://a.dev' })
    expect(r.isError).toBe(true)
    expect(text(r)).toMatch(/line 3: invalid_url/)
    expect(db.calls.some(c => c.name === 'create_track')).toBe(false)
  })

  it('update_trail round-trips get_trail_as_list without losing anything', async () => {
    const list: string = json(await runTool('get_trail_as_list', ctx, { trail_id: T1 }))
    await runTool('update_trail', ctx, { trail_id: T1, list })
    const [linux, net] = sentPhases('update_track')[0]!.milestones
    expect(linux).toMatchObject({ id: M1, notes: 'Learn the **shell**.\n\nThen permissions.', practice: 'Write a backup script.', done_when: 'The script runs from cron.', resources: [VIDEO] })
    expect(net!.id).toBe(M2)
  })

  it('update_trail keeps content the list leaves out, and replaces what it gives', async () => {
    await runTool('update_trail', ctx, { trail_id: T1, list: '# Cloud\n## Base\n- [x] Linux\n  practice: A new exercise.\n- [ ] Networking' })
    const [linux, net] = sentPhases('update_track')[0]!.milestones
    expect(linux).toMatchObject({ id: M1, practice: 'A new exercise.' })
    expect(Object.keys(linux!)).not.toEqual(expect.arrayContaining(['notes']))
    expect(Object.keys(linux!)).not.toEqual(expect.arrayContaining(['resources']))
    expect(Object.keys(linux!)).not.toEqual(expect.arrayContaining(['done_when']))
    expect(Object.keys(net!)).not.toEqual(expect.arrayContaining(['notes']))
  })

  it('update_trail without a list leaves all content alone (no content keys)', async () => {
    await runTool('update_trail', ctx, { trail_id: T1, title: 'Cloud 2' })
    for (const m of sentPhases('update_track')[0]!.milestones) {
      expect(Object.keys(m).filter(k => ['notes', 'practice', 'done_when', 'resources'].includes(k))).toEqual([])
    }
  })

  it('explains the content syntax in the create_trail and update_trail schemas', async () => {
    const server = createMcpServer(ctx)
    const [a, b] = InMemoryTransport.createLinkedPair()
    const client = new Client({ name: 'test', version: '1' })
    await Promise.all([server.connect(a), client.connect(b)])
    const { tools } = await client.listTools()
    for (const name of ['create_trail', 'update_trail']) {
      const tool = tools.find(t => t.name === name)!
      const list = JSON.stringify((tool.inputSchema.properties as Record<string, unknown>).list)
      for (const word of ['practice:', 'done when:', '> [kind, cost]', 'freemium', 'certification', 'never invented']) expect(list).toContain(word)
      expect(tool.description).toMatch(/practice/)
    }
    expect(tools.find(t => t.name === 'get_trail')!.description).toMatch(/done_when/)
    await client.close()
  })
})
