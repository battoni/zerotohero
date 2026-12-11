// Pure rules for collaborative trails (shared/utils/collab.ts) and how the Supabase
// repository maps the collaboration tables and RPCs (docs/spec-ai-trails.md, feature 3).
import { describe, expect, it } from 'vitest'
import {
  editPayload, fromDbPayload, normalizeSuggestion, overlayOwnProgress, resourcesText, suggestionDiff, suggestionIssue, toDbPayload,
} from '../../shared/utils/collab'
import type { Milestone, Phase } from '../../shared/types/domain'
import { createSupabaseRepository } from '../../app/repositories/supabase'
import { RepoError } from '../../app/repositories/types'
import { fakeClient, fakeDb } from './fake-supabase'

const link = { title: 'Docs', url: 'https://example.com/docs', kind: 'docs', cost: 'free' } as const

const milestone = (over: Partial<Milestone> = {}): Milestone => ({
  id: 'm1', phaseId: 'p1', title: 'Joins', tag: 'study', position: 0, dueDate: null, completedAt: null, timeSpentMinutes: null,
  evidenceCount: 0, notes: 'Start here', practice: null, doneWhen: null, resources: [], ...over,
})

describe('normalizing and validating a suggestion', () => {
  it('trims like the RPCs, blank becomes null and only allowed keys stay', () => {
    expect(normalizeSuggestion('add_milestone', {
      title: '  Read it  ', tag: '  ', notes: 'line  \r\n\r\nnext  ', practice: ' do ', doneWhen: undefined,
      resources: [{ ...link, title: ' Docs ', url: ' https://example.com/docs ' }],
    })).toEqual({ title: 'Read it', tag: null, notes: 'line\n\nnext', practice: 'do', resources: [link] })
    expect(normalizeSuggestion('add_phase', { title: ' Review ', notes: 'dropped' })).toEqual({ title: 'Review' })
    expect(normalizeSuggestion('edit_milestone', { resources: null })).toEqual({ resources: null })
  })

  it('names the first problem with the same limits as the database', () => {
    expect(suggestionIssue('add_milestone', { title: 'ok' })).toBeNull()
    expect(suggestionIssue('edit_milestone', {})).toBe('empty')
    expect(suggestionIssue('add_milestone', { tag: 'x' })).toBe('title')
    expect(suggestionIssue('add_milestone', { title: '   ' })).toBe('title')
    expect(suggestionIssue('add_milestone', { title: 'x'.repeat(141) })).toBe('title_long')
    expect(suggestionIssue('add_phase', { title: 'x'.repeat(61) })).toBe('title_long')
    expect(suggestionIssue('add_phase', { title: 'x'.repeat(60) })).toBeNull()
    expect(suggestionIssue('add_milestone', { title: 'ok', tag: 't'.repeat(25) })).toBe('tag')
    expect(suggestionIssue('add_milestone', { title: 'ok', notes: 'n'.repeat(4001) })).toBe('notes')
    expect(suggestionIssue('add_milestone', { title: 'ok', resources: [{ ...link, url: 'http://x.example' }] })).toBe('resource_url')
    expect(suggestionIssue('add_milestone', { title: 'ok' }, 'm'.repeat(501))).toBe('message')
    expect(suggestionIssue('add_phase', { title: 'ok', notes: 'no' })).toBe('empty')
    expect(suggestionIssue('edit_milestone', { title: null as unknown as string })).toBe('title')
  })

  it('round-trips the database payload (done_when) and drops what it does not know', () => {
    const p = { title: 'A', tag: null, notes: 'n', practice: 'p', doneWhen: 'd', resources: [link] }
    expect(toDbPayload(p)).toEqual({ title: 'A', tag: null, notes: 'n', practice: 'p', done_when: 'd', resources: [link] })
    expect(fromDbPayload(toDbPayload(p))).toEqual(p)
    expect(fromDbPayload({ done_when: null, bogus: 1, resources: [{ title: 'bad' }] })).toEqual({ doneWhen: null, resources: [] })
    expect(fromDbPayload(null)).toEqual({})
    expect(fromDbPayload([1])).toEqual({})
  })
})

