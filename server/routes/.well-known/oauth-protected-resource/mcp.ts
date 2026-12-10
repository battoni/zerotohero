// Same metadata at the path-suffixed location (RFC 9728 §3.1), which some MCP clients try first.
import { handleProtectedResource } from '../../../mcp/handler'

export default defineEventHandler(event => handleProtectedResource(event, useMcpConfig(event)))
