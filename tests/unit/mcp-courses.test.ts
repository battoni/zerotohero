// MCP tools for courses (docs/spec-courses.md, K9): list_my_courses and get_course, read-only,
// over the fake Supabase client. Visibility itself is the database's (tests/db/courses.test.ts);
// here the fake returns only what RLS would.
import { beforeEach, describe, expect, it } from 'vitest'
import { TOOL_NAMES, runTool, type ToolContext, type ToolResult } from '../../server/mcp/tools'
import { repositoryFor } from '../../server/mcp/server'
import { fakeClient, fakeDb, type FakeDb } from './fake-supabase'

const ME = '00000000-0000-4000-8000-000000000001'
const OTHER = '00000000-0000-4000-8000-000000000002'
const T1 = '10000000-0000-4000-8000-000000000001'
const T2 = '10000000-0000-4000-8000-000000000002'
const P1 = '20000000-0000-4000-8000-000000000001'
const P2 = '20000000-0000-4000-8000-000000000002'
const C1 = '50000000-0000-4000-8000-000000000001'
const C_OTHER = '50000000-0000-4000-8000-000000000002'

let db: FakeDb
let ctx: ToolContext

const T3 = '10000000-0000-4000-8000-000000000003'
const track = (id: string, title: string, visibility: string, slug: string, owner = ME) => ({
  id, owner_id: owner, title, goal: null, share_text: null, emoji: '🐍', color: 'mint', target_date: null, visibility,
  source_track_id: null, copies_count: 0, created_at: '2026-10-01T00:00:00Z', updated_at: '2026-10-01T00:00:00Z', archived_at: null, slug,
})
const ms = (id: string, track: string, phase: string, title: string, position: number, done: boolean) => ({
  id, track_id: track, phase_id: phase, title, tag: null, position, due_date: null, completed_at: done ? '2026-12-01T10:00:00Z' : null, time_spent_minutes: null,
})
const course = (id: string, owner: string, title: string, visibility: string, slug: string) => ({
  id, owner_id: owner, title, goal: 'Get hired', emoji: '🧭', color: 'sky', visibility, slug, created_at: '2026-11-01T00:00:00Z', updated_at: '2026-12-01T00:00:00Z',
})

function seed() {
  db = fakeDb({
    profiles: [
      { id: ME, handle: 'ana', display_name: 'Ana', avatar_url: null, locale: 'en', onboarded_at: '2026-10-01T00:00:00Z', created_at: '' },
      { id: OTHER, handle: 'rafa', display_name: null, avatar_url: null, locale: 'en', onboarded_at: '2026-10-01T00:00:00Z', created_at: '' },
    ],
    tracks: [track(T1, 'Python', 'friends', 'python'), track(T2, 'Portfolio', 'public', 'portfolio'), track(T3, 'Rust', 'public', 'rust', OTHER)],
    phases: [{ id: P1, track_id: T1, title: 'Base', position: 0 }, { id: P2, track_id: T2, title: 'Plan', position: 0 }],
    milestones: [
      ms('30000000-0000-4000-8000-000000000001', T1, P1, 'Syntax', 0, true),
      ms('30000000-0000-4000-8000-000000000002', T1, P1, 'Typing', 1, false),
      ms('30000000-0000-4000-8000-000000000003', T2, P2, 'Ideas', 0, true),
    ],
    courses: [course(C1, ME, 'Become a developer', 'public', 'become-a-developer'), course(C_OTHER, OTHER, 'Rafa course', 'public', 'rafa-course')],
    course_tracks: [
      { course_id: C1, track_id: T2, position: 1, created_at: '' },
      { course_id: C1, track_id: T1, position: 0, created_at: '' },
      { course_id: C_OTHER, track_id: T3, position: 0, created_at: '' },
    ],
  })
  // course_trails() (K19): the rows the caller sees, numbered 1..n per course.
  db.rpc.course_trails = ({ p_courses }) => {
    const ids = p_courses as string[]
    const links = db.tables.course_tracks!.filter(l => ids.includes(l.course_id as string))
      .sort((a, b) => (a.position as number) - (b.position as number))
    return { data: links.map(l => ({ course_id: l.course_id, track_id: l.track_id, position: links.filter(x => x.course_id === l.course_id).indexOf(l) + 1 })), error: null }
  }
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

const json = (r: ToolResult) => JSON.parse((r.content[0] as { text: string }).text)

beforeEach(seed)

describe('course tools', () => {
  it('are read-only: nothing that creates, saves or deletes a course', () => {
    const courseTools = TOOL_NAMES.filter(n => /course/.test(n))
    expect(courseTools.sort()).toEqual(['get_course', 'list_my_courses'])
  })

  it('list_my_courses lists only my courses with combined progress and the next milestone', async () => {
    const r = await runTool('list_my_courses', ctx, {})
    expect(r.isError).toBeFalsy()
    expect(json(r)).toEqual([{
      id: C1, emoji: '🧭', title: 'Become a developer', goal: 'Get hired', visibility: 'public', owner: '@ana', trail_count: 2,
      progress: { done: 2, total: 3, percent: 67 },
      next: { trail_id: T1, trail: 'Python', milestone: 'Typing' },
      url: 'https://zth.test/u/ana/c/become-a-developer',
    }])
  })

  it('get_course gives the trails in course order, with their links', async () => {
    const r = await runTool('get_course', ctx, { course_id: C1 })
    const body = json(r)
    expect(body.trails.map((t: { position: number, id: string }) => [t.position, t.id])).toEqual([[1, T1], [2, T2]])
    expect(body.trails[0]).toMatchObject({ title: 'Python', visibility: 'friends', next_milestone: 'Typing', url: `https://zth.test/tracks/${T1}` })
    expect(body.trails[1]).toMatchObject({ title: 'Portfolio', url: 'https://zth.test/u/ana/portfolio', progress: { done: 1, total: 1, percent: 100 } })
  })

  it('get_course on someone else\'s course leaves out the trails\' visibility; an unknown one is an error', async () => {
    const r = await runTool('get_course', ctx, { course_id: C_OTHER })
    const body = json(r)
    expect(body).toMatchObject({ id: C_OTHER, owner: '@rafa', trail_count: 1, progress: { done: 0, total: 0, percent: 0 }, next: null, url: 'https://zth.test/u/rafa/c/rafa-course' })
    expect(body.trails).toEqual([{ position: 1, id: T3, emoji: '🐍', title: 'Rust', progress: { done: 0, total: 0, percent: 0 }, next_milestone: null, url: 'https://zth.test/u/rafa/rust' }])
    const missing = await runTool('get_course', ctx, { course_id: '50000000-0000-4000-8000-0000000000ff' })
    expect(missing.isError).toBe(true)
    expect((missing.content[0] as { text: string }).text).toMatch(/not found/)
    const bad = await runTool('get_course', ctx, { course_id: 'nope' })
    expect(bad.isError).toBe(true)
  })

  it('writes nothing', async () => {
    await runTool('list_my_courses', ctx, {})
    await runTool('get_course', ctx, { course_id: C1 })
    expect(db.calls.filter(c => c.kind !== 'rpc')).toEqual([])
    // The only RPC is the read-only course_trails (the order, K19); never save_course.
    expect([...new Set(db.calls.filter(c => c.kind === 'rpc').map(c => c.name))]).toEqual(['course_trails'])
  })
})
