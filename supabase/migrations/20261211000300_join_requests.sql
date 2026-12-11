-- The shared-link choice screen (docs/spec-join.md; owner decisions J1, J2, build
-- decisions J3+).
--
--   * join_requests: someone who can see a trail asks to collaborate on it (J1). The owner
--     accepts (membership, and a friendship when they were not friends yet) or declines,
--     silently: the person asking keeps seeing "request sent" for 30 days (J5).
--   * join_choices: what a signed-in person chose on the choice screen of a trail
--     (follow, template, collaborate, or just look), so it opens only until they choose (J2).
--
-- Writes go only through the security definer functions below: the API roles get no write
-- privilege on the new tables, and restrictive policies refuse AI tokens on top. Every
-- writing function refuses a token with a client_id (collab_caller, C13 of
-- docs/spec-ai-trails.md) and none of them calls set_config, so the AI-token guard of
-- 20261210000400 holds unchanged. Hosted Supabase is not superuser: no extension, no
-- per-function custom parameter.

-- ---------------------------------------------------------------------------
-- (1) Tables
-- ---------------------------------------------------------------------------
-- One row per (trail, person): asking again renews it, so the owner never sees the same
-- person twice on a trail. Accepting deletes it (the membership is the record then).
create table public.join_requests (
  track_id      uuid not null references public.tracks (id) on delete cascade,
  user_id       uuid not null references public.profiles (id) on delete cascade,
  status        text not null default 'pending',
  asked_at      timestamptz not null default now(),
  decided_at    timestamptz,
  withdrawn_at  timestamptz,
  primary key (track_id, user_id),
  constraint join_requests_status check (status in ('pending', 'declined')),
  constraint join_requests_decided check ((status = 'declined') = (decided_at is not null))
);
create index join_requests_user_idx on public.join_requests (user_id, asked_at);

create table public.join_choices (
  user_id    uuid not null references public.profiles (id) on delete cascade,
  track_id   uuid not null references public.tracks (id) on delete cascade,
  choice     text not null,
  chosen_at  timestamptz not null default now(),
  primary key (user_id, track_id),
  constraint join_choices_choice check (choice in ('follow', 'template', 'collaborate', 'look'))
);
create index join_choices_track_idx on public.join_choices (track_id);

alter table public.join_requests enable row level security;
alter table public.join_choices enable row level security;

-- Read only for signed-in callers; every write goes through the functions below.
revoke all on public.join_requests, public.join_choices from anon;
revoke insert, update, delete, truncate, references, trigger on public.join_requests, public.join_choices from authenticated;

-- The owner reads the open requests on their trails that are not archived (an archived
-- trail takes no decision, J21). The person asking reads nothing here (a declined row
-- would give the decline away, J5): their side comes from join_options().
create policy "join requests: the owner reads open ones" on public.join_requests
  for select to authenticated using (
    status = 'pending' and withdrawn_at is null and public.owns_track(track_id)
    and not exists (select 1 from public.tracks t where t.id = track_id and t.archived_at is not null)
  );

create policy "join choices: only the person" on public.join_choices
  for select to authenticated using (user_id = (select auth.uid()));

-- Restrictive, on top of having no write privilege: an AI token never writes these.
create policy "join requests: no AI insert" on public.join_requests
  as restrictive for insert to authenticated with check ((select auth.jwt() ->> 'client_id') is null);
create policy "join requests: no AI update" on public.join_requests
  as restrictive for update to authenticated using ((select auth.jwt() ->> 'client_id') is null) with check ((select auth.jwt() ->> 'client_id') is null);
create policy "join requests: no AI delete" on public.join_requests
  as restrictive for delete to authenticated using ((select auth.jwt() ->> 'client_id') is null);
create policy "join choices: no AI insert" on public.join_choices
  as restrictive for insert to authenticated with check ((select auth.jwt() ->> 'client_id') is null);
create policy "join choices: no AI update" on public.join_choices
  as restrictive for update to authenticated using ((select auth.jwt() ->> 'client_id') is null) with check ((select auth.jwt() ->> 'client_id') is null);
