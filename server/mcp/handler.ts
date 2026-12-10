// HTTP side of the MCP endpoint: bearer check, then a fresh stateless Streamable HTTP
// transport for this one request (serverless: nothing is kept between requests).
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js'
import { getHeader, readBody, setResponseHeader, setResponseStatus, type H3Event } from 'h3'
import { TokenError, bearerToken, protectedResourceMetadata, wwwAuthenticate, type McpAuthConfig, type TokenInfo } from './auth'
import type { ToolContext } from './tools'
import { createMcpServer } from './server'

export interface McpDeps {
  config: McpAuthConfig
  /** Signature, issuer, expiry and session checks; throws TokenError when the token must be refused. */
  verify: (token: string) => Promise<TokenInfo>
  contextFor: (info: TokenInfo) => ToolContext
}

function unauthorized(event: H3Event, config: McpAuthConfig, invalid: boolean) {
  setResponseStatus(event, 401)
  setResponseHeader(event, 'WWW-Authenticate', wwwAuthenticate(config, invalid ? 'invalid_token' : undefined))
  setResponseHeader(event, 'Cache-Control', 'no-store')
  return { error: invalid ? 'invalid_token' : 'unauthorized', error_description: 'A valid OAuth access token is required.' }
}

export async function handleMcp(event: H3Event, deps: McpDeps) {
  if (event.method !== 'POST') {
    setResponseStatus(event, 405)
    setResponseHeader(event, 'Allow', 'POST')
    return { jsonrpc: '2.0', error: { code: -32000, message: 'Method not allowed: this server is stateless, use POST.' }, id: null }
  }

  const token = bearerToken(getHeader(event, 'authorization'))
  if (!token) return unauthorized(event, deps.config, false)
  let info: TokenInfo
  try {
    info = await deps.verify(token)
  }
  catch (e) {
    if (e instanceof TokenError) return unauthorized(event, deps.config, true)
    throw e
  }

  const server = createMcpServer(deps.contextFor(info))
  const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true })
  event.node.res.on('close', () => {
    transport.close().catch(() => {})
    server.close().catch(() => {})
  })
  await server.connect(transport)
  const body = await readBody(event)
  await transport.handleRequest(event.node.req, event.node.res, body)
}

export function handleProtectedResource(event: H3Event, config: McpAuthConfig) {
  setResponseHeader(event, 'Cache-Control', 'public, max-age=3600')
  setResponseHeader(event, 'Access-Control-Allow-Origin', '*')
  return protectedResourceMetadata(config)
}
