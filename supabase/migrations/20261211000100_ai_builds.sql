-- "Build with AI", next iteration (docs/spec-ai-builds.md, B1–B24).
--
--   * profile_private: the private "About me" (B3). Profiles are readable by other people,
--     so this lives in its own owner-only table, never in a profiles column.
--   * ai_builds: a saved build (goal + research) the person can come back to (B5), linked
--     to the trail the AI or "Paste a list" created from it.
--   * ai_build_files: the files attached to a build (B2), registered here first; Storage
--     only accepts an upload whose path has a row (B8).
--   * transcribe_usage + take_transcribe_slot(): the dictation quota (B15).
--
-- AI tokens (client_id claim) read the person's own builds, files and "About me", and
-- link a build to a trail of theirs through link_ai_build (security definer). They never
-- insert, change or delete any of it: restrictive policies with ai_write_allowed(), as in
-- 20261210000400. No function here calls set_config, so the pinned list of four stays.
-- Hosted Supabase is not superuser: no extension, no per-function custom parameter.

-- ---------------------------------------------------------------------------
-- (1) Private "About me" (B3)
-- ---------------------------------------------------------------------------
create table public.profile_private (
  user_id     uuid primary key default auth.uid() references public.profiles (id) on delete cascade,
  about_me    text not null default '' check (char_length(about_me) <= 4000),
  updated_at  timestamptz not null default now()
);

alter table public.profile_private enable row level security;
revoke all on public.profile_private from anon;

create trigger profile_private_touch before update on public.profile_private
  for each row execute function public.touch_updated_at();

create policy "profile_private: owner reads" on public.profile_private
  for select to authenticated using (user_id = (select auth.uid()));
create policy "profile_private: owner inserts" on public.profile_private
  for insert to authenticated with check (user_id = (select auth.uid()));
create policy "profile_private: owner updates" on public.profile_private
  for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "profile_private: owner deletes" on public.profile_private
  for delete to authenticated using (user_id = (select auth.uid()));

create policy "profile_private: no direct AI insert" on public.profile_private
  as restrictive for insert to authenticated with check (public.ai_write_allowed());
create policy "profile_private: no direct AI update" on public.profile_private
  as restrictive for update to authenticated using (public.ai_write_allowed()) with check (public.ai_write_allowed());
create policy "profile_private: no direct AI delete" on public.profile_private
  as restrictive for delete to authenticated using (public.ai_write_allowed());

