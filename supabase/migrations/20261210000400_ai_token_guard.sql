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
--     (create_track, update_track, complete_milestone, reopen_milestone, copy_track),
--     which turn on `zth.via_rpc` for their own duration through a function SET clause;
--   * ai_activity keeps its own insert policy (it already requires the token's client_id);
--   * AI tokens never write evidence files in Storage.
-- No function in `public` calls set_config, and PostgREST exposes no other schema with
-- one, so a direct caller cannot turn the flag on outside those RPCs.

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

-- (2) The write RPCs the MCP tools call set the flag only while they run (restored on
-- exit, error included). copy_track is security definer and already writes as the table
-- owner, past RLS; the flag there only keeps the list honest.
alter function public.create_track(jsonb) set zth.via_rpc = 'on';
alter function public.update_track(uuid, jsonb) set zth.via_rpc = 'on';
alter function public.complete_milestone(uuid, timestamptz, integer, jsonb) set zth.via_rpc = 'on';
alter function public.reopen_milestone(uuid) set zth.via_rpc = 'on';
alter function public.copy_track(uuid) set zth.via_rpc = 'on';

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
