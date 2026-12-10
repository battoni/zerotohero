-- Keep-alive. Supabase pauses a free project after 7 days without activity,
-- and a paused project takes sign-in and every page with data down with it.
-- A daily Vercel Cron calls GET /api/tick, which upserts the single row here
-- with the secret key; that write is the activity. One row, forever.
-- RLS on and no policies: only the secret key (which bypasses RLS) can touch it.
create table public.heartbeat (
  id       smallint primary key default 1 check (id = 1),
  beat_at  timestamptz not null default now()
);

alter table public.heartbeat enable row level security;
revoke all on public.heartbeat from anon, authenticated;