describe('building an edit and its diff', () => {
  it('keeps only the fields the form changed', () => {
    const current = milestone({ resources: [link] })
    const form = { title: 'Joins', tag: 'study', notes: 'Start here  ', practice: 'Join three tables', doneWhen: '', resources: [{ ...link }] }
    expect(editPayload(current, form)).toEqual({ practice: 'Join three tables' })
    expect(editPayload(current, { ...form, tag: '', resources: [] })).toEqual({ practice: 'Join three tables', tag: null, resources: [] })
    expect(editPayload(current, { ...form, practice: '' })).toEqual({})
  })

  it('lists before and after per field for an edit, and what a new item brings', () => {
    const current = milestone({ resources: [link] })
    expect(suggestionDiff('edit_milestone', { title: 'Joins', practice: 'Do it', notes: null }, current)).toEqual([
      { field: 'notes', before: 'Start here', after: null },
      { field: 'practice', before: null, after: 'Do it' },
    ])
    expect(suggestionDiff('edit_milestone', { resources: [] }, current)).toEqual([
      { field: 'resources', before: 'Docs (docs, free) — https://example.com/docs', after: null },
    ])
    expect(suggestionDiff('add_milestone', { title: 'New', tag: null, practice: 'Go' }, null)).toEqual([
      { field: 'title', before: null, after: 'New' },
      { field: 'practice', before: null, after: 'Go' },
    ])
    expect(suggestionDiff('add_phase', { title: 'Review' }, null)).toEqual([{ field: 'title', before: null, after: 'Review' }])
    // The target is gone: nothing to compare.
    expect(suggestionDiff('edit_milestone', { title: 'X' }, null)).toEqual([])
    expect(resourcesText([])).toBeNull()
  })

  it('shows a link whose url, kind or cost changed even when its title did not', () => {
    const current = milestone({ resources: [link] })
    for (const swapped of [
      { ...link, url: 'https://evil.example/docs' },
      { ...link, kind: 'video' as const },
      { ...link, cost: 'paid' as const },
    ]) {
      const rows = suggestionDiff('edit_milestone', { resources: [swapped] }, current)
      expect(rows).toEqual([{ field: 'resources', before: resourcesText([link]), after: resourcesText([swapped]) }])
      expect(rows[0]!.before).not.toBe(rows[0]!.after)
      expect(rows[0]!.after).toContain(swapped.url)
      expect(rows[0]!.after).toContain(`${swapped.kind}, ${swapped.cost}`)
    }
    // The form builds the edit the same way: a changed url alone is a change.
    const form = { title: 'Joins', tag: 'study', notes: 'Start here', practice: '', doneWhen: '', resources: [{ ...link, url: 'https://evil.example/docs' }] }
    expect(editPayload(current, form)).toEqual({ resources: [{ ...link, url: 'https://evil.example/docs' }] })
  })
})

describe('a collaborator\'s own progress over the trail', () => {
  it('replaces the owner\'s completion, time and evidence, and recounts', () => {
    const phases: Phase[] = [
      { id: 'p2', title: 'B', position: 1, milestones: [milestone({ id: 'm3', phaseId: 'p2', title: 'Three', completedAt: '2026-09-01T00:00:00Z' })] },
      { id: 'p1', title: 'A', position: 0, milestones: [
        milestone({ id: 'm2', title: 'Two', position: 1, completedAt: '2026-09-02T00:00:00Z', evidenceCount: 3 }),
        milestone({ id: 'm1', title: 'One', position: 0 }),
      ] },
    ]
    const t = overlayOwnProgress({ phases, done: 2, nextMilestoneTitle: 'One', lastCompletedAt: '2026-09-02T00:00:00Z' }, [
      { milestoneId: 'm1', completedAt: '2026-09-05T00:00:00Z', timeSpentMinutes: 20, hasEvidence: true },
    ])
    expect(t.done).toBe(1)
    expect(t.nextMilestoneTitle).toBe('Two')
    expect(t.lastCompletedAt).toBe('2026-09-05T00:00:00Z')
    const all = t.phases.flatMap(p => p.milestones)
    expect(all.find(m => m.id === 'm1')).toMatchObject({ completedAt: '2026-09-05T00:00:00Z', timeSpentMinutes: 20, evidenceCount: 1 })
    expect(all.find(m => m.id === 'm2')).toMatchObject({ completedAt: null, evidenceCount: 0 })
    expect(all.find(m => m.id === 'm3')!.completedAt).toBeNull()
  })
})

