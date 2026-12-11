-- The shared-link choice screen for courses (docs/spec-join.md, "Cursos": owner decisions
-- CJ-a, CJ-b, CJ-c, build decisions CJ1+). A shared course link offers the same three ways
-- in as a trail: follow, use as template, ask to collaborate.
--
--   * course_follows: following a course (CJ-c). It follows each trail of the course the
--     follower can see (course_follow_trails remembers which ones it dealt with and which
--     follows it made), and the trails the owner adds later (a trigger on course_tracks).
--     Unfollowing takes back the trail follows it made, unless another followed course
--     still holds the trail (or the person asks to keep them).
--   * copy_course(): a private copy of the course and of every trail in it the caller can
--     see, in order, through copy_track (CJ-a). The original is untouched.
--   * course_join_requests: one request on the course (CJ-b). The owner approves once: the
--     person becomes an accepted collaborator on every trail of the course at that time (not
--     archived, not full) and a friend. Declines are silent (J5), the limits and the
--     per-person lock are the trail ones (J6, J22).
--   * course_join_choices: what a signed-in person chose on a course's screen (J2).
--
-- Writes go only through the security definer functions below: every writing function
-- refuses a token with a client_id (collab_caller, C13), the API roles have no write
-- privilege on the new tables, and restrictive policies refuse AI tokens on top. No function
-- here turns the AI flag on, so the AI-token guard of 20261210000400 and the list of five
-- functions the tests pin hold unchanged. Hosted Supabase is not superuser: no extension, no
-- per-function custom parameter.
--
-- Recreated (same signatures, from their newest definitions in 20261211000500 and
-- 20261211000300): notify_follow (no per-trail follow notification for a follow made by a
-- course), notify_membership (one course notification instead of one per trail when a course
-- request is approved), collab_badges (counts course requests too), and notify() from
-- 20261211000700, verbatim but for its list of additive kinds, which gains course_followed
-- (CJ16: like track_followed, an unfollow and follow again inside the window does not ring
-- again). notify_retract(), my_notifications() and notifications_tick() are not touched. Three
-- new notification kinds: course_followed, course_join_request, course_join_accepted.

-- ---------------------------------------------------------------------------
-- (1) Tables
-- ---------------------------------------------------------------------------
-- Where a copied course came from (CJ-a), as tracks.source_track_id. The API never writes it
-- (insert and update on courses are granted column by column, 20261211000200).
alter table public.courses
  add column source_course_id uuid references public.courses (id) on delete set null;
create index courses_source_idx on public.courses (owner_id, source_course_id) where source_course_id is not null;

create table public.course_follows (
  user_id     uuid not null references public.profiles (id) on delete cascade,
  course_id   uuid not null references public.courses (id) on delete cascade,
  created_at  timestamptz not null default now(),
  primary key (user_id, course_id)
);
create index course_follows_course_idx on public.course_follows (course_id);

-- The trails a course follow dealt with (followed, or already followed before): a trail is
-- never followed again by the course after the person unfollowed it themselves, even when the
-- owner saves the course again (save_course deletes and inserts every row). `followed` is true
-- when the course made the trail follow, so unfollowing the course takes back only those.
create table public.course_follow_trails (
  user_id     uuid not null,
  course_id   uuid not null,
  track_id    uuid not null references public.tracks (id) on delete cascade,
  followed    boolean not null,
  created_at  timestamptz not null default now(),
  primary key (user_id, course_id, track_id),
  foreign key (user_id, course_id) references public.course_follows (user_id, course_id) on delete cascade
);
create index course_follow_trails_track_idx on public.course_follow_trails (user_id, track_id);
create index course_follow_trails_track_fk_idx on public.course_follow_trails (track_id);

-- One row per (course, person), as join_requests (J4). 'accepting' lives only inside
-- decide_course_join_request, which deletes the row before returning: it tells
-- notify_membership that the trail memberships it writes come from a course approval.
create table public.course_join_requests (
  course_id     uuid not null references public.courses (id) on delete cascade,
  user_id       uuid not null references public.profiles (id) on delete cascade,
  status        text not null default 'pending',
  asked_at      timestamptz not null default now(),
  decided_at    timestamptz,
  withdrawn_at  timestamptz,
  primary key (course_id, user_id),
  constraint course_join_requests_status check (status in ('pending', 'declined', 'accepting')),
  constraint course_join_requests_decided check ((status = 'declined') = (decided_at is not null))
);
create index course_join_requests_user_idx on public.course_join_requests (user_id, asked_at);

