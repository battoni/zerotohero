// RFC 9728 protected resource metadata for /mcp.
import { handleProtectedResource } from '../../../mcp/handler'

export default defineEventHandler(event => handleProtectedResource(event, useMcpConfig(event)))
