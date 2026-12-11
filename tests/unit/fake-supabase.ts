// A small in-memory stand-in for the Supabase client, enough for the MCP tools and the
// app repository they reuse: PostgREST-style filters on plain columns, `rel!inner(...)`
// joins along known foreign keys, a computed track_progress view and scripted RPCs.
type Row = Record<string, unknown>
interface PgError { code?: string, message: string }
type Result = { data: unknown, error: PgError | null, count?: number | null }

/** child table → parent table via column */
const JOINS: Record<string, Record<string, string>> = {
  milestones: { tracks: 'track_id' },
  evidences: { milestones: 'milestone_id' },
}

export interface FakeDb {
  tables: Record<string, Row[]>
  rpc: Record<string, (args: Record<string, unknown>) => Result | Promise<Result>>
  /** Force an error for the next query on this table. */
  failNext: Record<string, PgError | undefined>
  calls: { kind: 'rpc' | 'insert' | 'update' | 'delete' | 'upsert' | 'upload' | 'remove' | 'sign', name: string, payload: unknown }[]
  /** Storage objects by `bucket/path`. */
  objects: Map<string, Blob>
  /** Force the next storage call of this kind to fail. */
  storageFail: Partial<Record<'upload' | 'remove' | 'download' | 'sign', string>>
  /** BEFORE INSERT stand-ins, per table: fill what the database writes (a path from the id, say). */
  beforeInsert?: Record<string, (row: Row) => void>
}

export function fakeDb(tables: Record<string, Row[]> = {}): FakeDb {
  return { tables: { profiles: [], tracks: [], phases: [], milestones: [], evidences: [], track_follows: [], friendships: [], ai_activity: [], ...tables }, rpc: {}, failNext: {}, calls: [], objects: new Map(), storageFail: {} }
}

function progressView(db: FakeDb): Row[] {
  return db.tables.tracks!.map((t) => {
    const ms = db.tables.milestones!.filter(m => m.track_id === t.id).sort((a, b) => Number(a.position) - Number(b.position))
    const open = ms.find(m => !m.completed_at)
    const done = ms.filter(m => m.completed_at)
    return {
      track_id: t.id,
      total: ms.length,
      done: done.length,
      next_milestone_id: open?.id ?? null,
      next_milestone_title: open?.title ?? null,
      last_completed_at: done.map(m => String(m.completed_at)).sort().pop() ?? null,
    }
  })
}

class Query implements PromiseLike<Result> {
  private filters: ((r: Row) => boolean)[] = []
  private op: 'select' | 'insert' | 'update' | 'delete' | 'upsert' = 'select'
  private payload: unknown = null
  private joins: string[] = []
  private singleMode: 'one' | 'maybe' | null = null
  private max = Infinity
  private orderBy: { col: string, asc: boolean }[] = []
  private head = false

  constructor(private db: FakeDb, private table: string) {}

  private value(r: Row, col: string): unknown {
    const [rel, c] = col.includes('.') ? col.split('.') as [string, string] : [null, col]
    if (!rel) return r[col]
    return (r[rel] as Row | undefined)?.[c!]
  }

  select(cols = '*', opts?: { head?: boolean }) {
    if (this.op === 'select') this.op = 'select'
    for (const m of cols.matchAll(/(\w+)!inner/g)) this.joins.push(m[1]!)
    this.head = !!opts?.head
    return this
  }

  eq(col: string, v: unknown) { this.filters.push(r => this.value(r, col) === v); return this }
  neq(col: string, v: unknown) { this.filters.push(r => this.value(r, col) !== v); return this }
  in(col: string, vs: unknown[]) { this.filters.push(r => vs.includes(this.value(r, col))); return this }
  is(col: string, v: null) { this.filters.push(r => (this.value(r, col) ?? null) === v); return this }
  gte(col: string, v: string) { this.filters.push(r => String(this.value(r, col) ?? '') >= v && this.value(r, col) != null); return this }
  not(col: string, _op: 'is', _v: null) { this.filters.push(r => this.value(r, col) != null); return this }
  or() { return this }
  /** ILIKE with % and _ (backslash escapes them). */
  ilike(col: string, pattern: string) {
    const re = new RegExp(`^${pattern.replace(/\\([\\%_])|([%_])|([.*+?^${}()|[\]])/g, (_m, esc: string, wild: string, meta: string) =>
      esc ? esc.replace(/[\\]/g, '\\\\') : wild ? (wild === '%' ? '.*' : '.') : `\\${meta}`)}$`, 'is')
    this.filters.push(r => re.test(String(this.value(r, col) ?? '')))
    return this
  }
  order(col: string, o?: { ascending?: boolean }) { this.orderBy.push({ col, asc: o?.ascending !== false }); return this }
  limit(n: number) { this.max = n; return this }
  maybeSingle() { this.singleMode = 'maybe'; return this }
  single() { this.singleMode = 'one'; return this }
  insert(p: unknown) { this.op = 'insert'; this.payload = p; return this }
  update(p: unknown) { this.op = 'update'; this.payload = p; return this }
  upsert(p: unknown, _opts?: unknown) { this.op = 'upsert'; this.payload = p; return this }
  delete() { this.op = 'delete'; return this }

