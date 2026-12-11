-- Ideas & bug reports (docs/spec-ideas.md; owner decisions I1–I4, build decisions I5+).
--
--   * app_admins: who runs the board (the owner). Managed only in the SQL editor: no client
--     reads or writes it; is_app_admin() answers for the caller.
--   * ideas: one table for both kinds (I1). An idea is read by every signed-in person; a bug
--     report only by its reporter and the admins. A hidden one only by the admins.
--   * idea_votes (one per person and idea), idea_comments (is_official for the admins'
--     replies, hidden_at for moderation), idea_attachments (screenshots, I2).
--   * The idea-files bucket: private; an object is uploaded only to a registered path, read by
--     whoever can read its idea (a bug's screenshots: reporter + admins), swept by the tick.
--   * Admin acts go through admin_* functions: status with the note, merge, hide.
--   * Notifications (I4) come from AFTER triggers, as in 20261211000500 (N1): status changed,
--     official reply, comment; new bug report to the admins. Never to whoever acted. Titles are
--     read live and only while the recipient can still read the idea (N6).
--
--   * Throttles count an append-only log (idea_rate_log), never the surviving rows: withdrawing a
--     submission, deleting a comment or a screenshot gives nothing back (I11, I21).
--
-- Follows 20261211000700_notifications_fixes.sql and recreates none of its functions (notify,
-- notify_retract, notifications_tick, share_targets, share_with_friends). notify() has no
-- idea_id or payload, so notify_idea() below carries the 0700 rules that apply to these kinds:
-- every idea kind is a state kind, so a matching row in the window resurfaces (N27); a deleted
-- comment is taken back out of the author's collapsed row and remembered in the retraction log
-- of 0700 (N28), so commenting again within the hour puts it back quietly instead of ringing
-- (I22); rows keep actor_ids, so notifications_prune_actor (N29) prunes a deleted actor from them
-- too. my_notifications() is recreated from its 20261211000600 body (0700 did not touch it),
-- adding the idea columns.
--
-- AI tokens (client_id claim) read what their person reads and never write here: restrictive
-- policies on every table and on the bucket, and the admin functions refuse a client_id. No
-- function here turns the RPC flag of 20261210000400 on, so the pinned list stays at five.
-- Hosted Supabase is not superuser: no extension, no per-function custom parameter.

-- ---------------------------------------------------------------------------
-- (1) Admins
-- ---------------------------------------------------------------------------
create table public.app_admins (
  user_id     uuid primary key references public.profiles (id) on delete cascade,
  created_at  timestamptz not null default now()
);

alter table public.app_admins enable row level security;
-- No policy and no privilege: only the SQL editor (and the functions below) touch it.
revoke all on public.app_admins from anon, authenticated;

create policy "app_admins: no AI insert" on public.app_admins
  as restrictive for insert to authenticated with check ((select auth.jwt() ->> 'client_id') is null);
create policy "app_admins: no AI update" on public.app_admins
  as restrictive for update to authenticated using ((select auth.jwt() ->> 'client_id') is null) with check ((select auth.jwt() ->> 'client_id') is null);
create policy "app_admins: no AI delete" on public.app_admins
  as restrictive for delete to authenticated using ((select auth.jwt() ->> 'client_id') is null);

-- Whether the caller runs the board. Used by the policies below and by the app (to show the
-- admin tools; the database still checks every act).
create function public.is_app_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.app_admins where user_id = (select auth.uid()));
$$;

-- ---------------------------------------------------------------------------
-- (2) Ideas and bug reports
-- ---------------------------------------------------------------------------
create table public.ideas (
  id                 uuid primary key default gen_random_uuid(),
  -- Kept when the author's account goes (an idea others voted on stays); their bug reports
  -- are removed with the account (profiles_drop_bug_reports below).
  author_id          uuid default auth.uid() references public.profiles (id) on delete set null,
  type               text not null,
  title              text not null,
  description        text not null default '',
  area               text,
  status             text not null default 'received',
  -- The admin's public note on the status ("planned for January", "duplicate of…").
  admin_note         text,
  votes_count        integer not null default 0 check (votes_count >= 0),
  comments_count     integer not null default 0 check (comments_count >= 0),
  merged_into        uuid references public.ideas (id) on delete set null,
  hidden_at          timestamptz,
  status_changed_at  timestamptz,
  delivered_at       timestamptz,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  constraint ideas_type check (type in ('idea', 'bug')),
  constraint ideas_title check (char_length(btrim(title)) between 3 and 120),
  constraint ideas_description check (char_length(description) <= 5000),
  constraint ideas_area check (area is null or area in ('trails', 'courses', 'friends', 'ai', 'notifications', 'other')),
  constraint ideas_status check (status in ('received', 'under_review', 'planned', 'in_progress', 'delivered', 'declined', 'merged')),
  constraint ideas_note check (admin_note is null or char_length(admin_note) <= 2000),
  -- A merged one points at its original while it exists (a deleted original leaves it merged, pointing nowhere).
  constraint ideas_merged check (merged_into is null or status = 'merged'),
  constraint ideas_not_self check (merged_into is null or merged_into <> id)
);
create index ideas_board_idx on public.ideas (type, votes_count desc, created_at desc);
create index ideas_new_idx on public.ideas (type, created_at desc);
create index ideas_author_idx on public.ideas (author_id, created_at desc);
create index ideas_merged_idx on public.ideas (merged_into) where merged_into is not null;

