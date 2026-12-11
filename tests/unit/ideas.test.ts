// Ideas & bug reports (docs/spec-ideas.md): the pure rules, the Supabase mapping, the idea-files
// sweep in the tick, and the demo repository with the rules of 20261211000800_ideas.sql (who reads
// what, votes, comments, the admins' acts, throttles and each notification to the right people).
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { beforeEach, describe, expect, it } from 'vitest'
import { createDemoRepository, DEMO_BUG_SCREENSHOT, DEMO_ME } from '../../app/repositories/demo'
import { createSupabaseRepository, IDEA_BUCKET, toIdeaSummary, toNotification } from '../../app/repositories/supabase'
import { IDEA_SWEEP_BUCKET, SWEEP_BATCH, sweepIdeaFiles } from '../../server/sweep/build-files'
import { appendPage, canAttach, canWithdraw, compareIdeas, ideaCursor, ideaFileIssue, ideaFileType, ideaInputIssue, ilikePattern, isStatusFilter, matchesSearch, matchesStatus, sortIdeas } from '../../shared/utils/ideas'
import { fakeClient, fakeDb } from './fake-supabase'

const dir = join(__dirname, '..', '..', 'seed', 'demo')
const files = Object.fromEntries(readdirSync(dir).map(f => [f, readFileSync(join(dir, f), 'utf8')]))
const png = (name = 'shot.png', size = 1000, type = 'image/png') => new File([new Uint8Array(size)], name, { type })

describe('the pure rules', () => {
  it('takes only PNG, JPEG, WebP and GIF, never SVG; the extension only when the browser reported nothing', () => {
    expect(ideaFileType('a.png', 'image/png')).toBe('image/png')
    expect(ideaFileType('a.JPG', '')).toBe('image/jpeg')
    expect(ideaFileType('a.webp', 'application/octet-stream')).toBe('image/webp')
    expect(ideaFileType('a.svg', 'image/svg+xml')).toBeNull()
    expect(ideaFileType('a.png', 'image/svg+xml')).toBeNull()
    expect(ideaFileType('a.png', 'text/html')).toBeNull()
    expect(ideaFileType('a.pdf', '')).toBeNull()
  })

  it('says why a screenshot cannot go: count, type, empty, size', () => {
    expect(ideaFileIssue(png(), 0)).toBeNull()
    expect(ideaFileIssue(png(), 5)).toBe('count')
    expect(ideaFileIssue(png('a.svg', 10, 'image/svg+xml'), 0)).toBe('type')
    expect(ideaFileIssue(png('a.png', 0), 0)).toBe('empty')
    expect(ideaFileIssue({ name: 'a.png', type: 'image/png', size: 5 * 1024 * 1024 + 1 }, 0)).toBe('size')
  })

  it('checks the title (3–120) and the explanation (≤ 5000)', () => {
    expect(ideaInputIssue({ title: '  ab ', description: '' })).toBe('title')
    expect(ideaInputIssue({ title: 'x'.repeat(121), description: '' })).toBe('title')
    expect(ideaInputIssue({ title: 'Good', description: 'x'.repeat(5001) })).toBe('description')
    expect(ideaInputIssue({ title: 'Good', description: '' })).toBeNull()
  })

  it('filters by status (open = still moving) and orders by votes or by date', () => {
    expect(['received', 'under_review', 'planned', 'in_progress'].every(s => matchesStatus(s as never, 'open'))).toBe(true)
    expect(['delivered', 'declined', 'merged'].some(s => matchesStatus(s as never, 'open'))).toBe(false)
    expect(matchesStatus('merged', 'all')).toBe(true)
    expect(matchesStatus('planned', 'delivered')).toBe(false)
    expect([isStatusFilter('open'), isStatusFilter('planned'), isStatusFilter('nope')]).toEqual([true, true, false])
    const list = [
      { id: 'a', votes: 1, createdAt: '2026-12-01' },
      { id: 'b', votes: 5, createdAt: '2026-11-01' },
      { id: 'c', votes: 1, createdAt: '2026-12-05' },
    ]
    expect(sortIdeas(list, 'top').map(x => x.id)).toEqual(['b', 'c', 'a'])
    expect(sortIdeas(list, 'new').map(x => x.id)).toEqual(['c', 'a', 'b'])
  })

  it('pages in the board\'s order: the cursor continues after the last item, a page appends without repeats', () => {
    const a = { id: 'a', votes: 3, createdAt: '2026-12-01' }
    const b = { id: 'b', votes: 3, createdAt: '2026-12-01' }
    const c = { id: 'c', votes: 1, createdAt: '2026-12-05' }
    expect(compareIdeas(b, a, 'top')).toBeLessThan(0)
    expect(compareIdeas(a, c, 'top')).toBeLessThan(0)
    expect(compareIdeas(c, a, 'new')).toBeLessThan(0)
    expect(ideaCursor({ ...a, title: 'x' } as never)).toEqual(a)
    expect(appendPage([a, b], [b, c]).map(x => x.id)).toEqual(['a', 'b', 'c'])
    expect(ilikePattern(' 50%_off\\ ')).toBe('%50\\%\\_off\\\\%')
    expect([matchesSearch('Weekly EMAIL', 'email'), matchesSearch('Weekly', ' '), matchesSearch('Weekly', 'pdf')]).toEqual([true, true, false])
  })

  it('withdrawing and attaching follow the policies', () => {
    const mine = { mine: true, status: 'received' as const, votes: 0, comments: 0, hidden: false }
    expect(canWithdraw(mine)).toBe(true)
    expect(canWithdraw({ ...mine, votes: 1 })).toBe(false)
    expect(canWithdraw({ ...mine, status: 'planned' })).toBe(false)
    expect(canWithdraw({ ...mine, mine: false })).toBe(false)
    expect(canAttach(mine)).toBe(true)
    expect(canAttach({ ...mine, status: 'planned' })).toBe(false)
  })
})

