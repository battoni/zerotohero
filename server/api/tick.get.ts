// Keep-alive for the Supabase project (see migration 20261210000100_heartbeat.sql).
// Vercel Cron calls this once a day (vercel.json) with `Authorization: Bearer $CRON_SECRET`;
// the upsert below is the activity that stops the free project from pausing. It also sweeps
// the ai-build-files and idea-files buckets (server/sweep/build-files.ts) and runs the notification nudges and
// retention (docs/spec-notifications.md, N9, N10).
import { timingSafeEqual } from 'node:crypto'
import { serverSupabaseServiceRole } from '#supabase/server'
import { sweepBuildFiles, sweepIdeaFiles } from '../sweep/build-files'
import { runNotificationsTick } from '../sweep/notifications'

function sameSecret(given: string, expected: string): boolean {
  const a = Buffer.from(given)
  const b = Buffer.from(expected)
  return a.length === b.length && timingSafeEqual(a, b)
}

export default defineEventHandler(async (event) => {
  setHeader(event, 'Cache-Control', 'no-store')
  // Read at runtime, never from runtimeConfig: Vercel requires this exact name.
  const secret = process.env.CRON_SECRET
  // Refuse out loud: a tick that silently does nothing looks like one that worked.
  if (!secret) throw createError({ statusCode: 500, statusMessage: 'CRON_SECRET is not set' })
  if (!sameSecret(getHeader(event, 'authorization') ?? '', `Bearer ${secret}`)) {
    throw createError({ statusCode: 401, statusMessage: 'Unauthorized' })
  }

  const at = new Date().toISOString()
  const client = serverSupabaseServiceRole(event)
  const { error } = await client.from('heartbeat').upsert({ id: 1, beat_at: at }, { onConflict: 'id' })
  if (error) throw createError({ statusCode: 502, statusMessage: `Heartbeat failed: ${error.message}` })
  // Orphaned and oversized build files (docs/spec-ai-builds.md, B25, B26). The heartbeat is
  // what keeps the project awake, so a failed sweep is logged and reported, never fatal.
  const swept = await sweepBuildFiles(client).catch((e: unknown) => {
    console.error('[tick] build files sweep failed', e instanceof Error ? e.message : e)
    return null
  })
  // The same for the screenshots of ideas and bug reports (docs/spec-ideas.md, I2).
  const sweptIdeas = await sweepIdeaFiles(client).catch((e: unknown) => {
    console.error('[tick] idea files sweep failed', e instanceof Error ? e.message : e)
    return null
  })
  // Overdue milestones, idle trails, retention: bounded and idempotent, so a failed or skipped
  // run is caught up by the next one. Never fatal, like the sweep.
  const notifications = await runNotificationsTick(client).catch((e: unknown) => {
    console.error('[tick] notifications tick failed', e instanceof Error ? e.message : e)
    return null
  })
  return { ok: true, at, swept, sweptIdeas, notifications }
})
