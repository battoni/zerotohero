-- Milestones with content (docs/spec-ai-trails.md, feature 1; decisions D1 and D2).
--
--   * milestones.notes (Markdown, 1 to 4000 characters), milestones.practice ("How to
--     practice", 1 to 500) and milestones.done_when ("Done when", 1 to 500). All nullable;
--     the RPCs trim them and store blank as null.
--   * milestones.resources: a jsonb array of at most 10 links, in display order, each
--     exactly { title, url, kind, cost }. A column instead of a milestone_resources table:
--     it rides on the milestone's row, so its RLS, the restrictive AI-token policies, the
--     whole-list RPCs, copy_track and the cascade all hold without a second set of
--     policies, and a strict CHECK (milestone_resources_valid) keeps the shape honest.
--     See "Implementation notes" in docs/spec-ai-trails.md.
--   * create_track and update_track accept the four fields per milestone. Bodies are the
--     latest definitions (20261210000700_share_text.sql) with only the content lines added:
--     the zth.via_rpc flag, the phase check and every other check stay as they were.
--     update_track keeps a kept milestone's value when its payload has no such key, so an
--     older client (or a caller that does not know the fields) never wipes them.
--   * copy_track copies them: the content is what makes a trail useful as a template.
--   * Anonymous read: milestones has column-level grants for anon (20261210000200), so
--     the four columns are granted here; the "anon reads those of public trails" policy
--     already limits the rows.

create function public.milestone_resources_valid(p jsonb)
returns boolean
language plpgsql
immutable
set search_path = ''
as $$
declare
  r jsonb;
begin
  if p is null or jsonb_typeof(p) <> 'array' or jsonb_array_length(p) > 10 then
    return false;
  end if;
  for r in select value from jsonb_array_elements(p) loop
    if jsonb_typeof(r) <> 'object' then
      return false;
    end if;
    if exists (select 1 from jsonb_object_keys(r) k where k not in ('title', 'url', 'kind', 'cost')) then
      return false;
    end if;
    if jsonb_typeof(r -> 'title') is distinct from 'string'
      or jsonb_typeof(r -> 'url') is distinct from 'string'
      or jsonb_typeof(r -> 'kind') is distinct from 'string'
      or jsonb_typeof(r -> 'cost') is distinct from 'string' then
      return false;
    end if;
    if btrim(r ->> 'title', E' \t\r\n') = '' or char_length(r ->> 'title') > 120 then
      return false;
    end if;
    -- https only, a host, no whitespace or control characters.
    if char_length(r ->> 'url') > 2048
      or (r ->> 'url') !~ '^https://[^][:space:][:cntrl:]/?#@]+([/?#][^[:space:][:cntrl:]]*)?$' then
      return false;
    end if;
    if (r ->> 'kind') not in ('article', 'video', 'course', 'book', 'repo', 'docs', 'certification', 'community', 'tool') then
      return false;
    end if;
    if (r ->> 'cost') not in ('free', 'paid', 'freemium') then
      return false;
    end if;
  end loop;
  return true;
end;
$$;

alter table public.milestones
  add column notes text
    constraint milestones_notes_length check (char_length(notes) between 1 and 4000),
  add column practice text
    constraint milestones_practice_length check (char_length(practice) between 1 and 500),
  add column done_when text
    constraint milestones_done_when_length check (char_length(done_when) between 1 and 500),
  add column resources jsonb not null default '[]'::jsonb
    constraint milestones_resources_valid check (public.milestone_resources_valid(resources));

grant select (notes, practice, done_when, resources) on public.milestones to anon;

create or replace function public.create_track(payload jsonb)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_track uuid;
  v_phase uuid;
  v_p jsonb;
  v_m jsonb;
  v_pi integer := 0;
  v_mi integer;
begin
  -- Lets the restrictive policies tell this call from a direct write (ai_write_allowed).
  perform set_config('zth.via_rpc', 'on', true);
  if jsonb_array_length(coalesce(payload -> 'phases', '[]'::jsonb)) = 0 then
    raise exception 'a trail needs at least one phase' using errcode = '22023';
  end if;

  insert into public.tracks (title, goal, share_text, emoji, color, target_date, visibility)
  values (
    payload ->> 'title',
    nullif(payload ->> 'goal', ''),
    nullif(btrim(payload ->> 'share_text'), ''),
    coalesce(nullif(payload ->> 'emoji', ''), '🎯'),
    coalesce((payload ->> 'color')::public.track_color, 'violet'),
    nullif(payload ->> 'target_date', '')::date,
    coalesce((payload ->> 'visibility')::public.track_visibility, 'private')
  )
  returning id into v_track;

  for v_p in select * from jsonb_array_elements(payload -> 'phases') loop
    insert into public.phases (track_id, title, position)
    values (v_track, v_p ->> 'title', v_pi)
    returning id into v_phase;
    v_pi := v_pi + 1;
    v_mi := 0;
    for v_m in select * from jsonb_array_elements(coalesce(v_p -> 'milestones', '[]'::jsonb)) loop
      insert into public.milestones (
        track_id, phase_id, title, tag, due_date, completed_at, position,
        notes, practice, done_when, resources
      )
      values (
        v_track, v_phase, v_m ->> 'title', nullif(v_m ->> 'tag', ''),
        nullif(v_m ->> 'due_date', '')::date, nullif(v_m ->> 'completed_at', '')::timestamptz, v_mi,
        nullif(btrim(v_m ->> 'notes', E' \t\r\n'), ''),
        nullif(btrim(v_m ->> 'practice', E' \t\r\n'), ''),
        nullif(btrim(v_m ->> 'done_when', E' \t\r\n'), ''),
        coalesce(nullif(v_m -> 'resources', 'null'::jsonb), '[]'::jsonb)
      );
      v_mi := v_mi + 1;
    end loop;
  end loop;

  perform public.record_track_completed(v_track);

  perform set_config('zth.via_rpc', '', true);

  return v_track;
end;
$$;

create or replace function public.update_track(p_id uuid, payload jsonb)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_p jsonb;
  v_m jsonb;
  v_phase uuid;
  v_pi integer := 0;
  v_mi integer;
  v_keep_phases uuid[] := '{}';
  v_keep_ms uuid[] := '{}';
begin
  -- Lets the restrictive policies tell this call from a direct write (ai_write_allowed).
  perform set_config('zth.via_rpc', 'on', true);
  if jsonb_array_length(coalesce(payload -> 'phases', '[]'::jsonb)) = 0 then
    raise exception 'a trail needs at least one phase' using errcode = '22023';
  end if;

  update public.tracks set
    title = payload ->> 'title',
    goal = nullif(payload ->> 'goal', ''),
    -- Absent key: keep it. Present (null or blank clears it): set it.
    share_text = case when payload ? 'share_text' then nullif(btrim(payload ->> 'share_text'), '') else share_text end,
    emoji = coalesce(nullif(payload ->> 'emoji', ''), '🎯'),
    color = coalesce((payload ->> 'color')::public.track_color, color),
    target_date = nullif(payload ->> 'target_date', '')::date,
    visibility = coalesce((payload ->> 'visibility')::public.track_visibility, visibility)
  where id = p_id;
  if not found then
    raise exception 'trail not found' using errcode = 'P0002';
  end if;

  -- Collect the ids the payload keeps; everything else in the trail is removed.
  select coalesce(array_agg((p ->> 'id')::uuid), '{}') into v_keep_phases
    from jsonb_array_elements(payload -> 'phases') p where p ? 'id' and p ->> 'id' <> '';
  select coalesce(array_agg((m ->> 'id')::uuid), '{}') into v_keep_ms
    from jsonb_array_elements(payload -> 'phases') p,
         jsonb_array_elements(coalesce(p -> 'milestones', '[]'::jsonb)) m
    where m ? 'id' and m ->> 'id' <> '';

  delete from public.milestones where track_id = p_id and not (id = any (v_keep_ms));

  for v_p in select * from jsonb_array_elements(payload -> 'phases') loop
    if v_p ? 'id' and v_p ->> 'id' <> '' then
      v_phase := (v_p ->> 'id')::uuid;
      update public.phases set title = v_p ->> 'title', position = v_pi
        where id = v_phase and track_id = p_id;
      if not found then
        raise exception 'phase % does not belong to this trail', v_phase using errcode = '22023';
      end if;
    else
      insert into public.phases (track_id, title, position)
      values (p_id, v_p ->> 'title', v_pi)
      returning id into v_phase;
      v_keep_phases := v_keep_phases || v_phase;
    end if;
    v_pi := v_pi + 1;
    v_mi := 0;

    for v_m in select * from jsonb_array_elements(coalesce(v_p -> 'milestones', '[]'::jsonb)) loop
      if v_m ? 'id' and v_m ->> 'id' <> '' then
        update public.milestones set
          phase_id = v_phase,
          title = v_m ->> 'title',
          tag = nullif(v_m ->> 'tag', ''),
          due_date = nullif(v_m ->> 'due_date', '')::date,
          position = v_mi,
          -- Content: absent key keeps it; present (null or blank clears it) sets it.
          notes = case when v_m ? 'notes' then nullif(btrim(v_m ->> 'notes', E' \t\r\n'), '') else notes end,
          practice = case when v_m ? 'practice' then nullif(btrim(v_m ->> 'practice', E' \t\r\n'), '') else practice end,
          done_when = case when v_m ? 'done_when' then nullif(btrim(v_m ->> 'done_when', E' \t\r\n'), '') else done_when end,
          resources = case when v_m ? 'resources' then coalesce(nullif(v_m -> 'resources', 'null'::jsonb), '[]'::jsonb) else resources end
        where id = (v_m ->> 'id')::uuid and track_id = p_id;
        if not found then
          raise exception 'milestone does not belong to this trail' using errcode = '22023';
        end if;
      else
        insert into public.milestones (
          track_id, phase_id, title, tag, due_date, completed_at, position,
          notes, practice, done_when, resources
        )
        values (
          p_id, v_phase, v_m ->> 'title', nullif(v_m ->> 'tag', ''),
          nullif(v_m ->> 'due_date', '')::date, nullif(v_m ->> 'completed_at', '')::timestamptz, v_mi,
          nullif(btrim(v_m ->> 'notes', E' \t\r\n'), ''),
          nullif(btrim(v_m ->> 'practice', E' \t\r\n'), ''),
          nullif(btrim(v_m ->> 'done_when', E' \t\r\n'), ''),
          coalesce(nullif(v_m -> 'resources', 'null'::jsonb), '[]'::jsonb)
        );
      end if;
      v_mi := v_mi + 1;
    end loop;
  end loop;

  delete from public.phases where track_id = p_id and not (id = any (v_keep_phases));
  perform set_config('zth.via_rpc', '', true);
end;
$$;

-- copy_track: latest body (20261210000700_share_text.sql) with the milestone content copied.
create or replace function public.copy_track(source uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me uuid := (select auth.uid());
  v_new uuid;
  v_phase record;
  v_new_phase uuid;
  v_first boolean;
begin
  if v_me is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;
  if not public.can_view_track(source) then
    raise exception 'trail not found' using errcode = 'P0002';
  end if;

  v_first := not exists (select 1 from public.tracks where owner_id = v_me and source_track_id = source);

  insert into public.tracks (owner_id, title, goal, share_text, emoji, color, target_date, visibility, source_track_id)
  select v_me, t.title, t.goal, t.share_text, t.emoji, t.color, null, 'private', t.id
    from public.tracks t where t.id = source
  returning id into v_new;

  for v_phase in select * from public.phases where track_id = source order by position loop
    insert into public.phases (track_id, title, position)
    values (v_new, v_phase.title, v_phase.position)
    returning id into v_new_phase;

    insert into public.milestones (track_id, phase_id, title, tag, position, notes, practice, done_when, resources)
    select v_new, v_new_phase, m.title, m.tag, m.position, m.notes, m.practice, m.done_when, m.resources
      from public.milestones m where m.phase_id = v_phase.id;
  end loop;

  if v_first then
    update public.tracks set copies_count = copies_count + 1 where id = source;
  end if;
  return v_new;
end;
$$;