describe('the Supabase mapping and the tick', () => {
  it('maps a row of ideas with my vote and its author; an unknown status or area falls back', () => {
    const row = {
      id: 'i1', author_id: 'u1', type: 'idea' as const, title: 'T', description: '', area: 'kitchen', status: 'weird', admin_note: null,
      votes_count: 3, comments_count: 1, merged_into: null, hidden_at: null, status_changed_at: null, delivered_at: null, created_at: 'c', updated_at: 'u',
    }
    const authors = new Map([['u1', { id: 'u1', handle: 'ana', displayName: 'Ana', avatarUrl: null, locale: 'en' as const, onboarded: true }]])
    expect(toIdeaSummary(row, 'u1', new Set(['i1']), authors)).toMatchObject({ area: null, status: 'received', votes: 3, voted: true, mine: true, author: { handle: 'ana' } })
    expect(toIdeaSummary({ ...row, author_id: null }, 'u2', new Set(), authors)).toMatchObject({ author: null, mine: false, voted: false })
  })

  it('maps the idea of a notification only while it is readable (N6)', () => {
    const row = {
      id: 'n1', kind: 'bug_report', actor_id: 'u', actor_handle: 'ana', actor_name: null, actor_avatar: null, actor_count: 1,
      track_id: null, track_title: null, track_emoji: null, track_color: null, track_slug: null, track_visibility: null,
      track_archived: null, track_owner_handle: null, hidden: false, subject: null, event_count: 1, at: '2026-12-11T10:00:00Z', read_at: null,
      course_id: null, course_title: null, course_emoji: null, course_color: null, course_slug: null, course_visibility: null, course_owner_handle: null, message: null,
      idea_id: 'i1', idea_title: 'Crash', idea_type: 'bug', idea_status: 'planned',
    }
    expect(toNotification(row).idea).toEqual({ id: 'i1', title: 'Crash', type: 'bug', status: 'planned' })
    expect(toNotification({ ...row, idea_id: null, idea_title: null, idea_type: null, idea_status: null, hidden: true }).idea).toBeNull()
  })

  it('sweeps the idea-files bucket: objects first, then the rows of oversized ones', async () => {
    const db = fakeDb({ idea_attachments: [{ id: 'liar', idea_id: 'i', storage_path: 'i/liar', size_bytes: 1 }, { id: 'kept', idea_id: 'i', storage_path: 'i/kept', size_bytes: 1 }] })
    for (const n of ['orphan', 'liar', 'kept']) db.objects.set(`${IDEA_SWEEP_BUCKET}/i/${n}`, new Blob(['x']))
    db.rpc.idea_files_to_sweep = () => ({ data: [{ name: 'i/orphan', file_id: null, reason: 'orphan' }, { name: 'i/liar', file_id: 'liar', reason: 'size' }], error: null })
    db.rpc.idea_rate_log_trim = () => ({ data: 7, error: null })
    const client = fakeClient(db) as unknown as Parameters<typeof sweepIdeaFiles>[0]
    expect(await sweepIdeaFiles(client)).toEqual({ objects: 2, rows: 1, rateLog: 7 })
    expect(db.calls.filter(c => c.kind === 'rpc').map(c => c.name)).toEqual(['idea_rate_log_trim', 'idea_files_to_sweep'])
    expect(db.calls.find(c => c.name === 'idea_files_to_sweep')).toMatchObject({ payload: { p_limit: SWEEP_BATCH } })
    expect([...db.objects.keys()]).toEqual([`${IDEA_SWEEP_BUCKET}/i/kept`])
    expect(db.tables.idea_attachments!.map(r => r.id)).toEqual(['kept'])
  })

  it('re-checks an orphan right before removing it: a path registered since the listing stays (I24)', async () => {
    const db = fakeDb({ idea_attachments: [{ id: 'late', idea_id: 'i', storage_path: 'i/late', size_bytes: 1 }] })
    for (const n of ['orphan', 'late']) db.objects.set(`${IDEA_SWEEP_BUCKET}/i/${n}`, new Blob(['x']))
    db.rpc.idea_files_to_sweep = () => ({ data: [{ name: 'i/orphan', file_id: null, reason: 'orphan' }, { name: 'i/late', file_id: null, reason: 'orphan' }], error: null })
    db.rpc.idea_rate_log_trim = () => ({ data: 0, error: null })
    const client = fakeClient(db) as unknown as Parameters<typeof sweepIdeaFiles>[0]
    expect(await sweepIdeaFiles(client)).toEqual({ objects: 1, rows: 0, rateLog: 0 })
    expect(db.calls.filter(c => c.kind === 'remove').map(c => c.payload)).toEqual([['i/orphan']])
    expect([...db.objects.keys()]).toEqual([`${IDEA_SWEEP_BUCKET}/i/late`])
  })

  it('fails out loud when the throttle log cannot be trimmed', async () => {
    const db = fakeDb()
    db.rpc.idea_rate_log_trim = () => ({ data: null, error: { message: 'permission denied' } })
    const client = fakeClient(db) as unknown as Parameters<typeof sweepIdeaFiles>[0]
    await expect(sweepIdeaFiles(client)).rejects.toThrow(/throttle log/)
  })
})

