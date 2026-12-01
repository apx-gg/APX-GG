begin;

-- Trialists may see activity summaries, but hidden announcements must not leak
-- through the activity feed when they are excluded from the announcement itself.
drop policy if exists "Team members view team activity" on public.apx_team_activity;
drop policy if exists "Team members view permitted team activity" on public.apx_team_activity;
create policy "Team members view permitted team activity"
  on public.apx_team_activity for select to authenticated
  using (
    public.apx_team_is_member(team_id)
    and (
      public.apx_team_role(team_id) <> 'trialist'
      or action not in ('announcement_published', 'announcement_updated')
    )
  );

commit;
