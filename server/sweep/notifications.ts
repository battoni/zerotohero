// The notification part of the keep-alive tick (docs/spec-notifications.md, N9, N10): overdue
// milestones, idle trails and retention, all inside public.notifications_tick with the secret
// key. Bounded and idempotent, so a failed or skipped run is caught up by the next one.
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '../../shared/types/database'

/** How many rows each part of notifications_tick may write in one run (removals: ten times it). */
export const NOTIFICATIONS_BATCH = 500

export interface NotificationsTickResult { overdue: number, idle: number, removed: number }

export async function runNotificationsTick(client: SupabaseClient<Database>, batch = NOTIFICATIONS_BATCH): Promise<NotificationsTickResult | null> {
  const { data, error } = await client.rpc('notifications_tick', { p_batch: batch })
  if (error) throw new Error(error.message)
  return data?.[0] ?? null
}
