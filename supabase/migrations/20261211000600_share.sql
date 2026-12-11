-- Share a trail or a course with friends (docs/spec-notifications.md, N20+): the Share dialog
-- copies the link, or sends it to some of the caller's accepted friends as an in-app
-- notification ("Ana shared <title> with you", with an optional message).
--
--   * share_targets(): the caller's friends, each with whether they can see the item, whether
--     the caller shared it with them in the last 24 hours, and whether they are already in it.
--   * share_with_friends(): sends. Every recipient must be an accepted friend; a recipient who
--     cannot see the item at send time is skipped (never told its title); the same sender,
--     item and recipient within 24 hours is skipped too; at most 50 recipients per sender per
--     hour. An AI token is refused.
--   * notifications gains course_id and two kinds; my_notifications() reads courses too and
--     the message.
--
-- No function here calls set_config, so the AI-token guard of 20261210000400 holds unchanged.

-- ---------------------------------------------------------------------------
-- (1) Notifications learn about courses and shares
-- ---------------------------------------------------------------------------
alter table public.notifications
  add column course_id uuid references public.courses (id) on delete cascade;
create index notifications_course_idx on public.notifications (course_id) where course_id is not null;

alter table public.notifications drop constraint notifications_kind;
alter table public.notifications add constraint notifications_kind check (kind in (
  'friend_request', 'friend_accepted', 'kudos', 'track_followed', 'track_copied',
  'collab_invite', 'join_request', 'join_accepted', 'suggestion_received', 'suggestion_accepted',
  'suggestion_declined', 'collab_milestone', 'milestone_overdue', 'trail_stale',
  'track_shared', 'course_shared',
  'idea_status', 'idea_reply', 'idea_comment', 'bug_report'
));

-- ---------------------------------------------------------------------------
-- (2) The log of shares: dedupe and the hourly limit read it. Nobody reads it through the API.
-- ---------------------------------------------------------------------------
create table public.shares (
  id            uuid primary key default gen_random_uuid(),
  sender_id     uuid not null references public.profiles (id) on delete cascade,
  recipient_id  uuid not null references public.profiles (id) on delete cascade,
  kind          text not null,
  item_id       uuid not null,
  created_at    timestamptz not null default now(),
  constraint shares_kind check (kind in ('track', 'course')),
  constraint shares_not_self check (sender_id <> recipient_id)
);
create index shares_sender_idx on public.shares (sender_id, created_at desc);
create index shares_pair_idx on public.shares (sender_id, kind, item_id, recipient_id, created_at desc);
create index shares_recipient_idx on public.shares (recipient_id);

alter table public.shares enable row level security;
revoke all on public.shares from anon, authenticated;

-- Restrictive, on top of having no privilege at all: an AI token never writes these.
create policy "shares: no AI insert" on public.shares
  as restrictive for insert to authenticated with check ((select auth.jwt() ->> 'client_id') is null);
create policy "shares: no AI update" on public.shares
  as restrictive for update to authenticated using ((select auth.jwt() ->> 'client_id') is null) with check ((select auth.jwt() ->> 'client_id') is null);
create policy "shares: no AI delete" on public.shares
  as restrictive for delete to authenticated using ((select auth.jwt() ->> 'client_id') is null);