-- Every course ask that opens (or seems to reopen) a request, append-only (CJ17): the daily cap
-- counts these, so withdrawing and asking again on the same course cannot reset it. Rows older
-- than a day are pruned by the next ask of the same person. Nobody reads it.
create table public.course_join_asks (
  user_id    uuid not null references public.profiles (id) on delete cascade,
  course_id  uuid not null references public.courses (id) on delete cascade,
  asked_at   timestamptz not null default now()
);
create index course_join_asks_user_idx on public.course_join_asks (user_id, asked_at);
create index course_join_asks_course_idx on public.course_join_asks (course_id);

create table public.course_join_choices (
  user_id    uuid not null references public.profiles (id) on delete cascade,
  course_id  uuid not null references public.courses (id) on delete cascade,
  choice     text not null,
  chosen_at  timestamptz not null default now(),
  primary key (user_id, course_id),
  constraint course_join_choices_choice check (choice in ('follow', 'template', 'collaborate', 'look'))
);
create index course_join_choices_course_idx on public.course_join_choices (course_id);

alter table public.course_follows enable row level security;
alter table public.course_follow_trails enable row level security;
alter table public.course_join_requests enable row level security;
alter table public.course_join_choices enable row level security;
alter table public.course_join_asks enable row level security;

-- Read only for signed-in callers (course_follow_trails: nobody); writes through the functions.
revoke all on public.course_follows, public.course_follow_trails, public.course_join_requests, public.course_join_choices from anon;
revoke all on public.course_follow_trails, public.course_join_asks from anon, authenticated;
revoke insert, update, delete, truncate, references, trigger on public.course_follows, public.course_join_requests, public.course_join_choices from authenticated;

-- The follower reads their own follows; the owner reads who follows their courses.
create policy "course follows: the follower and the owner read" on public.course_follows
  for select to authenticated using (
    user_id = (select auth.uid())
    or exists (select 1 from public.courses c where c.id = course_id and c.owner_id = (select auth.uid()))
  );
-- The owner reads the open requests on their courses; the person asking reads nothing (J5).
-- A request from someone who can no longer see the course (it turned private, or friends-only
-- and they are no longer friends) is not shown, counted or decided while that lasts (CJ15).
-- course_request_shown answers only the course's owner (false for anyone else), so it tells
-- nobody else who can see what.
create function public.course_request_shown(p_course uuid, p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.courses c where c.id = p_course and c.owner_id = (select auth.uid()))
    and public.share_visible_to('course', p_course, p_user);
$$;
revoke execute on function public.course_request_shown(uuid, uuid) from public, anon;
grant execute on function public.course_request_shown(uuid, uuid) to authenticated;

create policy "course join requests: the owner reads open ones" on public.course_join_requests
  for select to authenticated using (
    status = 'pending' and withdrawn_at is null
    and public.course_request_shown(course_id, user_id)
  );
create policy "course join choices: only the person" on public.course_join_choices
  for select to authenticated using (user_id = (select auth.uid()));

-- Restrictive, on top of having no write privilege: an AI token never writes these.
create policy "course follows: no AI insert" on public.course_follows
  as restrictive for insert to authenticated with check ((select auth.jwt() ->> 'client_id') is null);
create policy "course follows: no AI update" on public.course_follows
  as restrictive for update to authenticated using ((select auth.jwt() ->> 'client_id') is null) with check ((select auth.jwt() ->> 'client_id') is null);
create policy "course follows: no AI delete" on public.course_follows
  as restrictive for delete to authenticated using ((select auth.jwt() ->> 'client_id') is null);
create policy "course follow trails: no AI insert" on public.course_follow_trails
  as restrictive for insert to authenticated with check ((select auth.jwt() ->> 'client_id') is null);
create policy "course follow trails: no AI update" on public.course_follow_trails
  as restrictive for update to authenticated using ((select auth.jwt() ->> 'client_id') is null) with check ((select auth.jwt() ->> 'client_id') is null);
create policy "course follow trails: no AI delete" on public.course_follow_trails
  as restrictive for delete to authenticated using ((select auth.jwt() ->> 'client_id') is null);
create policy "course join requests: no AI insert" on public.course_join_requests
  as restrictive for insert to authenticated with check ((select auth.jwt() ->> 'client_id') is null);
create policy "course join requests: no AI update" on public.course_join_requests
  as restrictive for update to authenticated using ((select auth.jwt() ->> 'client_id') is null) with check ((select auth.jwt() ->> 'client_id') is null);
create policy "course join requests: no AI delete" on public.course_join_requests
  as restrictive for delete to authenticated using ((select auth.jwt() ->> 'client_id') is null);
