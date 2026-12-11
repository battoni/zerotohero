-- Fixes to the notification center and Share after review (docs/spec-notifications.md, N26+).
-- 20261211000500_notifications.sql and 20261211000600_share.sql are applied and never edited;
-- everything changes here.
--
--   * notify(): a repeat by the same actor changes nothing only for the additive kinds
--     (cheers, follows, copies). For the state kinds (invite, friend request and accept, join
--     request and accept, and anything else with a window) a match resurfaces the row: newest
--     event, unread again. So a re-invite after removal, a friend request after an unfriend or
--     a request to join after removal is told again (N27).
--   * Undo and redo is not news: the same actor taking back a cheer, follow or copy and giving
--     it again within the window is put back quietly, as the row was (N28). A small log,
--     notification_retractions, remembers the retraction for the window.
--   * actor_id and milestone_id stop deleting collapsed rows: on delete set null; a deleted
--     profile is pruned from actor_ids (a row left with nobody goes) and a deleted milestone
--     takes only its overdue nudge (N29).
--   * Share: only the owner sends a trail or course that is not public to friends; anyone who
--     sees a public one may. share_targets() returns no friend rows (and never `member`) to a
--     non-owner of a non-public item, and refuses an AI token (N26).
--   * The tick prunes the share log after 2 days and the retraction log after 1 day (N30).
--
-- Recreated (same signatures, from their newest definitions in 20261211000500/000600):
-- notify, notify_retract, notifications_tick, share_targets, share_with_friends. my_notifications
-- and notifications_unread are not touched. No function here calls set_config.

-- ---------------------------------------------------------------------------
-- (1) Deletes that no longer take collapsed rows with them (N29)
-- ---------------------------------------------------------------------------
alter table public.notifications drop constraint notifications_actor_id_fkey;
alter table public.notifications add constraint notifications_actor_id_fkey
  foreign key (actor_id) references public.profiles (id) on delete set null;
alter table public.notifications drop constraint notifications_milestone_id_fkey;
alter table public.notifications add constraint notifications_milestone_id_fkey
  foreign key (milestone_id) references public.milestones (id) on delete set null;

-- Who appears in a collapsed row, for the prune below.
create index notifications_actor_ids_idx on public.notifications using gin (actor_ids);

-- A deleted profile leaves every row it acted in; a row left with nobody goes (there is no one
-- to name). The nudges never had an actor and are not touched.
create function public.notifications_prune_actor()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ids uuid[];
begin
  with u as (
    update public.notifications set
      actor_ids = array_remove(actor_ids, old.id),
      actor_id = (array_remove(actor_ids, old.id))[1]
    where old.id = any(actor_ids)
    returning id, actor_ids
  )
  select coalesce(array_agg(id), '{}') into v_ids from u where cardinality(actor_ids) = 0;
  delete from public.notifications where id = any(v_ids);
  return null;
end;
$$;

create trigger profiles_prune_notification_actors after delete on public.profiles
  for each row execute function public.notifications_prune_actor();

-- A deleted milestone takes its own overdue nudge (it was only about that milestone); every
-- other row keeps going without it (the screen falls back to its plain text).
create function public.notifications_drop_overdue()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.notifications where milestone_id = old.id and kind = 'milestone_overdue';
  return old;
end;
$$;

create trigger milestones_drop_overdue_notifications before delete on public.milestones
  for each row execute function public.notifications_drop_overdue();

-- ---------------------------------------------------------------------------
-- (2) Undo and redo (N28): the retraction log
-- ---------------------------------------------------------------------------
-- One row per (recipient, kind, group, actor) taken back, with how the notification looked, so
-- the same actor giving it again within the window puts it back quietly. Nobody reads it through
-- the API; the tick prunes it after a day (the windows are an hour).
create table public.notification_retractions (
  recipient_id     uuid not null references public.profiles (id) on delete cascade,
  kind             text not null,
  group_key        text not null,
  actor_id         uuid not null references public.profiles (id) on delete cascade,
  -- The row the actor left, and how it was then: put back as it was if it is gone.
  notification_id  uuid not null,
  row_created_at   timestamptz not null,
  row_updated_at   timestamptz not null,
  row_read_at      timestamptz,
  retracted_at     timestamptz not null default now(),
  primary key (recipient_id, kind, group_key, actor_id)
);
create index notification_retractions_at_idx on public.notification_retractions (retracted_at);
create index notification_retractions_actor_idx on public.notification_retractions (actor_id);

