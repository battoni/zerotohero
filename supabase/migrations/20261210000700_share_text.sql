-- Share text: what a link preview shows under the trail's title (docs/spec-previews.md,
-- "Texto do cartão"). Separate from the goal; the preview falls back to the goal and then
-- to the progress line when it is empty.
--
--   * tracks.share_text, null or 1 to 200 characters. The RPCs trim it and store an
--     empty string as null.
--   * create_track and update_track accept it. Bodies are the latest definitions
--     (20261210000400_ai_token_guard.sql) with only the share_text lines added: the
--     zth.via_rpc flag, the phase check and every other check stay as they were.
--     update_track keeps the current value when the payload has no share_text key, so an
--     older client (or a caller that does not know the field) never wipes it.
--   * copy_track copies it with the goal: a template's share text is a sensible start,
--     and the copy is private, so it shows nowhere until the new owner makes it public.
--   * Anonymous read: tracks has no column-level grant for anon (the table-level select
--     Supabase grants by default stays), so the "anon reads public ones" policy already
--     covers the new column. Nothing to grant.

alter table public.tracks add column share_text text
  constraint tracks_share_text_length check (char_length(share_text) between 1 and 200);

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
      insert into public.milestones (track_id, phase_id, title, tag, due_date, completed_at, position)
      values (
        v_track, v_phase, v_m ->> 'title', nullif(v_m ->> 'tag', ''),
        nullif(v_m ->> 'due_date', '')::date, nullif(v_m ->> 'completed_at', '')::timestamptz, v_mi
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
          position = v_mi
        where id = (v_m ->> 'id')::uuid and track_id = p_id;
        if not found then
          raise exception 'milestone does not belong to this trail' using errcode = '22023';
        end if;
      else
        insert into public.milestones (track_id, phase_id, title, tag, due_date, completed_at, position)
        values (
          p_id, v_phase, v_m ->> 'title', nullif(v_m ->> 'tag', ''),
          nullif(v_m ->> 'due_date', '')::date, nullif(v_m ->> 'completed_at', '')::timestamptz, v_mi
        );
      end if;
      v_mi := v_mi + 1;
    end loop;
  end loop;

  delete from public.phases where track_id = p_id and not (id = any (v_keep_phases));
  perform set_config('zth.via_rpc', '', true);
end;
$$;

-- copy_track: latest body (20260917000700_security_recheck.sql) with share_text copied.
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

    insert into public.milestones (track_id, phase_id, title, tag, position)
    select v_new, v_new_phase, m.title, m.tag, m.position
      from public.milestones m where m.phase_id = v_phase.id;
  end loop;

  if v_first then
    update public.tracks set copies_count = copies_count + 1 where id = source;
  end if;
  return v_new;
end;
$$;
