-- Collaborative trails (docs/spec-ai-trails.md, feature 3; decisions D3, D4 and C1–C20).
--
--   * track_collaborators: friends the owner invited (pending) or who joined (accepted).
--   * track_suggestions: changes a collaborator proposes to the structure; the owner
--     accepts (optionally after editing), or rejects. Accepting applies the change here,
--     in the same transaction, with update_track's rules (C6).
--   * collab_progress: each collaborator's own progress on the shared trail (D4). The
--     owner's progress stays in milestones.completed_at and evidences, untouched.
--
-- Writes go only through the security definer functions below: the API roles get no
-- write privilege on the new tables, and restrictive policies refuse AI tokens on top.
-- Every function refuses a token with a client_id (C13) and none of them turns the
-- via_rpc flag on, so the AI-token guard of 20261210000400 holds unchanged.
-- Hosted Supabase is not superuser: no extension, no per-function custom parameter.

-- ---------------------------------------------------------------------------
-- (1) Shape of a suggestion's payload (C4), the same limits as a milestone.
-- ---------------------------------------------------------------------------
-- The payload is stored as the RPCs normalized it (collab_payload_normalize), so the
-- lengths below are measured on the stored text itself: nothing longer than the limits
-- is ever kept, padding included. 64 KB bounds the whole value before anything else
-- (the largest valid payload, 4000-character notes and 10 links of 2048, is ~45 KB).
create function public.collab_payload_valid(p_kind text, p jsonb)
returns boolean
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_allowed text[];
  v_title_max integer;
  v_field text;
  v_max integer;
begin
  if p is null or jsonb_typeof(p) <> 'object' or octet_length(p::text) > 65536 then
    return false;
  end if;
  if p_kind = 'add_phase' then
    v_allowed := array['title'];
    v_title_max := 60;
  elsif p_kind in ('add_milestone', 'edit_milestone') then
    v_allowed := array['title', 'tag', 'notes', 'practice', 'done_when', 'resources'];
    v_title_max := 140;
  else
    return false;
  end if;
  if exists (select 1 from jsonb_object_keys(p) k where not (k = any (v_allowed))) then
    return false;
  end if;
  -- Something to change; a new phase or milestone needs its title.
  if not exists (select 1 from jsonb_object_keys(p)) then
    return false;
  end if;
  if p_kind <> 'edit_milestone' and not (p ? 'title') then
    return false;
  end if;
  if p ? 'title' then
    if jsonb_typeof(p -> 'title') <> 'string'
      or btrim(p ->> 'title', E' \t\r\n') = ''
      or char_length(p ->> 'title') > v_title_max then
      return false;
    end if;
  end if;
  -- Optional text fields: a string within its limit, or null (clears it in an edit).
  foreach v_field in array array['tag', 'notes', 'practice', 'done_when'] loop
    if p ? v_field then
      v_max := case v_field when 'tag' then 24 when 'notes' then 4000 else 500 end;
      if jsonb_typeof(p -> v_field) = 'null' then
        continue;
      end if;
      if jsonb_typeof(p -> v_field) <> 'string'
        or char_length(p ->> v_field) > v_max then
        return false;
      end if;
    end if;
  end loop;
  if p ? 'resources' and jsonb_typeof(p -> 'resources') <> 'null'
    and not public.milestone_resources_valid(p -> 'resources') then
    return false;
  end if;
  return true;
end;
$$;

-- The payload as it is stored: text trimmed of spaces and line breaks, blank optional
-- text as null, links with their title and url trimmed (the same trimming update_track
-- does). Anything that is not the expected shape is left alone for collab_payload_valid
-- to refuse.
create function public.collab_payload_normalize(p jsonb)
returns jsonb
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_out jsonb := '{}'::jsonb;
  v_key text;
  v_val jsonb;
  v_text text;