describe('Supabase repository', () => {
  const ME = 'u-me'
  const OWNER = 'u-owner'
  const profile = (id: string, handle: string) => ({ id, handle, display_name: null, avatar_url: null, locale: 'en', onboarded_at: '2026-01-01', created_at: '2026-01-01' })

  function setup() {
    const db = fakeDb({
      profiles: [profile(ME, 'me'), profile(OWNER, 'owner')],
      tracks: [{ id: '00000000-0000-4000-8000-000000000001', owner_id: OWNER, title: 'Shared', goal: null, share_text: null, emoji: '🎯', color: 'sky', target_date: null, visibility: 'private', source_track_id: null, copies_count: 0, created_at: '2026-01-01', updated_at: '2026-01-01', archived_at: null, slug: 'shared' }],
      phases: [{ id: 'p1', track_id: '00000000-0000-4000-8000-000000000001', title: 'Base', position: 0 }],
      milestones: [
        { id: 'm1', track_id: '00000000-0000-4000-8000-000000000001', phase_id: 'p1', title: 'One', tag: null, position: 0, due_date: null, completed_at: '2026-09-01T00:00:00Z', time_spent_minutes: 10, notes: null, practice: null, done_when: null, resources: [] },
        { id: 'm2', track_id: '00000000-0000-4000-8000-000000000001', phase_id: 'p1', title: 'Two', tag: null, position: 1, due_date: null, completed_at: null, time_spent_minutes: null, notes: null, practice: null, done_when: null, resources: [] },
      ],
      track_collaborators: [{ track_id: '00000000-0000-4000-8000-000000000001', user_id: ME, invited_by: OWNER, status: 'accepted', created_at: '2026-09-01', responded_at: '2026-09-01' }],
      collab_progress: [{ milestone_id: 'm2', user_id: ME, track_id: '00000000-0000-4000-8000-000000000001', completed_at: '2026-09-03T00:00:00Z', time_spent_minutes: 15, evidence_kind: 'note', evidence_url: null, evidence_body: 'mine', learned: null, created_at: '2026-09-03' }],
      track_suggestions: [
        { id: 's1', track_id: '00000000-0000-4000-8000-000000000001', author_id: ME, kind: 'edit_milestone', phase_id: null, milestone_id: 'm1', payload: { done_when: 'Explain it' }, message: 'pls', status: 'pending', applied_payload: null, decided_by: null, decided_at: null, created_at: '2026-09-04' },
      ],
    })
    db.rpc.track_members_progress = () => ({ data: [{ user_id: OWNER, role: 'owner', done: 1, total: 2 }, { user_id: ME, role: 'collaborator', done: 1, total: 2 }], error: null })
    db.rpc.suggest_change = () => ({ data: 's-new', error: null })
    db.rpc.decide_suggestion = () => ({ data: null, error: null })
    const client = fakeClient(db) as unknown as Parameters<typeof createSupabaseRepository>[0] & { auth: { getUser: () => Promise<unknown> } }
    client.auth.getUser = async () => ({ data: { user: { id: ME } }, error: null })
    return { db, repo: createSupabaseRepository(client) }
  }

  it('shows a collaborator their own progress on the trail', async () => {
    const { repo } = setup()
    const t = (await repo.getTrack('00000000-0000-4000-8000-000000000001'))!
    expect(t).toMatchObject({ isOwner: false, isCollaborator: true, done: 1, nextMilestoneTitle: 'One' })
    expect(t.phases[0]!.milestones.map(m => m.completedAt)).toEqual([null, '2026-09-03T00:00:00Z'])
    expect(t.recentEvidence).toMatchObject([{ id: 'cp-m2', kind: 'note', body: 'mine', milestoneTitle: 'Two' }])
  })

  it('maps members and suggestions', async () => {
    const { repo } = setup()
    const c = (await repo.collaboration('00000000-0000-4000-8000-000000000001'))!
    expect(c.role).toBe('collaborator')
    expect(c.members.map(m => [m.profile.handle, m.role, m.done, m.total])).toEqual([['owner', 'owner', 1, 2], ['me', 'collaborator', 1, 2]])
    expect(c.suggestions).toMatchObject([{ id: 's1', kind: 'edit_milestone', milestoneId: 'm1', payload: { doneWhen: 'Explain it' }, author: { handle: 'me' } }])
  })

  it('sends a normalized snake_case payload and only the target its kind uses', async () => {
    const { db, repo } = setup()
    await repo.suggestChange('00000000-0000-4000-8000-000000000001', { kind: 'add_milestone', phaseId: 'p1', milestoneId: 'm1', payload: { title: ' New ', doneWhen: ' d ' }, message: '  ' })
    expect(db.calls.at(-1)).toEqual({ kind: 'rpc', name: 'suggest_change', payload: {
      p_track: '00000000-0000-4000-8000-000000000001', p_kind: 'add_milestone', p_phase: 'p1', p_milestone: null, p_payload: { title: 'New', done_when: 'd' }, p_message: null,
    } })
    await repo.decideSuggestion('s1', true, { doneWhen: ' Teach it ', title: 'One' })
    expect(db.calls.at(-1)!.payload).toEqual({ p_id: 's1', p_accept: true, p_payload: { title: 'One', done_when: 'Teach it' } })
    await repo.decideSuggestion('s1', false)
    expect(db.calls.at(-1)!.payload).toEqual({ p_id: 's1', p_accept: false, p_payload: null })
  })

  it('gives the owner every pending suggestion however long the history, and the 10 latest decided', async () => {
    const { db } = setup()
    const T = '00000000-0000-4000-8000-000000000001'
    db.tables.track_suggestions = [
      ...Array.from({ length: 150 }, (_, i) => ({
        id: `d${i}`, track_id: T, author_id: ME, kind: 'add_phase', phase_id: null, milestone_id: null, payload: { title: `Old ${i}` }, message: null,
        status: i % 2 ? 'accepted' : 'rejected', applied_payload: null, decided_by: OWNER,
        decided_at: `2026-10-${String(1 + (i % 28)).padStart(2, '0')}T${String(i % 24).padStart(2, '0')}:00:00Z`, created_at: '2026-09-01',
      })),
      ...Array.from({ length: 50 }, (_, i) => ({
        id: `p${i}`, track_id: T, author_id: ME, kind: 'add_phase', phase_id: null, milestone_id: null, payload: { title: `New ${i}` }, message: null,
        status: 'pending', applied_payload: null, decided_by: null, decided_at: null, created_at: `2026-08-${String(1 + (i % 28)).padStart(2, '0')}T${String(i % 24).padStart(2, '0')}:00:00Z`,
      })),
    ]
    const client = fakeClient(db) as unknown as Parameters<typeof createSupabaseRepository>[0] & { auth: { getUser: () => Promise<unknown> } }
    client.auth.getUser = async () => ({ data: { user: { id: OWNER } }, error: null })
    const c = (await createSupabaseRepository(client).collaboration(T))!
    expect(c.role).toBe('owner')
    const pending = c.suggestions.filter(s => s.status === 'pending')
    expect(pending).toHaveLength(50)
    // Oldest first, as the queue reads.
    expect(pending.map(s => s.createdAt)).toEqual([...pending.map(s => s.createdAt)].sort())
    const decided = c.suggestions.filter(s => s.status !== 'pending')
    expect(decided).toHaveLength(10)
    const latest = db.tables.track_suggestions!.filter(r => r.status !== 'pending').map(r => String(r.decided_at)).sort().reverse().slice(0, 10)
    expect(decided.map(s => s.decidedAt)).toEqual(latest)
  })

  it('refuses a file as a collaborator\'s evidence before calling the database', async () => {
    const { db, repo } = setup()
    await expect(repo.completeSharedMilestone('m1', { evidence: { kind: 'file' } })).rejects.toBeInstanceOf(RepoError)
    expect(db.calls.some(c => c.name === 'complete_shared_milestone')).toBe(false)
  })
})
