-- Courses (docs/spec-courses.md, K1–K22): a course groups several of the owner's trails, in order.
--
--   * courses: title, goal, emoji, colour and visibility, like a trail. The same three
--     visibilities and the same reading rules: owner, friends (friends-only), anyone (public).
--   * course_tracks: the trails of a course, in order. Only the course owner's own trails
--     go in (K1, a trigger checks it), at most 30 (K7). Deleting a trail takes it out of
--     every course (cascade); deleting a course never touches its trails (K5, K6).
--   * Others see only the trails of a course they may see themselves (K2): the select policy
--     of course_tracks asks the trail's own RLS, so a private trail in a public course is
--     not even a row for anyone but the owner (no id, no title, no count).
--     Nor a gap: no API role reads course_tracks.position; course_trails() gives the order,
--     numbered 1..n over the rows the caller sees (K19).
--   * Pretty URL /u/<handle>/c/<slug> for public courses only, mirroring the trail slug
--     rules and history of 20261210000600 (K8): courses.slug by trigger, course_slugs_old,
--     resolve_course().
--   * save_course(): one atomic write of the course and its ordered trails. Security
--     invoker (RLS applies) and refuses AI tokens. AI tokens read courses like the person
--     but never write them: restrictive policies with ai_write_allowed(), as in
--     20261210000400 (K9). No function here calls set_config, so the pinned list of four stays.
-- Hosted Supabase is not superuser: no extension, no per-function custom parameter.

