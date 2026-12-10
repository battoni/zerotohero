// Keep-alive for the Supabase project (see migration 20261210000100_heartbeat.sql).
// Vercel Cron calls this once a day (vercel.json) with `Authorization: Bearer $CRON_SECRET`;
// the upsert below is the activity that stops the free project from pausing.
import { timingSafeEqual } from 'node:crypto'
import { serverSupabaseServiceRole } from '#supabase/server'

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
  const { error } = await serverSupabaseServiceRole(event)
    .from('heartbeat').upsert({ id: 1, beat_at: at }, { onConflict: 'id' })
  if (error) throw createError({ statusCode: 502, statusMessage: `Heartbeat failed: ${error.message}` })
  return { ok: true, at }
})
