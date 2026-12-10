-- Pretty trail URLs: /u/<handle>/<slug> (docs/spec-pretty-urls.md).
--
--   * tracks.slug, unique per owner, follows the title. Triggers set it on insert and on
--     a title change, so every existing write path (create_track, update_track, copy_track,
--     the app's own updates, AI tokens inside the RPCs) keeps working untouched. A client
--     cannot set it directly: the trigger overwrites whatever it sends.
--   * The previous slug and the previous handle are kept, so links already shared keep
--     resolving. Those history tables have RLS on and no policy: only the security
--     definer triggers and resolve_track touch them.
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
  -- Accents: decompose, then drop the combining marks (U+0300–U+036F).
  s := regexp_replace(normalize(coalesce(p_title, ''), NFD), '[̀-ͯ]', '', 'g');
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

-- The first free slug for a title among the owner's other trails ('edit' is reserved).
create function public.track_slug_for(p_owner uuid, p_title text, p_track uuid)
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
    if v_try <> 'edit' and not exists (
      select 1 from public.tracks t where t.owner_id = p_owner and t.slug = v_try and t.id <> p_track
    ) then
      return v_try;
    end if;
    v_n := v_n + 1;
    v_try := v_base || '-' || v_n;
  end loop;
end;
$$;

revoke execute on function public.track_slug_for(uuid, text, uuid) from public, anon, authenticated;

-- (2) The column, backfilled in creation order per owner. tracks_touch is off meanwhile
-- so the backfill does not move updated_at (lists are ordered by it).
alter table public.tracks add column slug text;

alter table public.tracks disable trigger tracks_touch;
do $$
declare
  r record;
begin
  for r in select id, owner_id, title from public.tracks order by created_at, id loop
    update public.tracks set slug = public.track_slug_for(r.owner_id, r.title, r.id) where id = r.id;
  end loop;
end;
$$;
alter table public.tracks enable trigger tracks_touch;

alter table public.tracks alter column slug set not null;
alter table public.tracks add constraint tracks_owner_slug_key unique (owner_id, slug);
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
create function public.set_track_slug()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' and new.owner_id = old.owner_id
    and (new.title = old.title or public.slugify(new.title) = public.slugify(old.title)) then
    new.slug := old.slug;
    return new;
  end if;

  new.slug := public.track_slug_for(new.owner_id, new.title, new.id);
  if tg_op = 'UPDATE' and new.slug <> old.slug then
    insert into public.track_slugs_old (owner_id, slug, track_id)
    values (old.owner_id, old.slug, old.id)
    on conflict (owner_id, slug) do update set track_id = excluded.track_id, created_at = now();
  end if;
  -- A slug in use wins over an old one.
  delete from public.track_slugs_old s where s.owner_id = new.owner_id and s.slug = new.slug;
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
-- its current address, or no row. Handles are stored lowercase (profiles check), so the
-- comparisons are on text and do not need the citext operators off the search path.
create function public.resolve_track(p_handle text, p_slug text)
returns table (track_id uuid, handle text, slug text)
language sql
stable
security definer
set search_path = ''
as $$
  with owner_hit as (
    select p.id from public.profiles p where p.handle::text = lower(p_handle)
    union all
    select h.profile_id from public.profile_handles_old h
    where h.handle::text = lower(p_handle)
      and not exists (select 1 from public.profiles c where c.handle::text = lower(p_handle))
  ),
  track_hit as (
    select t.id from owner_hit o join public.tracks t on t.owner_id = o.id and t.slug = lower(p_slug)
    union all
    select s.track_id from owner_hit o join public.track_slugs_old s on s.owner_id = o.id and s.slug = lower(p_slug)
    where not exists (select 1 from public.tracks c where c.owner_id = o.id and c.slug = lower(p_slug))
  )
  select t.id, p.handle::text, t.slug
  from track_hit h
  join public.tracks t on t.id = h.id
  join public.profiles p on p.id = t.owner_id
  where (t.visibility = 'public' and t.archived_at is null)
     or t.owner_id = (select auth.uid())
  limit 1;
$$;

revoke execute on function public.resolve_track(text, text) from public;
grant execute on function public.resolve_track(text, text) to anon, authenticated;
