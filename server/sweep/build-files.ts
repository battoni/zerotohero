// Sweep of the ai-build-files bucket (docs/spec-ai-builds.md, B25 and B26), run by the
// keep-alive tick with the secret key. The database picks what to remove
// (ai_build_files_to_sweep: objects older than an hour with no row, or bigger than their
// row declared); this removes those objects through the Storage API (a SQL delete would
// leave the bytes behind), then the rows of the oversized ones.
// Pure of Nuxt/Nitro: the route passes the service-role client, the tests a fake one.
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '../../shared/types/database'

export const SWEEP_BUCKET = 'ai-build-files'
/** Objects per run. The tick runs daily; a bounded batch keeps it well inside the function's time. */
export const SWEEP_BATCH = 100

export interface SweepResult {
  /** Objects removed from the bucket. */
  objects: number
  /** Rows removed with them (files bigger than they declared). */
  rows: number
}

export async function sweepBuildFiles(client: SupabaseClient<Database>, limit = SWEEP_BATCH): Promise<SweepResult> {
  const { data, error } = await client.rpc('ai_build_files_to_sweep', { p_limit: limit })
  if (error) throw new Error(`listing the sweep failed: ${error.message}`)
  const list = (data ?? []).slice(0, limit)
  if (!list.length) return { objects: 0, rows: 0 }
  const { error: rmError } = await client.storage.from(SWEEP_BUCKET).remove(list.map(r => r.name))
  if (rmError) throw new Error(`removing objects failed: ${rmError.message}`)
  // The object is gone now, so the delete guard lets the row of an oversized file go too.
  const ids = list.filter(r => r.reason === 'size' && r.file_id).map(r => r.file_id!)
  if (ids.length) {
    const { error: delError } = await client.from('ai_build_files').delete().in('id', ids)
    if (delError) throw new Error(`removing oversized rows failed: ${delError.message}`)
  }
  return { objects: list.length, rows: ids.length }
}
