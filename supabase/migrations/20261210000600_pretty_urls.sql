-- Pretty trail URLs: /u/<handle>/<slug> (docs/spec-pretty-urls.md).
--
--   * tracks.slug follows the title. A trigger sets it on insert and whenever the title's
--     slug or the trail's exposure (public and not archived) changes, so every existing
--     write path (create_track, update_track, copy_track, the app's own updates, archiving,
--     AI tokens inside the RPCs) keeps working untouched. A client cannot set it directly:
--     the trigger overwrites whatever it sends.
--   * Only exposed trails (public, not archived) compete for a slug: unique per owner among
--     them, with -2, -3... on a collision. A hidden trail keeps the plain title slug, which
--     may repeat, so a public trail's address never depends on, and never reveals, a
--     hidden one (U4).
--   * The previous slug of an exposed trail and the previous handle are kept, so links
--     already shared keep resolving. A slug that was never exposed is not kept. Those
--     history tables have RLS on and no policy: only the security definer triggers and
--     resolve_track touch them.
--   * resolve_track(handle, slug) answers only for a trail the caller may open by pretty
--     URL: a public, non-archived one, or the caller's own (decision U5: only public
--     trails get a pretty URL; friends use /tracks/<id>).
-- Plain SQL only: no new extension (no unaccent) and no custom setting on a function,
-- which hosted Supabase refuses.

-- (1) Slug rules. Same as shared/utils/slug.ts; tests/db/slug-parity.test.ts compares them.
create function public.slugify(p_title text)
returns text
language plpgsql
immutable
set search_path = ''
as $$
declare
  s text;
  v_head text;
  v_pos integer;
begin
  -- Accents: decompose, then drop the combining marks (U+0300–U+036F, as regex escapes).
  s := regexp_replace(normalize(coalesce(p_title, ''), NFD), '[\u0300-\u036f]', '', 'g');
  -- Letters that do not decompose.
  s := replace(replace(replace(replace(replace(replace(replace(replace(s, 'ß', 'ss'), 'æ', 'ae'), 'Æ', 'ae'), 'œ', 'oe'), 'Œ', 'oe'), 'ø', 'o'), 'Ø', 'o'), 'ł', 'l');
  s := replace(replace(replace(replace(replace(replace(replace(replace(s, 'Ł', 'l'), 'đ', 'd'), 'Đ', 'd'), 'ð', 'd'), 'Ð', 'd'), 'þ', 'th'), 'Þ', 'th'), 'ı', 'i');
  -- ASCII-only lowercase: independent of the database collation.
  s := translate(s, 'ABCDEFGHIJKLMNOPQRSTUVWXYZ', 'abcdefghijklmnopqrstuvwxyz');
  s := regexp_replace(s, '[^a-z0-9]+', '-', 'g');
  s := regexp_replace(s, '^-+|-+$', '', 'g');
  if char_length(s) > 60 then
    v_head := left(s, 61);
    v_pos := strpos(reverse(v_head), '-');
    -- Position of the last '-' in v_head (1-based), 0 when there is none.
    v_pos := case when v_pos > 0 then char_length(v_head) - v_pos + 1 else 0 end;
    s := case when v_pos > 1 then left(v_head, v_pos - 1) else left(s, 60) end;
    s := regexp_replace(s, '-+$', '');
  end if;
  return coalesce(nullif(s, ''), 'trilha');
end;
$$;

-- The slug for a title ('edit' is reserved). An exposed trail (public, not archived) gets
-- the first one free among the owner's OTHER exposed trails; a hidden trail gets the plain
-- title slug, which may repeat. Hidden trails never count, so they cannot push a public
-- trail to a suffix.
create function public.track_slug_for(p_owner uuid, p_title text, p_track uuid, p_exposed boolean)
returns text
language plpgsql
stable
set search_path = ''
as $$
declare
  v_base text := public.slugify(p_title);
  v_try text := v_base;
  v_n integer := 1;
begin
  loop
    if v_try <> 'edit' and (not p_exposed or not exists (
      select 1 from public.tracks t
      where t.owner_id = p_owner and t.slug = v_try and t.id <> p_track
        and t.visibility = 'public' and t.archived_at is null
    )) then
      return v_try;
    end if;
    v_n := v_n + 1;
    v_try := v_base || '-' || v_n;
  end loop;
end;
$$;

revoke execute on function public.track_slug_for(uuid, text, uuid, boolean) from public, anon, authenticated;

-- (2) The column, backfilled in creation order per owner. tracks_touch is off meanwhile
-- so the backfill does not move updated_at (lists are ordered by it).
alter table public.tracks add column slug text;

alter table public.tracks disable trigger tracks_touch;
do $$
declare
  r record;
begin
  for r in select id, owner_id, title, visibility = 'public' and archived_at is null as exposed
           from public.tracks order by created_at, id loop
    update public.tracks set slug = public.track_slug_for(r.owner_id, r.title, r.id, r.exposed) where id = r.id;
  end loop;
end;
$$;
alter table public.tracks enable trigger tracks_touch;

alter table public.tracks alter column slug set not null;
-- Unique only among exposed trails; the plain index serves resolve_track for the rest.
create unique index tracks_owner_public_slug_key on public.tracks (owner_id, slug)
  where visibility = 'public' and archived_at is null;
create index tracks_owner_slug_idx on public.tracks (owner_id, slug);
alter table public.tracks add constraint tracks_slug_format check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$');

