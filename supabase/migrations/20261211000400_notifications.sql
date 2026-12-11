-- Notification center (docs/spec-notifications.md; owner decisions N-a, N-b, N-c, build
-- decisions N1+).
--
--   * notifications: one row per thing to tell a person, written only in the database, in
--     the same transaction as the event (AFTER triggers on the event tables; no RPC was
--     recreated). Never for the person who acted (N3). Noisy kinds collapse: several cheers,
--     follows or copies of the same thing within an hour become one row with every actor
--     (N4).
--   * Titles are never stored: my_notifications() reads them live and shows a trail's title
--     only while the recipient can see that trail (N6).
--   * Progress nudges (overdue milestone, idle trail) and retention run from the keep-alive
--     tick with the secret key, through notifications_tick() (N9, N10).
--
-- The recipient reads their rows and marks them read through mark_notifications_read();
-- nobody inserts, updates or deletes them directly. AI tokens read and never write (three
-- restrictive policies, and the write function refuses a client_id). No function here calls
-- set_config, so the AI-token guard of 20261210000400 holds unchanged. Hosted Supabase is not
-- superuser: no extension, no per-function custom parameter.

-- ---------------------------------------------------------------------------
-- (1) The table
-- ---------------------------------------------------------------------------
-- kind + payload is the shape a later email or push sender reads (N-b, N2); nothing about
-- delivery is stored now. The idea-board kinds are reserved for the next feature (N-c).
create table public.notifications (
  id             uuid primary key default gen_random_uuid(),
  recipient_id   uuid not null references public.profiles (id) on delete cascade,
  kind           text not null,
  -- The latest actor, and every distinct actor of a collapsed row, newest first (at most 50).
  -- Null for the nudges the tick writes.
  actor_id       uuid references public.profiles (id) on delete cascade,
  actor_ids      uuid[] not null default '{}',
  track_id       uuid references public.tracks (id) on delete cascade,
  milestone_id   uuid references public.milestones (id) on delete cascade,
  activity_id    uuid references public.activities (id) on delete cascade,
  suggestion_id  uuid references public.track_suggestions (id) on delete cascade,
  -- What collapses together and what dedupes (N4): kind-specific, never shown.
  group_key      text not null check (char_length(group_key) <= 200),
  payload        jsonb not null default '{}' check (jsonb_typeof(payload) = 'object' and octet_length(payload::text) <= 2048),
  created_at     timestamptz not null default now(),
  -- The latest event folded into this row: the list is ordered by it.
  updated_at     timestamptz not null default now(),
  read_at        timestamptz,
  constraint notifications_kind check (kind in (
    'friend_request', 'friend_accepted', 'kudos', 'track_followed', 'track_copied',
    'collab_invite', 'join_request', 'join_accepted', 'suggestion_received', 'suggestion_accepted',
    'suggestion_declined', 'collab_milestone', 'milestone_overdue', 'trail_stale',
    'idea_status', 'idea_reply', 'idea_comment', 'bug_report'
  )),
  constraint notifications_actors check (cardinality(actor_ids) <= 50)
);
create index notifications_recipient_idx on public.notifications (recipient_id, updated_at desc, id desc);
create index notifications_unread_idx on public.notifications (recipient_id) where read_at is null;
create index notifications_group_idx on public.notifications (recipient_id, kind, group_key, created_at desc);
-- The cascades from the referenced rows.
create index notifications_actor_idx on public.notifications (actor_id) where actor_id is not null;
create index notifications_track_idx on public.notifications (track_id) where track_id is not null;
create index notifications_milestone_idx on public.notifications (milestone_id) where milestone_id is not null;
create index notifications_activity_idx on public.notifications (activity_id) where activity_id is not null;
create index notifications_suggestion_idx on public.notifications (suggestion_id) where suggestion_id is not null;
-- The overdue nudge looks for open milestones with a date.
create index milestones_due_open_idx on public.milestones (due_date) where completed_at is null and due_date is not null;

alter table public.notifications enable row level security;

-- Read only for signed-in callers; every write goes through the functions below.
revoke all on public.notifications from anon;
revoke insert, update, delete, truncate, references, trigger on public.notifications from authenticated;

create policy "notifications: only the recipient reads" on public.notifications
  for select to authenticated using (recipient_id = (select auth.uid()));