-- ---------------------------------------------------------------------------
-- (2) Saved builds (B5, B6, B11, B12)
-- ---------------------------------------------------------------------------
create table public.ai_builds (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  goal        text not null default '' check (char_length(goal) <= 500),
  research    text not null default '' check (char_length(research) <= 100000),
  -- Set only by link_ai_build. A deleted trail sets it back to null: the build is open again.
  track_id    uuid references public.tracks (id) on delete set null,
  linked_at   timestamptz,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index ai_builds_user_updated_idx on public.ai_builds (user_id, updated_at desc);
create index ai_builds_track_idx on public.ai_builds (track_id) where track_id is not null;

alter table public.ai_builds enable row level security;
revoke all on public.ai_builds from anon;
-- The person writes goal and research; the link only through link_ai_build.
revoke insert, update on public.ai_builds from authenticated;
grant insert (id, goal, research) on public.ai_builds to authenticated;
grant update (goal, research) on public.ai_builds to authenticated;

create trigger ai_builds_touch before update on public.ai_builds
  for each row execute function public.touch_updated_at();

-- At most 50 builds per account (B12). Serialized per person, so two tabs cannot pass it together.
create function public.enforce_ai_build_count()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform pg_advisory_xact_lock(hashtext('ai_builds:' || new.user_id::text));
  if (select count(*) from public.ai_builds where user_id = new.user_id) >= 50 then
    raise exception 'at most 50 builds per account' using errcode = '23514';
  end if;
  return new;
end;
$$;
revoke execute on function public.enforce_ai_build_count() from public, anon, authenticated;

create trigger ai_builds_count before insert on public.ai_builds
  for each row execute function public.enforce_ai_build_count();

create policy "ai_builds: owner reads" on public.ai_builds
  for select to authenticated using (user_id = (select auth.uid()));
create policy "ai_builds: owner inserts" on public.ai_builds
  for insert to authenticated with check (user_id = (select auth.uid()));
create policy "ai_builds: owner updates" on public.ai_builds
  for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "ai_builds: owner deletes" on public.ai_builds
  for delete to authenticated using (user_id = (select auth.uid()));

create policy "ai_builds: no direct AI insert" on public.ai_builds
  as restrictive for insert to authenticated with check (public.ai_write_allowed());
create policy "ai_builds: no direct AI update" on public.ai_builds
  as restrictive for update to authenticated using (public.ai_write_allowed()) with check (public.ai_write_allowed());
create policy "ai_builds: no direct AI delete" on public.ai_builds
  as restrictive for delete to authenticated using (public.ai_write_allowed());

-- ---------------------------------------------------------------------------
-- (3) Files of a build (B2, B8, B9)
-- ---------------------------------------------------------------------------
-- The storage path is fixed by the ids ({user}/{build}/{file id}), never by the file
-- name the person picked: nothing to sanitize, and no two files can collide.
create table public.ai_build_files (
  id            uuid primary key default gen_random_uuid(),
  build_id      uuid not null references public.ai_builds (id) on delete cascade,
  user_id       uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  name          text not null check (char_length(btrim(name)) between 1 and 200),
  mime_type     text not null check (mime_type in (
                  'image/png', 'image/jpeg', 'image/webp', 'image/gif',
                  'application/pdf', 'text/plain', 'text/markdown')),
  size_bytes    integer not null check (size_bytes between 1 and 10485760),
  storage_path  text not null unique,
  created_at    timestamptz not null default now(),
  constraint ai_build_files_path check (storage_path = user_id::text || '/' || build_id::text || '/' || id::text)
);
create index ai_build_files_build_idx on public.ai_build_files (build_id, created_at);

alter table public.ai_build_files enable row level security;
revoke all on public.ai_build_files from anon;
-- Registered once, never edited: a replaced file is a delete plus a new row.
revoke insert, update on public.ai_build_files from authenticated;
grant insert (id, build_id, name, mime_type, size_bytes, storage_path) on public.ai_build_files to authenticated;

-- At most 10 files per build. Locks the build row first, so two uploads cannot pass it together.
create function public.enforce_ai_build_file_count()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform 1 from public.ai_builds where id = new.build_id for update;
  if (select count(*) from public.ai_build_files where build_id = new.build_id) >= 10 then
    raise exception 'at most 10 files per build' using errcode = '23514';
  end if;
  return new;
end;
$$;
revoke execute on function public.enforce_ai_build_file_count() from public, anon, authenticated;

create trigger ai_build_files_count before insert on public.ai_build_files
  for each row execute function public.enforce_ai_build_file_count();

create policy "ai_build_files: owner reads" on public.ai_build_files
  for select to authenticated using (user_id = (select auth.uid()));
create policy "ai_build_files: owner registers into own build" on public.ai_build_files
  for insert to authenticated with check (
    user_id = (select auth.uid())
    and exists (select 1 from public.ai_builds b where b.id = build_id and b.user_id = (select auth.uid()))
  );
create policy "ai_build_files: owner deletes" on public.ai_build_files
  for delete to authenticated using (user_id = (select auth.uid()));

create policy "ai_build_files: no direct AI insert" on public.ai_build_files
  as restrictive for insert to authenticated with check (public.ai_write_allowed());
create policy "ai_build_files: no direct AI update" on public.ai_build_files
  as restrictive for update to authenticated using (public.ai_write_allowed()) with check (public.ai_write_allowed());
create policy "ai_build_files: no direct AI delete" on public.ai_build_files
  as restrictive for delete to authenticated using (public.ai_write_allowed());

-- Private bucket with the same type and size limits as the table.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('ai-build-files', 'ai-build-files', false, 10485760, array[
  'image/png', 'image/jpeg', 'image/webp', 'image/gif', 'application/pdf', 'text/plain', 'text/markdown'
])
on conflict (id) do nothing;

-- Upload only what is registered: the object's path must be a row of ai_build_files of this
-- person, so the 10-file, size and type limits of the table bound the bucket too.
create policy "ai build files: upload a registered file" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'ai-build-files'
    and (storage.foldername(objects.name))[1] = (select auth.uid())::text
    and exists (
      select 1 from public.ai_build_files f
      where f.storage_path = objects.name and f.user_id = (select auth.uid())
    )
  );

