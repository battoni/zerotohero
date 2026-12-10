// Runtime wiring of the MCP endpoint (server/mcp/*): project URL, publishable key and
// site URL from runtime config. The secret key is never used here: RLS must apply.
import type { H3Event } from 'h3'
import { assertSessionAlive, verifyAccessToken, type McpAuthConfig } from '../mcp/auth'
import type { McpDeps } from '../mcp/handler'
import { toolContext } from '../mcp/server'

export function useMcpConfig(event: H3Event): McpAuthConfig & { supabaseKey: string } {
  const pub = useRuntimeConfig(event).public
  return { siteUrl: pub.siteUrl, supabaseUrl: pub.supabase.url, supabaseKey: pub.supabase.key }
}

export function useMcpDeps(event: H3Event): McpDeps {
  const config = useMcpConfig(event)
  return {
    config,
    async verify(token) {
      const info = await verifyAccessToken(token, config)
      await assertSessionAlive(token, config)
      return info
    },
    contextFor: info => toolContext(config, info),
  }
}