create policy "course join choices: no AI insert" on public.course_join_choices
  as restrictive for insert to authenticated with check ((select auth.jwt() ->> 'client_id') is null);
create policy "course join choices: no AI update" on public.course_join_choices
  as restrictive for update to authenticated using ((select auth.jwt() ->> 'client_id') is null) with check ((select auth.jwt() ->> 'client_id') is null);
create policy "course join choices: no AI delete" on public.course_join_choices
  as restrictive for delete to authenticated using ((select auth.jwt() ->> 'client_id') is null);
create policy "course join asks: no AI insert" on public.course_join_asks
  as restrictive for insert to authenticated with check ((select auth.jwt() ->> 'client_id') is null);
create policy "course join asks: no AI update" on public.course_join_asks
  as restrictive for update to authenticated using ((select auth.jwt() ->> 'client_id') is null) with check ((select auth.jwt() ->> 'client_id') is null);
create policy "course join asks: no AI delete" on public.course_join_asks
  as restrictive for delete to authenticated using ((select auth.jwt() ->> 'client_id') is null);

-- Three new kinds: the full list of 20261211000600 plus course_followed, course_join_request
-- and course_join_accepted.
alter table public.notifications drop constraint notifications_kind;
alter table public.notifications add constraint notifications_kind check (kind in (
  'friend_request', 'friend_accepted', 'kudos', 'track_followed', 'track_copied',
  'collab_invite', 'join_request', 'join_accepted', 'suggestion_received', 'suggestion_accepted',
  'suggestion_declined', 'collab_milestone', 'milestone_overdue', 'trail_stale',
  'track_shared', 'course_shared',
  'course_followed', 'course_join_request', 'course_join_accepted',
  'idea_status', 'idea_reply', 'idea_comment', 'bug_report'
));

-- notify(), from 20261211000700, verbatim but for the additive list: course_followed joins
-- kudos, track_followed and track_copied (CJ16). A follow taken back and given again inside the
-- window is put back quietly instead of ringing the owner again.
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
  v_additive boolean := p_kind in ('kudos', 'track_followed', 'track_copied', 'course_followed');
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