create policy "ai build files: read own files" on storage.objects
  for select to authenticated
  using (bucket_id = 'ai-build-files' and (storage.foldername(name))[1] = (select auth.uid())::text);

create policy "ai build files: delete own files" on storage.objects
  for delete to authenticated
  using (bucket_id = 'ai-build-files' and (storage.foldername(name))[1] = (select auth.uid())::text);

-- An AI token reads the files (and gets signed URLs for them) but never uploads, replaces or removes one.
create policy "ai build files: no AI token uploads" on storage.objects
  as restrictive for insert to authenticated
  with check (bucket_id <> 'ai-build-files' or (select auth.jwt() ->> 'client_id') is null);
create policy "ai build files: no AI token updates" on storage.objects
  as restrictive for update to authenticated
  using (bucket_id <> 'ai-build-files' or (select auth.jwt() ->> 'client_id') is null)
  with check (bucket_id <> 'ai-build-files' or (select auth.jwt() ->> 'client_id') is null);
create policy "ai build files: no AI token deletes" on storage.objects
  as restrictive for delete to authenticated
  using (bucket_id <> 'ai-build-files' or (select auth.jwt() ->> 'client_id') is null);

-- ---------------------------------------------------------------------------
-- (4) Linking a build to the trail made from it (B10, B13)
-- ---------------------------------------------------------------------------
-- The person (after "Paste a list") and an AI app (create_trail with build_id) both call
-- this. Security definer, so it writes past the restrictive AI policies without the
-- via_rpc flag; it checks both rows belong to the caller. A build already linked to
-- another trail that still exists is not moved.
create function public.link_ai_build(p_build uuid, p_track uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_current uuid;
begin
  if v_uid is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  if not exists (select 1 from public.tracks where id = p_track and owner_id = v_uid) then
    raise exception 'trail not found' using errcode = 'P0002';
  end if;
  select track_id into v_current from public.ai_builds where id = p_build and user_id = v_uid for update;
  if not found then
    raise exception 'build not found' using errcode = 'P0002';
  end if;
  if v_current is not null and v_current <> p_track then
    raise exception 'this build is already linked to another trail' using errcode = '22023';
  end if;
  if v_current is null then
    update public.ai_builds set track_id = p_track, linked_at = now() where id = p_build;
  end if;
end;
$$;

revoke execute on function public.link_ai_build(uuid, uuid) from public, anon;
grant execute on function public.link_ai_build(uuid, uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- (5) Dictation quota (B15)
-- ---------------------------------------------------------------------------
-- One row per person per hour. Nobody reads or writes it through the API; only
-- take_transcribe_slot does, as its owner.
create table public.transcribe_usage (
  user_id       uuid not null references public.profiles (id) on delete cascade,
  window_start  timestamptz not null,
  requests      integer not null default 0 check (requests >= 0),
  primary key (user_id, window_start)
);
create index transcribe_usage_window_idx on public.transcribe_usage (window_start);

alter table public.transcribe_usage enable row level security;
revoke all on public.transcribe_usage from anon, authenticated;

-- Takes one transcription from the caller's hourly quota (20) and from the app-wide one
-- (200, under the free Groq tier). true = go ahead. Atomic: the per-person row is
-- upserted with a guard, the app-wide count is serialized by an advisory lock.
create function public.take_transcribe_slot()
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_window timestamptz := date_trunc('hour', now());
  v_n integer;
begin
  if v_uid is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  if (select auth.jwt() ->> 'client_id') is not null then
    raise exception 'dictation is not available to AI apps' using errcode = '42501';
  end if;
  perform pg_advisory_xact_lock(hashtext('transcribe_usage'));
  delete from public.transcribe_usage where window_start < v_window - interval '1 day';
  if coalesce((select sum(requests) from public.transcribe_usage where window_start = v_window), 0) >= 200 then
    return false;
  end if;
  insert into public.transcribe_usage (user_id, window_start, requests)
  values (v_uid, v_window, 1)
  on conflict (user_id, window_start) do update
    set requests = public.transcribe_usage.requests + 1
    where public.transcribe_usage.requests < 20
  returning requests into v_n;
  return v_n is not null;
end;
$$;

revoke execute on function public.take_transcribe_slot() from public, anon;
grant execute on function public.take_transcribe_slot() to authenticated;