alter table public.ideas enable row level security;
revoke all on public.ideas from anon;
-- The person writes type, title, description and area once; everything else is the
-- database's (counters) or the admins' (status, note, merge, hidden), through functions.
revoke insert, update on public.ideas from authenticated;
-- Not the id: the database picks it and the insert returns it (I24).
grant insert (type, title, description, area) on public.ideas to authenticated;

-- Who reads an idea (I1), for the caller: any signed-in person reads an idea; a bug report
-- only its reporter; a hidden one nobody but the admins, who read everything.
create function public.can_view_idea(p_idea uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select (select auth.uid()) is not null and exists (
    select 1 from public.ideas i
    where i.id = p_idea
      and (
        public.is_app_admin()
        or (i.hidden_at is null and (i.type = 'idea' or i.author_id = (select auth.uid())))
      )
  );
$$;

create policy "ideas: read ideas, own bugs; admins all" on public.ideas
  for select to authenticated using (
    (select public.is_app_admin())
    or (hidden_at is null and (type = 'idea' or author_id = (select auth.uid())))
  );
create policy "ideas: the author submits" on public.ideas
  for insert to authenticated with check (author_id = (select auth.uid()));
-- The author takes back one nobody acted on yet; the admins remove anything.
create policy "ideas: the author withdraws an untouched one; admins remove" on public.ideas
  for delete to authenticated using (
    (author_id = (select auth.uid()) and status = 'received' and votes_count = 0 and comments_count = 0)
    or (select public.is_app_admin())
  );

create policy "ideas: no AI insert" on public.ideas
  as restrictive for insert to authenticated with check ((select auth.jwt() ->> 'client_id') is null);
create policy "ideas: no AI update" on public.ideas
  as restrictive for update to authenticated using ((select auth.jwt() ->> 'client_id') is null) with check ((select auth.jwt() ->> 'client_id') is null);
create policy "ideas: no AI delete" on public.ideas
  as restrictive for delete to authenticated using ((select auth.jwt() ->> 'client_id') is null);

-- The throttles' memory (I11, I21): one row per submission, comment and screenshot registered,
-- written by the BEFORE INSERT triggers and never removed by what the person does afterwards.
-- Counting surviving rows instead would let submit+upload+withdraw (storage) or
-- comment+delete+comment (the author's bell) loop forever. Nobody reads it through the API; each
-- person's rows older than a day go when they write again, and the tick's idea sweep trims the
-- rest (idea_rate_log_trim).
create table public.idea_rate_log (
  user_id  uuid not null references public.profiles (id) on delete cascade,
  kind     text not null check (kind in ('idea', 'comment', 'upload')),
  at       timestamptz not null default now()
);
create index idea_rate_log_user_idx on public.idea_rate_log (user_id, kind, at);
create index idea_rate_log_at_idx on public.idea_rate_log (at);

alter table public.idea_rate_log enable row level security;
revoke all on public.idea_rate_log from anon, authenticated;

create policy "idea_rate_log: no AI insert" on public.idea_rate_log
  as restrictive for insert to authenticated with check ((select auth.jwt() ->> 'client_id') is null);
create policy "idea_rate_log: no AI update" on public.idea_rate_log
  as restrictive for update to authenticated using ((select auth.jwt() ->> 'client_id') is null) with check ((select auth.jwt() ->> 'client_id') is null);
create policy "idea_rate_log: no AI delete" on public.idea_rate_log
  as restrictive for delete to authenticated using ((select auth.jwt() ->> 'client_id') is null);

-- Counts one more act of p_kind for p_user, or refuses it: ideas 5 an hour and 20 a day,
-- comments 30 an hour, screenshots 25 an hour and 100 a day (5 per submission at the
-- submission limits). Admins are not throttled (nor logged). Serialized per person and kind, so
-- two tabs cannot pass it together.
create function public.idea_throttle(p_user uuid, p_kind text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_hour integer := case p_kind when 'idea' then 5 when 'comment' then 30 when 'upload' then 25 end;
  v_day integer := case p_kind when 'idea' then 20 when 'upload' then 100 end;
  v_what text := case p_kind when 'idea' then 'ideas' when 'comment' then 'comments' else 'screenshots' end;
begin
  perform pg_advisory_xact_lock(hashtext('idea_rate:' || p_kind || ':' || p_user::text));
  if exists (select 1 from public.app_admins where user_id = p_user) then
    return;
  end if;
  delete from public.idea_rate_log where user_id = p_user and kind = p_kind and at < now() - interval '1 day';
  if (select count(*) from public.idea_rate_log where user_id = p_user and kind = p_kind and at > now() - interval '1 hour') >= v_hour then
    raise exception 'too many % this hour', v_what using errcode = '23514';
  end if;
  if v_day is not null and (select count(*) from public.idea_rate_log where user_id = p_user and kind = p_kind) >= v_day then
    raise exception 'too many % today', v_what using errcode = '23514';
  end if;
  insert into public.idea_rate_log (user_id, kind) values (p_user, p_kind);
end;
$$;

-- What the tick's idea sweep trims: log rows older than a day (the longest window). service_role only.
create function public.idea_rate_log_trim()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_n integer;
begin
  delete from public.idea_rate_log where at < now() - interval '1 day';
  get diagnostics v_n = row_count;
  return v_n;
end;
$$;

-- Spam (I11): the throttle above. Also trims the title.
create function public.enforce_idea_limits()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  new.title := btrim(new.title);
  new.description := btrim(new.description);
  if new.author_id is null then
    raise exception 'an idea needs its author' using errcode = '42501';
  end if;
  perform public.idea_throttle(new.author_id, 'idea');
  return new;
end;
$$;

create trigger ideas_limits before insert on public.ideas
  for each row execute function public.enforce_idea_limits();

-- A person's bug reports go with their account: their screenshots may show private trails
-- (the objects are swept by the tick once their rows are gone). Their ideas stay, authorless.
create function public.drop_bug_reports()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.ideas where author_id = old.id and type = 'bug';
  return old;
end;
$$;

create trigger profiles_drop_bug_reports before delete on public.profiles
  for each row execute function public.drop_bug_reports();

-- ---------------------------------------------------------------------------
-- (3) Votes
-- ---------------------------------------------------------------------------
create table public.idea_votes (
  idea_id     uuid not null references public.ideas (id) on delete cascade,
  user_id     uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  created_at  timestamptz not null default now(),
  primary key (idea_id, user_id)
);
create index idea_votes_user_idx on public.idea_votes (user_id);

alter table public.idea_votes enable row level security;
revoke all on public.idea_votes from anon;
revoke insert, update on public.idea_votes from authenticated;
grant insert (idea_id) on public.idea_votes to authenticated;

-- Who voted is nobody else's business: each person reads their own votes; the idea carries the count.
create policy "idea_votes: own" on public.idea_votes
  for select to authenticated using (user_id = (select auth.uid()));
-- Only ideas get votes (a bug is not a popularity contest), only visible and not merged ones.
create policy "idea_votes: vote on a visible idea" on public.idea_votes
  for insert to authenticated with check (
    user_id = (select auth.uid())
    and exists (
      select 1 from public.ideas i
      where i.id = idea_id and i.type = 'idea' and i.hidden_at is null and i.status <> 'merged'
    )
  );
create policy "idea_votes: take back own" on public.idea_votes
  for delete to authenticated using (user_id = (select auth.uid()));

create policy "idea_votes: no AI insert" on public.idea_votes
  as restrictive for insert to authenticated with check ((select auth.jwt() ->> 'client_id') is null);
create policy "idea_votes: no AI update" on public.idea_votes
  as restrictive for update to authenticated using ((select auth.jwt() ->> 'client_id') is null) with check ((select auth.jwt() ->> 'client_id') is null);
create policy "idea_votes: no AI delete" on public.idea_votes
  as restrictive for delete to authenticated using ((select auth.jwt() ->> 'client_id') is null);

-- votes_count is recounted under the idea's row lock (I8). The lock is its own statement on
-- purpose: under READ COMMITTED a single UPDATE whose sub-select counts would take its snapshot
-- before waiting for a concurrent voter's lock, and write a count that misses that vote. After
-- the lock, the recount is a new statement with a new snapshot that sees every committed vote.
-- FOR NO KEY UPDATE, not FOR UPDATE: the vote's foreign key already holds a KEY SHARE lock on
-- the idea, and two voters upgrading that to FOR UPDATE would deadlock each other.
-- A vote that raced a merge or a hide (the insert policy read the idea before it changed) is
-- refused here, after the lock, where the idea is current (I25).
create function public.sync_idea_votes()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_idea uuid := case when tg_op = 'DELETE' then old.idea_id else new.idea_id end;
begin
  perform 1 from public.ideas where id = v_idea for no key update;
  if tg_op = 'INSERT' and exists (
    select 1 from public.ideas where id = v_idea and (status = 'merged' or hidden_at is not null)
  ) then
    raise exception 'this idea no longer takes votes' using errcode = '42501';
  end if;
  update public.ideas set votes_count = (select count(*) from public.idea_votes where idea_id = v_idea)
    where id = v_idea;
  return null;
end;
$$;

create trigger idea_votes_count after insert or delete on public.idea_votes
  for each row execute function public.sync_idea_votes();

-- ---------------------------------------------------------------------------
-- (4) Comments
-- ---------------------------------------------------------------------------
create table public.idea_comments (
  id           uuid primary key default gen_random_uuid(),
  idea_id      uuid not null references public.ideas (id) on delete cascade,
  author_id    uuid default auth.uid() references public.profiles (id) on delete set null,
  body         text not null,
  -- An admin's reply on behalf of the board, stamped when written.
  is_official  boolean not null default false,
  hidden_at    timestamptz,
  created_at   timestamptz not null default now(),
  constraint idea_comments_body check (char_length(btrim(body)) between 1 and 2000)
);
create index idea_comments_idea_idx on public.idea_comments (idea_id, created_at);
create index idea_comments_author_idx on public.idea_comments (author_id, created_at desc);

alter table public.idea_comments enable row level security;
revoke all on public.idea_comments from anon;
revoke insert, update on public.idea_comments from authenticated;
grant insert (idea_id, body, is_official) on public.idea_comments to authenticated;

-- A comment is read with its idea (a bug's thread: reporter + admins); a hidden one only by the admins.
create policy "idea_comments: read with the idea" on public.idea_comments
  for select to authenticated using (
    public.can_view_idea(idea_id) and (hidden_at is null or (select public.is_app_admin()))
  );
-- Anyone who reads the idea comments on it while it is open (not hidden, not merged); only an
-- admin writes an official reply.
create policy "idea_comments: comment on a readable idea" on public.idea_comments
  for insert to authenticated with check (
    author_id = (select auth.uid())
    and public.can_view_idea(idea_id)
    and exists (select 1 from public.ideas i where i.id = idea_id and i.hidden_at is null and i.status <> 'merged')
    and (not is_official or (select public.is_app_admin()))
  );
create policy "idea_comments: own or admin deletes" on public.idea_comments
  for delete to authenticated using (author_id = (select auth.uid()) or (select public.is_app_admin()));

create policy "idea_comments: no AI insert" on public.idea_comments
  as restrictive for insert to authenticated with check ((select auth.jwt() ->> 'client_id') is null);
create policy "idea_comments: no AI update" on public.idea_comments
  as restrictive for update to authenticated using ((select auth.jwt() ->> 'client_id') is null) with check ((select auth.jwt() ->> 'client_id') is null);
create policy "idea_comments: no AI delete" on public.idea_comments
  as restrictive for delete to authenticated using ((select auth.jwt() ->> 'client_id') is null);

-- Spam (I11): at most 30 comments an hour per person, admins aside, counted in idea_rate_log
-- (a deleted comment still counts).
create function public.enforce_idea_comment_limits()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  new.body := btrim(new.body);
  if new.author_id is null then
    raise exception 'a comment needs its author' using errcode = '42501';
  end if;
  perform public.idea_throttle(new.author_id, 'comment');
  return new;
end;
$$;

create trigger idea_comments_limits before insert on public.idea_comments
  for each row execute function public.enforce_idea_comment_limits();

-- comments_count counts what everyone sees: hidden comments are out. Recounted under the
-- idea's row lock, taken in its own statement first, as sync_idea_votes (I8).
create function public.sync_idea_comments()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_idea uuid := case when tg_op = 'DELETE' then old.idea_id else new.idea_id end;
begin
  perform 1 from public.ideas where id = v_idea for no key update;
  update public.ideas set comments_count = (
    select count(*) from public.idea_comments where idea_id = v_idea and hidden_at is null
  ) where id = v_idea;
  return null;
end;
$$;

create trigger idea_comments_count after insert or delete or update of hidden_at on public.idea_comments
  for each row execute function public.sync_idea_comments();

-- ---------------------------------------------------------------------------
-- (5) Screenshots (I2): row before upload, only registered paths
-- ---------------------------------------------------------------------------
-- The path is {idea}/{file}: fixed by the ids, never by the file name, and readable through
-- the idea's own visibility (a bug's screenshots follow the bug).
create table public.idea_attachments (
  id            uuid primary key default gen_random_uuid(),
  idea_id       uuid not null references public.ideas (id) on delete cascade,
  uploader_id   uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  mime_type     text not null check (mime_type in ('image/png', 'image/jpeg', 'image/webp', 'image/gif')),
  size_bytes    integer not null check (size_bytes between 1 and 5242880),
  storage_path  text not null unique,
  created_at    timestamptz not null default now(),
  constraint idea_attachments_path check (storage_path = idea_id::text || '/' || id::text)
);
create index idea_attachments_idea_idx on public.idea_attachments (idea_id, created_at);

alter table public.idea_attachments enable row level security;
revoke all on public.idea_attachments from anon;
revoke insert, update on public.idea_attachments from authenticated;
-- Neither the id nor the path: the database picks the id and writes the path from it (the
-- trigger below), and the insert returns both (I24). A client can never aim a row at the path
-- of an object it did not upload (an orphan waiting for the sweep, say).
grant insert (idea_id, mime_type, size_bytes) on public.idea_attachments to authenticated;

create policy "idea_attachments: read with the idea" on public.idea_attachments
  for select to authenticated using (public.can_view_idea(idea_id));
-- The author adds screenshots to their own submission while nobody acted on it yet.
create policy "idea_attachments: the author registers" on public.idea_attachments
  for insert to authenticated with check (
    uploader_id = (select auth.uid())
    and exists (
      select 1 from public.ideas i
      where i.id = idea_id and i.author_id = (select auth.uid()) and i.status = 'received' and i.hidden_at is null
    )
  );
create policy "idea_attachments: uploader or admin deletes" on public.idea_attachments
  for delete to authenticated using (uploader_id = (select auth.uid()) or (select public.is_app_admin()));

create policy "idea_attachments: no AI insert" on public.idea_attachments
  as restrictive for insert to authenticated with check ((select auth.jwt() ->> 'client_id') is null);
create policy "idea_attachments: no AI update" on public.idea_attachments
  as restrictive for update to authenticated using ((select auth.jwt() ->> 'client_id') is null) with check ((select auth.jwt() ->> 'client_id') is null);
create policy "idea_attachments: no AI delete" on public.idea_attachments
  as restrictive for delete to authenticated using ((select auth.jwt() ->> 'client_id') is null);

-- Writes the path from the ids; at most 5 screenshots per submission (locks the idea row
-- first, so two uploads cannot pass together); and counts the registration in the person's
-- throttle (I21: 25 an hour, 100 a day), so withdrawing and submitting again gives no new room.
create function public.enforce_idea_attachment_count()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  new.storage_path := new.idea_id::text || '/' || new.id::text;
  perform 1 from public.ideas where id = new.idea_id for update;
  if (select count(*) from public.idea_attachments where idea_id = new.idea_id) >= 5 then
    raise exception 'at most 5 screenshots per submission' using errcode = '23514';
  end if;
  perform public.idea_throttle(new.uploader_id, 'upload');
  return new;
end;
$$;

create trigger idea_attachments_count before insert on public.idea_attachments
  for each row execute function public.enforce_idea_attachment_count();

-- No orphaned objects, as ai_build_files (B25): a row whose object is still stored cannot be
-- deleted on its own; the app removes the object first. A cascade from the idea or the account
-- is let through, and the tick sweeps what it leaves.
create function public.guard_idea_attachment_delete()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (select 1 from public.ideas where id = old.idea_id)
     or not exists (select 1 from public.profiles where id = old.uploader_id) then
    return old;
  end if;
  if exists (select 1 from storage.objects where bucket_id = 'idea-files' and name = old.storage_path) then
    raise exception 'remove the stored file before its row' using errcode = '55000';
  end if;
  return old;
end;
$$;

create trigger idea_attachments_guard_delete before delete on public.idea_attachments
  for each row execute function public.guard_idea_attachment_delete();

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('idea-files', 'idea-files', false, 5242880, array['image/png', 'image/jpeg', 'image/webp', 'image/gif'])
on conflict (id) do nothing;

-- Upload only a registered path, by the person who registered it, and only while the idea is
-- still untouched by the admins (received, not hidden), as registering: once the board acted
-- on it, the picture they saw cannot be swapped (I23).
create policy "idea files: upload a registered file" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'idea-files'
    and exists (
      select 1 from public.idea_attachments a
      join public.ideas i on i.id = a.idea_id
      where a.storage_path = objects.name and a.uploader_id = (select auth.uid())
        and i.status = 'received' and i.hidden_at is null
    )
  );
-- Read with the idea: an idea's screenshots by every signed-in person, a bug's only by its
-- reporter and the admins (I1, I2).
create policy "idea files: read with the idea" on storage.objects
  for select to authenticated
  using (
    bucket_id = 'idea-files'
    and exists (
      select 1 from public.idea_attachments a
      where a.storage_path = objects.name and public.can_view_idea(a.idea_id)
    )
  );
-- The uploader removes it under the same rule (received, not hidden); an admin always. After
-- that, the evidence stays as the admins saw it (I23).
create policy "idea files: uploader or admin deletes" on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'idea-files'
    and exists (
      select 1 from public.idea_attachments a
      join public.ideas i on i.id = a.idea_id
      where a.storage_path = objects.name
        and (
          (select public.is_app_admin())
          or (a.uploader_id = (select auth.uid()) and i.status = 'received' and i.hidden_at is null)
        )
    )
  );

create policy "idea files: no AI token uploads" on storage.objects
  as restrictive for insert to authenticated
  with check (bucket_id <> 'idea-files' or (select auth.jwt() ->> 'client_id') is null);
create policy "idea files: no AI token updates" on storage.objects
  as restrictive for update to authenticated
  using (bucket_id <> 'idea-files' or (select auth.jwt() ->> 'client_id') is null)
  with check (bucket_id <> 'idea-files' or (select auth.jwt() ->> 'client_id') is null);
create policy "idea files: no AI token deletes" on storage.objects
  as restrictive for delete to authenticated
  using (bucket_id <> 'idea-files' or (select auth.jwt() ->> 'client_id') is null);

-- What the keep-alive tick sweeps, as ai_build_files_to_sweep (B25, B26): objects older than
-- an hour with no row, or bigger than their row declared. service_role only.
create function public.idea_files_to_sweep(p_limit integer default 100)
returns table (name text, file_id uuid, reason text)
language sql
stable
security definer
set search_path = ''
as $$
  select o.name, a.id, case when a.id is null then 'orphan' else 'size' end
  from storage.objects o
  left join public.idea_attachments a on a.storage_path = o.name
  where o.bucket_id = 'idea-files'
    and o.created_at < now() - interval '1 hour'
    and (
      a.id is null
      or (o.metadata ->> 'size' ~ '^[0-9]{1,18}$' and (o.metadata ->> 'size')::bigint > a.size_bytes)
    )
  order by o.created_at
  limit least(greatest(coalesce(p_limit, 100), 1), 1000)
$$;

-- ---------------------------------------------------------------------------
-- (6) Admin acts
-- ---------------------------------------------------------------------------
-- Every one: signed in, an admin, and the person in the app (an AI token is refused).
create function public.require_app_admin()
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if (select auth.uid()) is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;
  if (select auth.jwt() ->> 'client_id') is not null then
    raise exception 'an AI app cannot moderate' using errcode = '42501';
  end if;
  if not public.is_app_admin() then
    raise exception 'admins only' using errcode = '42501';
  end if;
end;
$$;

-- Status with its public note. 'merged' only through admin_merge_idea. Moving a merged one back
-- to any other status unmerges it (its moved votes stay on the target). delivered_at is set on
-- the first delivery and cleared when a delivery is walked back.
create function public.admin_set_idea_status(p_idea uuid, p_status text, p_note text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
begin
  perform public.require_app_admin();
  if p_status is null or p_status not in ('received', 'under_review', 'planned', 'in_progress', 'delivered', 'declined') then
    raise exception 'unknown status' using errcode = '22023';
  end if;
  if v_note is not null and char_length(v_note) > 2000 then
    raise exception 'a note has at most 2000 characters' using errcode = '22023';
  end if;
  update public.ideas set
    status_changed_at = case when status <> p_status then now() else status_changed_at end,
    delivered_at = case when p_status = 'delivered' then coalesce(delivered_at, now()) else null end,
    status = p_status,
    merged_into = null,
    admin_note = v_note,
    updated_at = now()
  where id = p_idea;
  if not found then
    raise exception 'not found' using errcode = 'P0002';
  end if;
end;
$$;

-- A duplicate into its original: the duplicate's votes move over (someone who voted on both
-- counts once), and it becomes 'merged', pointing at the original. Same kind only; the target
-- must be visible and not merged itself. Its comments stay on it (I10). There are never
-- chains: what was already merged into the duplicate now points at the original too (I26).
-- Both rows are locked first, in id order (two merges cannot deadlock), in their own statement
-- (the counts the vote triggers write see every committed vote, I8).
create function public.admin_merge_idea(p_idea uuid, p_into uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_src public.ideas%rowtype;
  v_dst public.ideas%rowtype;
begin
  perform public.require_app_admin();
  if p_idea is null or p_into is null or p_idea = p_into then
    raise exception 'an idea cannot be merged into itself' using errcode = '22023';
  end if;
  perform 1 from public.ideas where id in (p_idea, p_into) order by id for no key update;
  select * into v_src from public.ideas where id = p_idea;
  select * into v_dst from public.ideas where id = p_into;
  if v_src.id is null or v_dst.id is null then
    raise exception 'not found' using errcode = 'P0002';
  end if;
  if v_src.status = 'merged' then
    raise exception 'already merged' using errcode = '22023';
  end if;
  if v_dst.status = 'merged' or v_dst.hidden_at is not null or v_dst.type <> v_src.type then
    raise exception 'pick a visible, unmerged target of the same kind' using errcode = '22023';
  end if;
  insert into public.idea_votes (idea_id, user_id, created_at)
    select p_into, user_id, created_at from public.idea_votes where idea_id = p_idea
    on conflict (idea_id, user_id) do nothing;
  delete from public.idea_votes where idea_id = p_idea;
  update public.ideas set
    status = 'merged', merged_into = p_into, status_changed_at = now(), delivered_at = null, updated_at = now()
  where id = p_idea;
  -- Flatten: the duplicate's own duplicates (their votes already moved to it, and now on) follow.
  update public.ideas set merged_into = p_into, updated_at = now() where merged_into = p_idea;
end;
$$;

-- Spam off the board (and back): a hidden idea is read only by the admins, its author included (I6).
create function public.admin_set_idea_hidden(p_idea uuid, p_hidden boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.require_app_admin();
  update public.ideas set hidden_at = case when p_hidden then coalesce(hidden_at, now()) end, updated_at = now()
    where id = p_idea;
  if not found then
    raise exception 'not found' using errcode = 'P0002';
  end if;
end;
$$;

create function public.admin_set_comment_hidden(p_comment uuid, p_hidden boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.require_app_admin();
  update public.idea_comments set hidden_at = case when p_hidden then coalesce(hidden_at, now()) end
    where id = p_comment;
  if not found then
    raise exception 'not found' using errcode = 'P0002';
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- (7) Notifications (I4)
-- ---------------------------------------------------------------------------
alter table public.notifications
  add column idea_id uuid references public.ideas (id) on delete cascade;
create index notifications_idea_idx on public.notifications (idea_id) where idea_id is not null;

-- As public.notify (N3, N4, and N27 of 20261211000700), with the idea and a payload: never the
-- actor; inside the window the newest row of the group absorbs the event, the same actor again
-- included (the actor moves first, the count goes up, it is unread again and moves up). Only
-- idea_comment has a window; the other kinds are a row per event. Before that, a comment by
-- someone who deleted one of theirs in the same group within the window (the retraction log of
-- N28, written by notify_idea_comment_deleted) is put back quietly: into the row they left, its
-- count up again, without a newer time or an unread mark; or, if that row went away, as the row
-- that went (I22). So comment, delete, comment never rings the bell twice.
create function public.notify_idea(
  p_recipient uuid, p_kind text, p_actor uuid, p_idea uuid, p_group text, p_window interval,
  p_payload jsonb default '{}'
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.notifications%rowtype;
  v_back public.notification_retractions%rowtype;
begin
  if p_recipient is null or p_recipient = p_actor then
    return;
  end if;
  perform pg_advisory_xact_lock(hashtext('notify:' || p_recipient::text || ':' || p_kind || ':' || p_group));
  if p_window is not null and p_actor is not null then
    delete from public.notification_retractions r
      where r.recipient_id = p_recipient and r.kind = p_kind and r.group_key = p_group and r.actor_id = p_actor
      returning * into v_back;
    if found and v_back.retracted_at > now() - p_window then
      update public.notifications set
        actor_ids = case when p_actor = any(actor_ids) then actor_ids else (actor_ids || p_actor)[1:50] end,
        actor_id = coalesce(actor_id, p_actor),
        payload = payload || p_payload || jsonb_build_object('count', coalesce((payload ->> 'count')::integer, 1) + 1)
      where id = v_back.notification_id;
      if not found then
        insert into public.notifications (id, recipient_id, kind, actor_id, actor_ids, idea_id, group_key, payload, created_at, updated_at, read_at)
        values (v_back.notification_id, p_recipient, p_kind, p_actor, array[p_actor], p_idea, p_group, coalesce(p_payload, '{}'::jsonb),
                v_back.row_created_at, v_back.row_updated_at, v_back.row_read_at);
      end if;
      return;
    end if;
  end if;
  if p_window is not null then
    select * into v_row from public.notifications
      where recipient_id = p_recipient and kind = p_kind and group_key = p_group and created_at > now() - p_window
      order by created_at desc
      limit 1
      for update;
    if found then
      update public.notifications set
        actor_id = coalesce(p_actor, actor_id),
        actor_ids = case when p_actor is null then actor_ids
          else (array[p_actor] || array_remove(actor_ids, p_actor))[1:50] end,
        payload = payload || p_payload || jsonb_build_object('count', coalesce((payload ->> 'count')::integer, 1) + 1),
        updated_at = now(),
        read_at = null
      where id = v_row.id;
      return;
    end if;
  end if;
  insert into public.notifications (recipient_id, kind, actor_id, actor_ids, idea_id, group_key, payload)
  values (
    p_recipient, p_kind, p_actor, case when p_actor is null then '{}'::uuid[] else array[p_actor] end,
    p_idea, p_group, coalesce(p_payload, '{}'::jsonb)
  );
end;
$$;

-- A new bug report, to every admin (an admin reporting does not hear about it).
create function public.notify_idea_created()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_admin uuid;
begin
  if new.type = 'bug' then
    for v_admin in select user_id from public.app_admins loop
      perform public.notify_idea(v_admin, 'bug_report', new.author_id, new.id, 'bug:' || new.id, null);
    end loop;
  end if;
  return null;
end;
$$;

create trigger ideas_notify_created after insert on public.ideas
  for each row execute function public.notify_idea_created();

-- The status changed, to the author, with the new status (one row per change).
create function public.notify_idea_status()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if old.status is distinct from new.status then
    perform public.notify_idea(new.author_id, 'idea_status', (select auth.uid()), new.id, 'status:' || new.id, null, jsonb_build_object('status', new.status));
  end if;
  return null;
end;
$$;

create trigger ideas_notify_status after update of status on public.ideas
  for each row execute function public.notify_idea_status();

-- A comment: an official reply tells the author on its own row; any other comment tells the
-- author, collapsing per idea within an hour. The reporter's own comment on their bug tells the
-- admins (nobody else reads it).
create function public.notify_idea_comment()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_idea public.ideas%rowtype;
  v_admin uuid;
begin
  select * into v_idea from public.ideas where id = new.idea_id;
  if v_idea.id is null then
    return null;
  end if;
  if new.is_official then
    perform public.notify_idea(v_idea.author_id, 'idea_reply', new.author_id, v_idea.id, 'reply:' || new.id, null);
  else
    perform public.notify_idea(v_idea.author_id, 'idea_comment', new.author_id, v_idea.id, 'comment:' || v_idea.id, interval '1 hour');
    if v_idea.type = 'bug' and new.author_id = v_idea.author_id then
      for v_admin in select user_id from public.app_admins loop
        perform public.notify_idea(v_admin, 'idea_comment', new.author_id, v_idea.id, 'comment:' || v_idea.id, interval '1 hour');
      end loop;
    end if;
  end if;
  return null;
end;
$$;

create trigger idea_comments_notify after insert on public.idea_comments
  for each row execute function public.notify_idea_comment();

-- A deleted comment leaves the bell (I22). An official reply takes its own row. Any other comment
-- is taken out of the collapsed row that absorbed it (per recipient, the newest of its group
-- created within the hour before the comment): the count goes down, and the author leaves
-- actor_ids unless another of their comments is still in that row's hour; a row left with no
-- count or nobody goes. The row is remembered in the retraction log for the window, so the
-- author commenting again puts it back quietly (notify_idea). A cascade from the idea (its rows
-- go with it) or a comment whose author is gone is left alone. Hiding a comment does not
-- retract it: the recipient may already have read it, and an admin can show it again.
create function public.notify_idea_comment_deleted()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.notifications%rowtype;
  v_stays boolean;
begin
  if old.author_id is null or not exists (select 1 from public.ideas where id = old.idea_id) then
    return null;
  end if;
  if old.is_official then
    delete from public.notifications where kind = 'idea_reply' and group_key = 'reply:' || old.id::text;
    return null;
  end if;
  for v_row in
    select distinct on (n.recipient_id) n.* from public.notifications n
    where n.kind = 'idea_comment' and n.group_key = 'comment:' || old.idea_id::text
      and old.author_id = any(n.actor_ids)
      and n.created_at <= old.created_at and n.created_at > old.created_at - interval '1 hour'
    order by n.recipient_id, n.created_at desc
  loop
    perform pg_advisory_xact_lock(hashtext('notify:' || v_row.recipient_id::text || ':idea_comment:' || v_row.group_key));
    if exists (select 1 from public.profiles where id = v_row.recipient_id) then
      insert into public.notification_retractions as r
        (recipient_id, kind, group_key, actor_id, notification_id, row_created_at, row_updated_at, row_read_at)
      values (v_row.recipient_id, 'idea_comment', v_row.group_key, old.author_id, v_row.id, v_row.created_at, v_row.updated_at, v_row.read_at)
      on conflict (recipient_id, kind, group_key, actor_id) do update set
        notification_id = excluded.notification_id, row_created_at = excluded.row_created_at,
        row_updated_at = excluded.row_updated_at, row_read_at = excluded.row_read_at, retracted_at = now();
    end if;
    v_stays := exists (
      select 1 from public.idea_comments c
      where c.idea_id = old.idea_id and c.author_id = old.author_id and not c.is_official
        and c.created_at >= v_row.created_at and c.created_at < v_row.created_at + interval '1 hour'
    );
    update public.notifications set
      payload = jsonb_set(payload, '{count}', to_jsonb(greatest(coalesce((payload ->> 'count')::integer, 1) - 1, 0))),
      actor_ids = case when v_stays then actor_ids else array_remove(actor_ids, old.author_id) end,
      actor_id = case when v_stays or actor_id is distinct from old.author_id then actor_id
        else (array_remove(actor_ids, old.author_id))[1] end
    where id = v_row.id;
    delete from public.notifications
      where id = v_row.id and (cardinality(actor_ids) = 0 or (payload ->> 'count')::integer <= 0);
  end loop;
  return null;
end;
$$;

create trigger idea_comments_notify_deleted after delete on public.idea_comments
  for each row execute function public.notify_idea_comment_deleted();

-- my_notifications as in 20261211000600, plus the idea: its title, kind and the status the
-- notification announced, only while the recipient can read the idea now (can_view_idea, N6).
-- A bug report's title therefore never reaches anyone but its reporter and the admins.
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
  course_owner_handle text, message text,
  idea_id uuid, idea_title text, idea_type text, idea_status text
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
    (n.track_id is not null and not v.ok) or (n.course_id is not null and not cv.ok) or (n.idea_id is not null and not iv.ok),
    case when v.ok then coalesce(sg.payload ->> 'title', m.title) end,
    coalesce((n.payload ->> 'count')::integer, 1),
    n.updated_at, n.read_at,
    case when cv.ok then c.id end, case when cv.ok then c.title end, case when cv.ok then c.emoji end,
    case when cv.ok then c.color::text end, case when cv.ok then c.slug end, case when cv.ok then c.visibility::text end,
    case when cv.ok then co.handle::text end,
    case when (n.track_id is null or v.ok) and (n.course_id is null or cv.ok) and (n.idea_id is null or iv.ok) then n.payload ->> 'message' end,
    case when iv.ok then i.id end, case when iv.ok then i.title end, case when iv.ok then i.type end,
    case when iv.ok then coalesce(n.payload ->> 'status', i.status) end
  from public.notifications n
  left join public.profiles p on p.id = n.actor_id
  left join public.tracks t on t.id = n.track_id
  left join public.profiles o on o.id = t.owner_id
  left join public.milestones m on m.id = n.milestone_id
  left join public.track_suggestions sg on sg.id = n.suggestion_id
  left join public.courses c on c.id = n.course_id
  left join public.profiles co on co.id = c.owner_id
  left join public.ideas i on i.id = n.idea_id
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
  cross join lateral (select i.id is not null and public.can_view_idea(i.id) as ok) iv
  where n.recipient_id = (select auth.uid())
    and (not coalesce(p_unread_only, false) or n.read_at is null)
    and (p_before_at is null or (n.updated_at, n.id) < (p_before_at, coalesce(p_before_id, 'ffffffff-ffff-ffff-ffff-ffffffffffff'::uuid)))
  order by n.updated_at desc, n.id desc
  limit least(greatest(coalesce(p_limit, 20), 1), 50);
$$;

-- ---------------------------------------------------------------------------
-- (8) Who may call what
-- ---------------------------------------------------------------------------
revoke execute on function public.enforce_idea_limits() from public, anon, authenticated;
revoke execute on function public.drop_bug_reports() from public, anon, authenticated;
revoke execute on function public.sync_idea_votes() from public, anon, authenticated;
revoke execute on function public.enforce_idea_comment_limits() from public, anon, authenticated;
revoke execute on function public.sync_idea_comments() from public, anon, authenticated;
revoke execute on function public.enforce_idea_attachment_count() from public, anon, authenticated;
revoke execute on function public.guard_idea_attachment_delete() from public, anon, authenticated;
revoke execute on function public.idea_files_to_sweep(integer) from public, anon, authenticated;
revoke execute on function public.require_app_admin() from public, anon, authenticated;
revoke execute on function public.notify_idea(uuid, text, uuid, uuid, text, interval, jsonb) from public, anon, authenticated;
revoke execute on function public.notify_idea_created() from public, anon, authenticated;
revoke execute on function public.notify_idea_status() from public, anon, authenticated;
revoke execute on function public.notify_idea_comment() from public, anon, authenticated;
revoke execute on function public.notify_idea_comment_deleted() from public, anon, authenticated;
revoke execute on function public.idea_throttle(uuid, text) from public, anon, authenticated;
revoke execute on function public.idea_rate_log_trim() from public, anon, authenticated;
revoke execute on function public.is_app_admin() from public, anon;
revoke execute on function public.can_view_idea(uuid) from public, anon;
revoke execute on function public.admin_set_idea_status(uuid, text, text) from public, anon;
revoke execute on function public.admin_merge_idea(uuid, uuid) from public, anon;
revoke execute on function public.admin_set_idea_hidden(uuid, boolean) from public, anon;
revoke execute on function public.admin_set_comment_hidden(uuid, boolean) from public, anon;
revoke execute on function public.my_notifications(boolean, timestamptz, uuid, integer) from public, anon;

grant execute on function public.idea_files_to_sweep(integer) to service_role;
grant execute on function public.idea_rate_log_trim() to service_role;
grant execute on function public.is_app_admin() to authenticated;
grant execute on function public.can_view_idea(uuid) to authenticated;
grant execute on function public.admin_set_idea_status(uuid, text, text) to authenticated;
grant execute on function public.admin_merge_idea(uuid, uuid) to authenticated;
grant execute on function public.admin_set_idea_hidden(uuid, boolean) to authenticated;
grant execute on function public.admin_set_comment_hidden(uuid, boolean) to authenticated;
grant execute on function public.my_notifications(boolean, timestamptz, uuid, integer) to authenticated;
