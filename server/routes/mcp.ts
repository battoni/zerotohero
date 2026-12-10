// Remote MCP server (docs/spec-mcp.md): POST only, stateless Streamable HTTP, OAuth bearer tokens from Supabase Auth.
import { handleMcp } from '../mcp/handler'

export default defineEventHandler(event => handleMcp(event, useMcpDeps(event)))
