begin;

create table public.apx_onboarding_state (
  user_id uuid primary key references auth.users(id) on delete cascade,
  current_step smallint not null default 0 check (current_step between 0 and 11),
  answers jsonb not null default '{}'::jsonb check (jsonb_typeof(answers) = 'object'),
  completed_at timestamptz,
  updated_at timestamptz not null default now()
);

alter table public.apx_onboarding_state enable row level security;
revoke all on public.apx_onboarding_state from public, anon;
grant select, insert, update on public.apx_onboarding_state to authenticated;

create policy "Players manage their own onboarding state"
  on public.apx_onboarding_state for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

-- Existing members keep their current experience; only accounts created after
-- this migration have no completion row and enter onboarding.
insert into public.apx_onboarding_state(user_id, current_step, completed_at)
select id, 11, now() from public.profiles
on conflict (user_id) do nothing;

commit;
