// Avatar for the profile card. Pure of Nuxt/Nitro so tests can call it.
// avatar_url is editable by its owner, so the server only fetches from the sign-in
// providers' avatar hosts: Google puts https://lh3.googleusercontent.com/a/<id>=s96-c in the
// user metadata, GitHub https://avatars.githubusercontent.com/u/<id>?v=4.
const AVATAR_HOSTS = new Set(['lh3.googleusercontent.com', 'avatars.githubusercontent.com'])
const AVATAR_MAX_BYTES = 1_000_000

/** Reads at most `max` bytes of a body; null (and the stream cancelled) past that. */
export async function readCapped(body: ReadableStream<Uint8Array> | null, max: number): Promise<Buffer | null> {
  if (!body) return null
  const reader = body.getReader()
  const chunks: Uint8Array[] = []
  let size = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.byteLength
    if (size > max) {
      await reader.cancel().catch(() => {})
      return null
    }
    chunks.push(value)
  }
  return Buffer.concat(chunks)
}

/** An avatar as a data: URI for the card: provider host, PNG or JPEG, declared and actually small, quick; null otherwise. */
export async function fetchAvatar(url: string | null, fetchFn: typeof fetch = fetch): Promise<string | null> {
  let parsed: URL
  try {
    parsed = new URL(url ?? '')
  }
  catch {
    return null
  }
  if (parsed.protocol !== 'https:' || parsed.port || !AVATAR_HOSTS.has(parsed.hostname)) return null
  try {
    const res = await fetchFn(parsed, { signal: AbortSignal.timeout(3000), redirect: 'error' })
    const type = res.headers.get('content-type')?.split(';')[0]?.trim()
    const declared = Number(res.headers.get('content-length') ?? Number.NaN)
    const sizeOk = Number.isInteger(declared) && declared > 0 && declared <= AVATAR_MAX_BYTES
    if (!res.ok || (type !== 'image/png' && type !== 'image/jpeg') || !sizeOk) {
      await res.body?.cancel().catch(() => {})
      return null
    }
    const buf = await readCapped(res.body, AVATAR_MAX_BYTES)
    if (!buf) return null
    return `data:${type};base64,${buf.toString('base64')}`
  }
  catch {
    return null
  }
}