describe('the Supabase repository', () => {
  const ME = '00000000-0000-4000-8000-0000000000aa'
  const IDEA = '10000000-0000-4000-8000-000000000001'
  function setup() {
    const db = fakeDb({
      ideas: [{ id: IDEA, author_id: ME, type: 'bug', title: 'Crash', description: '', area: null, status: 'received', admin_note: null, votes_count: 0, comments_count: 0, merged_into: null, hidden_at: null, status_changed_at: null, delivered_at: null, created_at: '2026-12-11T10:00:00.123456+00:00', updated_at: 'u' }],
      idea_attachments: [{ id: 'f1', idea_id: IDEA, uploader_id: ME, mime_type: 'image/png', size_bytes: 10, storage_path: `${IDEA}/f1` }],
      idea_votes: [],
    })
    db.objects.set(`${IDEA_BUCKET}/${IDEA}/f1`, new Blob(['x']))
    // As enforce_idea_attachment_count: the database writes the path from its own id.
    db.beforeInsert = { idea_attachments: (r) => { r.storage_path = `${r.idea_id}/${r.id}` } }
    const client = fakeClient(db) as unknown as Parameters<typeof createSupabaseRepository>[0] & { auth: { getUser: () => Promise<unknown> } }
    client.auth.getUser = async () => ({ data: { user: { id: ME } }, error: null })
    return { db, repo: createSupabaseRepository(client) }
  }

  it('deleteIdea removes the row first and leaves the screenshots to the cascade and the sweep; a refused delete touches nothing (I27)', async () => {
    const { db, repo } = setup()
    // RLS refused (0 rows): forbidden, and the evidence is still there.
    await expect(repo.deleteIdea('10000000-0000-4000-8000-000000000999')).rejects.toMatchObject({ code: 'forbidden' })
    expect(db.calls.filter(c => c.kind === 'remove')).toEqual([])
    expect(db.objects.has(`${IDEA_BUCKET}/${IDEA}/f1`)).toBe(true)
    await repo.deleteIdea(IDEA)
    expect(db.tables.ideas).toEqual([])
    expect(db.calls.filter(c => c.kind === 'remove')).toEqual([])
    await expect(repo.deleteIdea('not-a-uuid')).rejects.toMatchObject({ code: 'not_found' })
  })

  it('createIdea and addIdeaAttachment never send an id or a path: the database picks them and the insert returns them (I24)', async () => {
    const { db, repo } = setup()
    const id = await repo.createIdea({ type: 'idea', title: ' New one ', description: '', area: null })
    const sent = db.calls.find(c => c.kind === 'insert' && c.name === 'ideas')!.payload as Record<string, unknown>
    expect(sent).not.toHaveProperty('id')
    expect(sent).toMatchObject({ title: 'New one' })
    expect(db.tables.ideas!.map(r => r.id)).toContain(id)
    const a = await repo.addIdeaAttachment(IDEA, png())
    const row = db.calls.find(c => c.kind === 'insert' && c.name === 'idea_attachments')!.payload as Record<string, unknown>
    expect(Object.keys(row).sort()).toEqual(['idea_id', 'mime_type', 'size_bytes'])
    expect(db.calls.filter(c => c.kind === 'upload').map(c => c.payload)).toEqual([`${IDEA}/${a.id}`])
  })

  it('listIdeas pages by keyset and searches titles', async () => {
    const { db, repo } = setup()
    db.tables.ideas!.push(
      { ...db.tables.ideas![0]!, id: '10000000-0000-4000-8000-000000000002', type: 'idea', title: 'Weekly email', created_at: '2026-12-10T10:00:00+00:00' },
      { ...db.tables.ideas![0]!, id: '10000000-0000-4000-8000-000000000003', type: 'idea', title: '100% offline', created_at: '2026-12-09T10:00:00+00:00' },
    )
    expect((await repo.listIdeas({ type: 'idea', sort: 'new', status: 'all', search: 'EMAIL' })).map(i => i.title)).toEqual(['Weekly email'])
    expect((await repo.listIdeas({ type: 'idea', sort: 'new', status: 'all', search: '%' })).map(i => i.title)).toEqual(['100% offline'])
    expect(await repo.listIdeas({ type: 'idea', sort: 'new', status: 'all', limit: 1 })).toHaveLength(1)
  })
})

