-- An AI app (token with client_id) cannot reopen a milestone whose evidence has an
-- uploaded file: it could drop the evidence row but not the file, leaving it orphaned in
-- Storage. Same body as in 20261210000400_ai_token_guard.sql plus that check.
create or replace function public.reopen_milestone(p_id uuid)
returns text[]
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_paths text[];
begin
  -- Lets the restrictive policies tell this call from a direct write (ai_write_allowed).
  perform set_config('zth.via_rpc', 'on', true);
  if not exists (select 1 from public.milestones where id = p_id and public.owns_track(track_id)) then
    raise exception 'milestone not found' using errcode = 'P0002';
  end if;

  -- An AI app cannot remove files (Storage refuses its token), so dropping the evidence row
  -- here would orphan the file. The person reopens it in the app, which removes the file.
  if (select auth.jwt() ->> 'client_id') is not null
     and exists (select 1 from public.evidences where milestone_id = p_id and storage_path is not null) then
    raise exception 'an AI app cannot reopen a milestone with an uploaded file' using errcode = '42501';
  end if;

  update public.milestones
    set completed_at = null, time_spent_minutes = null
    where id = p_id and completed_at is not null;

  with gone as (
    delete from public.evidences where milestone_id = p_id returning storage_path
  )
  select coalesce(array_agg(storage_path) filter (where storage_path is not null), '{}') into v_paths from gone;
  perform set_config('zth.via_rpc', '', true);
  return v_paths;
end;
$$;