-- (3) History of slugs and handles. No policies: nobody reads or writes them directly.
create table public.track_slugs_old (
  owner_id    uuid not null references public.profiles (id) on delete cascade,
  slug        text not null,
  track_id    uuid not null references public.tracks (id) on delete cascade,
  created_at  timestamptz not null default now(),
  primary key (owner_id, slug)
);
create index track_slugs_old_track_idx on public.track_slugs_old (track_id);
alter table public.track_slugs_old enable row level security;
revoke all on public.track_slugs_old from anon, authenticated;

create table public.profile_handles_old (
  handle      citext primary key,
  profile_id  uuid not null references public.profiles (id) on delete cascade,
  created_at  timestamptz not null default now()
);
create index profile_handles_old_profile_idx on public.profile_handles_old (profile_id);
alter table public.profile_handles_old enable row level security;
revoke all on public.profile_handles_old from anon, authenticated;

-- (4) Slug trigger. Security definer: it must read all of the owner's slugs and write
-- the history table, which has no write policy (AI tokens included, inside update_track).
-- The slug is recomputed when the title's slug, the owner or the exposure changes; a
-- trail that becomes exposed may take a suffix then, against exposed trails only.
create function public.set_track_slug()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_exposed boolean := new.visibility = 'public' and new.archived_at is null;
  v_was_exposed boolean;
begin
  if tg_op = 'UPDATE' then
    v_was_exposed := old.visibility = 'public' and old.archived_at is null;
    if new.owner_id = old.owner_id and v_exposed = v_was_exposed
      and (new.title = old.title or public.slugify(new.title) = public.slugify(old.title)) then
      new.slug := old.slug;
      return new;
    end if;
  end if;

  new.slug := public.track_slug_for(new.owner_id, new.title, new.id, v_exposed);
  -- Only a slug that was out in the open is worth keeping: one used while hidden was never
  -- a working link for anyone else, and keeping it would let it resolve later.
  if tg_op = 'UPDATE' and v_was_exposed and new.slug <> old.slug then
    insert into public.track_slugs_old (owner_id, slug, track_id)
    values (old.owner_id, old.slug, old.id)
    on conflict (owner_id, slug) do update set track_id = excluded.track_id, created_at = now();
  end if;
  -- An exposed slug in use wins over an old one. A hidden trail does not take it over, so
  -- creating a hidden trail never breaks (and so never reveals itself through) an old link.
  if v_exposed then
    delete from public.track_slugs_old s where s.owner_id = new.owner_id and s.slug = new.slug;
  end if;
  return new;
end;
$$;

revoke execute on function public.set_track_slug() from public, anon, authenticated;

create trigger tracks_slug before insert or update on public.tracks
  for each row execute function public.set_track_slug();

-- (5) Handle trigger: the previous handle keeps pointing here until someone takes it.
create function public.record_profile_handle()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' and new.handle::text <> old.handle::text then
    insert into public.profile_handles_old (handle, profile_id)
    values (old.handle, old.id)
    on conflict (handle) do update set profile_id = excluded.profile_id, created_at = now();
  end if;
  delete from public.profile_handles_old h where h.handle::text = new.handle::text;
  return new;
end;
$$;

revoke execute on function public.record_profile_handle() from public, anon, authenticated;

create trigger profiles_handle_history after insert or update of handle on public.profiles
  for each row execute function public.record_profile_handle();

-- (6) Resolution. Current or old handle, current or old slug; returns the trail id and
-- its current address, or no row. In order: the owner's exposed trail with that slug, then
-- the slug history (if the trail it points to is exposed or the caller's), then the
-- caller's own hidden trail with that slug. A hidden trail of someone else never matches
-- nor shadows anything, so the answer is the same as if it did not exist (U4).
-- Handles are compared as citext, with the extension's operator named by schema (the
-- function's search_path is empty), so the profiles and history unique indexes are used.
-- The schema is looked up rather than written down: it differs between installs.
do $do$
declare
  v_ext text;
begin
  select n.nspname into strict v_ext
  from pg_extension e join pg_namespace n on n.oid = e.extnamespace
  where e.extname = 'citext';

  execute format($fn$
create function public.resolve_track(p_handle text, p_slug text)
returns table (track_id uuid, handle text, slug text)
language sql
stable
security definer
set search_path = ''
as $$
  with owner_hit as (
    select p.id from public.profiles p where p.handle operator(%1$I.=) p_handle::%1$I.citext
    union all
    select h.profile_id from public.profile_handles_old h
    where h.handle operator(%1$I.=) p_handle::%1$I.citext
      and not exists (select 1 from public.profiles c where c.handle operator(%1$I.=) p_handle::%1$I.citext)
  ),
  track_hit as (
    select t.id, 1 as rank, t.created_at
    from owner_hit o join public.tracks t on t.owner_id = o.id and t.slug = lower(p_slug)
    where t.visibility = 'public' and t.archived_at is null
    union all
    select t.id, 2, t.created_at
    from owner_hit o
    join public.track_slugs_old s on s.owner_id = o.id and s.slug = lower(p_slug)
    join public.tracks t on t.id = s.track_id
    where (t.visibility = 'public' and t.archived_at is null) or t.owner_id = (select auth.uid())
    union all
    select t.id, 3, t.created_at
    from owner_hit o join public.tracks t on t.owner_id = o.id and t.slug = lower(p_slug)
    where t.owner_id = (select auth.uid())
  )
  select t.id, p.handle::text, t.slug
  from track_hit h
  join public.tracks t on t.id = h.id
  join public.profiles p on p.id = t.owner_id
  order by h.rank, h.created_at, h.id
  limit 1;
$$;
$fn$, v_ext);
end;
$do$;

revoke execute on function public.resolve_track(text, text) from public;
grant execute on function public.resolve_track(text, text) to anon, authenticated;