describe('the Supabase mapping and the tick, continued', () => {

  it('runs from the keep-alive tick after the heartbeat, without failing it', () => {
    const tick = readFileSync(join(__dirname, '..', '..', 'server/api/tick.get.ts'), 'utf8')
    expect(tick.indexOf('heartbeat')).toBeLessThan(tick.indexOf('sweepIdeaFiles(client)'))
    expect(tick).toMatch(/sweepIdeaFiles\(client\)\.catch/)
  })
})

describe('the demo repository', () => {
  let now: Date
  let repo: ReturnType<typeof createDemoRepository>
  const as = (id: string) => repo.switchUser(id)
  const ideaNotes = async () => (await repo.notifications()).filter(n => ['idea_status', 'idea_reply', 'idea_comment', 'bug_report'].includes(n.kind))

  beforeEach(() => {
    now = new Date('2026-12-11T12:00:00Z')
    repo = createDemoRepository({ files, now: () => now })
  })

  it('seeds a board Alex runs: open ideas by votes, the merged one only under "All", Ana\'s bug with its screenshot', async () => {
    expect(await repo.isAdmin()).toBe(true)
    const open = await repo.listIdeas({ type: 'idea', sort: 'top', status: 'open' })
    expect(open.map(i => i.id)).toEqual(['i-weekly', 'i-notion', 'i-pomodoro', 'i-pin'])
    expect(open[0]).toMatchObject({ votes: 5, voted: true, status: 'planned' })
    const all = await repo.listIdeas({ type: 'idea', sort: 'new', status: 'all' })
    expect(all.map(i => i.id)).toContain('i-weekly-dup')
    const bugs = await repo.listIdeas({ type: 'bug', sort: 'new', status: 'all' })
    expect(bugs.map(i => i.id)).toEqual(['i-bug-bell'])
    const bug = await repo.getIdea('i-bug-bell')
    expect(bug!.attachments).toEqual([expect.objectContaining({ url: DEMO_BUG_SCREENSHOT, mimeType: 'image/jpeg' })])
    expect((await ideaNotes()).map(n => [n.kind, n.read])).toEqual([['bug_report', false], ['idea_comment', true]])
    const weekly = await repo.getIdea('i-weekly')
    expect(weekly!.thread.find(c => c.official)).toMatchObject({ author: { handle: 'alex' } })
    expect((await repo.getIdea('i-weekly-dup'))!.mergedIntoTitle).toBe('A weekly email with my progress')
  })

  it('a bug report is read only by its reporter and the admins (I1)', async () => {
    as('u-rafa')
    expect(await repo.isAdmin()).toBe(false)
    expect(await repo.listIdeas({ type: 'bug', sort: 'new', status: 'all' })).toEqual([])
    expect(await repo.getIdea('i-bug-bell')).toBeNull()
    as('u-ana')
    expect((await repo.listIdeas({ type: 'bug', sort: 'new', status: 'all' })).map(i => i.id)).toEqual(['i-bug-bell'])
    await expect(repo.addIdeaComment('i-bug-bell', 'More', true)).rejects.toMatchObject({ code: 'forbidden' })
    as('u-rafa')
    await expect(repo.addIdeaComment('i-bug-bell', 'Me too')).rejects.toMatchObject({ code: 'not_found' })
  })

  it('votes: one per person, counted, never on a bug or a merged idea', async () => {
    as('u-ana')
    await repo.setIdeaVote('i-pomodoro', true)
    await repo.setIdeaVote('i-pomodoro', true)
    expect((await repo.getIdea('i-pomodoro'))!).toMatchObject({ votes: 3, voted: true })
    await repo.setIdeaVote('i-pomodoro', false)
    expect((await repo.getIdea('i-pomodoro'))!).toMatchObject({ votes: 2, voted: false })
    await expect(repo.setIdeaVote('i-bug-bell', true)).rejects.toMatchObject({ code: 'forbidden' })
    await expect(repo.setIdeaVote('i-weekly-dup', true)).rejects.toMatchObject({ code: 'forbidden' })
  })

  it('a new bug report goes to the admins only; a comment goes to the author, collapsing; the reporter\'s comment on a bug to the admins', async () => {
    as('u-rafa')
    const bug = await repo.createIdea({ type: 'bug', title: 'Cannot save a note', description: 'It spins.', area: 'trails' })
    expect(await ideaNotes()).toEqual([])
    as(DEMO_ME)
    expect((await ideaNotes())[0]).toMatchObject({ kind: 'bug_report', actor: { handle: 'rafa' }, idea: { id: bug, type: 'bug', title: 'Cannot save a note' } })
    as('u-luiza')
    expect(await repo.getIdea(bug)).toBeNull()
    await repo.addIdeaComment('i-pomodoro', 'Yes!')
    as('u-carla')
    await repo.addIdeaComment('i-pomodoro', 'Please')
    as('u-rafa')
    const c = (await ideaNotes()).filter(n => n.kind === 'idea_comment')
    expect(c).toHaveLength(1)
    expect(c[0]).toMatchObject({ actorCount: 2, actor: { handle: 'carla' }, idea: { id: 'i-pomodoro' } })
    await repo.addIdeaComment(bug, 'Still spinning')
    as(DEMO_ME)
    expect((await ideaNotes()).find(n => n.kind === 'idea_comment' && n.idea?.id === bug)).toMatchObject({ actor: { handle: 'rafa' } })
  })

  it('only admins change the status (the author hears, with the status), reply officially, merge and hide', async () => {
    as('u-rafa')
    await expect(repo.setIdeaStatus('i-pomodoro', 'planned', null)).rejects.toMatchObject({ code: 'forbidden' })
    await expect(repo.setIdeaHidden('i-pomodoro', true)).rejects.toMatchObject({ code: 'forbidden' })
    await expect(repo.addIdeaComment('i-pomodoro', 'Official?', true)).rejects.toMatchObject({ code: 'forbidden' })
    as(DEMO_ME)
    await repo.setIdeaStatus('i-pomodoro', 'planned', '  Next month  ')
    await repo.addIdeaComment('i-pomodoro', 'We like it.', true)
    expect((await repo.getIdea('i-pomodoro'))!).toMatchObject({ status: 'planned', adminNote: 'Next month' })
    as('u-rafa')
    const notes = await ideaNotes()
    expect(notes.find(n => n.kind === 'idea_status')).toMatchObject({ idea: { status: 'planned' }, actor: { handle: 'alex' } })
    expect(notes.find(n => n.kind === 'idea_reply')).toMatchObject({ actor: { handle: 'alex' } })
    as(DEMO_ME)
    await repo.mergeIdea('i-notion', 'i-weekly')
    expect((await repo.getIdea('i-weekly'))!.votes).toBe(6)
    expect((await repo.getIdea('i-notion'))!).toMatchObject({ status: 'merged', votes: 0, mergedInto: 'i-weekly' })
    await expect(repo.mergeIdea('i-pomodoro', 'i-notion')).rejects.toMatchObject({ code: 'invalid' })
    await repo.setIdeaHidden('i-pomodoro', true)
    expect((await repo.listIdeas({ type: 'idea', sort: 'top', status: 'all' })).find(i => i.id === 'i-pomodoro')).toMatchObject({ hidden: true })
    as('u-rafa')
    expect(await repo.getIdea('i-pomodoro')).toBeNull()
    expect((await ideaNotes()).find(n => n.kind === 'idea_status')).toMatchObject({ hidden: true, idea: null })
  })

  it('throttles submissions, checks screenshots and lets the author withdraw an untouched one', async () => {
    as('u-carla')
    for (let k = 1; k <= 5; k++) await repo.createIdea({ type: 'idea', title: `Idea number ${k}`, description: '', area: null })
    await expect(repo.createIdea({ type: 'idea', title: 'One too many', description: '', area: null })).rejects.toMatchObject({ code: 'invalid' })
    now = new Date(now.getTime() + 2 * 3_600_000)
    const id = await repo.createIdea({ type: 'idea', title: 'After the hour', description: '', area: null })
    await expect(repo.addIdeaAttachment(id, png('x.svg', 10, 'image/svg+xml'))).rejects.toMatchObject({ code: 'invalid' })
    const a = await repo.addIdeaAttachment(id, png())
    expect(a).toMatchObject({ ideaId: id, mimeType: 'image/png' })
    as('u-rafa')
    await expect(repo.addIdeaAttachment(id, png())).rejects.toMatchObject({ code: 'forbidden' })
    await expect(repo.deleteIdea(id)).rejects.toMatchObject({ code: 'forbidden' })
    as('u-carla')
    await repo.deleteIdea(id)
    expect(await repo.getIdea(id)).toBeNull()
    await expect(repo.deleteIdea('i-certificate')).rejects.toMatchObject({ code: 'forbidden' })
  })

  it('withdrawing gives no room back: submit, withdraw, submit hits the hourly limit (I21)', async () => {
    as('u-carla')
    for (let k = 1; k <= 5; k++) await repo.deleteIdea(await repo.createIdea({ type: 'idea', title: `Withdrawn ${k}`, description: '', area: null }))
    await expect(repo.createIdea({ type: 'idea', title: 'Sixth', description: '', area: null })).rejects.toMatchObject({ code: 'invalid', message: 'too many ideas this hour' })
  })

  it('comment, delete, comment: the author is not told twice, and the throttle still counts (I21, I22)', async () => {
    as('u-luiza')
    await repo.addIdeaComment('i-pomodoro', 'First try')
    as('u-rafa')
    await repo.markNotificationsRead()
    const before = (await ideaNotes()).filter(n => n.kind === 'idea_comment' && n.idea?.id === 'i-pomodoro')
    expect(before).toMatchObject([{ read: true, count: 1 }])
    as('u-luiza')
    const mine = (await repo.getIdea('i-pomodoro'))!.thread.find(c => c.mine)!
    await repo.deleteIdeaComment(mine.id)
    as('u-rafa')
    expect((await ideaNotes()).filter(n => n.kind === 'idea_comment' && n.idea?.id === 'i-pomodoro')).toEqual([])
    as('u-luiza')
    await repo.addIdeaComment('i-pomodoro', 'Second try')
    as('u-rafa')
    expect((await ideaNotes()).filter(n => n.kind === 'idea_comment' && n.idea?.id === 'i-pomodoro')).toMatchObject([{ read: true, count: 1 }])
    as('u-luiza')
    for (let k = 0; k < 28; k++) {
      await repo.addIdeaComment('i-pomodoro', `Spam ${k}`)
      const c = (await repo.getIdea('i-pomodoro'))!.thread.find(x => x.mine)!
      await repo.deleteIdeaComment(c.id)
    }
    await expect(repo.addIdeaComment('i-pomodoro', 'One more')).rejects.toMatchObject({ code: 'invalid', message: 'too many comments this hour' })
  })

  it('pages the board in its order and searches titles; merging an original takes its duplicates along (I26)', async () => {
    const first = await repo.listIdeas({ type: 'idea', sort: 'top', status: 'all', limit: 2 })
    const rest = await repo.listIdeas({ type: 'idea', sort: 'top', status: 'all', after: ideaCursor(first.at(-1)!) })
    const all = await repo.listIdeas({ type: 'idea', sort: 'top', status: 'all' })
    expect([...first, ...rest].map(i => i.id)).toEqual(all.map(i => i.id))
    expect((await repo.listIdeas({ type: 'idea', sort: 'new', status: 'all', search: 'WEEK' })).map(i => i.id).sort()).toEqual(['i-weekly', 'i-weekly-dup'])
    // i-weekly-dup is merged into i-weekly; merging i-weekly into another moves the duplicate too.
    await repo.mergeIdea('i-weekly', 'i-notion')
    expect((await repo.getIdea('i-weekly-dup'))!.mergedInto).toBe('i-notion')
  })
})
