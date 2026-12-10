import { describe, expect, it, vi } from 'vitest'
import { fetchAvatar, readCapped } from '../../server/og/avatar'

const GOOGLE = 'https://lh3.googleusercontent.com/a/ACg8ocJxyz=s96-c'
const GITHUB = 'https://avatars.githubusercontent.com/u/9919?v=4'

function stream(chunks: number[]) {
  let i = 0
  return new ReadableStream<Uint8Array>({
    pull(c) {
      if (i < chunks.length) c.enqueue(new Uint8Array(chunks[i++]!))
      else c.close()
    },
  })
}

function reply(body: ReadableStream<Uint8Array> | null, headers: Record<string, string>, status = 200) {
  return vi.fn(async () => new Response(body, { status, headers }))
}

describe('fetchAvatar', () => {
  it('accepts the Google and GitHub avatar URLs Supabase stores', async () => {
    for (const url of [GOOGLE, GITHUB]) {
      const f = reply(stream([3]), { 'content-type': 'image/png', 'content-length': '3' })
      expect(await fetchAvatar(url, f as unknown as typeof fetch)).toBe('data:image/png;base64,AAAA')
      expect(f).toHaveBeenCalledOnce()
    }
  })

  it('never fetches from other hosts, other Google subdomains, ports or http', async () => {
    const f = reply(stream([3]), { 'content-type': 'image/png', 'content-length': '3' })
    for (const url of [
      'https://evil.googleusercontent.com/a/x', 'https://storage.googleusercontent.com/x', 'https://example.com/a.png',
      'http://lh3.googleusercontent.com/a/x', 'https://lh3.googleusercontent.com:8443/a/x', 'not a url', null,
    ]) {
      expect(await fetchAvatar(url, f as unknown as typeof fetch)).toBeNull()
    }
    expect(f).not.toHaveBeenCalled()
  })

  it('refuses a missing, zero or over 1 MB content-length', async () => {
    for (const headers of [
      { 'content-type': 'image/png' },
      { 'content-type': 'image/png', 'content-length': '0' },
      { 'content-type': 'image/png', 'content-length': '1000001' },
      { 'content-type': 'image/png', 'content-length': 'abc' },
    ]) {
      expect(await fetchAvatar(GOOGLE, reply(stream([3]), headers) as unknown as typeof fetch)).toBeNull()
    }
  })

  it('stops reading a body larger than 1 MB, whatever the header said', async () => {
    const f = reply(stream([600_000, 600_000, 600_000]), { 'content-type': 'image/jpeg', 'content-length': '1000' })
    expect(await fetchAvatar(GITHUB, f as unknown as typeof fetch)).toBeNull()
  })

  it('refuses other image types and failed responses', async () => {
    expect(await fetchAvatar(GOOGLE, reply(stream([3]), { 'content-type': 'image/svg+xml', 'content-length': '3' }) as unknown as typeof fetch)).toBeNull()
    expect(await fetchAvatar(GOOGLE, reply(stream([3]), { 'content-type': 'image/png', 'content-length': '3' }, 404) as unknown as typeof fetch)).toBeNull()
  })
})

describe('readCapped', () => {
  it('returns the bytes up to the cap and null past it', async () => {
    expect((await readCapped(stream([2, 3]), 5))?.length).toBe(5)
    expect(await readCapped(stream([2, 4]), 5)).toBeNull()
    expect(await readCapped(null, 5)).toBeNull()
  })
})
