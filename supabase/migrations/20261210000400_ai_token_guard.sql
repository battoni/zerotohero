-- "Never delete" for AI apps, enforced in the database (docs/spec-mcp.md, M3).
--
-- An OAuth access token issued to an AI app is an ordinary `authenticated` JWT that
-- also carries a `client_id` claim. Nothing stops that app from skipping /mcp and
-- calling PostgREST or Storage directly with the publishable key and its token, so
-- the rule cannot live only in the Node endpoint.
--
-- The rule here:
--   * a token without `client_id` (the person's own app session) writes as before;
--   * a token with `client_id` writes only inside the RPCs the MCP tools use
--     (create_track, update_track, complete_milestone, reopen_milestone), which turn
--     `zth.via_rpc` on for their own work and off before returning; copy_track is
--     security definer and writes as the table owner, past RLS;
--   * ai_activity keeps its own insert policy (it already requires the token's client_id);
--   * AI tokens never write evidence files in Storage.
-- Only those four functions in `public` call set_config (a test pins the list), and
-- PostgREST exposes no other schema with one, so a direct caller cannot turn the flag on
-- outside them.

-- (1) The check every restrictive policy below uses.
create function public.ai_write_allowed()
returns boolean
language sql
stable
set search_path = ''
as $$
  select (select auth.jwt() ->> 'client_id') is null
    or coalesce(current_setting('zth.via_rpc', true), '') = 'on';
$$;

revoke execute on function public.ai_write_allowed() from public, anon;
grant execute on function public.ai_write_allowed() to authenticated;

-- (2) The write RPCs the MCP tools call turn the flag on for their own work and off
-- before returning. Hosted Supabase refuses `alter function ... set zth.via_rpc` (the
-- postgres role may not set a placeholder parameter on a function), so each body sets it
-- with set_config(..., is_local => true) instead. A direct PostgREST caller cannot set it:
-- set_config lives in pg_catalog, which is not exposed, and no public function calls it
-- except these four. If a body raises, the whole transaction (one PostgREST request) aborts
-- with it. Bodies are the latest definitions, unchanged apart from the flag lines.
-- copy_track is security definer and writes as the table owner, past RLS: no flag needed.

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

  insert into public.tracks (title, goal, emoji, color, target_date, visibility)
  values (
    payload ->> 'title',
    nullif(payload ->> 'goal', ''),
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

create or replace function public.complete_milestone(p_id uuid, p_completed_at timestamptz, p_minutes integer, p_evidence jsonb)
returns boolean
language plpgsql
security invoker
set search_path = ''
as $$
begin
  -- Lets the restrictive policies tell this call from a direct write (ai_write_allowed).
  perform set_config('zth.via_rpc', 'on', true);
  update public.milestones
    set completed_at = coalesce(p_completed_at, now()), time_spent_minutes = p_minutes
    where id = p_id and completed_at is null;
  if not found then
    -- Visible but not ours (a public trail) must fail too, not pass as "already done".
    if not exists (
      select 1 from public.milestones
      where id = p_id and completed_at is not null and public.owns_track(track_id)
    ) then
      raise exception 'milestone not found' using errcode = 'P0002';
    end if;
    perform set_config('zth.via_rpc', '', true);
    return false; -- already completed by the owner
  end if;

  if p_evidence is not null and p_evidence <> 'null'::jsonb then
    insert into public.evidences (milestone_id, kind, url, body, learned, storage_path)
    values (
      p_id,
      (p_evidence ->> 'kind')::public.evidence_kind,
      nullif(p_evidence ->> 'url', ''),
      nullif(p_evidence ->> 'body', ''),
      nullif(p_evidence ->> 'learned', ''),
      nullif(p_evidence ->> 'storage_path', '')
    );
  end if;
  perform set_config('zth.via_rpc', '', true);
  return true;
end;
$$;

create or replace function public.reopen_milestone(p_id uuid)
returns text[]
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_paths text[];
begin
  -- Lets the restrictive policies tell this call from a direct write (ai_write_allowed).
  perform set_config('zth.via_rpc', 'on', true);
  if not exists (select 1 from public.milestones where id = p_id and public.owns_track(track_id)) then
    raise exception 'milestone not found' using errcode = 'P0002';
  end if;

  update public.milestones
    set completed_at = null, time_spent_minutes = null
    where id = p_id and completed_at is not null;

  with gone as (
    delete from public.evidences where milestone_id = p_id returning storage_path
  )
  select coalesce(array_agg(storage_path) filter (where storage_path is not null), '{}') into v_paths from gone;
  perform set_config('zth.via_rpc', '', true);
  return v_paths;
end;
$$;

-- (3) Restrictive policies: on top of the existing owner rules, insert, update and
-- delete also need ai_write_allowed(). SELECT is untouched.
-- tracks
create policy "tracks: no direct AI insert" on public.tracks
  as restrictive for insert to authenticated with check (public.ai_write_allowed());
create policy "tracks: no direct AI update" on public.tracks
  as restrictive for update to authenticated using (public.ai_write_allowed()) with check (public.ai_write_allowed());
create policy "tracks: no direct AI delete" on public.tracks
  as restrictive for delete to authenticated using (public.ai_write_allowed());

-- phases
create policy "phases: no direct AI insert" on public.phases
  as restrictive for insert to authenticated with check (public.ai_write_allowed());
create policy "phases: no direct AI update" on public.phases
  as restrictive for update to authenticated using (public.ai_write_allowed()) with check (public.ai_write_allowed());
create policy "phases: no direct AI delete" on public.phases
  as restrictive for delete to authenticated using (public.ai_write_allowed());

-- milestones
create policy "milestones: no direct AI insert" on public.milestones
  as restrictive for insert to authenticated with check (public.ai_write_allowed());
create policy "milestones: no direct AI update" on public.milestones
  as restrictive for update to authenticated using (public.ai_write_allowed()) with check (public.ai_write_allowed());
create policy "milestones: no direct AI delete" on public.milestones
  as restrictive for delete to authenticated using (public.ai_write_allowed());

-- evidences
create policy "evidences: no direct AI insert" on public.evidences
  as restrictive for insert to authenticated with check (public.ai_write_allowed());
create policy "evidences: no direct AI update" on public.evidences
  as restrictive for update to authenticated using (public.ai_write_allowed()) with check (public.ai_write_allowed());
create policy "evidences: no direct AI delete" on public.evidences
  as restrictive for delete to authenticated using (public.ai_write_allowed());

-- profiles
create policy "profiles: no direct AI insert" on public.profiles
  as restrictive for insert to authenticated with check (public.ai_write_allowed());
create policy "profiles: no direct AI update" on public.profiles
  as restrictive for update to authenticated using (public.ai_write_allowed()) with check (public.ai_write_allowed());
create policy "profiles: no direct AI delete" on public.profiles
  as restrictive for delete to authenticated using (public.ai_write_allowed());

-- friendships
create policy "friendships: no direct AI insert" on public.friendships
  as restrictive for insert to authenticated with check (public.ai_write_allowed());
create policy "friendships: no direct AI update" on public.friendships
  as restrictive for update to authenticated using (public.ai_write_allowed()) with check (public.ai_write_allowed());
create policy "friendships: no direct AI delete" on public.friendships
  as restrictive for delete to authenticated using (public.ai_write_allowed());

-- track_follows
create policy "follows: no direct AI insert" on public.track_follows
  as restrictive for insert to authenticated with check (public.ai_write_allowed());
create policy "follows: no direct AI update" on public.track_follows
  as restrictive for update to authenticated using (public.ai_write_allowed()) with check (public.ai_write_allowed());
create policy "follows: no direct AI delete" on public.track_follows
  as restrictive for delete to authenticated using (public.ai_write_allowed());

-- kudos
create policy "kudos: no direct AI insert" on public.kudos
  as restrictive for insert to authenticated with check (public.ai_write_allowed());
create policy "kudos: no direct AI update" on public.kudos
  as restrictive for update to authenticated using (public.ai_write_allowed()) with check (public.ai_write_allowed());
create policy "kudos: no direct AI delete" on public.kudos
  as restrictive for delete to authenticated using (public.ai_write_allowed());

-- activities: only triggers write them (as the owner, past RLS), and there is no
-- permissive write policy. These keep it that way if one is ever added.
create policy "activities: no direct AI insert" on public.activities
  as restrictive for insert to authenticated with check (public.ai_write_allowed());
create policy "activities: no direct AI update" on public.activities
  as restrictive for update to authenticated using (public.ai_write_allowed()) with check (public.ai_write_allowed());
create policy "activities: no direct AI delete" on public.activities
  as restrictive for delete to authenticated using (public.ai_write_allowed());

-- (4) Evidence files: an AI token never uploads, replaces or removes one. The flag is
-- not consulted here: no RPC touches Storage, so only the person's own session passes.
create policy "evidence: no AI token uploads" on storage.objects
  as restrictive for insert to authenticated
  with check (bucket_id <> 'evidence' or (select auth.jwt() ->> 'client_id') is null);
create policy "evidence: no AI token updates" on storage.objects
  as restrictive for update to authenticated
  using (bucket_id <> 'evidence' or (select auth.jwt() ->> 'client_id') is null)
  with check (bucket_id <> 'evidence' or (select auth.jwt() ->> 'client_id') is null);
create policy "evidence: no AI token deletes" on storage.objects
  as restrictive for delete to authenticated
  using (bucket_id <> 'evidence' or (select auth.jwt() ->> 'client_id') is null);

-- (5) Inside update_track an AI token may drop open milestones it left out of the list,
-- never completed ones: progress and its evidence are the person's to remove, in the app.
-- Cascades (a phase removed with its milestones) fire this too.
create function public.guard_ai_milestone_delete()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if old.completed_at is not null and (select auth.jwt() ->> 'client_id') is not null then
    raise exception 'an AI app cannot delete a completed milestone' using errcode = '42501';
  end if;
  return old;
end;
$$;

revoke execute on function public.guard_ai_milestone_delete() from public, anon, authenticated;

create trigger milestones_guard_ai_delete before delete on public.milestones
  for each row execute function public.guard_ai_milestone_delete();
