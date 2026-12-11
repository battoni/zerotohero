// Embedded Postgres (PGlite) with the minimum of Supabase needed to run our
// migrations and exercise RLS: an `auth` schema, `auth.uid()` and the
// `authenticated` / `anon` roles, and a bare `storage` schema (buckets, objects with
// RLS, foldername) so the storage policies run too.
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { PGlite } from '@electric-sql/pglite'
import { citext } from '@electric-sql/pglite/contrib/citext'

const MIGRATIONS = join(import.meta.dirname, '..', '..', 'supabase', 'migrations')

const SUPABASE_STUB = `
  create schema auth;
  create table auth.users (
    id uuid primary key,
    email text,
    raw_user_meta_data jsonb not null default '{}'
  );
  create function auth.uid() returns uuid language sql stable as $$
    select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
  $$;
  create function auth.jwt() returns jsonb language sql stable as $$
    select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb
  $$;
  create role anon nologin;
  create role authenticated nologin;
  -- The secret key's role: bypasses RLS, as on Supabase.
  create role service_role nologin bypassrls;
  grant usage on schema auth to anon, authenticated, service_role;

  create schema storage;
  create table storage.buckets (
    id text primary key,
    name text not null,
    public boolean not null default false,
    file_size_limit bigint,
    allowed_mime_types text[]
  );
  create table storage.objects (
    id uuid primary key default gen_random_uuid(),
    bucket_id text references storage.buckets (id),
    name text not null,
    owner uuid default auth.uid(),
    created_at timestamptz not null default now(),
    metadata jsonb
  );
  alter table storage.objects enable row level security;
  create function storage.foldername(name text) returns text[] language sql immutable as $$
    select (string_to_array(name, '/'))[1:array_length(string_to_array(name, '/'), 1) - 1]
  $$;
  grant usage on schema storage to anon, authenticated, service_role;
  grant select, insert, update, delete on storage.objects to anon, authenticated, service_role;
`

// Like Supabase: API roles get default privileges up front, so a migration's
// `revoke ... from anon, authenticated` still holds afterwards.
const GRANTS = `
  grant usage on schema public to anon, authenticated, service_role;
  alter default privileges in schema public grant select, insert, update, delete on tables to anon, authenticated, service_role;
  alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;
`

export type Db = PGlite

const migrationFiles = () => readdirSync(MIGRATIONS).filter(f => f.endsWith('.sql')).sort()

/** A fresh database with every migration, or only those that sort before `opts.before`. */
export async function createDb(opts: { before?: string } = {}): Promise<Db> {
  const db = new PGlite({ extensions: { citext } })
  await db.exec(SUPABASE_STUB)
  await db.exec(GRANTS)
  for (const f of migrationFiles().filter(f => !opts.before || f < opts.before)) {
    await db.exec(readFileSync(join(MIGRATIONS, f), 'utf8'))
  }
  return db
}

/** Applies the migrations from `from` on (to test a backfill against existing rows). */
export async function applyMigrationsFrom(db: Db, from: string): Promise<void> {
  for (const f of migrationFiles().filter(f => f >= from)) {
    await db.exec(readFileSync(join(MIGRATIONS, f), 'utf8'))
  }
}

let counter = 0
/** Creates an auth user (and, via trigger, its profile). Returns the id. */
export async function createUser(db: Db, handle: string): Promise<string> {
  counter += 1
  const hex = String(counter).padStart(12, '0')
  const id = `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4000-8000-${hex}`
  await db.query('insert into auth.users (id, email) values ($1, $2)', [id, `${handle}@test.local`])
  await db.query('update public.profiles set handle = $1 where id = $2', [handle, id])
  return id
}

/** Runs `fn` as the server's secret key (service_role), inside a transaction that is rolled back on error. */
export async function asService<T>(db: Db, fn: (tx: Db) => Promise<T>): Promise<T> {
  await db.exec('begin')
  try {
    await db.exec('set local role service_role')
    const result = await fn(db)
    await db.exec('commit')
    return result
  }
  catch (e) {
    await db.exec('rollback')
    throw e
  }
}

/** Runs `fn` as the given user under RLS, inside a transaction that is rolled back on error. */
export async function asUser<T>(db: Db, userId: string | null, fn: (tx: Db) => Promise<T>): Promise<T> {
  await db.exec('begin')
  try {
    await db.query(`select set_config('request.jwt.claim.sub', $1, true)`, [userId ?? ''])
    await db.exec(`set local role ${userId ? 'authenticated' : 'anon'}`)
    const result = await fn(db)
    await db.exec('commit')
    return result
  }
  catch (e) {
    await db.exec('rollback')
    throw e
  }
}

/**
 * Like asUser, but with the claims of an OAuth access token issued to an AI app
 * (`client_id` set), as Supabase puts them in `request.jwt.claims`.
 */
export async function asAiClient<T>(db: Db, userId: string, clientId: string, fn: (tx: Db) => Promise<T>): Promise<T> {
  return asUser(db, userId, async (tx) => {
    await tx.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ sub: userId, role: 'authenticated', client_id: clientId })])
    return fn(tx)
  })
}

export async function rows<T = Record<string, unknown>>(db: Db, sql: string, params: unknown[] = []): Promise<T[]> {
  const res = await db.query<T>(sql, params)
  return res.rows
}
