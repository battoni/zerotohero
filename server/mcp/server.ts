// Builds one MCP server per request (stateless: nothing survives between requests),
// plus the ToolContext over the person's own Supabase client.
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { createClient } from '@supabase/supabase-js'
import { z } from 'zod'
import type { DataRepository } from '../../app/repositories/types'
import { createSupabaseRepository } from '../../app/repositories/supabase'
import { TOOLS, TOOL_NAMES, runTool, toolShape, type Client, type ToolContext } from './tools'
import type { TokenInfo } from './auth'

export interface SupabaseConfig {
  supabaseUrl: string
  /** Publishable (anon) key. Never the secret key: RLS must apply. */
  supabaseKey: string
  siteUrl: string
}

/** A Supabase client that acts as the person: every request carries their access token. */
export function userClient(c: SupabaseConfig, token: string): Client {
  return createClient(c.supabaseUrl, c.supabaseKey, {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  }) as unknown as Client
}

/**
 * The app's repository over a token-only client. It asks `auth.getUser()` for the
 * signed-in id, which a client without a stored session cannot answer, so the
 * verified token subject stands in for it.
 */
export function repositoryFor(client: Client, userId: string): DataRepository {
  const auth = {
    getUser: async () => ({ data: { user: { id: userId } }, error: null }),
    onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
  }
  const scoped = new Proxy(client, {
    get: (target, prop) => {
      if (prop === 'auth') return auth
      const value = Reflect.get(target, prop, target)
      return typeof value === 'function' ? value.bind(target) : value
    },
  })
  return createSupabaseRepository(scoped)
}

/** Name of the OAuth client, read from the person's own grant list. Best effort, at most once per request. */
function clientNameLookup(c: SupabaseConfig, info: TokenInfo, fetchFn: typeof fetch = fetch) {
  let pending: Promise<string | null> | null = null
  return () => {
    pending ??= fetchFn(`${c.supabaseUrl.replace(/\/+$/, '')}/auth/v1/user/oauth/grants`, {
      headers: { apikey: c.supabaseKey, Authorization: `Bearer ${info.token}` },
    }).then(async (r) => {
      if (!r.ok) return null
      const grants = await r.json() as { client?: { id?: string, name?: string } }[]
      return grants.find(g => g.client?.id === info.clientId)?.client?.name ?? null
    }).catch(() => null)
    return pending
  }
}

export function toolContext(c: SupabaseConfig, info: TokenInfo): ToolContext {
  const client = userClient(c, info.token)
  return {
    client,
    repo: repositoryFor(client, info.userId),
    userId: info.userId,
    clientId: info.clientId,
    clientName: clientNameLookup(c, info),
    siteUrl: c.siteUrl,
    now: () => new Date(),
  }
}

export const INSTRUCTIONS = 'Zero to Hero keeps study trails: phases of milestones a person completes, with optional evidence. '
  + 'Each milestone can carry study content: Markdown notes, up to 10 resource links (kind; free, paid or freemium), "how to practice" and "done when"; '
  + 'they travel in the list format of create_trail, update_trail and get_trail_as_list. '
  + 'These tools act as the signed-in person. Read with list_my_trails / get_trail; edit a whole plan with get_trail_as_list then update_trail. '
  + 'Trails, completed milestones, the profile, friends and files cannot be deleted or changed from here; the person does that in the app. '
  + 'Reopening a milestone drops its evidence, and update_trail with a list removes open milestones left out of it. '
  + 'A "Build with AI" prompt names a saved build: read it with get_build (goal, research, the private "About me" and attached files) and pass its build_id to create_trail; '
  + 'list_builds lists them and get_about_me reads the "About me" alone. Builds and their files are read-only here. '
  + 'A course groups several of the person\'s own trails in order: list_my_courses / get_course read them, create_course and update_course write them '
  + '(update_course with trail_ids replaces the whole list; a trail left out only leaves the course). Courses are never deleted from here.'

/** Tools that can drop data: reopening removes the evidence; a new list removes open milestones left out of it. */
export const DESTRUCTIVE: ReadonlySet<string> = new Set(['reopen_milestone', 'update_course', 'update_trail'])

export function createMcpServer(ctx: ToolContext): McpServer {
  const server = new McpServer({ name: 'zerotohero', version: '1.0.0' }, { instructions: INSTRUCTIONS })
  for (const name of TOOL_NAMES) {
    const def = TOOLS[name]
    server.registerTool(name, {
      title: def.title,
      description: def.description,
      inputSchema: toolShape(name),
      annotations: { readOnlyHint: !def.write, destructiveHint: DESTRUCTIVE.has(name), openWorldHint: false },
    }, (args: unknown) => runTool(name, ctx, args))
  }

  server.registerPrompt('review_trail', {
    title: 'Review a trail',
    description: 'Ask for an opinion on one of my trails: phase order, milestone size, and pace toward the target date.',
    argsSchema: { trail_id: z.string().uuid().describe('Trail id, from list_my_trails') },
  }, async ({ trail_id }) => {
    const res = await runTool('get_trail', ctx, { trail_id })
    const first = res.content[0]
    const body = first?.type === 'text' ? first.text : ''
    const data = res.isError ? `(Could not load it: ${body}. Call get_trail with this id.)` : body
    return {
      messages: [{
        role: 'user' as const,
        content: {
          type: 'text' as const,
          text: `Please review my study trail (id ${trail_id}) and give me honest, specific advice:\n`
            + '1. Is the order of the phases sensible? What would you move?\n'
            + '2. Are the milestones the right size (concrete, finishable in a few sessions)? Which should be split or merged?\n'
            + '3. Given my recent pace and the target date, am I on track? What should change?\n'
            + 'Suggest changes, but do not change the trail until I agree; then use update_trail.\n\n'
            + `The trail:\n${data}`,
        },
      }],
    }
  })
  return server
}