-- notify() has no course argument: it writes the row, and this puts the course on it (the
-- rows of these kinds always carry it, so only a fresh row is missing it).
create function public.notify_course(
  p_recipient uuid, p_kind text, p_actor uuid, p_group text, p_window interval, p_course uuid
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.notify(p_recipient, p_kind, p_actor, p_group, p_window);
  update public.notifications set course_id = p_course
    where recipient_id = p_recipient and kind = p_kind and group_key = p_group and course_id is null;
end;
$$;

-- ---------------------------------------------------------------------------
-- (2) Following a course (CJ-c)
-- ---------------------------------------------------------------------------
-- p_user starts following p_track through p_course, unless the course already dealt with it,
-- the trail is not one they can see (not archived: share_visible_to), or they can no longer see
-- the course itself (it turned private, or friends-only and they are not friends now: CJ14).
-- The bookkeeping row
-- goes first, so notify_follow sees that this follow came from the course.
create function public.course_follow_trail(p_user uuid, p_course uuid, p_track uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_had boolean;
begin
  if exists (select 1 from public.course_follow_trails where user_id = p_user and course_id = p_course and track_id = p_track)
    or not public.share_visible_to('track', p_track, p_user)
    or not public.share_visible_to('course', p_course, p_user)
    or exists (select 1 from public.tracks where id = p_track and owner_id = p_user) then
    return;
  end if;
  v_had := exists (select 1 from public.track_follows where user_id = p_user and track_id = p_track);
  insert into public.course_follow_trails (user_id, course_id, track_id, followed) values (p_user, p_course, p_track, not v_had);
  if not v_had then
    insert into public.track_follows (user_id, track_id) values (p_user, p_track) on conflict do nothing;
  end if;
end;
$$;

-- Follows a course the caller can see (not their own) and each trail of it they can see.
-- Harmless when already following (trails they can see now and the course had not dealt with
-- yet are followed then). Locks the course row first, as check_course_track does, so a trail
-- added at the same moment is either seen here or by the trigger below.
create function public.follow_course(p_course uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me uuid := public.collab_caller();
  v_owner uuid;
  v_track uuid;
begin
  select owner_id into v_owner from public.courses where id = p_course for update;
  if v_owner is null or not public.share_visible_to('course', p_course, v_me) then
    raise exception 'course not found' using errcode = 'P0002';
  end if;
  if v_owner = v_me then
    raise exception 'this is your own course' using errcode = '22023';
  end if;
  insert into public.course_follows (user_id, course_id) values (v_me, p_course) on conflict do nothing;
  for v_track in select track_id from public.course_tracks where course_id = p_course order by position loop
    perform public.course_follow_trail(v_me, p_course, v_track);
  end loop;
end;
$$;

-- Stops following a course. With p_trails (the default), the trail follows this course made
-- go too, except a trail another course the caller follows also dealt with (that course takes
-- the follow over), and the owner's course_followed notification is taken back. Trails the
-- person followed before, or on their own, stay. Without p_trails ("only the course") every
-- trail follow stays as if made by hand: no other course takes it over (so unfollowing that
-- one later leaves it), and the owner's notification stays, since the person still follows the
-- trails (CJ3). Harmless when not following.
create function public.unfollow_course(p_course uuid, p_trails boolean default true)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me uuid := public.collab_caller();
begin
  if coalesce(p_trails, true) then
    -- Another followed course that dealt with the same trail takes the follow over.
    update public.course_follow_trails o set followed = true
      from public.course_follow_trails c
      where c.user_id = v_me and c.course_id = p_course and c.followed
        and o.user_id = v_me and o.track_id = c.track_id and o.course_id <> p_course;
    delete from public.track_follows f
      using public.course_follow_trails c
      where c.user_id = v_me and c.course_id = p_course and c.followed
        and f.user_id = v_me and f.track_id = c.track_id
        and not exists (
          select 1 from public.course_follow_trails o
          where o.user_id = v_me and o.track_id = c.track_id and o.course_id <> p_course
        );
  end if;
  delete from public.course_follows where user_id = v_me and course_id = p_course;
  if found and coalesce(p_trails, true) then
    perform public.notify_retract('course_followed', 'course-follow:' || p_course, v_me);
  end if;
end;
$$;

-- A trail added to a course (a new one, or every row again when save_course rewrites the
-- order): each follower of the course follows it, when they can see it and the course had not
-- dealt with it yet, and they still see the course (course_follow_trail). Runs as the table
-- owner, after check_course_track locked the course row.
create function public.course_tracks_follow()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid;
begin
  for v_user in select user_id from public.course_follows where course_id = new.course_id loop
    perform public.course_follow_trail(v_user, new.course_id, new.track_id);
  end loop;
  return null;
end;
$$;

create trigger course_tracks_follow after insert on public.course_tracks
  for each row execute function public.course_tracks_follow();

-- A trail unfollowed on its own is no longer the course's to take back.
create function public.course_follow_trail_unlinked()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.course_follow_trails set followed = false
    where user_id = old.user_id and track_id = old.track_id and followed;
  return null;
end;
$$;

create trigger track_follows_course_unlink after delete on public.track_follows
  for each row execute function public.course_follow_trail_unlinked();

-- The owner hears about a course follow (one notification, collapsing per course within an
-- hour). Taking it back is unfollow_course's (only when the trails go too, CJ3); a course or
-- profile deleted takes the notification with it.
create function public.notify_course_follow()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_owner uuid;
begin
  select owner_id into v_owner from public.courses where id = new.course_id;
  perform public.notify_course(v_owner, 'course_followed', new.user_id, 'course-follow:' || new.course_id, interval '1 hour', new.course_id);
  return null;
end;
$$;

create trigger course_follows_notify after insert on public.course_follows
  for each row execute function public.notify_course_follow();

-- notify_follow, from 20261211000500: a trail follow made by a course is not told per trail
-- (the owner hears once, about the course).
create or replace function public.notify_follow()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_owner uuid;
begin
  if tg_op = 'INSERT' then
    if exists (select 1 from public.course_follow_trails where user_id = new.user_id and track_id = new.track_id and followed) then
      return null;
    end if;
    select owner_id into v_owner from public.tracks where id = new.track_id;
    perform public.notify(v_owner, 'track_followed', new.user_id, 'follow:' || new.track_id, interval '1 hour', new.track_id);
  else
    perform public.notify_retract('track_followed', 'follow:' || old.track_id, old.user_id);
  end if;
  return null;
end;
$$;

-- ---------------------------------------------------------------------------
-- (3) Use as template (CJ-a)
-- ---------------------------------------------------------------------------
-- A private copy of a course the caller can see (not their own), with a private copy of each
-- trail in it they can see, in course order (course_trails: the same rows the course page
-- shows them), progress at zero. One transaction: a failure (the 50-course cap, K7) leaves
-- nothing behind. Each trail goes through copy_track, so its copies_count and track_copied
-- notification work as for a trail copied on its own. Returns the new course, how many trails
-- were copied and how many the caller could not see (skipped, never named).
create function public.copy_course(p_course uuid)
returns table (course_id uuid, copied integer, skipped integer)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me uuid := public.collab_caller();
  v_src public.courses%rowtype;
  v_new uuid;
  v_track uuid;
  v_pos integer := 0;
begin
  select * into v_src from public.courses c where c.id = p_course;
  if not found or not public.share_visible_to('course', p_course, v_me) then
    raise exception 'course not found' using errcode = 'P0002';
  end if;
  if v_src.owner_id = v_me then
    raise exception 'this is your own course' using errcode = '22023';
  end if;

  insert into public.courses (owner_id, title, goal, emoji, color, visibility, source_course_id)
    values (v_me, v_src.title, v_src.goal, v_src.emoji, v_src.color, 'private', p_course)
    returning id into v_new;

  for v_track in select ct.track_id from public.course_trails(array[p_course]) ct order by ct.position loop
    insert into public.course_tracks (course_id, track_id, position)
      values (v_new, public.copy_track(v_track), v_pos);
    v_pos := v_pos + 1;
  end loop;

  return query select v_new, v_pos,
    ((select count(*) from public.course_tracks x where x.course_id = p_course)::integer - v_pos);
end;
$$;

-- ---------------------------------------------------------------------------
-- (4) Ask to collaborate on a course (CJ-b)
-- ---------------------------------------------------------------------------
-- Anyone who can see the course asks (friend or not). Limits (J6), counted over requests on
-- trails and on courses together, only the others: at most 10 open, at most 20 asks in 24
-- hours. Silent decline (J5, J20): every limit before this course's row, declined answers like
-- pending. The per-person lock is the trail one (J22), so a trail ask and a course ask of the
-- same person queue on each other. Asking when already in every trail of the course is
-- harmless; asking when no trail is left to join (each one archived or at 20 people, or the
-- course is empty) is refused, as asking on a full trail (CJ13). The 24-hour cap counts every
-- course ask from course_join_asks, this course included, so withdrawing and asking again does
-- not reset it (CJ17).
create function public.ask_to_join_course(p_course uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me uuid := public.collab_caller();
  v_owner uuid;
  v_req public.course_join_requests%rowtype;
begin
  select owner_id into v_owner from public.courses where id = p_course for update;
  if v_owner is null or not public.share_visible_to('course', p_course, v_me) then
    raise exception 'course not found' using errcode = 'P0002';
  end if;
  if v_owner = v_me then
    raise exception 'this is your own course' using errcode = '22023';
  end if;
  if public.course_member_of_all(p_course, v_me) then
    return;
  end if;
  if public.course_joinable(p_course, v_me) = 0 then
    raise exception 'nothing in this course to join' using errcode = '23514';
  end if;

  perform pg_advisory_xact_lock(hashtext('join:' || v_me::text));
  delete from public.course_join_asks where user_id = v_me and asked_at <= now() - interval '24 hours';

  if (select count(*) from public.join_requests
        where user_id = v_me and withdrawn_at is null
          and (status = 'pending' or decided_at > now() - interval '30 days'))
     + (select count(*) from public.course_join_requests
        where user_id = v_me and course_id <> p_course and withdrawn_at is null
          and (status = 'pending' or decided_at > now() - interval '30 days')) >= 10 then
    raise exception 'at most 10 open requests to join' using errcode = '23514';
  end if;
  if (select count(*) from public.join_requests where user_id = v_me and asked_at > now() - interval '24 hours')
     + (select count(*) from public.course_join_asks where user_id = v_me and asked_at > now() - interval '24 hours') >= 20 then
    raise exception 'too many requests to join today' using errcode = '23514';
  end if;

  select * into v_req from public.course_join_requests where course_id = p_course and user_id = v_me for update;
  if found and v_req.withdrawn_at is null and (v_req.status = 'pending' or v_req.decided_at > now() - interval '30 days') then
    return;
  end if;
  if found and v_req.status = 'declined' and v_req.decided_at > now() - interval '30 days' then
    update public.course_join_requests set withdrawn_at = null, asked_at = now() where course_id = p_course and user_id = v_me;
    insert into public.course_join_asks (user_id, course_id) values (v_me, p_course);
    return;
  end if;

  insert into public.course_join_asks (user_id, course_id) values (v_me, p_course);
  insert into public.course_join_requests (course_id, user_id) values (p_course, v_me)
  on conflict (course_id, user_id) do update
    set status = 'pending', asked_at = now(), decided_at = null, withdrawn_at = null;
end;
$$;

-- Whether p_user is already an accepted collaborator on every trail of the course that is not
-- archived (and there is at least one).
create function public.course_member_of_all(p_course uuid, p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
      select 1 from public.course_tracks ct join public.tracks t on t.id = ct.track_id
      where ct.course_id = p_course and t.archived_at is null
    )
    and not exists (
      select 1 from public.course_tracks ct join public.tracks t on t.id = ct.track_id
      where ct.course_id = p_course and t.archived_at is null
        and not exists (select 1 from public.track_collaborators c where c.track_id = t.id and c.user_id = p_user and c.status = 'accepted')
    );
$$;

-- How many trails of the course p_user could join now: not archived, not theirs already, and
-- with room (fewer than 20 people, or a row of theirs already there, as decide_join_request).
create function public.course_joinable(p_course uuid, p_user uuid)
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select count(*)::integer
  from public.course_tracks ct join public.tracks t on t.id = ct.track_id
  where ct.course_id = p_course and t.archived_at is null
    and not exists (select 1 from public.track_collaborators c where c.track_id = t.id and c.user_id = p_user and c.status = 'accepted')
    and (
      exists (select 1 from public.track_collaborators c where c.track_id = t.id and c.user_id = p_user)
      or (select count(*) from public.track_collaborators c where c.track_id = t.id) < 20
    );
$$;

create function public.withdraw_course_join_request(p_course uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me uuid := public.collab_caller();
begin
  update public.course_join_requests set withdrawn_at = now()
    where course_id = p_course and user_id = v_me and withdrawn_at is null;
end;
$$;

-- The owner approves or declines an open course request. Approving makes the person an
-- accepted collaborator on every trail of the course right now (CJ-b): archived trails and
-- trails already at 20 people (C1) are skipped; trails the owner adds later are not joined
-- (CJ5). Returns how many trails they joined now. With no trail left to join (each archived
-- or full, or the course empty) approving is refused before anything changes, friendship
-- included (CJ13); the owner can still decline. A request from someone who can no longer see
-- the course is not found (CJ15). Declining is silent (J5).
--
-- Locks: the course row (as ask_to_join_course and check_course_track), the request, then each
-- trail row and membership row in trail id order (J23's tracks before membership), then the
-- friendship (J23: last).
create function public.decide_course_join_request(p_course uuid, p_user uuid, p_accept boolean)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me uuid := public.collab_caller();
  v_track uuid;
  v_joined integer := 0;
begin
  perform 1 from public.courses where id = p_course and owner_id = v_me for update;
  if not found then
    raise exception 'course not found' using errcode = 'P0002';
  end if;
  perform 1 from public.course_join_requests
    where course_id = p_course and user_id = p_user and status = 'pending' and withdrawn_at is null
    for update;
  if not found or not public.share_visible_to('course', p_course, p_user) then
    raise exception 'request not found' using errcode = 'P0002';
  end if;

  if not coalesce(p_accept, false) then
    update public.course_join_requests set status = 'declined', decided_at = now()
      where course_id = p_course and user_id = p_user;
    return 0;
  end if;

  for v_track in
    select t.id from public.course_tracks ct join public.tracks t on t.id = ct.track_id
    where ct.course_id = p_course and t.archived_at is null
    order by t.id
  loop
    perform 1 from public.tracks where id = v_track for update;
    perform 1 from public.track_collaborators where track_id = v_track and user_id = p_user for update;
  end loop;
  if public.course_joinable(p_course, p_user) = 0 then
    raise exception 'nothing in this course to join' using errcode = '23514';
  end if;

  -- Friends first, as decide_join_request (J8, J23).
  insert into public.friendships (requester_id, addressee_id, status, responded_at)
    values (p_user, v_me, 'accepted', now())
  on conflict do nothing;
  update public.friendships set status = 'accepted', responded_at = now()
    where status = 'pending'
      and ((requester_id = p_user and addressee_id = v_me) or (requester_id = v_me and addressee_id = p_user));

  -- Marks the memberships below as coming from this approval (notify_membership).
  update public.course_join_requests set status = 'accepting' where course_id = p_course and user_id = p_user;

  for v_track in
    select t.id from public.course_tracks ct join public.tracks t on t.id = ct.track_id
    where ct.course_id = p_course and t.archived_at is null
    order by ct.position
  loop
    if exists (select 1 from public.track_collaborators where track_id = v_track and user_id = p_user and status = 'accepted') then
      continue;
    end if;
    if not exists (select 1 from public.track_collaborators where track_id = v_track and user_id = p_user)
      and (select count(*) from public.track_collaborators where track_id = v_track) >= 20 then
      continue;
    end if;
    insert into public.track_collaborators (track_id, user_id, invited_by, status, responded_at)
      values (v_track, p_user, v_me, 'accepted', now())
    on conflict (track_id, user_id) do update
      set status = 'accepted', responded_at = coalesce(public.track_collaborators.responded_at, now());
    v_joined := v_joined + 1;
  end loop;

  delete from public.course_join_requests where course_id = p_course and user_id = p_user;
  perform public.notify_course(p_user, 'course_join_accepted', v_me, 'course-joined:' || p_course, interval '30 days', p_course);
  return v_joined;
end;
$$;

-- Course requests and the owner (as notify_join_request): an open one is told to the owner;
-- withdrawn, it goes; decided (declined, or approved: the row is deleted), it is read.
create function public.notify_course_join_request()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_owner uuid;
  v_was_open boolean := tg_op <> 'INSERT' and old.status = 'pending' and old.withdrawn_at is null;
  v_is_open boolean := tg_op <> 'DELETE' and new.status = 'pending' and new.withdrawn_at is null;
  v_course uuid := case when tg_op = 'DELETE' then old.course_id else new.course_id end;
  v_user uuid := case when tg_op = 'DELETE' then old.user_id else new.user_id end;
  v_group text := 'course-join:' || v_course || ':' || v_user;
begin
  select owner_id into v_owner from public.courses where id = v_course;
  if v_owner is null then
    return null;
  end if;
  if v_is_open and not v_was_open then
    perform public.notify_course(v_owner, 'course_join_request', v_user, v_group, interval '1 day', v_course);
  elsif v_was_open and not v_is_open then
    if tg_op = 'UPDATE' and new.withdrawn_at is not null then
      delete from public.notifications where recipient_id = v_owner and kind = 'course_join_request' and group_key = v_group;
    else
      update public.notifications set read_at = now()
        where recipient_id = v_owner and kind = 'course_join_request' and group_key = v_group and read_at is null;
    end if;
  end if;
  return null;
end;
$$;

create trigger course_join_requests_notify after insert or update or delete on public.course_join_requests
  for each row execute function public.notify_course_join_request();

-- notify_membership, from 20261211000500: a membership written by a course approval (the
-- person's course request is 'accepting' on a course holding this trail) is told once, about
-- the course, by decide_course_join_request, not once per trail.
create or replace function public.notify_membership()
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
    if v_me is not null and v_me <> new.user_id
      and not exists (
        select 1 from public.course_join_requests r join public.course_tracks ct on ct.course_id = r.course_id
        where r.user_id = new.user_id and r.status = 'accepting' and ct.track_id = new.track_id
      ) then
      perform public.notify(new.user_id, 'join_accepted', v_me, 'joined:' || new.track_id, interval '30 days', new.track_id);
    end if;
  end if;
  return null;
end;
$$;

-- ---------------------------------------------------------------------------
-- (5) The choice screen for a course (J2, J3)
-- ---------------------------------------------------------------------------
create function public.set_course_join_choice(p_course uuid, p_choice text)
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
  if not exists (select 1 from public.courses where id = p_course and owner_id <> v_me)
    or not public.share_visible_to('course', p_course, v_me) then
    raise exception 'course not found' using errcode = 'P0002';
  end if;
  insert into public.course_join_choices (user_id, course_id, choice) values (v_me, p_course, p_choice)
  on conflict (user_id, course_id) do update set choice = excluded.choice, chosen_at = now();
end;
$$;

-- What the screen shows the signed-in viewer of someone else's course: their remembered choice
-- and each way in. No row for the owner, anonymous callers or a course the caller cannot see.
-- `requested` also stays true for 30 days after a silent decline (J5). `collaborator`: already
-- in every trail of the course they see. `full`: no trail they see left to join (each one at 20
-- people or already theirs). Both look only at the trails the viewer sees (CJ18), so they say
-- nothing about the others. `trails`: the trails they see; `hidden`: how many they do not (CJ-a: the
-- template card says how many are left out, never which).
create function public.course_join_options(p_course uuid)
returns table (choice text, following boolean, copy_id uuid, requested boolean, collaborator boolean, friends boolean, full boolean, trails integer, hidden integer)
language sql
stable
security definer
set search_path = ''
as $$
  select
    (select jc.choice from public.course_join_choices jc where jc.user_id = (select auth.uid()) and jc.course_id = c.id),
    exists (select 1 from public.course_follows f where f.user_id = (select auth.uid()) and f.course_id = c.id),
    (select x.id from public.courses x where x.owner_id = (select auth.uid()) and x.source_course_id = c.id order by x.created_at desc limit 1),
    exists (
      select 1 from public.course_join_requests r
      where r.course_id = c.id and r.user_id = (select auth.uid()) and r.withdrawn_at is null
        and (r.status = 'pending' or r.decided_at > now() - interval '30 days')
    ),
    v.n > 0 and not exists (
      select 1 from public.course_trails(array[c.id]) ct
      where not exists (select 1 from public.track_collaborators m where m.track_id = ct.track_id and m.user_id = (select auth.uid()) and m.status = 'accepted')
    ),
    public.are_friends(c.owner_id, (select auth.uid())),
    not exists (
      select 1 from public.course_trails(array[c.id]) ct
      where not exists (select 1 from public.track_collaborators m where m.track_id = ct.track_id and m.user_id = (select auth.uid()) and m.status = 'accepted')
        and (
          exists (select 1 from public.track_collaborators m where m.track_id = ct.track_id and m.user_id = (select auth.uid()))
          or (select count(*) from public.track_collaborators m where m.track_id = ct.track_id) < 20
        )
    ),
    v.n,
    (select count(*)::integer from public.course_tracks ct where ct.course_id = c.id) - v.n
  from public.courses c
  cross join lateral (select count(*)::integer as n from public.course_trails(array[c.id])) v
  where c.id = p_course
    and (select auth.uid()) is not null
    and c.owner_id <> (select auth.uid())
    and public.share_visible_to('course', c.id, (select auth.uid()));
$$;

-- ---------------------------------------------------------------------------
-- (6) The navigation counter counts course requests too. Latest collab_badges
-- (20261211000300), same columns.
-- ---------------------------------------------------------------------------
create or replace function public.collab_badges()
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
       where t.owner_id = (select auth.uid()) and t.archived_at is null and r.status = 'pending' and r.withdrawn_at is null)
    + (select count(*)::integer from public.course_join_requests r
       join public.courses c on c.id = r.course_id
       where c.owner_id = (select auth.uid()) and r.status = 'pending' and r.withdrawn_at is null
         and public.share_visible_to('course', r.course_id, r.user_id));
$$;

-- ---------------------------------------------------------------------------
-- (7) Who may call what
-- ---------------------------------------------------------------------------
revoke execute on function public.notify_course(uuid, text, uuid, text, interval, uuid) from public, anon, authenticated;
revoke execute on function public.course_follow_trail(uuid, uuid, uuid) from public, anon, authenticated;
revoke execute on function public.course_tracks_follow() from public, anon, authenticated;
revoke execute on function public.course_follow_trail_unlinked() from public, anon, authenticated;
revoke execute on function public.notify_course_follow() from public, anon, authenticated;
revoke execute on function public.notify_follow() from public, anon, authenticated;
revoke execute on function public.notify_course_join_request() from public, anon, authenticated;
revoke execute on function public.notify_membership() from public, anon, authenticated;
revoke execute on function public.course_member_of_all(uuid, uuid) from public, anon, authenticated;
revoke execute on function public.course_joinable(uuid, uuid) from public, anon, authenticated;
revoke execute on function public.follow_course(uuid) from public, anon;
revoke execute on function public.unfollow_course(uuid, boolean) from public, anon;
revoke execute on function public.copy_course(uuid) from public, anon;
revoke execute on function public.ask_to_join_course(uuid) from public, anon;
revoke execute on function public.withdraw_course_join_request(uuid) from public, anon;
revoke execute on function public.decide_course_join_request(uuid, uuid, boolean) from public, anon;
revoke execute on function public.set_course_join_choice(uuid, text) from public, anon;
revoke execute on function public.course_join_options(uuid) from public, anon;
revoke execute on function public.collab_badges() from public, anon;

grant execute on function public.follow_course(uuid) to authenticated;
grant execute on function public.unfollow_course(uuid, boolean) to authenticated;
grant execute on function public.copy_course(uuid) to authenticated;
grant execute on function public.ask_to_join_course(uuid) to authenticated;
grant execute on function public.withdraw_course_join_request(uuid) to authenticated;
grant execute on function public.decide_course_join_request(uuid, uuid, boolean) to authenticated;
grant execute on function public.set_course_join_choice(uuid, text) to authenticated;
grant execute on function public.course_join_options(uuid) to authenticated;
grant execute on function public.collab_badges() to authenticated;
