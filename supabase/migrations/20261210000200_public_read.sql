-- Public read for signed-out visitors: link previews and the read-only pages of
-- public trails and their owners (docs/spec-previews.md). Opened to `anon`:
--   * trails that are public and not archived;
--   * their phases and milestones;
--   * the profile of whoever owns at least one such trail.
-- Nothing else: evidences, activities, kudos, track_follows, friendships and
-- storage keep their signed-in-only policies. Writes stay closed (no anon policy).
-- The policy helpers (can_view_track, owns_track) are not executable by anon, so
-- the rules below are written inline.

-- tracks
create policy "tracks: anon reads public ones" on public.tracks
  for select to anon using (visibility = 'public' and archived_at is null);

-- phases
create policy "phases: anon reads those of public trails" on public.phases
  for select to anon using (
    exists (
      select 1 from public.tracks t
      where t.id = track_id and t.visibility = 'public' and t.archived_at is null
    )
  );

-- milestones
create policy "milestones: anon reads those of public trails" on public.milestones
  for select to anon using (
    exists (
      select 1 from public.tracks t
      where t.id = track_id and t.visibility = 'public' and t.archived_at is null
    )
  );

-- profiles
create policy "profiles: anon reads owners of public trails" on public.profiles
  for select to anon using (
    exists (
      select 1 from public.tracks t
      where t.owner_id = profiles.id and t.visibility = 'public' and t.archived_at is null
    )
  );

-- Column privileges: a visitor gets what the public page shows, not account
-- settings (locale, onboarding) or time spent on a milestone.
revoke select on public.profiles from anon;
grant select (id, handle, display_name, avatar_url) on public.profiles to anon;

revoke select on public.milestones from anon;
grant select (id, track_id, phase_id, title, tag, position, due_date, completed_at) on public.milestones to anon;
