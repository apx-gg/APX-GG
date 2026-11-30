begin;

-- Authenticated players may submit bug reports and ideas. Report contents are
-- private from other players; the browser has insert-only access.
create table public.apx_user_feedback (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  reporter_id uuid not null references auth.users (id) on delete cascade,
  kind text not null,
  title text not null,
  description text not null,
  reproduction_steps text,
  page_path text not null,
  app_version text not null,
  status text not null default 'open',
  created_at timestamptz not null default pg_catalog.now(),
  constraint apx_user_feedback_kind_valid check (kind in ('bug', 'idea')),
  constraint apx_user_feedback_title_length check (char_length(title) between 5 and 120),
  constraint apx_user_feedback_description_length check (char_length(description) between 10 and 4000),
  constraint apx_user_feedback_steps_length check (reproduction_steps is null or char_length(reproduction_steps) <= 3000),
  constraint apx_user_feedback_path_length check (char_length(page_path) between 1 and 200),
  constraint apx_user_feedback_version_length check (char_length(app_version) between 1 and 32),
  constraint apx_user_feedback_status_valid check (status in ('open', 'reviewing', 'resolved', 'closed'))
);

create index apx_user_feedback_review_queue
  on public.apx_user_feedback (created_at desc, status);

alter table public.apx_user_feedback enable row level security;
revoke all on table public.apx_user_feedback from public, anon, authenticated;
grant insert (reporter_id, kind, title, description, reproduction_steps, page_path, app_version)
  on table public.apx_user_feedback to authenticated;

create policy "Authenticated players can submit feedback for themselves"
  on public.apx_user_feedback for insert to authenticated
  with check ((select auth.uid()) = reporter_id);

commit;