  private source(): Row[] {
    if (this.table === 'track_progress') return progressView(this.db)
    return this.db.tables[this.table] ??= []
  }

  private run(): Result {
    const forced = this.db.failNext[this.table]
    if (forced) {
      this.db.failNext[this.table] = undefined
      return { data: null, error: forced }
    }
    if (this.op === 'insert' || this.op === 'upsert') {
      const rows = (Array.isArray(this.payload) ? this.payload : [this.payload]) as Row[]
      this.db.calls.push({ kind: this.op, name: this.table, payload: this.payload })
      const added = rows.map(r => ({ id: crypto.randomUUID(), created_at: new Date().toISOString(), ...r }))
      for (const r of added) this.db.beforeInsert?.[this.table]?.(r)
      this.source().push(...added)
      return { data: this.singleMode ? added[0] ?? null : added, error: null }
    }
    const rows = this.source()
      .map((r) => {
        const joined: Row = { ...r }
        for (const rel of this.joins) {
          const col = JOINS[this.table]?.[rel]
          joined[rel] = col ? this.db.tables[rel]?.find(p => p.id === r[col]) : undefined
        }
        return joined
      })
      .filter(r => this.joins.every(rel => r[rel]))
      .filter(r => this.filters.every(f => f(r)))
    if (this.op === 'update' || this.op === 'delete') {
      this.db.calls.push({ kind: this.op, name: this.table, payload: this.payload })
      const ids = new Set(rows.map(r => r.id))
      const table = this.source()
      if (this.op === 'delete') this.db.tables[this.table] = table.filter(r => !ids.has(r.id))
      else for (const r of table) if (ids.has(r.id)) Object.assign(r, this.payload as Row)
      return { data: rows, error: null }
    }
    for (const { col, asc } of [...this.orderBy].reverse()) {
      rows.sort((a, b) => (String(a[col] ?? '') < String(b[col] ?? '') ? -1 : String(a[col] ?? '') > String(b[col] ?? '') ? 1 : 0) * (asc ? 1 : -1))
    }
    const limited = rows.slice(0, this.max)
    if (this.head) return { data: null, error: null, count: limited.length }
    if (this.singleMode) return { data: limited[0] ?? null, error: null }
    return { data: limited, error: null }
  }

  then<A = Result, B = never>(ok?: ((v: Result) => A | PromiseLike<A>) | null, ko?: ((e: unknown) => B | PromiseLike<B>) | null) {
    return Promise.resolve().then(() => this.run()).then(ok, ko)
  }
}

export function fakeClient(db: FakeDb) {
  return {
    from: (table: string) => new Query(db, table),
    rpc: async (name: string, args: Record<string, unknown>) => {
      db.calls.push({ kind: 'rpc', name, payload: args })
      const fn = db.rpc[name]
      if (!fn) return { data: null, error: { code: '42883', message: `function ${name} does not exist` } }
      return fn(args)
    },
    storage: {
      from: (bucket: string) => {
        const failed = (kind: keyof FakeDb['storageFail']) => {
          const message = db.storageFail[kind]
          if (message) db.storageFail[kind] = undefined
          return message ? { message } : null
        }
        return {
          upload: async (path: string, body: Blob) => {
            db.calls.push({ kind: 'upload', name: bucket, payload: path })
            const error = failed('upload')
            if (!error) db.objects.set(`${bucket}/${path}`, body)
            return { data: error ? null : { path }, error }
          },
          remove: async (paths: string[]) => {
            db.calls.push({ kind: 'remove', name: bucket, payload: paths })
            const error = failed('remove')
            if (!error) for (const p of paths) db.objects.delete(`${bucket}/${p}`)
            return { data: null, error }
          },
          download: async (path: string) => {
            const error = failed('download')
            const blob = db.objects.get(`${bucket}/${path}`)
            return blob && !error ? { data: blob, error: null } : { data: null, error: error ?? { message: 'Object not found' } }
          },
          createSignedUrl: async (path: string, ttl: number, opts?: { download?: string }) => {
            db.calls.push({ kind: 'sign', name: bucket, payload: { path, ttl, ...opts } })
            const error = failed('sign')
            return error ? { data: null, error } : { data: { signedUrl: `https://storage.test/${bucket}/${path}?ttl=${ttl}` }, error: null }
          },
        }
      },
    },
    auth: {
      getUser: async () => ({ data: { user: null }, error: null }),
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
    },
  }
}