-- ---------------------------------------------------------------------------
-- (3) Who can see an item, asked about someone else (internal)
-- ---------------------------------------------------------------------------
-- can_view_track and the courses policy answer for the caller (auth.uid()), and are_friends
-- only answers about pairs that include the caller; sharing needs the answer for each
-- recipient. Same rules: the owner; public; friends-only to the owner's accepted friends; a
-- trail also to its accepted collaborators (C2). An archived trail is not shared.
create function public.share_visible_to(p_kind text, p_id uuid, p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select case p_kind
    when 'track' then exists (
      select 1 from public.tracks t
      where t.id = p_id and t.archived_at is null
        and (
          t.owner_id = p_user
          or t.visibility = 'public'
          or (t.visibility = 'friends' and exists (
            select 1 from public.friendships f where f.status = 'accepted'
              and ((f.requester_id = t.owner_id and f.addressee_id = p_user) or (f.requester_id = p_user and f.addressee_id = t.owner_id))))
          or exists (select 1 from public.track_collaborators c where c.track_id = t.id and c.user_id = p_user and c.status = 'accepted')
        ))
    when 'course' then exists (
      select 1 from public.courses c
      where c.id = p_id
        and (
          c.owner_id = p_user
          or c.visibility = 'public'
          or (c.visibility = 'friends' and exists (
            select 1 from public.friendships f where f.status = 'accepted'
              and ((f.requester_id = c.owner_id and f.addressee_id = p_user) or (f.requester_id = p_user and f.addressee_id = c.owner_id))))
        ))
    else false
  end;
$$;

revoke execute on function public.share_visible_to(text, uuid, uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- (4) The dialog's friend list
-- ---------------------------------------------------------------------------
-- The caller's accepted friends, for an item the caller can see: can_see (they would see it
-- now), shared (the caller sent it to them in the last 24 hours) and member (owner or
-- collaborator of the trail, owner of the course). Nothing for an item the caller cannot see.
create function public.share_targets(p_kind text, p_id uuid)
returns table (user_id uuid, handle text, display_name text, avatar_url text, can_see boolean, shared boolean, member boolean)
language sql
stable
security definer
set search_path = ''
as $$
  with me as (select (select auth.uid()) as id),
  friends as (
    select case when f.requester_id = me.id then f.addressee_id else f.requester_id end as uid
    from public.friendships f, me
    where f.status = 'accepted' and me.id in (f.requester_id, f.addressee_id)
  )
  select
    p.id, p.handle::text, p.display_name, p.avatar_url,
    public.share_visible_to(p_kind, p_id, p.id),
    exists (
      select 1 from public.shares s, me
      where s.sender_id = me.id and s.recipient_id = p.id and s.kind = p_kind and s.item_id = p_id
        and s.created_at > now() - interval '24 hours'),
    case p_kind
      when 'track' then exists (select 1 from public.tracks t where t.id = p_id and t.owner_id = p.id)
        or exists (select 1 from public.track_collaborators c where c.track_id = p_id and c.user_id = p.id and c.status = 'accepted')
      else exists (select 1 from public.courses c where c.id = p_id and c.owner_id = p.id)
    end
  from friends fr
  join public.profiles p on p.id = fr.uid
  where (select id from me) is not null
    and public.share_visible_to(p_kind, p_id, (select id from me))
  order by lower(coalesce(p.display_name, p.handle::text)), p.handle;
$$;

-- ---------------------------------------------------------------------------
-- (5) Sending
-- ---------------------------------------------------------------------------
-- Returns how many friends were told now. Refuses (22023) a bad kind, an empty or oversized
-- recipient list, or a message over 280 characters; (P0002) an item the caller cannot see;
-- (42501) a recipient who is not an accepted friend, an AI token or no session; (23514) more
-- than 50 recipients in the last hour. Skips, without telling anyone: recipients who cannot
-- see the item, and those the caller already sent it to in the last 24 hours.
create function public.share_with_friends(p_kind text, p_id uuid, p_recipients uuid[], p_message text default null)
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
-- (6) Reading: courses and the message. Latest my_notifications (20261211000400) plus the
-- course columns and `message`; a new output column needs drop and create. A course shows
-- only while the recipient can see it (the courses policy, for the caller), like a trail (N6).
-- ---------------------------------------------------------------------------
drop function public.my_notifications(boolean, timestamptz, uuid, integer);
create function public.my_notifications(
  p_unread_only boolean default false, p_before_at timestamptz default null, p_before_id uuid default null, p_limit integer default 20
)
returns table (
  id uuid, kind text, actor_id uuid, actor_handle text, actor_name text, actor_avatar text, actor_count integer,
  track_id uuid, track_title text, track_emoji text, track_color text, track_slug text, track_visibility text,
  track_archived boolean, track_owner_handle text, hidden boolean, subject text, event_count integer,
  at timestamptz, read_at timestamptz,
  course_id uuid, course_title text, course_emoji text, course_color text, course_slug text, course_visibility text,
  course_owner_handle text, message text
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
    (n.track_id is not null and not v.ok) or (n.course_id is not null and not cv.ok),
    case when v.ok then coalesce(sg.payload ->> 'title', m.title) end,
    coalesce((n.payload ->> 'count')::integer, 1),
    n.updated_at, n.read_at,
    case when cv.ok then c.id end, case when cv.ok then c.title end, case when cv.ok then c.emoji end,
    case when cv.ok then c.color::text end, case when cv.ok then c.slug end, case when cv.ok then c.visibility::text end,
    case when cv.ok then co.handle::text end,
    case when (n.track_id is null or v.ok) and (n.course_id is null or cv.ok) then n.payload ->> 'message' end
  from public.notifications n
  left join public.profiles p on p.id = n.actor_id
  left join public.tracks t on t.id = n.track_id
  left join public.profiles o on o.id = t.owner_id
  left join public.milestones m on m.id = n.milestone_id
  left join public.track_suggestions sg on sg.id = n.suggestion_id
  left join public.courses c on c.id = n.course_id
  left join public.profiles co on co.id = c.owner_id
  cross join lateral (
    select t.id is not null and (
      public.can_view_track(t.id)
      or (n.kind = 'collab_invite' and exists (
        select 1 from public.track_collaborators tc where tc.track_id = t.id and tc.user_id = n.recipient_id and tc.status = 'pending'))
    ) as ok
  ) v
  cross join lateral (
    select c.id is not null and (
      c.owner_id = n.recipient_id or c.visibility = 'public'
      or (c.visibility = 'friends' and public.are_friends(c.owner_id, n.recipient_id))
    ) as ok
  ) cv
  where n.recipient_id = (select auth.uid())
    and (not coalesce(p_unread_only, false) or n.read_at is null)
    and (p_before_at is null or (n.updated_at, n.id) < (p_before_at, coalesce(p_before_id, 'ffffffff-ffff-ffff-ffff-ffffffffffff'::uuid)))
  order by n.updated_at desc, n.id desc
  limit least(greatest(coalesce(p_limit, 20), 1), 50);
$$;

revoke execute on function public.share_targets(text, uuid) from public, anon;
revoke execute on function public.share_with_friends(text, uuid, uuid[], text) from public, anon;
revoke execute on function public.my_notifications(boolean, timestamptz, uuid, integer) from public, anon;

grant execute on function public.share_targets(text, uuid) to authenticated;
grant execute on function public.share_with_friends(text, uuid, uuid[], text) to authenticated;
grant execute on function public.my_notifications(boolean, timestamptz, uuid, integer) to authenticated;