-- ---------------------------------------------------------------------------
-- (1) Tables
-- ---------------------------------------------------------------------------
create table public.courses (
  id          uuid primary key default gen_random_uuid(),
  owner_id    uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  title       text not null check (char_length(btrim(title)) between 1 and 80),
  goal        text check (char_length(goal) <= 280),
  emoji       text not null default '📚' check (char_length(emoji) between 1 and 8),
  color       public.track_color not null default 'violet',
  visibility  public.track_visibility not null default 'private',
  slug        text not null default '',
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index courses_owner_idx on public.courses (owner_id, updated_at desc);

create table public.course_tracks (
  course_id   uuid not null references public.courses (id) on delete cascade,
  track_id    uuid not null references public.tracks (id) on delete cascade,
  position    integer not null check (position >= 0),
  created_at  timestamptz not null default now(),
  primary key (course_id, track_id),
  -- One trail per place (K21). save_course deletes and then inserts 0..n-1, so no deferral is needed.
  constraint course_tracks_position_key unique (course_id, position)
);
create index course_tracks_track_idx on public.course_tracks (track_id);

create trigger courses_touch before update on public.courses
  for each row execute function public.touch_updated_at();

alter table public.courses enable row level security;
alter table public.course_tracks enable row level security;

-- The person writes the course's own fields; owner, slug and dates are the database's.
revoke all on public.courses from anon;
grant select on public.courses to anon;
revoke insert, update on public.courses from authenticated;
grant insert (title, goal, emoji, color, visibility) on public.courses to authenticated;
grant update (title, goal, emoji, color, visibility) on public.courses to authenticated;
-- course_tracks, column by column (K19, K21). Nobody reads the raw position: a gap in it
-- would tell a viewer that a trail they cannot see sits there. The order comes from
-- course_trails() below, numbered 1..n over the rows the caller sees. No update: the order
-- changes through save_course (delete and insert in one call).
revoke all on public.course_tracks from anon, authenticated;
grant select (course_id, track_id) on public.course_tracks to anon, authenticated;
grant insert (course_id, track_id, position) on public.course_tracks to authenticated;
grant delete on public.course_tracks to authenticated;

-- ---------------------------------------------------------------------------
-- (2) Limits and K1, in the database
-- ---------------------------------------------------------------------------
-- At most 50 courses per account (K7). Serialized per person, so two tabs cannot pass it together.
create function public.enforce_course_count()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform pg_advisory_xact_lock(hashtext('courses:' || new.owner_id::text));
  if (select count(*) from public.courses where owner_id = new.owner_id) >= 50 then
    raise exception 'at most 50 courses per account' using errcode = '23514';
  end if;
  return new;
end;
$$;
revoke execute on function public.enforce_course_count() from public, anon, authenticated;

create trigger courses_count before insert on public.courses
  for each row execute function public.enforce_course_count();

-- Only the course owner's own trails (K1), at most 30 per course (K7). Security definer: it
-- must read the trail's owner whatever the caller may see. It runs before RLS, so it first
-- answers anyone but the owner with one and the same error, before any other lookup or lock
-- (K20): a missing course, a foreign course, a full one, an own, foreign or missing trail all
-- look alike to them. Then it locks the course row, so two inserts cannot pass the cap together.
create function public.check_course_track()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me uuid := (select auth.uid());
  v_owner uuid;
begin
  select c.owner_id into v_owner from public.courses c where c.id = new.course_id;
  if v_owner is null or (v_me is not null and v_me <> v_owner) then
    raise exception 'not allowed to change this course' using errcode = '42501';
  end if;
  perform 1 from public.courses c where c.id = new.course_id for update;
  if not exists (select 1 from public.tracks t where t.id = new.track_id and t.owner_id = v_owner) then
    raise exception 'only the course owner''s own trails can go in a course' using errcode = '42501';
  end if;
  if (select count(*) from public.course_tracks where course_id = new.course_id) >= 30 then
    raise exception 'at most 30 trails per course' using errcode = '23514';
  end if;
  return new;
end;
$$;
revoke execute on function public.check_course_track() from public, anon, authenticated;

create trigger course_tracks_check before insert on public.course_tracks
  for each row execute function public.check_course_track();

-- ---------------------------------------------------------------------------
-- (3) Who sees what (K2)
-- ---------------------------------------------------------------------------
-- Written on the row itself, like tracks: INSERT ... RETURNING checks it against a row a
-- STABLE function's snapshot cannot see yet.
create policy "courses: visible per visibility" on public.courses
  for select to authenticated using (
    owner_id = (select auth.uid())
    or visibility = 'public'
    or (visibility = 'friends' and public.are_friends(owner_id, (select auth.uid())))
  );
create policy "courses: anon reads public ones" on public.courses
  for select to anon using (visibility = 'public');
create policy "courses: owner inserts" on public.courses
  for insert to authenticated with check (owner_id = (select auth.uid()));
create policy "courses: owner updates" on public.courses
  for update to authenticated using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
create policy "courses: owner deletes" on public.courses
  for delete to authenticated using (owner_id = (select auth.uid()));

-- A row of a course is visible when the course is (the courses policy above runs in the
-- subquery) and, for anyone but the owner, the trail itself is visible and not archived
-- (the tracks policies run in that subquery too: owner, public, friends, collaborators).
-- So a hidden trail is no row at all for others: nothing to count, nothing to name.
create policy "course_tracks: visible with the course and the trail" on public.course_tracks
  for select to authenticated using (
    exists (
      select 1 from public.courses c
      where c.id = course_id
        and (
          c.owner_id = (select auth.uid())
          or exists (select 1 from public.tracks t where t.id = track_id and t.archived_at is null)
        )
    )
  );
-- Signed out: the anon policies of courses (public) and tracks (public, not archived) decide.
-- (course_trails() below repeats these rules to number the rows; keep the two in step.)
create policy "course_tracks: anon reads public ones" on public.course_tracks
  for select to anon using (
    exists (select 1 from public.courses c where c.id = course_id)
    and exists (select 1 from public.tracks t where t.id = track_id)
  );
create policy "course_tracks: owner adds" on public.course_tracks
  for insert to authenticated with check (
    exists (select 1 from public.courses c where c.id = course_id and c.owner_id = (select auth.uid()))
  );
create policy "course_tracks: owner removes" on public.course_tracks
  for delete to authenticated using (
    exists (select 1 from public.courses c where c.id = course_id and c.owner_id = (select auth.uid()))
  );

-- The order of a course's trails as the caller sees them (K19): the same rows as the policies
-- above, numbered 1..n by the stored position, so a hidden trail leaves no gap. Security
-- definer because no API role may read the raw position; the visibility rules are therefore
-- spelled out here, the same as the course_tracks, courses and tracks policies (owner: every
-- row; others: a course they may see and a trail they may see, not archived: public, friends
-- of the owner, or an accepted collaborator; signed out: public and public). tests/db/
-- courses.test.ts compares this with a plain select for every kind of viewer.
create function public.course_trails(p_courses uuid[])
returns table (course_id uuid, track_id uuid, "position" integer)
language sql
stable
security definer
set search_path = ''
as $$
  select ct.course_id, ct.track_id,
    (row_number() over (partition by ct.course_id order by ct.position, ct.track_id))::integer
  from public.course_tracks ct
  join public.courses c on c.id = ct.course_id
  join public.tracks t on t.id = ct.track_id
  where ct.course_id = any (p_courses)
    and (
      c.owner_id = (select auth.uid())
      or (
        (c.visibility = 'public' or (c.visibility = 'friends' and public.are_friends(c.owner_id, (select auth.uid()))))
        and t.archived_at is null
        and (
          t.visibility = 'public'
          or (t.visibility = 'friends' and public.are_friends(t.owner_id, (select auth.uid())))
          or public.is_track_collaborator(t.id)
        )
      )
    )
  order by 1, 3;
$$;
revoke execute on function public.course_trails(uuid[]) from public;
grant execute on function public.course_trails(uuid[]) to anon, authenticated;

-- AI tokens read like the person and never write (K9).
create policy "courses: no direct AI insert" on public.courses
  as restrictive for insert to authenticated with check (public.ai_write_allowed());
create policy "courses: no direct AI update" on public.courses
  as restrictive for update to authenticated using (public.ai_write_allowed()) with check (public.ai_write_allowed());
create policy "courses: no direct AI delete" on public.courses
  as restrictive for delete to authenticated using (public.ai_write_allowed());
create policy "course_tracks: no direct AI insert" on public.course_tracks
  as restrictive for insert to authenticated with check (public.ai_write_allowed());
create policy "course_tracks: no direct AI update" on public.course_tracks
  as restrictive for update to authenticated using (public.ai_write_allowed()) with check (public.ai_write_allowed());
create policy "course_tracks: no direct AI delete" on public.course_tracks
  as restrictive for delete to authenticated using (public.ai_write_allowed());

-- ---------------------------------------------------------------------------
-- (4) Slugs (K8): the trail rules of 20261210000600, for courses
-- ---------------------------------------------------------------------------
-- A title with nothing usable (only emoji) gives 'curso' instead of the trails' 'trilha'.
-- shared/utils/course.ts has the same rule; tests/db/slug-parity.test.ts compares them.
create function public.course_slug_base(p_title text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case when public.slugify('x ' || coalesce(p_title, '')) = 'x' then 'curso' else public.slugify(p_title) end;
$$;

-- Only exposed (public) courses compete for a slug, among the owner's other public courses;
-- a hidden course keeps the plain title slug, which may repeat ('edit' is reserved).
create function public.course_slug_for(p_owner uuid, p_title text, p_course uuid, p_exposed boolean)
returns text
language plpgsql
stable
set search_path = ''
as $$
declare
  v_base text := public.course_slug_base(p_title);
  v_try text := v_base;
  v_n integer := 1;
begin
  loop
    if v_try <> 'edit' and (not p_exposed or not exists (
      select 1 from public.courses c
      where c.owner_id = p_owner and c.slug = v_try and c.id <> p_course and c.visibility = 'public'
    )) then
      return v_try;
    end if;
    v_n := v_n + 1;
    v_try := v_base || '-' || v_n;
  end loop;
end;
$$;
revoke execute on function public.course_slug_for(uuid, text, uuid, boolean) from public, anon, authenticated;

create unique index courses_owner_public_slug_key on public.courses (owner_id, slug) where visibility = 'public';
create index courses_owner_slug_idx on public.courses (owner_id, slug);

-- History of exposed slugs. No policies: only the trigger and resolve_course touch it.
create table public.course_slugs_old (
  owner_id    uuid not null references public.profiles (id) on delete cascade,
  slug        text not null,
  course_id   uuid not null references public.courses (id) on delete cascade,
  created_at  timestamptz not null default now(),
  primary key (owner_id, slug)
);
create index course_slugs_old_course_idx on public.course_slugs_old (course_id);
alter table public.course_slugs_old enable row level security;
revoke all on public.course_slugs_old from anon, authenticated;

create function public.set_course_slug()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_exposed boolean := new.visibility = 'public';
  v_was_exposed boolean;
begin
  if tg_op = 'UPDATE' then
    v_was_exposed := old.visibility = 'public';
    if new.owner_id = old.owner_id and v_exposed = v_was_exposed
      and (new.title = old.title or public.course_slug_base(new.title) = public.course_slug_base(old.title)) then
      new.slug := old.slug;
      return new;
    end if;
  end if;

  -- An exposed slug is picked under the owner's lock (the one courses_count takes), so two
  -- tabs publishing at once cannot both pick the same free slug (K22). The unique index
  -- stays as the last word; the app shows its 23505 as course.errorSlugTaken.
  if v_exposed then
    perform pg_advisory_xact_lock(hashtext('courses:' || new.owner_id::text));
  end if;
  new.slug := public.course_slug_for(new.owner_id, new.title, new.id, v_exposed);
  if tg_op = 'UPDATE' and v_was_exposed and new.slug <> old.slug then
    insert into public.course_slugs_old (owner_id, slug, course_id)
    values (old.owner_id, old.slug, old.id)
    on conflict (owner_id, slug) do update set course_id = excluded.course_id, created_at = now();
  end if;
  if v_exposed then
    delete from public.course_slugs_old s where s.owner_id = new.owner_id and s.slug = new.slug;
  end if;
  return new;
end;
$$;
revoke execute on function public.set_course_slug() from public, anon, authenticated;

create trigger courses_slug before insert or update on public.courses
  for each row execute function public.set_course_slug();

alter table public.courses add constraint courses_slug_format check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$');

-- Current or old handle, current or old slug; the course id and its current address, or no
-- row. Public courses for anyone; any other only for its owner (friends use /courses/<id>).
-- Same order as resolve_track: exposed course, then history, then the caller's own hidden one.
do $do$
declare
  v_ext text;
begin
  select n.nspname into strict v_ext
  from pg_extension e join pg_namespace n on n.oid = e.extnamespace
  where e.extname = 'citext';

  execute format($fn$
create function public.resolve_course(p_handle text, p_slug text)
returns table (course_id uuid, handle text, slug text)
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
  course_hit as (
    select c.id, 1 as rank, c.created_at
    from owner_hit o join public.courses c on c.owner_id = o.id and c.slug = lower(p_slug)
    where c.visibility = 'public'
    union all
    select c.id, 2, c.created_at
    from owner_hit o
    join public.course_slugs_old s on s.owner_id = o.id and s.slug = lower(p_slug)
    join public.courses c on c.id = s.course_id
    where c.visibility = 'public' or c.owner_id = (select auth.uid())
    union all
    select c.id, 3, c.created_at
    from owner_hit o join public.courses c on c.owner_id = o.id and c.slug = lower(p_slug)
    where c.owner_id = (select auth.uid())
  )
  select c.id, p.handle::text, c.slug
  from course_hit h
  join public.courses c on c.id = h.id
  join public.profiles p on p.id = c.owner_id
  order by h.rank, h.created_at, h.id
  limit 1;
$$;
$fn$, v_ext);
end;
$do$;

revoke execute on function public.resolve_course(text, text) from public;
grant execute on function public.resolve_course(text, text) to anon, authenticated;

-- A visitor may read the profile of someone with a public course too (the course page and
-- its preview card show the owner), with the same columns as for public trails.
create policy "profiles: anon reads owners of public courses" on public.profiles
  for select to anon using (
    exists (select 1 from public.courses c where c.owner_id = profiles.id and c.visibility = 'public')
  );

-- ---------------------------------------------------------------------------
-- (5) save_course: the course and its ordered trails in one write
-- ---------------------------------------------------------------------------
-- payload: { title, goal, emoji, color, visibility, track_ids: [uuid, ...] } (track_ids in
-- order). p_course null creates; otherwise updates one of the caller's courses and replaces
-- its trails. Security invoker: every write passes RLS, the K1 trigger and the caps. AI
-- tokens are refused here and by the restrictive policies.
create function public.save_course(p_course uuid, payload jsonb)
returns uuid
language plpgsql
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_id uuid;
  v_ids uuid[];
begin
  if v_uid is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  if (select auth.jwt() ->> 'client_id') is not null then
    raise exception 'AI apps cannot change courses' using errcode = '42501';
  end if;
  if jsonb_typeof(payload) is distinct from 'object' or jsonb_typeof(payload -> 'track_ids') is distinct from 'array' then
    raise exception 'payload must be an object with a track_ids array' using errcode = '22023';
  end if;
  v_ids := array(select (x)::uuid from jsonb_array_elements_text(payload -> 'track_ids') as x);
  if cardinality(v_ids) > 30 then
    raise exception 'at most 30 trails per course' using errcode = '23514';
  end if;
  if (select count(distinct x) from unnest(v_ids) as x) <> cardinality(v_ids) then
    raise exception 'a trail can be in a course only once' using errcode = '22023';
  end if;

  if p_course is null then
    insert into public.courses (title, goal, emoji, color, visibility)
    values (
      btrim(coalesce(payload ->> 'title', '')),
      nullif(btrim(coalesce(payload ->> 'goal', '')), ''),
      coalesce(nullif(btrim(coalesce(payload ->> 'emoji', '')), ''), '📚'),
      coalesce((payload ->> 'color')::public.track_color, 'violet'),
      coalesce((payload ->> 'visibility')::public.track_visibility, 'private')
    )
    returning id into v_id;
  else
    update public.courses set
      title = btrim(coalesce(payload ->> 'title', '')),
      goal = nullif(btrim(coalesce(payload ->> 'goal', '')), ''),
      emoji = coalesce(nullif(btrim(coalesce(payload ->> 'emoji', '')), ''), '📚'),
      color = coalesce((payload ->> 'color')::public.track_color, 'violet'),
      visibility = coalesce((payload ->> 'visibility')::public.track_visibility, 'private')
    where id = p_course and owner_id = v_uid
    returning id into v_id;
    if v_id is null then
      raise exception 'course not found' using errcode = 'P0002';
    end if;
    delete from public.course_tracks where course_id = v_id;
  end if;

  insert into public.course_tracks (course_id, track_id, position)
  select v_id, u.x, (u.ord - 1)::integer from unnest(v_ids) with ordinality as u(x, ord);
  return v_id;
end;
$$;

revoke execute on function public.save_course(uuid, jsonb) from public, anon;
grant execute on function public.save_course(uuid, jsonb) to authenticated;