alter table public.notification_retractions enable row level security;
revoke all on public.notification_retractions from anon, authenticated;

create policy "notification_retractions: no AI insert" on public.notification_retractions
  as restrictive for insert to authenticated with check ((select auth.jwt() ->> 'client_id') is null);
create policy "notification_retractions: no AI update" on public.notification_retractions
  as restrictive for update to authenticated using ((select auth.jwt() ->> 'client_id') is null) with check ((select auth.jwt() ->> 'client_id') is null);
create policy "notification_retractions: no AI delete" on public.notification_retractions
  as restrictive for delete to authenticated using ((select auth.jwt() ->> 'client_id') is null);

-- ---------------------------------------------------------------------------
-- (3) notify() and notify_retract(), from 20261211000500 (N27, N28)
-- ---------------------------------------------------------------------------
-- Tells p_recipient about an event by p_actor. Never the actor themselves. With a window, the
-- newest row of the same (recipient, kind, group) created inside it absorbs the event:
--   * p_count true: payload.count goes up (the same collaborator finishing several
--     milestones in an hour);
--   * a new actor joins actor_ids;
--   * the same actor again: for the additive kinds (kudos, track_followed, track_copied) a
--     duplicate, nothing changes; for every other kind (a state that ended and began again:
--     invite, friend request or accept, join request or accept, the idea board's) the row
--     resurfaces.
-- Absorbing or resurfacing makes the row unread again and moves it to the top. Before that, an
-- additive event by an actor who took the same thing back within the window is put back
-- quietly: into the row they left (no newer time, read state unchanged), or, if that row went
-- away, as a row like the one that went. Two events for the same group at once queue on an
-- advisory lock, so they cannot both insert.
create or replace function public.notify(
  p_recipient uuid, p_kind text, p_actor uuid, p_group text, p_window interval,
  p_track uuid default null, p_milestone uuid default null, p_activity uuid default null,
  p_suggestion uuid default null, p_count boolean default false
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.notifications%rowtype;
  v_back public.notification_retractions%rowtype;
  v_additive boolean := p_kind in ('kudos', 'track_followed', 'track_copied');
begin
  if p_recipient is null or p_recipient = p_actor then
    return;
  end if;
  perform pg_advisory_xact_lock(hashtext('notify:' || p_recipient::text || ':' || p_kind || ':' || p_group));

  if p_window is not null and v_additive and p_actor is not null and not p_count then
    delete from public.notification_retractions r
      where r.recipient_id = p_recipient and r.kind = p_kind and r.group_key = p_group and r.actor_id = p_actor
      returning * into v_back;
    if found and v_back.retracted_at > now() - p_window then
      update public.notifications set
        actor_ids = case when cardinality(actor_ids) = 0 then array[p_actor] else (actor_ids || p_actor)[1:50] end,
        actor_id = coalesce(actor_id, p_actor)
      where id = v_back.notification_id and not (p_actor = any(actor_ids));
      if not found and not exists (select 1 from public.notifications where id = v_back.notification_id) then
        insert into public.notifications (id, recipient_id, kind, actor_id, actor_ids, track_id, milestone_id, activity_id, suggestion_id, group_key, created_at, updated_at, read_at)
        values (v_back.notification_id, p_recipient, p_kind, p_actor, array[p_actor], p_track, p_milestone, p_activity, p_suggestion, p_group,
                v_back.row_created_at, v_back.row_updated_at, v_back.row_read_at);
      end if;
      return;
    end if;
  end if;

  if p_window is not null then
    select * into v_row from public.notifications
      where recipient_id = p_recipient and kind = p_kind and group_key = p_group
        and created_at > now() - p_window
      order by created_at desc
      limit 1
      for update;
    if found then
      if not p_count and (p_actor is null or (v_additive and p_actor = any(v_row.actor_ids))) then
        return;
      end if;
      update public.notifications set
        actor_id = coalesce(p_actor, actor_id),
        actor_ids = case when p_actor is null then actor_ids
          else (array[p_actor] || array_remove(actor_ids, p_actor))[1:50] end,
        milestone_id = coalesce(p_milestone, milestone_id),
        activity_id = coalesce(p_activity, activity_id),
        payload = case when p_count
          then jsonb_set(payload, '{count}', to_jsonb(coalesce((payload ->> 'count')::integer, 1) + 1))
          else payload end,
        updated_at = now(),
        read_at = null
      where id = v_row.id;
      return;
    end if;
  end if;

  insert into public.notifications (recipient_id, kind, actor_id, actor_ids, track_id, milestone_id, activity_id, suggestion_id, group_key, payload)
  values (
    p_recipient, p_kind, p_actor, case when p_actor is null then '{}'::uuid[] else array[p_actor] end,
    p_track, p_milestone, p_activity, p_suggestion, p_group,
    case when p_count then '{"count": 1}'::jsonb else '{}'::jsonb end
  );
end;
$$;

-- Takes an actor back out of collapsed rows (a cheer taken back, an unfollow); a row left with
-- nobody goes away. Each row left is remembered for a while (N28), so giving it again puts it
-- back quietly instead of ringing the bell.
create or replace function public.notify_retract(p_kind text, p_group text, p_actor uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.notification_retractions as r
    (recipient_id, kind, group_key, actor_id, notification_id, row_created_at, row_updated_at, row_read_at)
  select n.recipient_id, n.kind, n.group_key, p_actor, n.id, n.created_at, n.updated_at, n.read_at
    from public.notifications n
    join public.profiles rp on rp.id = n.recipient_id
    where n.kind = p_kind and n.group_key = p_group and p_actor = any(n.actor_ids)
      -- Not while a profile is being deleted (the cheers and follows cascade from it): there is
      -- nobody to remember it for.
      and exists (select 1 from public.profiles ap where ap.id = p_actor)
  on conflict (recipient_id, kind, group_key, actor_id) do update set
    notification_id = excluded.notification_id, row_created_at = excluded.row_created_at,
    row_updated_at = excluded.row_updated_at, row_read_at = excluded.row_read_at, retracted_at = now();

  update public.notifications set
    actor_ids = array_remove(actor_ids, p_actor),
    actor_id = case when actor_id = p_actor then (array_remove(actor_ids, p_actor))[1] else actor_id end
  where kind = p_kind and group_key = p_group and p_actor = any(actor_ids);
  delete from public.notifications where kind = p_kind and group_key = p_group and cardinality(actor_ids) = 0;
end;
$$;

-- ---------------------------------------------------------------------------
-- (4) Share: only the owner sends what is not public (N26), from 20261211000600
-- ---------------------------------------------------------------------------
-- The caller's accepted friends, for an item the caller can see: can_see (they would see it
-- now), shared (the caller sent it to them in the last 24 hours) and member (owner or
-- collaborator of the trail, owner of the course). Nothing for an item the caller cannot see.
-- A non-owner gets friend rows only for a public item, where everyone can see it and can_see
-- tells nothing, and never `member`: otherwise the list would reveal which of their friends are
-- the owner's friends or the trail's collaborators. An AI token is refused.
create or replace function public.share_targets(p_kind text, p_id uuid)
returns table (user_id uuid, handle text, display_name text, avatar_url text, can_see boolean, shared boolean, member boolean)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_me uuid := (select auth.uid());
  v_owner boolean;
  v_public boolean;
begin
  if v_me is null then
    return;
  end if;
  if (select auth.jwt() ->> 'client_id') is not null then
    raise exception 'an AI app cannot share' using errcode = '42501';
  end if;
  if not public.share_visible_to(p_kind, p_id, v_me) then
    return;
  end if;
  if p_kind = 'track' then
    select t.owner_id = v_me, t.visibility = 'public' into v_owner, v_public from public.tracks t where t.id = p_id;
  else
    select c.owner_id = v_me, c.visibility = 'public' into v_owner, v_public from public.courses c where c.id = p_id;
  end if;
  if not v_owner and not v_public then
    return;
  end if;

  return query
  with friends as (
    select case when f.requester_id = v_me then f.addressee_id else f.requester_id end as uid
    from public.friendships f
    where f.status = 'accepted' and v_me in (f.requester_id, f.addressee_id)
  )
  select
    p.id, p.handle::text, p.display_name, p.avatar_url,
    public.share_visible_to(p_kind, p_id, p.id),
    exists (
      select 1 from public.shares s
      where s.sender_id = v_me and s.recipient_id = p.id and s.kind = p_kind and s.item_id = p_id
        and s.created_at > now() - interval '24 hours'),
    v_owner and case p_kind
      when 'track' then exists (select 1 from public.track_collaborators c where c.track_id = p_id and c.user_id = p.id and c.status = 'accepted')
      else false
    end
  from friends fr
  join public.profiles p on p.id = fr.uid
  order by lower(coalesce(p.display_name, p.handle::text)), p.handle;
end;
$$;

-- Returns how many friends were told now. Refuses (22023) a bad kind, an empty or oversized
-- recipient list, or a message over 280 characters; (P0002) an item the caller cannot see;
-- (42501) a non-owner sending an item that is not public (N26), a recipient who is not an
-- accepted friend, an AI token or no session; (23514) more than 50 recipients in the last
-- hour. Skips, without telling anyone: recipients who cannot see the item, and those the caller
-- already sent it to in the last 24 hours.
create or replace function public.share_with_friends(p_kind text, p_id uuid, p_recipients uuid[], p_message text default null)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me uuid := (select auth.uid());
  v_message text := nullif(btrim(coalesce(p_message, ''), E' \t\r\n'), '');
  v_recipients uuid[];
  v_new uuid[];
  v_track uuid;
  v_course uuid;
  v_kind text;
  v_r uuid;
  v_sent integer := 0;
begin
  if v_me is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;
  if (select auth.jwt() ->> 'client_id') is not null then
    raise exception 'an AI app cannot share' using errcode = '42501';
  end if;
  if p_kind is null or p_kind not in ('track', 'course') then
    raise exception 'unknown kind' using errcode = '22023';
  end if;
  if v_message is not null and char_length(v_message) > 280 then
    raise exception 'a message has at most 280 characters' using errcode = '22023';
  end if;
  select coalesce(array_agg(distinct r), '{}') into v_recipients
    from unnest(coalesce(p_recipients, '{}'::uuid[])) r where r is not null and r <> v_me;
  if cardinality(v_recipients) = 0 or cardinality(v_recipients) > 50 then
    raise exception 'choose between 1 and 50 friends' using errcode = '22023';
  end if;
  if not public.share_visible_to(p_kind, p_id, v_me) then
    raise exception 'not found' using errcode = 'P0002';
  end if;
  if not exists (
    select 1 from public.tracks t where p_kind = 'track' and t.id = p_id and (t.owner_id = v_me or t.visibility = 'public')
    union all
    select 1 from public.courses c where p_kind = 'course' and c.id = p_id and (c.owner_id = v_me or c.visibility = 'public')
  ) then
    raise exception 'only the owner can send this to friends' using errcode = '42501';
  end if;
  if exists (
    select 1 from unnest(v_recipients) r
    where not exists (
      select 1 from public.friendships f where f.status = 'accepted'
        and ((f.requester_id = v_me and f.addressee_id = r) or (f.requester_id = r and f.addressee_id = v_me)))
  ) then
    raise exception 'you can only share with your friends' using errcode = '42501';
  end if;

  -- One sender at a time, so two sends at once cannot both pass the hourly limit.
  perform pg_advisory_xact_lock(hashtext('share:' || v_me::text));

  -- Who is told now: can see it, and was not sent this item by me in the last 24 hours.
  select coalesce(array_agg(r), '{}') into v_new
    from unnest(v_recipients) r
    where public.share_visible_to(p_kind, p_id, r)
      and not exists (
        select 1 from public.shares s
        where s.sender_id = v_me and s.recipient_id = r and s.kind = p_kind and s.item_id = p_id
          and s.created_at > now() - interval '24 hours');

  if (select count(*) from public.shares where sender_id = v_me and created_at > now() - interval '1 hour') + cardinality(v_new) > 50 then
    raise exception 'too many shares this hour' using errcode = '23514';
  end if;

  v_kind := case p_kind when 'track' then 'track_shared' else 'course_shared' end;
  v_track := case p_kind when 'track' then p_id end;
  v_course := case p_kind when 'course' then p_id end;
  foreach v_r in array v_new loop
    insert into public.shares (sender_id, recipient_id, kind, item_id) values (v_me, v_r, p_kind, p_id);
    insert into public.notifications (recipient_id, kind, actor_id, actor_ids, track_id, course_id, group_key, payload)
    values (
      v_r, v_kind, v_me, array[v_me], v_track, v_course, 'share:' || p_kind || ':' || p_id || ':' || v_me,
      case when v_message is null then '{}'::jsonb else jsonb_build_object('message', v_message) end
    );
    v_sent := v_sent + 1;
  end loop;
  return v_sent;
end;
$$;

-- ---------------------------------------------------------------------------
-- (5) The tick, from 20261211000500, plus the logs' pruning (N30)
-- ---------------------------------------------------------------------------
-- As before (overdue, idle, retention), and then: shares older than 2 days go (dedupe reads 24
-- hours, the limit 1 hour) and retractions older than a day go (the windows are an hour), both
-- bounded like retention. `removed` still counts notifications only.
create index shares_created_idx on public.shares (created_at);

create or replace function public.notifications_tick(p_batch integer default 500)
returns table (overdue integer, idle integer, removed integer)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_batch integer := least(greatest(coalesce(p_batch, 500), 1), 5000);
  v_ended date := ((now() at time zone 'utc') - interval '12 hours')::date;
  v_overdue integer;
  v_idle integer;
  v_old integer;
  v_cap integer;
begin
  perform pg_advisory_xact_lock(hashtext('notifications_tick'));

  insert into public.notifications (recipient_id, kind, track_id, milestone_id, group_key, payload)
  select d.owner_id, 'milestone_overdue', d.track_id, d.id, d.grp, jsonb_build_object('due', d.due_date)
  from (
    select m.id, m.track_id, m.due_date, t.owner_id, 'overdue:' || m.id || ':' || m.due_date as grp
    from public.milestones m
    join public.tracks t on t.id = m.track_id
    where m.completed_at is null
      and m.due_date is not null
      and m.due_date < v_ended
      and m.due_date >= v_ended - 7
      and t.archived_at is null
      and not exists (
        select 1 from public.notifications n
        where n.recipient_id = t.owner_id and n.kind = 'milestone_overdue' and n.group_key = 'overdue:' || m.id || ':' || m.due_date)
    order by m.due_date desc, m.id
    limit v_batch
  ) d;
  get diagnostics v_overdue = row_count;

  insert into public.notifications (recipient_id, kind, track_id, group_key)
  select i.owner_id, 'trail_stale', i.id, 'stale:' || i.id
  from (
    select t.id, t.owner_id
    from public.tracks t
    where t.archived_at is null
      and t.created_at < now() - interval '14 days'
      and exists (select 1 from public.milestones m where m.track_id = t.id and m.completed_at is null)
      and not exists (select 1 from public.milestones m where m.track_id = t.id and m.completed_at > now() - interval '14 days')
      and not exists (
        select 1 from public.notifications n
        where n.recipient_id = t.owner_id and n.kind = 'trail_stale' and n.group_key = 'stale:' || t.id
          and n.created_at > now() - interval '14 days')
    order by t.created_at, t.id
    limit v_batch
  ) i;
  get diagnostics v_idle = row_count;

  delete from public.notifications where id in (
    select n.id from public.notifications n
    where (n.read_at is not null and n.updated_at < now() - interval '90 days')
       or n.updated_at < now() - interval '365 days'
    limit v_batch * 10
  );
  get diagnostics v_old = row_count;

  delete from public.notifications where id in (
    select r.id from (
      select n.id, row_number() over (partition by n.recipient_id order by n.updated_at desc, n.id desc) as rn
      from public.notifications n
      where n.recipient_id in (select recipient_id from public.notifications group by recipient_id having count(*) > 500)
    ) r
    where r.rn > 500
    limit v_batch * 10
  );
  get diagnostics v_cap = row_count;

  delete from public.shares where id in (
    select s.id from public.shares s where s.created_at < now() - interval '2 days' limit v_batch * 10
  );

  delete from public.notification_retractions r where (r.recipient_id, r.kind, r.group_key, r.actor_id) in (
    select x.recipient_id, x.kind, x.group_key, x.actor_id from public.notification_retractions x
    where x.retracted_at < now() - interval '1 day' limit v_batch * 10
  );

  return query select v_overdue, v_idle, v_old + v_cap;
end;
$$;

-- ---------------------------------------------------------------------------
-- (6) Who may call what (create or replace keeps the grants; restated for the new ones)
-- ---------------------------------------------------------------------------
revoke execute on function public.notifications_prune_actor() from public, anon, authenticated;
revoke execute on function public.notifications_drop_overdue() from public, anon, authenticated;
revoke execute on function public.notify(uuid, text, uuid, text, interval, uuid, uuid, uuid, uuid, boolean) from public, anon, authenticated;
revoke execute on function public.notify_retract(text, text, uuid) from public, anon, authenticated;
revoke execute on function public.notifications_tick(integer) from public, anon, authenticated;
revoke execute on function public.share_targets(text, uuid) from public, anon;
revoke execute on function public.share_with_friends(text, uuid, uuid[], text) from public, anon;

grant execute on function public.notifications_tick(integer) to service_role;
grant execute on function public.share_targets(text, uuid) to authenticated;
grant execute on function public.share_with_friends(text, uuid, uuid[], text) to authenticated;
