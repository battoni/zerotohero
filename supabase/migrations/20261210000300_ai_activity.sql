-- History of writes an AI made through the MCP endpoint (docs/spec-mcp.md).
-- The endpoint inserts one row with the person's own OAuth access token, right after
-- the write it describes succeeded. The person reads it in Settings.
-- No FK on track_id: the row outlives the trail and keeps its title.
create table public.ai_activity (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  client_id     text not null check (char_length(client_id) between 1 and 255),
  client_name   text check (char_length(client_name) <= 120),
  tool          text not null check (tool in ('create_trail', 'update_trail', 'complete_milestone', 'reopen_milestone', 'copy_public_trail')),
  track_id      uuid,
  target_title  text check (char_length(target_title) <= 200),
  created_at    timestamptz not null default now()
);
create index ai_activity_user_created_idx on public.ai_activity (user_id, created_at desc);

alter table public.ai_activity enable row level security;

create policy "ai_activity: owner reads" on public.ai_activity
  for select to authenticated using (user_id = (select auth.uid()));

-- Only a token issued to an OAuth client can write, and only under its own client_id:
-- an app session (no client_id claim) cannot forge an "AI did this" row.
create policy "ai_activity: oauth client inserts" on public.ai_activity
  for insert to authenticated with check (
    user_id = (select auth.uid())
    and client_id = (select auth.jwt() ->> 'client_id')
  );

-- History is append-only through the API.
revoke update, delete, truncate on public.ai_activity from anon, authenticated;
revoke all on public.ai_activity from anon;