-- Restrictive, on top of having no write privilege: an AI token never writes these.
create policy "notifications: no AI insert" on public.notifications
  as restrictive for insert to authenticated with check ((select auth.jwt() ->> 'client_id') is null);
create policy "notifications: no AI update" on public.notifications
  as restrictive for update to authenticated using ((select auth.jwt() ->> 'client_id') is null) with check ((select auth.jwt() ->> 'client_id') is null);
create policy "notifications: no AI delete" on public.notifications
  as restrictive for delete to authenticated using ((select auth.jwt() ->> 'client_id') is null);

-- ---------------------------------------------------------------------------
-- (2) Writing one (N3, N4)
-- ---------------------------------------------------------------------------
-- Tells p_recipient about an event by p_actor. Never the actor themselves. With a window, the
-- newest row of the same (recipient, kind, group) created inside it absorbs the event:
--   * p_count false: the actor joins actor_ids; an actor already there changes nothing (a
--     repeat is a duplicate, not news);
--   * p_count true: payload.count goes up (the same collaborator finishing several
--     milestones in an hour).
-- Absorbing makes the row unread again and moves it to the top. Two events for the same group
-- at once queue on an advisory lock, so they cannot both insert.
create function public.notify(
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
begin
  if p_recipient is null or p_recipient = p_actor then
    return;
  end if;
  perform pg_advisory_xact_lock(hashtext('notify:' || p_recipient::text || ':' || p_kind || ':' || p_group));

  if p_window is not null then
    select * into v_row from public.notifications
      where recipient_id = p_recipient and kind = p_kind and group_key = p_group
        and created_at > now() - p_window
      order by created_at desc
      limit 1
      for update;
    if found then
      if not p_count and (p_actor is null or p_actor = any(v_row.actor_ids)) then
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

-- Takes an actor back out of collapsed rows (a cheer taken back, an unfollow); a row left
-- with nobody goes away.
create function public.notify_retract(p_kind text, p_group text, p_actor uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.notifications set
    actor_ids = array_remove(actor_ids, p_actor),
    actor_id = case when actor_id = p_actor then (array_remove(actor_ids, p_actor))[1] else actor_id end
  where kind = p_kind and group_key = p_group and p_actor = any(actor_ids);
  delete from public.notifications where kind = p_kind and group_key = p_group and cardinality(actor_ids) = 0;
end;
$$;

-- ---------------------------------------------------------------------------
-- (3) The events (N-c): AFTER triggers on the event tables
-- ---------------------------------------------------------------------------
-- Friend requests: asked (to the addressee), accepted (to the requester). A request that goes
-- away while pending (cancelled or declined) takes its notification with it; accepting marks
-- it read. The person who accepts is the caller when there is one (decide_join_request also
-- accepts a pending request, J8), else the addressee.
create function public.notify_friendship()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    if new.status = 'pending' then
      perform public.notify(new.addressee_id, 'friend_request', new.requester_id, 'friend:' || new.requester_id, interval '7 days');
    end if;
  elsif tg_op = 'UPDATE' then
    if old.status = 'pending' and new.status = 'accepted' then
      update public.notifications set read_at = now()
        where recipient_id = new.addressee_id and kind = 'friend_request' and group_key = 'friend:' || new.requester_id and read_at is null;
      perform public.notify(new.requester_id, 'friend_accepted', coalesce((select auth.uid()), new.addressee_id), 'friend:' || new.addressee_id, interval '7 days');
    end if;
  elsif old.status = 'pending' then
    delete from public.notifications
      where recipient_id = old.addressee_id and kind = 'friend_request' and group_key = 'friend:' || old.requester_id;
  end if;
  return null;
end;
$$;

create trigger friendships_notify after insert or update of status or delete on public.friendships
  for each row execute function public.notify_friendship();

-- A cheer, to whoever did the activity; several on one activity within an hour collapse.
create function public.notify_kudos()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_a public.activities%rowtype;
begin
  if tg_op = 'INSERT' then
    select * into v_a from public.activities where id = new.activity_id;
    if found then
      perform public.notify(v_a.actor_id, 'kudos', new.user_id, 'kudos:' || v_a.id, interval '1 hour', v_a.track_id, v_a.milestone_id, v_a.id);
    end if;
  else
    perform public.notify_retract('kudos', 'kudos:' || old.activity_id, old.user_id);
  end if;
  return null;
end;
$$;

create trigger kudos_notify after insert or delete on public.kudos
  for each row execute function public.notify_kudos();

-- Someone started following a trail, to its owner; collapses per trail within an hour.
create function public.notify_follow()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_owner uuid;
begin
  if tg_op = 'INSERT' then
    select owner_id into v_owner from public.tracks where id = new.track_id;
    perform public.notify(v_owner, 'track_followed', new.user_id, 'follow:' || new.track_id, interval '1 hour', new.track_id);
  else
    perform public.notify_retract('track_followed', 'follow:' || old.track_id, old.user_id);
  end if;
  return null;
end;
$$;

create trigger track_follows_notify after insert or delete on public.track_follows
  for each row execute function public.notify_follow();

-- A trail copied as a template, to the source's owner: only a person's first copy (as
-- copies_count in copy_track); collapses per trail within an hour. source_track_id is set only
-- by copy_track (guard_track_counters clears it for direct inserts).
create function public.notify_copy()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_owner uuid;
begin
  if new.source_track_id is null
    or exists (select 1 from public.tracks where owner_id = new.owner_id and source_track_id = new.source_track_id and id <> new.id) then
    return null;
  end if;
  select owner_id into v_owner from public.tracks where id = new.source_track_id;
  perform public.notify(v_owner, 'track_copied', new.owner_id, 'copy:' || new.source_track_id, interval '1 hour', new.source_track_id);
  return null;
end;
$$;

create trigger tracks_notify_copy after insert on public.tracks
  for each row execute function public.notify_copy();

-- Invites and memberships (spec-ai-trails C1, spec-join J8):
--   * a pending invite, to the invited friend;
--   * someone the owner let in (a request to join accepted by the owner: the caller is not the
--     person), to that person; their invite notification, if any, is read;
--   * an invite accepted by the person themselves marks their invite notification read;
--   * an invite that goes away while pending (declined, cancelled) takes its notification.
create function public.notify_membership()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me uuid := (select auth.uid());
begin
  if tg_op = 'DELETE' then
    if old.status = 'pending' then
      delete from public.notifications
        where recipient_id = old.user_id and kind = 'collab_invite' and group_key = 'invite:' || old.track_id;
    end if;
    return null;
  end if;

  if tg_op = 'INSERT' and new.status = 'pending' then
    perform public.notify(new.user_id, 'collab_invite', new.invited_by, 'invite:' || new.track_id, interval '30 days', new.track_id);
  elsif new.status = 'accepted' and (tg_op = 'INSERT' or old.status = 'pending') then
    update public.notifications set read_at = now()
      where recipient_id = new.user_id and kind = 'collab_invite' and group_key = 'invite:' || new.track_id and read_at is null;
    if v_me is not null and v_me <> new.user_id then
      perform public.notify(new.user_id, 'join_accepted', v_me, 'joined:' || new.track_id, interval '30 days', new.track_id);
    end if;
  end if;
  return null;
end;
$$;

create trigger track_collaborators_notify after insert or update of status or delete on public.track_collaborators
  for each row execute function public.notify_membership();

-- Requests to join (spec-join): a request that opens (asked, or asked again after a withdrawal
-- or a decline older than 30 days), to the owner. A decline is never told to the person who
-- asked (J5): nothing here writes to them. The owner's notification goes away when the person
-- withdraws, and is read once the owner decides (declined, or accepted: the row is deleted).
-- Re-asking within 30 days of a silent decline keeps the row declined, so the owner hears
-- nothing again.
create function public.notify_join_request()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_owner uuid;
  v_was_open boolean := tg_op <> 'INSERT' and old.status = 'pending' and old.withdrawn_at is null;
  v_is_open boolean := tg_op <> 'DELETE' and new.status = 'pending' and new.withdrawn_at is null;
  v_track uuid := case when tg_op = 'DELETE' then old.track_id else new.track_id end;
  v_user uuid := case when tg_op = 'DELETE' then old.user_id else new.user_id end;
begin
  select owner_id into v_owner from public.tracks where id = v_track;
  if v_is_open and not v_was_open then
    perform public.notify(v_owner, 'join_request', v_user, 'join:' || v_track || ':' || v_user, interval '1 day', v_track);
  elsif v_was_open and not v_is_open then
    if tg_op = 'UPDATE' and new.withdrawn_at is not null then
      delete from public.notifications
        where recipient_id = v_owner and kind = 'join_request' and group_key = 'join:' || v_track || ':' || v_user;
    else
      update public.notifications set read_at = now()
        where recipient_id = v_owner and kind = 'join_request' and group_key = 'join:' || v_track || ':' || v_user and read_at is null;
    end if;
  end if;
  return null;
end;
$$;

create trigger join_requests_notify after insert or update or delete on public.join_requests
  for each row execute function public.notify_join_request();

-- Suggestions (C4, C5): a new one, to the trail's owner; decided, to its author, accepted or
-- declined. A declined suggestion is already shown to its author with its status (C18), so
-- telling them reveals nothing new (N5). Deciding marks the owner's notification read; a
-- withdrawn suggestion is deleted and its notifications go with it (FK cascade).
create function public.notify_suggestion()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_owner uuid;
begin
  select owner_id into v_owner from public.tracks where id = new.track_id;
  if tg_op = 'INSERT' then
    if new.status = 'pending' then
      perform public.notify(v_owner, 'suggestion_received', new.author_id, 'suggestion:' || new.id, null, new.track_id, new.milestone_id, null, new.id);
    end if;
  elsif old.status = 'pending' and new.status in ('accepted', 'rejected') then
    update public.notifications set read_at = now()
      where suggestion_id = new.id and kind = 'suggestion_received' and read_at is null;
    perform public.notify(
      new.author_id,
      case when new.status = 'accepted' then 'suggestion_accepted' else 'suggestion_declined' end,
      coalesce(new.decided_by, v_owner), 'decided:' || new.id, null, new.track_id, new.milestone_id, null, new.id
    );
  end if;
  return null;
end;
$$;

create trigger track_suggestions_notify after insert or update of status on public.track_suggestions
  for each row execute function public.notify_suggestion();

-- A collaborator finished a milestone on someone's trail (complete_shared_milestone writes the
-- activity with the collaborator as actor, C10), to the owner. The same collaborator's
-- completions on one trail within an hour collapse into a count.
create function public.notify_collab_milestone()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_owner uuid;
begin
  if new.type <> 'milestone_completed' then
    return null;
  end if;
  select owner_id into v_owner from public.tracks where id = new.track_id;
  if v_owner is null or v_owner = new.actor_id then
    return null;
  end if;
  perform public.notify(v_owner, 'collab_milestone', new.actor_id, 'collab_done:' || new.track_id || ':' || new.actor_id, interval '1 hour', new.track_id, new.milestone_id, null, null, true);
  return null;
end;
$$;

create trigger activities_notify_collab after insert on public.activities
  for each row execute function public.notify_collab_milestone();

-- ---------------------------------------------------------------------------
-- (4) Reading and marking read (N6, N7)
-- ---------------------------------------------------------------------------
-- The caller's notifications, newest event first, keyset paged by (at, id). Titles are read
-- live and only while the recipient can see the trail now (can_view_track, which includes
-- collaborators), or for an invite that is still pending (as my_collab_invites shows it, C2);
-- otherwise the trail comes back as `hidden` and the screen says "a trail" with no link.
create function public.my_notifications(
  p_unread_only boolean default false, p_before_at timestamptz default null, p_before_id uuid default null, p_limit integer default 20
)
returns table (
  id uuid, kind text, actor_id uuid, actor_handle text, actor_name text, actor_avatar text, actor_count integer,
  track_id uuid, track_title text, track_emoji text, track_color text, track_slug text, track_visibility text,
  track_archived boolean, track_owner_handle text, hidden boolean, subject text, event_count integer,
  at timestamptz, read_at timestamptz
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    n.id, n.kind, p.id, p.handle::text, p.display_name, p.avatar_url, greatest(cardinality(n.actor_ids), 1),
    case when v.ok then t.id end, case when v.ok then t.title end, case when v.ok then t.emoji end,
    case when v.ok then t.color::text end, case when v.ok then t.slug end, case when v.ok then t.visibility::text end,
    case when v.ok then t.archived_at is not null end, case when v.ok then o.handle::text end,
    n.track_id is not null and not v.ok,
    case when v.ok then coalesce(sg.payload ->> 'title', m.title) end,
    coalesce((n.payload ->> 'count')::integer, 1),
    n.updated_at, n.read_at
  from public.notifications n
  left join public.profiles p on p.id = n.actor_id
  left join public.tracks t on t.id = n.track_id
  left join public.profiles o on o.id = t.owner_id
  left join public.milestones m on m.id = n.milestone_id
  left join public.track_suggestions sg on sg.id = n.suggestion_id
  cross join lateral (
    select t.id is not null and (
      public.can_view_track(t.id)
      or (n.kind = 'collab_invite' and exists (
        select 1 from public.track_collaborators c where c.track_id = t.id and c.user_id = n.recipient_id and c.status = 'pending'))
    ) as ok
  ) v
  where n.recipient_id = (select auth.uid())
    and (not coalesce(p_unread_only, false) or n.read_at is null)
    and (p_before_at is null or (n.updated_at, n.id) < (p_before_at, coalesce(p_before_id, 'ffffffff-ffff-ffff-ffff-ffffffffffff'::uuid)))
  order by n.updated_at desc, n.id desc
  limit least(greatest(coalesce(p_limit, 20), 1), 50);
$$;

-- The bell's number: unread, counted up to 100 (the badge shows 99+), off a partial index.
create function public.notifications_unread()
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select count(*)::integer from (
    select 1 from public.notifications where recipient_id = (select auth.uid()) and read_at is null limit 100
  ) x;
$$;

-- Marks the caller's notifications read: the given ids (at most 100), or all of them when
-- p_ids is null. Only the person in the app; an AI token is refused (N8).
create function public.mark_notifications_read(p_ids uuid[] default null)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me uuid := (select auth.uid());
  v_n integer;
begin
  if v_me is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;
  if (select auth.jwt() ->> 'client_id') is not null then
    raise exception 'an AI app cannot change notifications' using errcode = '42501';
  end if;
  if p_ids is not null and cardinality(p_ids) > 100 then
    raise exception 'at most 100 notifications at a time' using errcode = '22023';
  end if;
  update public.notifications set read_at = now()
    where recipient_id = v_me and read_at is null and (p_ids is null or id = any(p_ids));
  get diagnostics v_n = row_count;
  return v_n;
end;
$$;

-- ---------------------------------------------------------------------------
-- (5) The tick (N9, N10): nudges and retention, secret key only
-- ---------------------------------------------------------------------------
-- Run by GET /api/tick with the secret key. Each part is bounded by p_batch and idempotent
-- (it skips what was already written), so a backlog drains over runs and a repeated run
-- writes nothing. One tick at a time (advisory lock).
--   * Overdue: an open milestone whose due date has ended everywhere (the day after it, at
--     12:00 UTC, the end of the day at UTC-12), on a trail that is not archived, due in the
--     last 7 days, once per milestone and due date, to the trail's owner.
--   * Idle: a trail that is not archived, older than 14 days, with something left to do and
--     nothing completed in 14 days, at most once per trail every 14 days, to its owner.
--   * Retention: read notifications older than 90 days and anything older than a year go;
--     each person keeps at most their newest 500.
create function public.notifications_tick(p_batch integer default 500)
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

  return query select v_overdue, v_idle, v_old + v_cap;
end;
$$;

-- ---------------------------------------------------------------------------
-- (6) Who may call what
-- ---------------------------------------------------------------------------
revoke execute on function public.notify(uuid, text, uuid, text, interval, uuid, uuid, uuid, uuid, boolean) from public, anon, authenticated;
revoke execute on function public.notify_retract(text, text, uuid) from public, anon, authenticated;
revoke execute on function public.notify_friendship() from public, anon, authenticated;
revoke execute on function public.notify_kudos() from public, anon, authenticated;
revoke execute on function public.notify_follow() from public, anon, authenticated;
revoke execute on function public.notify_copy() from public, anon, authenticated;
revoke execute on function public.notify_membership() from public, anon, authenticated;
revoke execute on function public.notify_join_request() from public, anon, authenticated;
revoke execute on function public.notify_suggestion() from public, anon, authenticated;
revoke execute on function public.notify_collab_milestone() from public, anon, authenticated;
revoke execute on function public.notifications_tick(integer) from public, anon, authenticated;
revoke execute on function public.my_notifications(boolean, timestamptz, uuid, integer) from public, anon;
revoke execute on function public.notifications_unread() from public, anon;
revoke execute on function public.mark_notifications_read(uuid[]) from public, anon;

grant execute on function public.notifications_tick(integer) to service_role;
grant execute on function public.my_notifications(boolean, timestamptz, uuid, integer) to authenticated;
grant execute on function public.notifications_unread() to authenticated;
grant execute on function public.mark_notifications_read(uuid[]) to authenticated;