begin
  if p is null or jsonb_typeof(p) <> 'object' then
    return p;
  end if;
  for v_key, v_val in select * from jsonb_each(p) loop
    if jsonb_typeof(v_val) = 'string' then
      v_text := btrim(v_val #>> '{}', E' \t\r\n');
      if v_key <> 'title' and v_text = '' then
        v_out := v_out || jsonb_build_object(v_key, 'null'::jsonb);
      else
        v_out := v_out || jsonb_build_object(v_key, v_text);
      end if;
    elsif v_key = 'resources' and jsonb_typeof(v_val) = 'array'
      and not exists (select 1 from jsonb_array_elements(v_val) r
                      where jsonb_typeof(r) <> 'object' or jsonb_typeof(r -> 'title') <> 'string' or jsonb_typeof(r -> 'url') <> 'string') then
      v_out := v_out || jsonb_build_object(v_key, (
        select coalesce(jsonb_agg(r || jsonb_build_object('title', btrim(r ->> 'title', E' \t\r\n'), 'url', btrim(r ->> 'url', E' \t\r\n')) order by i), '[]'::jsonb)
        from jsonb_array_elements(v_val) with ordinality as e(r, i)
      ));
    else
      v_out := v_out || jsonb_build_object(v_key, v_val);
    end if;
  end loop;
  return v_out;
end;
$$;

-- ---------------------------------------------------------------------------
-- (2) Tables
-- ---------------------------------------------------------------------------
create type public.collab_status as enum ('pending', 'accepted');

create table public.track_collaborators (
  track_id      uuid not null references public.tracks (id) on delete cascade,
  user_id       uuid not null references public.profiles (id) on delete cascade,
  invited_by    uuid not null references public.profiles (id) on delete cascade,
  status        public.collab_status not null default 'pending',
  created_at    timestamptz not null default now(),
  responded_at  timestamptz,
  primary key (track_id, user_id),
  constraint track_collaborators_not_self check (user_id <> invited_by),
  constraint track_collaborators_responded check ((status = 'accepted') = (responded_at is not null))
);
create index track_collaborators_user_idx on public.track_collaborators (user_id, status);

create table public.track_suggestions (
  id               uuid primary key default gen_random_uuid(),
  track_id         uuid not null references public.tracks (id) on delete cascade,
  author_id        uuid not null references public.profiles (id) on delete cascade,
  kind             text not null constraint track_suggestions_kind check (kind in ('add_milestone', 'edit_milestone', 'add_phase')),
  -- The target. Set null when it is deleted, so accepting can say so (C6).
  phase_id         uuid references public.phases (id) on delete set null,
  milestone_id     uuid references public.milestones (id) on delete set null,
  payload          jsonb not null,
  message          text constraint track_suggestions_message check (char_length(message) between 1 and 500),
  status           text not null default 'pending' constraint track_suggestions_status check (status in ('pending', 'accepted', 'rejected')),
  -- What the owner applied when they edited before accepting (C5).
  applied_payload  jsonb,
  decided_by       uuid references public.profiles (id) on delete set null,
  decided_at       timestamptz,
  created_at       timestamptz not null default now(),
  constraint track_suggestions_payload_size check (octet_length(payload::text) <= 65536),
  constraint track_suggestions_applied_size check (applied_payload is null or octet_length(applied_payload::text) <= 65536),
  constraint track_suggestions_payload_valid check (public.collab_payload_valid(kind, payload)),
  constraint track_suggestions_applied_valid check (applied_payload is null or public.collab_payload_valid(kind, applied_payload)),
  constraint track_suggestions_decided check ((status = 'pending') = (decided_at is null))
);
create index track_suggestions_track_idx on public.track_suggestions (track_id, status, created_at desc);
create index track_suggestions_author_idx on public.track_suggestions (author_id);
create index track_suggestions_phase_idx on public.track_suggestions (phase_id);
create index track_suggestions_milestone_idx on public.track_suggestions (milestone_id);

create table public.collab_progress (
  milestone_id        uuid not null references public.milestones (id) on delete cascade,
  user_id             uuid not null references public.profiles (id) on delete cascade,
  track_id            uuid not null references public.tracks (id) on delete cascade,
  completed_at        timestamptz not null default now(),
  time_spent_minutes  integer constraint collab_progress_minutes check (time_spent_minutes between 0 and 100000),
  evidence_kind       text constraint collab_progress_kind check (evidence_kind in ('link', 'note')),
  evidence_url        text constraint collab_progress_url check (char_length(evidence_url) <= 2048 and evidence_url ~* '^https?://[^\s]+$'),
  evidence_body       text constraint collab_progress_body check (char_length(evidence_body) between 1 and 4000),
  learned             text constraint collab_progress_learned check (char_length(learned) between 1 and 4000),
  created_at          timestamptz not null default now(),
  primary key (milestone_id, user_id),
  -- Only a member has progress: removing the membership takes the rows with it, and a
  -- completion racing a removal fails on this key instead of leaving an orphan (C9).
  constraint collab_progress_member foreign key (track_id, user_id)
    references public.track_collaborators (track_id, user_id) on delete cascade,
  constraint collab_progress_evidence check (
    case evidence_kind
      when 'link' then evidence_url is not null
      when 'note' then evidence_body is not null
      else evidence_url is null and evidence_body is null
    end
  )
);
create index collab_progress_track_user_idx on public.collab_progress (track_id, user_id);
create index collab_progress_user_idx on public.collab_progress (user_id);

alter table public.track_collaborators enable row level security;
alter table public.track_suggestions enable row level security;
alter table public.collab_progress enable row level security;

-- Read only for signed-in callers; every write goes through the functions below.
revoke all on public.track_collaborators, public.track_suggestions, public.collab_progress from anon;
revoke insert, update, delete, truncate, references, trigger on public.track_collaborators, public.track_suggestions, public.collab_progress from authenticated;

-- ---------------------------------------------------------------------------
-- (3) Helpers
-- ---------------------------------------------------------------------------
-- The caller is an accepted collaborator of the trail.
create function public.is_track_collaborator(p_track_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.track_collaborators c
    where c.track_id = p_track_id and c.user_id = (select auth.uid()) and c.status = 'accepted'
  );
$$;

-- Both the caller and p_user are members of the trail (owner or accepted collaborator).
-- Answers nothing about trails the caller is not in.
create function public.are_track_members(p_track_id uuid, p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.tracks t
    where t.id = p_track_id
      and (
        t.owner_id = (select auth.uid())
        or exists (select 1 from public.track_collaborators c where c.track_id = t.id and c.user_id = (select auth.uid()) and c.status = 'accepted')
      )
      and (
        t.owner_id = p_user
        or exists (select 1 from public.track_collaborators c where c.track_id = t.id and c.user_id = p_user and c.status = 'accepted')
      )
  );
$$;

revoke execute on function public.is_track_collaborator(uuid) from public, anon;
revoke execute on function public.are_track_members(uuid, uuid) from public, anon;
grant execute on function public.is_track_collaborator(uuid) to authenticated;
grant execute on function public.are_track_members(uuid, uuid) to authenticated;

-- The signed-in person, refusing anonymous callers and AI tokens (C13).
create function public.collab_caller()
returns uuid
language plpgsql
stable
set search_path = ''
as $$
declare
  v_me uuid := (select auth.uid());
begin
  if v_me is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;
  if (select auth.jwt() ->> 'client_id') is not null then
    raise exception 'an AI app cannot change a collaboration' using errcode = '42501';
  end if;
  return v_me;
end;
$$;

-- Removes a member's footprint on a trail (C9): progress, pending suggestions and the
-- completion activities (their cheers go with them), then the membership itself.
-- A follow they made while a member goes too (with its feed item), unless the trail's
-- visibility still lets them see it.
--
-- Locking (C9, no rows from non-members): every caller holds the tracks row FOR UPDATE
-- first; this locks the membership row next. The collaborator writes take the same two
-- locks in the same order (tracks, then membership), so a completion or a suggestion
-- either lands before the removal (and is deleted here) or waits and then finds no
-- membership. collab_progress also has a foreign key to the membership.
create function public.collab_drop_member(p_track uuid, p_user uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform 1 from public.track_collaborators where track_id = p_track and user_id = p_user for update;
  delete from public.collab_progress where track_id = p_track and user_id = p_user;
  delete from public.track_suggestions where track_id = p_track and author_id = p_user and status = 'pending';
  delete from public.activities where track_id = p_track and actor_id = p_user and type = 'milestone_completed';
  if not exists (
    select 1 from public.tracks t
    where t.id = p_track and t.owner_id <> p_user
      and (t.visibility = 'public' or (t.visibility = 'friends' and public.are_friends(t.owner_id, p_user)))
  ) then
    delete from public.track_follows where track_id = p_track and user_id = p_user;
    delete from public.activities where track_id = p_track and actor_id = p_user and type = 'track_followed';
  end if;
  delete from public.track_collaborators where track_id = p_track and user_id = p_user;
end;
$$;

revoke execute on function public.collab_caller() from public, anon, authenticated;
revoke execute on function public.collab_drop_member(uuid, uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- (4) Who sees what (C2, C8, C10, C18)
-- ---------------------------------------------------------------------------
-- Latest can_view_track (20260917000100) plus accepted collaborators.
create or replace function public.can_view_track(p_track_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.tracks t
    where t.id = p_track_id
      and (
        t.owner_id = (select auth.uid())
        or t.visibility = 'public'
        or (t.visibility = 'friends' and public.are_friends(t.owner_id, (select auth.uid())))
        or exists (
          select 1 from public.track_collaborators c
          where c.track_id = t.id and c.user_id = (select auth.uid()) and c.status = 'accepted'
        )
      )
  );
$$;

-- tracks' own select policy is written inline (see core); collaborators get their own.
create policy "tracks: collaborators read" on public.tracks
  for select to authenticated using (public.is_track_collaborator(id));

-- Members see each other's activity on the trail they share, friends or not.
create policy "activities: members of a shared trail" on public.activities
  for select to authenticated using (public.are_track_members(track_id, actor_id));

-- Latest can_view_activity (20260917000100) plus fellow members: what decides who sees
-- the cheers on an item and who may cheer it (kudos policies). A member who is not the
-- author's friend sees the item through the policy above, so they see and give "boa!"
-- like a friend would, instead of a button that fails.
create or replace function public.can_view_activity(p_activity_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.activities a
    where a.id = p_activity_id
      and (
        a.actor_id = (select auth.uid())
        or (public.are_friends(a.actor_id, (select auth.uid())) and public.can_view_track(a.track_id))
        or public.are_track_members(a.track_id, a.actor_id)
      )
  );
$$;

create policy "collaborators: owner, the person, and fellow members" on public.track_collaborators
  for select to authenticated using (
    user_id = (select auth.uid())
    or public.owns_track(track_id)
    or (status = 'accepted' and public.is_track_collaborator(track_id))
  );

create policy "suggestions: owner, and the author while a member" on public.track_suggestions
  for select to authenticated using (
    public.owns_track(track_id)
    or (author_id = (select auth.uid()) and public.is_track_collaborator(track_id))
  );

create policy "collab progress: only the person, while a member" on public.collab_progress
  for select to authenticated using (
    user_id = (select auth.uid()) and public.is_track_collaborator(track_id)
  );

-- Restrictive, on top of having no write privilege: an AI token never writes these.
create policy "collaborators: no AI insert" on public.track_collaborators
  as restrictive for insert to authenticated with check ((select auth.jwt() ->> 'client_id') is null);
create policy "collaborators: no AI update" on public.track_collaborators
  as restrictive for update to authenticated using ((select auth.jwt() ->> 'client_id') is null) with check ((select auth.jwt() ->> 'client_id') is null);
create policy "collaborators: no AI delete" on public.track_collaborators
  as restrictive for delete to authenticated using ((select auth.jwt() ->> 'client_id') is null);
create policy "suggestions: no AI insert" on public.track_suggestions
  as restrictive for insert to authenticated with check ((select auth.jwt() ->> 'client_id') is null);
create policy "suggestions: no AI update" on public.track_suggestions
  as restrictive for update to authenticated using ((select auth.jwt() ->> 'client_id') is null) with check ((select auth.jwt() ->> 'client_id') is null);
create policy "suggestions: no AI delete" on public.track_suggestions
  as restrictive for delete to authenticated using ((select auth.jwt() ->> 'client_id') is null);
create policy "collab progress: no AI insert" on public.collab_progress
  as restrictive for insert to authenticated with check ((select auth.jwt() ->> 'client_id') is null);
create policy "collab progress: no AI update" on public.collab_progress
  as restrictive for update to authenticated using ((select auth.jwt() ->> 'client_id') is null) with check ((select auth.jwt() ->> 'client_id') is null);
create policy "collab progress: no AI delete" on public.collab_progress
  as restrictive for delete to authenticated using ((select auth.jwt() ->> 'client_id') is null);

-- Latest milestone_activity (20260917000500): reopening the owner's milestone removes
-- only the owner's completion, never a collaborator's on the same milestone (C10).
create or replace function public.milestone_activity()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_owner uuid;
begin
  select owner_id into v_owner from public.tracks where id = new.track_id;

  if old.completed_at is null and new.completed_at is not null then
    if not exists (select 1 from public.activities where track_id = new.track_id and type = 'track_started') then
      insert into public.activities (actor_id, type, track_id, created_at)
      values (v_owner, 'track_started', new.track_id, new.completed_at);
    end if;
    insert into public.activities (actor_id, type, track_id, milestone_id, created_at)
    values (v_owner, 'milestone_completed', new.track_id, new.id, new.completed_at);
  elsif old.completed_at is not null and new.completed_at is null then
    delete from public.activities where milestone_id = new.id and type = 'milestone_completed' and actor_id = v_owner;
  end if;

  perform public.sync_track_completed(new.track_id);
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- (5) Membership (C1, C3, C9, C11)
-- ---------------------------------------------------------------------------
create function public.invite_collaborator(p_track uuid, p_user uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me uuid := public.collab_caller();
begin
  -- Locks the trail so two invites cannot both pass the cap.
  perform 1 from public.tracks where id = p_track and owner_id = v_me for update;
  if not found then
    raise exception 'trail not found' using errcode = 'P0002';
  end if;
  if p_user is null or p_user = v_me then
    raise exception 'invite someone else' using errcode = '22023';
  end if;
  if exists (select 1 from public.track_collaborators where track_id = p_track and user_id = p_user) then
    return;
  end if;
  if not public.are_friends(v_me, p_user) then
    raise exception 'only friends can be invited' using errcode = '42501';
  end if;
  if (select count(*) from public.track_collaborators where track_id = p_track) >= 20 then
    raise exception 'a trail has at most 20 collaborators' using errcode = '23514';
  end if;
  insert into public.track_collaborators (track_id, user_id, invited_by) values (p_track, p_user, v_me);
end;
$$;

create function public.respond_collab_invite(p_track uuid, p_accept boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me uuid := public.collab_caller();
  v_owner uuid;
begin
  select t.owner_id into v_owner
    from public.track_collaborators c join public.tracks t on t.id = c.track_id
    where c.track_id = p_track and c.user_id = v_me and c.status = 'pending'
    for update of c;
  if v_owner is null then
    raise exception 'invite not found' using errcode = 'P0002';
  end if;
  if not coalesce(p_accept, false) then
    delete from public.track_collaborators where track_id = p_track and user_id = v_me;
    return;
  end if;
  if not public.are_friends(v_owner, v_me) then
    raise exception 'only friends can join a trail' using errcode = '42501';
  end if;
  update public.track_collaborators set status = 'accepted', responded_at = now()
    where track_id = p_track and user_id = v_me;
end;
$$;

-- The owner removes anyone (or cancels an invite); a member removes themselves (leaves).
create function public.remove_collaborator(p_track uuid, p_user uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me uuid := public.collab_caller();
  v_owner uuid;
begin
  -- Tracks row first, as every collaboration write (see collab_drop_member).
  select owner_id into v_owner from public.tracks where id = p_track for update;
  if v_owner is null or (v_owner <> v_me and p_user is distinct from v_me)
    or not exists (select 1 from public.track_collaborators where track_id = p_track and user_id = p_user) then
    raise exception 'collaborator not found' using errcode = 'P0002';
  end if;
  perform public.collab_drop_member(p_track, p_user);
end;
$$;

create function public.end_collaboration(p_track uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me uuid := public.collab_caller();
  v_user uuid;
begin
  perform 1 from public.tracks where id = p_track and owner_id = v_me for update;
  if not found then
    raise exception 'trail not found' using errcode = 'P0002';
  end if;
  for v_user in select user_id from public.track_collaborators where track_id = p_track order by user_id loop
    perform public.collab_drop_member(p_track, v_user);
  end loop;
  delete from public.track_suggestions where track_id = p_track and status = 'pending';
end;
$$;

-- ---------------------------------------------------------------------------
-- (6) Suggestions (C4, C5, C6, C12, C14)
-- ---------------------------------------------------------------------------
create function public.suggest_change(p_track uuid, p_kind text, p_phase uuid, p_milestone uuid, p_payload jsonb, p_message text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me uuid := public.collab_caller();
  v_id uuid;
  v_payload jsonb;
begin
  -- Locks the trail (concurrent suggestions cannot both pass the cap), then the
  -- membership, in the order of collab_drop_member: a removal running now either
  -- finishes first (and the check below fails) or waits and deletes this suggestion.
  perform 1 from public.tracks where id = p_track for update;
  perform 1 from public.track_collaborators
    where track_id = p_track and user_id = v_me and status = 'accepted'
    for share;
  if not found then
    raise exception 'trail not found' using errcode = 'P0002';
  end if;
  if p_kind = 'add_milestone' then
    if p_milestone is not null or not exists (select 1 from public.phases where id = p_phase and track_id = p_track) then
      raise exception 'phase not found' using errcode = 'P0002';
    end if;
  elsif p_kind = 'edit_milestone' then
    if p_phase is not null or not exists (select 1 from public.milestones where id = p_milestone and track_id = p_track) then
      raise exception 'milestone not found' using errcode = 'P0002';
    end if;
  elsif p_kind = 'add_phase' then
    if p_phase is not null or p_milestone is not null then
      raise exception 'a new phase has no target' using errcode = '22023';
    end if;
  else
    raise exception 'unknown suggestion kind' using errcode = '22023';
  end if;
  -- Stored trimmed, so the limits hold on what is kept (padding is not free storage).
  if p_payload is null or octet_length(p_payload::text) > 65536 then
    raise exception 'invalid suggestion' using errcode = '22023';
  end if;
  v_payload := public.collab_payload_normalize(p_payload);
  if not public.collab_payload_valid(p_kind, v_payload) then
    raise exception 'invalid suggestion' using errcode = '22023';
  end if;
  if (select count(*) from public.track_suggestions where track_id = p_track and status = 'pending') >= 50 then
    raise exception 'a trail has at most 50 pending suggestions' using errcode = '23514';
  end if;
  insert into public.track_suggestions (track_id, author_id, kind, phase_id, milestone_id, payload, message)
  values (p_track, v_me, p_kind, p_phase, p_milestone, v_payload, nullif(btrim(p_message, E' \t\r\n'), ''))
  returning id into v_id;
  return v_id;
end;
$$;

create function public.withdraw_suggestion(p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me uuid := public.collab_caller();
begin
  delete from public.track_suggestions s
    where s.id = p_id and s.author_id = v_me and s.status = 'pending'
      and exists (select 1 from public.track_collaborators c where c.track_id = s.track_id and c.user_id = v_me and c.status = 'accepted');
  if not found then
    raise exception 'suggestion not found' using errcode = 'P0002';
  end if;
end;
$$;

-- Accept (p_payload: the owner's edited version) or reject. Accepting applies the change
-- with update_track's rules: trimmed text, blank as null, an absent key keeps the value,
-- and the same table checks and triggers (sizes, links, activity sync).
create function public.decide_suggestion(p_id uuid, p_accept boolean, p_payload jsonb default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me uuid := public.collab_caller();
  s public.track_suggestions;
  v jsonb;
  v_target uuid;
  v_pos integer;
  v_track uuid;
  v_edited jsonb;
begin
  -- The trail first (the order of every collaboration write and of update_track, which
  -- updates the tracks row before it touches phases and milestones), so concurrent
  -- accepts and edits cannot pass the 20/200 caps together or take the same position.
  select track_id into v_track from public.track_suggestions where id = p_id;
  perform 1 from public.tracks where id = v_track and owner_id = v_me for update;
  if not found then
    raise exception 'suggestion not found' using errcode = 'P0002';
  end if;
  select * into s from public.track_suggestions where id = p_id and track_id = v_track for update;
  if s.id is null then
    raise exception 'suggestion not found' using errcode = 'P0002';
  end if;
  if s.status <> 'pending' then
    raise exception 'this suggestion was already decided' using errcode = '22023';
  end if;

  if not coalesce(p_accept, false) then
    update public.track_suggestions set status = 'rejected', decided_by = v_me, decided_at = now() where id = p_id;
    return null;
  end if;

  if p_payload is not null and p_payload <> 'null'::jsonb then
    if octet_length(p_payload::text) > 65536 then
      raise exception 'invalid suggestion' using errcode = '22023';
    end if;
    v_edited := public.collab_payload_normalize(p_payload);
  end if;
  v := coalesce(v_edited, s.payload);
  if not public.collab_payload_valid(s.kind, v) then
    raise exception 'invalid suggestion' using errcode = '22023';
  end if;

  if s.kind = 'add_phase' then
    select coalesce(max(position) + 1, 0) into v_pos from public.phases where track_id = s.track_id;
    insert into public.phases (track_id, title, position)
    values (s.track_id, btrim(v ->> 'title', E' \t\r\n'), v_pos)
    returning id into v_target;

  elsif s.kind = 'add_milestone' then
    if s.phase_id is null or not exists (select 1 from public.phases where id = s.phase_id and track_id = s.track_id) then
      raise exception 'the phase of this suggestion no longer exists' using errcode = 'P0002';
    end if;
    select coalesce(max(position) + 1, 0) into v_pos from public.milestones where phase_id = s.phase_id;
    insert into public.milestones (track_id, phase_id, title, tag, position, notes, practice, done_when, resources)
    values (
      s.track_id, s.phase_id, btrim(v ->> 'title', E' \t\r\n'),
      nullif(btrim(v ->> 'tag', E' \t\r\n'), ''), v_pos,
      nullif(btrim(v ->> 'notes', E' \t\r\n'), ''),
      nullif(btrim(v ->> 'practice', E' \t\r\n'), ''),
      nullif(btrim(v ->> 'done_when', E' \t\r\n'), ''),
      coalesce(nullif(v -> 'resources', 'null'::jsonb), '[]'::jsonb)
    )
    returning id into v_target;

  else -- edit_milestone
    if s.milestone_id is null or not exists (select 1 from public.milestones where id = s.milestone_id and track_id = s.track_id) then
      raise exception 'the milestone of this suggestion no longer exists' using errcode = 'P0002';
    end if;
    update public.milestones set
      title = case when v ? 'title' then btrim(v ->> 'title', E' \t\r\n') else title end,
      tag = case when v ? 'tag' then nullif(btrim(v ->> 'tag', E' \t\r\n'), '') else tag end,
      notes = case when v ? 'notes' then nullif(btrim(v ->> 'notes', E' \t\r\n'), '') else notes end,
      practice = case when v ? 'practice' then nullif(btrim(v ->> 'practice', E' \t\r\n'), '') else practice end,
      done_when = case when v ? 'done_when' then nullif(btrim(v ->> 'done_when', E' \t\r\n'), '') else done_when end,
      resources = case when v ? 'resources' then coalesce(nullif(v -> 'resources', 'null'::jsonb), '[]'::jsonb) else resources end
    where id = s.milestone_id;
    v_target := s.milestone_id;
  end if;

  -- The trail moved: lists are ordered by updated_at (tracks_touch sets it).
  update public.tracks set updated_at = now() where id = s.track_id;
  update public.track_suggestions set
    status = 'accepted',
    applied_payload = v_edited,
    decided_by = v_me,
    decided_at = now()
  where id = p_id;
  return v_target;
end;
$$;

-- ---------------------------------------------------------------------------
-- (7) A collaborator's own progress (D4, C7, C10)
-- ---------------------------------------------------------------------------
create function public.complete_shared_milestone(p_milestone uuid, p_completed_at timestamptz, p_minutes integer, p_evidence jsonb)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me uuid := public.collab_caller();
  v_track uuid;
  v_at timestamptz := coalesce(p_completed_at, now());
  v_kind text;
begin
  -- Tracks row, then membership: the order of collab_drop_member (see there). KEY SHARE
  -- is enough to wait for a removal (FOR UPDATE) without serializing completions.
  perform 1 from public.tracks t join public.milestones m on m.track_id = t.id where m.id = p_milestone for key share of t;
  select m.track_id into v_track from public.milestones m
    join public.track_collaborators c on c.track_id = m.track_id and c.user_id = v_me and c.status = 'accepted'
    where m.id = p_milestone
    for share of c;
  if v_track is null then
    raise exception 'milestone not found' using errcode = 'P0002';
  end if;
  if v_at > now() + interval '1 day' then
    raise exception 'completed_at cannot be in the future' using errcode = '23514';
  end if;
  if p_evidence is not null and p_evidence <> 'null'::jsonb then
    v_kind := p_evidence ->> 'kind';
    if v_kind is null or v_kind not in ('link', 'note') then
      raise exception 'a collaborator adds a link or a note' using errcode = '22023';
    end if;
  end if;

  insert into public.collab_progress (milestone_id, user_id, track_id, completed_at, time_spent_minutes, evidence_kind, evidence_url, evidence_body, learned)
  values (
    p_milestone, v_me, v_track, v_at, p_minutes, v_kind,
    case when v_kind = 'link' then nullif(btrim(p_evidence ->> 'url'), '') end,
    case when v_kind is not null then nullif(btrim(p_evidence ->> 'body', E' \t\r\n'), '') end,
    case when v_kind is not null then nullif(btrim(p_evidence ->> 'learned', E' \t\r\n'), '') end
  )
  on conflict (milestone_id, user_id) do nothing;
  if not found then
    return false; -- already completed by this person
  end if;

  insert into public.activities (actor_id, type, track_id, milestone_id, created_at)
  values (v_me, 'milestone_completed', v_track, p_milestone, v_at);
  return true;
end;
$$;

create function public.reopen_shared_milestone(p_milestone uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me uuid := public.collab_caller();
  v_track uuid;
begin
  perform 1 from public.tracks t join public.milestones m on m.track_id = t.id where m.id = p_milestone for key share of t;
  select m.track_id into v_track from public.milestones m
    join public.track_collaborators c on c.track_id = m.track_id and c.user_id = v_me and c.status = 'accepted'
    where m.id = p_milestone
    for share of c;
  if v_track is null then
    raise exception 'milestone not found' using errcode = 'P0002';
  end if;
  delete from public.collab_progress where milestone_id = p_milestone and user_id = v_me;
  delete from public.activities
    where milestone_id = p_milestone and actor_id = v_me and type = 'milestone_completed';
end;
$$;

-- ---------------------------------------------------------------------------
-- (8) Reads that need more than RLS gives (C2, C8, C16)
-- ---------------------------------------------------------------------------
-- My pending invites, with just enough of the trail to decide.
create function public.my_collab_invites()
returns table (track_id uuid, title text, emoji text, color public.track_color, owner_id uuid, owner_handle text, owner_name text, owner_avatar text, invited_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select t.id, t.title, t.emoji, t.color, p.id, p.handle::text, p.display_name, p.avatar_url, c.created_at
  from public.track_collaborators c
  join public.tracks t on t.id = c.track_id
  join public.profiles p on p.id = t.owner_id
  where c.user_id = (select auth.uid()) and c.status = 'pending'
  order by c.created_at desc;
$$;

-- Each member's progress on a trail, as counts; empty for non-members.
create function public.track_members_progress(p_track uuid)
returns table (user_id uuid, role text, done integer, total integer)
language sql
stable
security definer
set search_path = ''
as $$
  with track as (
    select t.id, t.owner_id from public.tracks t
    where t.id = p_track
      and (
        t.owner_id = (select auth.uid())
        or exists (select 1 from public.track_collaborators c where c.track_id = t.id and c.user_id = (select auth.uid()) and c.status = 'accepted')
      )
  ),
  total as (
    select count(*)::integer as n from public.milestones m where m.track_id = p_track
  )
  select tr.owner_id, 'owner',
         (select count(*)::integer from public.milestones m where m.track_id = tr.id and m.completed_at is not null),
         (select n from total)
  from track tr
  union all
  select c.user_id, 'collaborator',
         (select count(*)::integer from public.collab_progress cp where cp.track_id = tr.id and cp.user_id = c.user_id),
         (select n from total)
  from track tr
  join public.track_collaborators c on c.track_id = tr.id and c.status = 'accepted';
$$;

-- The counters on the navigation: invites waiting for me, suggestions waiting on my trails.
create function public.collab_badges()
returns table (invites integer, suggestions integer)
language sql
stable
security definer
set search_path = ''
as $$
  select
    (select count(*)::integer from public.track_collaborators c where c.user_id = (select auth.uid()) and c.status = 'pending'),
    (select count(*)::integer from public.track_suggestions s
       join public.tracks t on t.id = s.track_id
       where t.owner_id = (select auth.uid()) and s.status = 'pending');
$$;

revoke execute on function public.collab_payload_valid(text, jsonb) from public, anon;
revoke execute on function public.collab_payload_normalize(jsonb) from public, anon;
revoke execute on function public.invite_collaborator(uuid, uuid) from public, anon;
revoke execute on function public.respond_collab_invite(uuid, boolean) from public, anon;
revoke execute on function public.remove_collaborator(uuid, uuid) from public, anon;
revoke execute on function public.end_collaboration(uuid) from public, anon;
revoke execute on function public.suggest_change(uuid, text, uuid, uuid, jsonb, text) from public, anon;
revoke execute on function public.withdraw_suggestion(uuid) from public, anon;
revoke execute on function public.decide_suggestion(uuid, boolean, jsonb) from public, anon;
revoke execute on function public.complete_shared_milestone(uuid, timestamptz, integer, jsonb) from public, anon;
revoke execute on function public.reopen_shared_milestone(uuid) from public, anon;
revoke execute on function public.my_collab_invites() from public, anon;
revoke execute on function public.track_members_progress(uuid) from public, anon;
revoke execute on function public.collab_badges() from public, anon;

grant execute on function public.collab_payload_valid(text, jsonb) to authenticated;
grant execute on function public.collab_payload_normalize(jsonb) to authenticated;
grant execute on function public.invite_collaborator(uuid, uuid) to authenticated;
grant execute on function public.respond_collab_invite(uuid, boolean) to authenticated;
grant execute on function public.remove_collaborator(uuid, uuid) to authenticated;
grant execute on function public.end_collaboration(uuid) to authenticated;
grant execute on function public.suggest_change(uuid, text, uuid, uuid, jsonb, text) to authenticated;
grant execute on function public.withdraw_suggestion(uuid) to authenticated;
grant execute on function public.decide_suggestion(uuid, boolean, jsonb) to authenticated;
grant execute on function public.complete_shared_milestone(uuid, timestamptz, integer, jsonb) to authenticated;
grant execute on function public.reopen_shared_milestone(uuid) to authenticated;
grant execute on function public.my_collab_invites() to authenticated;
grant execute on function public.track_members_progress(uuid) to authenticated;
grant execute on function public.collab_badges() to authenticated;
