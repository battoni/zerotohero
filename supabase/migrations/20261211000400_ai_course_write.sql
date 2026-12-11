-- Connected AI apps create and change courses through the MCP (docs/spec-courses.md, K24–K27).
--
-- Until now an AI token only read courses (K9): save_course refused any token with a
-- client_id, and restrictive policies with ai_write_allowed() closed direct writes. Now the
-- MCP tools create_course and update_course call save_course, which turns `zth.via_rpc` on
-- for its own work and off before returning, like the trail RPCs (20261210000400). The
-- restrictive policies stay: an AI token still cannot insert, update or delete a course or a
-- course_tracks row directly through PostgREST, and no RPC deletes a course, so an AI app
-- never deletes one (M3). save_course does replace a course's trail list, which removes a
-- trail from the course but never the trail itself (K5).
--
-- save_course becomes the fifth public function that calls set_config; the tests that pin
-- the list name it. Body unchanged apart from the refusal (gone), the flag lines and one new
-- check: an AI token cannot save a course with no trails. The MCP tool already refuses an
-- empty list; this holds it for an AI app that calls the RPC directly, so it cannot empty a
-- course of the person's (K26).

create or replace function public.save_course(p_course uuid, payload jsonb)
returns uuid
language plpgsql
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_id uuid;
  v_ids uuid[];
begin
  -- Lets the restrictive policies tell this call from a direct write (ai_write_allowed).
  perform set_config('zth.via_rpc', 'on', true);
  if v_uid is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  if jsonb_typeof(payload) is distinct from 'object' or jsonb_typeof(payload -> 'track_ids') is distinct from 'array' then
    raise exception 'payload must be an object with a track_ids array' using errcode = '22023';
  end if;
  v_ids := array(select (x)::uuid from jsonb_array_elements_text(payload -> 'track_ids') as x);
  if cardinality(v_ids) = 0 and (select auth.jwt() ->> 'client_id') is not null then
    raise exception 'a course saved by an AI app needs at least one trail' using errcode = '22023';
  end if;
  if cardinality(v_ids) > 30 then
    raise exception 'at most 30 trails per course' using errcode = '23514';
  end if;
  if (select count(distinct x) from unnest(v_ids) as x) <> cardinality(v_ids) then
    raise exception 'a trail can be in a course only once' using errcode = '22023';
  end if;

  if p_course is null then
    insert into public.courses (title, goal, emoji, color, visibility)
    values (
      btrim(coalesce(payload ->> 'title', '')),
      nullif(btrim(coalesce(payload ->> 'goal', '')), ''),
      coalesce(nullif(btrim(coalesce(payload ->> 'emoji', '')), ''), '📚'),
      coalesce((payload ->> 'color')::public.track_color, 'violet'),
      coalesce((payload ->> 'visibility')::public.track_visibility, 'private')
    )
    returning id into v_id;
  else
    update public.courses set
      title = btrim(coalesce(payload ->> 'title', '')),
      goal = nullif(btrim(coalesce(payload ->> 'goal', '')), ''),
      emoji = coalesce(nullif(btrim(coalesce(payload ->> 'emoji', '')), ''), '📚'),
      color = coalesce((payload ->> 'color')::public.track_color, 'violet'),
      visibility = coalesce((payload ->> 'visibility')::public.track_visibility, 'private')
    where id = p_course and owner_id = v_uid
    returning id into v_id;
    if v_id is null then
      raise exception 'course not found' using errcode = 'P0002';
    end if;
    delete from public.course_tracks where course_id = v_id;
  end if;

  insert into public.course_tracks (course_id, track_id, position)
  select v_id, u.x, (u.ord - 1)::integer from unnest(v_ids) with ordinality as u(x, ord);
  perform set_config('zth.via_rpc', '', true);
  return v_id;
end;
$$;

revoke execute on function public.save_course(uuid, jsonb) from public, anon;
grant execute on function public.save_course(uuid, jsonb) to authenticated;

-- The history in Settings › Connected AI apps names the two new tools (K27).
alter table public.ai_activity drop constraint ai_activity_tool_check;
alter table public.ai_activity add constraint ai_activity_tool_check check (tool in (
  'create_trail', 'update_trail', 'complete_milestone', 'reopen_milestone', 'copy_public_trail',
  'create_course', 'update_course'
));
