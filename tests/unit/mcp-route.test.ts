import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createApp, eventHandler, toNodeListener } from 'h3'
import { TokenError } from '../../server/mcp/auth'
import { handleMcp, handleProtectedResource, type McpDeps } from '../../server/mcp/handler'
import { repositoryFor } from '../../server/mcp/server'
import type { ToolContext } from '../../server/mcp/tools'
import { fakeClient, fakeDb } from './fake-supabase'

const config = { siteUrl: 'https://zth.test', supabaseUrl: 'https://ref.supabase.co' }
const USER = '00000000-0000-4000-8000-000000000001'

const deps: McpDeps = {
  config,
  async verify(token) {
    if (token !== 'good.token.sig') throw new TokenError('bad')
    return { userId: USER, clientId: 'claude', token }
  },
  contextFor(info) {
    const db = fakeDb({ profiles: [{ id: USER, handle: 'ana', display_name: null, avatar_url: null, locale: 'en', onboarded_at: '2026-01-01T00:00:00Z', created_at: '' }] })
    const client = fakeClient(db) as unknown as ToolContext['client']
    return { client, repo: repositoryFor(client, info.userId), userId: info.userId, clientId: info.clientId, clientName: async () => null, siteUrl: config.siteUrl, now: () => new Date() }
  },
}

let server: Server
let base: string

beforeAll(async () => {
  const app = createApp()
  app.use('/mcp', eventHandler(e => handleMcp(e, deps)))
  app.use('/.well-known/oauth-protected-resource', eventHandler(e => handleProtectedResource(e, config)))
  server = createServer(toNodeListener(app))
  await new Promise<void>(r => server.listen(0, '127.0.0.1', r))
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
})

afterAll(() => new Promise<void>(r => server.close(() => r())))

const rpc = (body: unknown, auth?: string) => fetch(`${base}/mcp`, {
  method: 'POST',
  headers: { 'content-type': 'application/json', 'accept': 'application/json, text/event-stream', ...(auth ? { authorization: auth } : {}) },
  body: JSON.stringify(body),
})

describe('/mcp', () => {
  it('without a token → 401 pointing at the resource metadata', async () => {
    const r = await rpc({ jsonrpc: '2.0', id: 1, method: 'tools/list' })
    expect(r.status).toBe(401)
    expect(r.headers.get('www-authenticate')).toBe('Bearer resource_metadata="https://zth.test/.well-known/oauth-protected-resource"')
  })

  it('with a bad token → 401 invalid_token', async () => {
    const r = await rpc({ jsonrpc: '2.0', id: 1, method: 'tools/list' }, 'Bearer bad.token.sig')
    expect(r.status).toBe(401)
    expect(r.headers.get('www-authenticate')).toContain('error="invalid_token"')
  })

  it('GET and DELETE → 405', async () => {
    expect((await fetch(`${base}/mcp`)).status).toBe(405)
    expect((await fetch(`${base}/mcp`, { method: 'DELETE' })).status).toBe(405)
  })

  it('with a valid token speaks MCP statelessly', async () => {
    const init = await rpc({
      jsonrpc: '2.0', id: 1, method: 'initialize',
      params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 't', version: '1' } },
    }, 'Bearer good.token.sig')
    expect(init.status).toBe(200)
    expect(init.headers.get('mcp-session-id')).toBeNull()
    expect((await init.json()).result.serverInfo.name).toBe('zerotohero')

    const list = await rpc({ jsonrpc: '2.0', id: 2, method: 'tools/list' }, 'Bearer good.token.sig')
    expect(list.status).toBe(200)
    expect((await list.json()).result.tools).toHaveLength(10)

    const call = await rpc({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'list_my_trails', arguments: {} } }, 'Bearer good.token.sig')
    const res = await call.json()
    expect(res.result.isError).toBeFalsy()
    expect(JSON.parse(res.result.content[0].text)).toEqual([])
  })
})

describe('/.well-known/oauth-protected-resource', () => {
  it('names the resource and the Supabase authorization server', async () => {
    const r = await fetch(`${base}/.well-known/oauth-protected-resource`)
    expect(r.status).toBe(200)
    expect(await r.json()).toMatchObject({
      resource: 'https://zth.test/mcp',
      authorization_servers: ['https://ref.supabase.co/auth/v1'],
    })
  })
})
