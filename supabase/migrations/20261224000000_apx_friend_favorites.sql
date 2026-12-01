begin;

create table if not exists public.apx_friend_favorites (
  owner_id uuid not null references auth.users(id) on delete cascade,
  friend_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  constraint apx_friend_favorites_pkey primary key (owner_id, friend_id),
  constraint apx_friend_favorites_not_self check (owner_id <> friend_id)
);

alter table public.apx_friend_favorites enable row level security;
revoke all on table public.apx_friend_favorites from public, anon, authenticated;
grant select, insert, delete on table public.apx_friend_favorites to authenticated;

drop policy if exists "Players read their friend favorites" on public.apx_friend_favorites;
create policy "Players read their friend favorites"
  on public.apx_friend_favorites for select to authenticated
  using (owner_id = (select auth.uid()));

drop policy if exists "Players favorite current friends" on public.apx_friend_favorites;
create policy "Players favorite current friends"
  on public.apx_friend_favorites for insert to authenticated
  with check (
    owner_id = (select auth.uid())
    and friend_id <> (select auth.uid())
    and exists (
      select 1 from public.friendships f
      where f.user_one_id = least(owner_id, friend_id)
        and f.user_two_id = greatest(owner_id, friend_id)
    )
  );

drop policy if exists "Players remove their friend favorites" on public.apx_friend_favorites;
create policy "Players remove their friend favorites"
  on public.apx_friend_favorites for delete to authenticated
  using (owner_id = (select auth.uid()));

create or replace function public.apx_cleanup_friend_favorites()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
begin
  delete from public.apx_friend_favorites f
  where (f.owner_id = old.user_one_id and f.friend_id = old.user_two_id)
     or (f.owner_id = old.user_two_id and f.friend_id = old.user_one_id);
  return old;
end;
$function$;
revoke all on function public.apx_cleanup_friend_favorites() from public, anon, authenticated;
drop trigger if exists apx_friend_favorites_cleanup on public.friendships;
create trigger apx_friend_favorites_cleanup
  after delete on public.friendships
  for each row execute function public.apx_cleanup_friend_favorites();

commit;
