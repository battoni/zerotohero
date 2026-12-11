// Sweeps of the private buckets, run by the keep-alive tick with the secret key: ai-build-files
// (docs/spec-ai-builds.md, B25 and B26) and idea-files (docs/spec-ideas.md, I2). The database
// picks what to remove (objects older than an hour with no row, or bigger than their row
// declared); this removes those objects through the Storage API (a SQL delete would leave the
// bytes behind), then the rows of the oversized ones.
// Pure of Nuxt/Nitro: the route passes the service-role client, the tests a fake one.
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '../../shared/types/database'

export const SWEEP_BUCKET = 'ai-build-files'
export const IDEA_SWEEP_BUCKET = 'idea-files'
/** Objects per run and bucket. The tick runs daily; a bounded batch keeps it well inside the function's time. */
export const SWEEP_BATCH = 100

export interface SweepResult {
  /** Objects removed from the bucket. */
  objects: number
  /** Rows removed with them (files bigger than they declared). */
  rows: number
}

interface SweepTarget {
  rpc: 'ai_build_files_to_sweep' | 'idea_files_to_sweep'
  bucket: string
  table: 'ai_build_files' | 'idea_attachments'
}

async function sweepBucket(client: SupabaseClient<Database>, target: SweepTarget, limit: number): Promise<SweepResult> {
  const { data, error } = await client.rpc(target.rpc, { p_limit: limit })
  if (error) throw new Error(`listing the sweep failed: ${error.message}`)
  const listed = (data ?? []).slice(0, limit)
  // Re-check the orphans right before removing them: a path registered since the listing is no
  // longer an orphan (the ids are the database's, so this is belt and braces, I24).
  const orphans = listed.filter(r => r.reason === 'orphan').map(r => r.name)
  let registered = new Set<string>()
  if (orphans.length) {
    const { data: rows, error: checkError } = await client.from(target.table).select('storage_path').in('storage_path', orphans)
    if (checkError) throw new Error(`re-checking orphans failed: ${checkError.message}`)
    registered = new Set((rows ?? []).map(r => r.storage_path))
  }
  const list = listed.filter(r => r.reason !== 'orphan' || !registered.has(r.name))
  if (!list.length) return { objects: 0, rows: 0 }
  const { error: rmError } = await client.storage.from(target.bucket).remove(list.map(r => r.name))
  if (rmError) throw new Error(`removing objects failed: ${rmError.message}`)
  // The object is gone now, so the delete guard lets the row of an oversized file go too.
  const ids = list.filter(r => r.reason === 'size' && r.file_id).map(r => r.file_id!)
  if (ids.length) {
    const { error: delError } = await client.from(target.table).delete().in('id', ids)
    if (delError) throw new Error(`removing oversized rows failed: ${delError.message}`)
  }
  return { objects: list.length, rows: ids.length }
}

export function sweepBuildFiles(client: SupabaseClient<Database>, limit = SWEEP_BATCH): Promise<SweepResult> {
  return sweepBucket(client, { rpc: 'ai_build_files_to_sweep', bucket: SWEEP_BUCKET, table: 'ai_build_files' }, limit)
}

export interface IdeaSweepResult extends SweepResult {
  /** Rows of the throttle log older than a day, trimmed (docs/spec-ideas.md, I21). */
  rateLog: number
}

/**
 * The idea board's throttle log is trimmed first; then screenshots of deleted ideas and bug
 * reports (cascades leave their objects) and liars are swept.
 */
export async function sweepIdeaFiles(client: SupabaseClient<Database>, limit = SWEEP_BATCH): Promise<IdeaSweepResult> {
  const { data: trimmed, error } = await client.rpc('idea_rate_log_trim', {})
  if (error) throw new Error(`trimming the throttle log failed: ${error.message}`)
  const swept = await sweepBucket(client, { rpc: 'idea_files_to_sweep', bucket: IDEA_SWEEP_BUCKET, table: 'idea_attachments' }, limit)
  return { ...swept, rateLog: trimmed ?? 0 }
}