create policy "join choices: no AI delete" on public.join_choices
  as restrictive for delete to authenticated using ((select auth.jwt() ->> 'client_id') is null);

-- ---------------------------------------------------------------------------
-- (2) A request is gone once the person is in (accepted an invite, or was accepted).
-- ---------------------------------------------------------------------------
create function public.join_request_settled()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status = 'accepted' then
    delete from public.join_requests where track_id = new.track_id and user_id = new.user_id;
  end if;
  return new;
end;
$$;

revoke execute on function public.join_request_settled() from public, anon, authenticated;

create trigger track_collaborators_join_settled after insert or update of status on public.track_collaborators
  for each row execute function public.join_request_settled();

-- ---------------------------------------------------------------------------
-- (3) Asking, withdrawing, deciding (J1, J4–J8)
-- ---------------------------------------------------------------------------
-- Anyone who can see the trail asks (friend or not). Limits (J6): the trail is not full
-- (20 people, invites included, C1); at most 10 open requests per person; at most 20 asks
-- per person in 24 hours (asking again on the same trail renews the same row).
--
-- Silent decline (J5, J20): "open" is everything join_options shows as requested (not
-- withdrawn, and pending or declined in the last 30 days), and every limit is checked
-- before looking at this trail's row, counting only the other trails, so a declined
-- request answers exactly like a pending one on every path. The per-person advisory lock
-- serializes one person's asks across trails, so two at once cannot both pass a cap (J22).
create function public.ask_to_join(p_track uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me uuid := public.collab_caller();
  v_owner uuid;
  v_req public.join_requests%rowtype;
begin
  -- Tracks row first, as every collaboration write (see collab_drop_member).
  select owner_id into v_owner from public.tracks
    where id = p_track and archived_at is null and public.can_view_track(id)
    for update;
  if v_owner is null then
    raise exception 'trail not found' using errcode = 'P0002';
  end if;
  if v_owner = v_me then
    raise exception 'this is your own trail' using errcode = '22023';
  end if;
  if exists (select 1 from public.track_collaborators where track_id = p_track and user_id = v_me and status = 'accepted') then
    return;
  end if;
  if exists (select 1 from public.track_collaborators where track_id = p_track and user_id = v_me and status = 'pending') then
    raise exception 'you are already invited to this trail' using errcode = '22023';
  end if;

  -- One person's asks, one at a time, before counting (as ai_builds and courses).
  perform pg_advisory_xact_lock(hashtext('join:' || v_me::text));

  -- Every limit first, the same for whatever row this trail has (J20).
  if (select count(*) from public.track_collaborators where track_id = p_track) >= 20 then
    raise exception 'a trail has at most 20 collaborators' using errcode = '23514';
  end if;
  if (select count(*) from public.join_requests
      where user_id = v_me and track_id <> p_track and withdrawn_at is null
        and (status = 'pending' or decided_at > now() - interval '30 days')) >= 10 then
    raise exception 'at most 10 open requests to join' using errcode = '23514';
  end if;
  if (select count(*) from public.join_requests
      where user_id = v_me and track_id <> p_track and asked_at > now() - interval '24 hours') >= 20 then
    raise exception 'too many requests to join today' using errcode = '23514';
  end if;

  select * into v_req from public.join_requests where track_id = p_track and user_id = v_me for update;
  if found and v_req.withdrawn_at is null and (v_req.status = 'pending' or v_req.decided_at > now() - interval '30 days') then
    return;  -- already asked (or declined lately, which looks the same to them)
  end if;
  if found and v_req.status = 'declined' and v_req.decided_at > now() - interval '30 days' then
    -- Withdrawn after a silent decline: back to "request sent", still declined (J5), with
    -- the same new asked_at a pending one gets.
    update public.join_requests set withdrawn_at = null, asked_at = now() where track_id = p_track and user_id = v_me;
    return;
  end if;

  insert into public.join_requests (track_id, user_id) values (p_track, v_me)
  on conflict (track_id, user_id) do update
    set status = 'pending', asked_at = now(), decided_at = null, withdrawn_at = null;
end;
$$;

-- The person takes their request back. Harmless when there is none. A declined row stays
-- (marked withdrawn), so withdrawing and asking again cannot get past a decline (J5).
create function public.withdraw_join_request(p_track uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me uuid := public.collab_caller();
begin
  update public.join_requests set withdrawn_at = now()
    where track_id = p_track and user_id = v_me and withdrawn_at is null;
end;
$$;

-- The owner accepts or declines an open request. Accepting makes the person an accepted
-- collaborator and, when they were not friends yet, friends (J1), so C1/C11 keep holding;
-- it also turns collaboration on, since it is on while anyone is in (C3, J7).
-- Declining is silent (J5). An archived trail takes no decision (J21).
--
-- Locks, in the order every path uses (J23): the tracks row (as collab_drop_member's
-- callers and ask_to_join), then the membership row (as respond_collab_invite, whose
-- trigger then deletes the request), then the request, then the friendship. Unfriending
-- deletes one friendships row and takes no other lock, so it cannot invert this order.
create function public.decide_join_request(p_track uuid, p_user uuid, p_accept boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me uuid := public.collab_caller();
  v_archived timestamptz;
begin
  -- Tracks row first, as every collaboration write; also serializes the cap below.
  select archived_at into v_archived from public.tracks where id = p_track and owner_id = v_me for update;
  if not found then
    raise exception 'trail not found' using errcode = 'P0002';
  end if;
  if v_archived is not null then
    raise exception 'this trail is archived' using errcode = '22023';
  end if;
  perform 1 from public.track_collaborators where track_id = p_track and user_id = p_user for update;
  perform 1 from public.join_requests
    where track_id = p_track and user_id = p_user and status = 'pending' and withdrawn_at is null
    for update;
  if not found then
    raise exception 'request not found' using errcode = 'P0002';
  end if;

  if not coalesce(p_accept, false) then
    update public.join_requests set status = 'declined', decided_at = now()
      where track_id = p_track and user_id = p_user;
    return;
  end if;

  if not exists (select 1 from public.track_collaborators where track_id = p_track and user_id = p_user)
    and (select count(*) from public.track_collaborators where track_id = p_track) >= 20 then
    raise exception 'a trail has at most 20 collaborators' using errcode = '23514';
  end if;

  -- Friends first: none yet, one is made (a friend request sent at this very moment meets
  -- the pair index and is left to the update); then a pending one, in either direction,
  -- becomes accepted. friend_status has only 'pending' and 'accepted' (core), so this
  -- always ends in an accepted friendship.
  insert into public.friendships (requester_id, addressee_id, status, responded_at)
    values (p_user, v_me, 'accepted', now())
  on conflict do nothing;
  update public.friendships set status = 'accepted', responded_at = now()
    where status = 'pending'
      and ((requester_id = p_user and addressee_id = v_me) or (requester_id = v_me and addressee_id = p_user));

  -- In, as if they had accepted an invite (a pending invite becomes accepted).
  insert into public.track_collaborators (track_id, user_id, invited_by, status, responded_at)
    values (p_track, p_user, v_me, 'accepted', now())
  on conflict (track_id, user_id) do update
    set status = 'accepted', responded_at = coalesce(public.track_collaborators.responded_at, now());
  -- The trigger above already removed the request; this keeps it explicit.
  delete from public.join_requests where track_id = p_track and user_id = p_user;
end;
$$;

-- ---------------------------------------------------------------------------
-- (4) The choice screen (J2, J3)
-- ---------------------------------------------------------------------------
create function public.set_join_choice(p_track uuid, p_choice text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me uuid := public.collab_caller();
begin
  if p_choice is null or p_choice not in ('follow', 'template', 'collaborate', 'look') then
    raise exception 'unknown choice' using errcode = '22023';
  end if;
  if not exists (select 1 from public.tracks where id = p_track and owner_id <> v_me and archived_at is null and public.can_view_track(id)) then
    raise exception 'trail not found' using errcode = 'P0002';
  end if;
  insert into public.join_choices (user_id, track_id, choice) values (v_me, p_track, p_choice)
  on conflict (user_id, track_id) do update set choice = excluded.choice, chosen_at = now();
end;
$$;

-- What the choice screen shows to the signed-in viewer of someone else's trail: their
-- remembered choice, and the state of each way in. No row for the owner, for anonymous
-- callers, or for a trail the caller cannot see. `requested` is true while a request is
-- open, and also for 30 days after a silent decline (J5). An archived trail shows as full:
-- it takes no request (J21).
create function public.join_options(p_track uuid)
returns table (choice text, following boolean, copy_id uuid, requested boolean, invited boolean, collaborator boolean, friends boolean, full boolean)
language sql
stable
security definer
set search_path = ''
as $$
  select
    (select jc.choice from public.join_choices jc where jc.user_id = (select auth.uid()) and jc.track_id = t.id),
    exists (select 1 from public.track_follows f where f.user_id = (select auth.uid()) and f.track_id = t.id),
    (select c.id from public.tracks c where c.owner_id = (select auth.uid()) and c.source_track_id = t.id order by c.created_at desc limit 1),
    exists (
      select 1 from public.join_requests r
      where r.track_id = t.id and r.user_id = (select auth.uid()) and r.withdrawn_at is null
        and (r.status = 'pending' or r.decided_at > now() - interval '30 days')
    ),
    exists (select 1 from public.track_collaborators c where c.track_id = t.id and c.user_id = (select auth.uid()) and c.status = 'pending'),
    exists (select 1 from public.track_collaborators c where c.track_id = t.id and c.user_id = (select auth.uid()) and c.status = 'accepted'),
    public.are_friends(t.owner_id, (select auth.uid())),
    t.archived_at is not null or (select count(*) from public.track_collaborators c where c.track_id = t.id) >= 20
  from public.tracks t
  where t.id = p_track
    and (select auth.uid()) is not null
    and t.owner_id <> (select auth.uid())
    and public.can_view_track(t.id);
$$;

-- ---------------------------------------------------------------------------
-- (5) The navigation counter counts requests too (C16). Latest collab_badges
-- (20261210000900) plus `requests`; a new output column needs drop and create.
-- ---------------------------------------------------------------------------
drop function public.collab_badges();
create function public.collab_badges()
returns table (invites integer, suggestions integer, requests integer)
language sql
stable
security definer
set search_path = ''
as $$
  select
    (select count(*)::integer from public.track_collaborators c where c.user_id = (select auth.uid()) and c.status = 'pending'),
    (select count(*)::integer from public.track_suggestions s
       join public.tracks t on t.id = s.track_id
       where t.owner_id = (select auth.uid()) and s.status = 'pending'),
    (select count(*)::integer from public.join_requests r
       join public.tracks t on t.id = r.track_id
       where t.owner_id = (select auth.uid()) and t.archived_at is null and r.status = 'pending' and r.withdrawn_at is null);
$$;

revoke execute on function public.ask_to_join(uuid) from public, anon;
revoke execute on function public.withdraw_join_request(uuid) from public, anon;
revoke execute on function public.decide_join_request(uuid, uuid, boolean) from public, anon;
revoke execute on function public.set_join_choice(uuid, text) from public, anon;
revoke execute on function public.join_options(uuid) from public, anon;
revoke execute on function public.collab_badges() from public, anon;

grant execute on function public.ask_to_join(uuid) to authenticated;
grant execute on function public.withdraw_join_request(uuid) to authenticated;
grant execute on function public.decide_join_request(uuid, uuid, boolean) to authenticated;
grant execute on function public.set_join_choice(uuid, text) to authenticated;
grant execute on function public.join_options(uuid) to authenticated;
grant execute on function public.collab_badges() to authenticated;
