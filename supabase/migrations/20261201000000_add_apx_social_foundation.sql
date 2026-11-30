begin;

-- Player-selected titles are stored separately so each selection is unique and
-- can be constrained without changing the existing profile/auth trigger.
create table public.profile_games (
  user_id uuid not null references public.profiles (id) on delete cascade,
  game_id text not null,
  created_at timestamptz not null default pg_catalog.now(),
  constraint profile_games_pkey primary key (user_id, game_id),
  constraint profile_games_supported_game check (
    game_id in ('siege', 'valorant', 'cs2', 'apex')
  )
);

alter table public.profile_games enable row level security;
revoke all on table public.profile_games from public, anon, authenticated;
grant select (user_id, game_id, created_at)
  on table public.profile_games to authenticated;
grant insert (user_id, game_id)
  on table public.profile_games to authenticated;
grant delete on table public.profile_games to authenticated;

create policy "Authenticated users can read selected games"
  on public.profile_games
  for select
  to authenticated
  using (true);

create policy "Users can add games to their own profile"
  on public.profile_games
  for insert
  to authenticated
  with check ((select auth.uid()) = user_id);

create policy "Users can remove games from their own profile"
  on public.profile_games
  for delete
  to authenticated
  using ((select auth.uid()) = user_id);

create table public.friend_requests (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  requester_id uuid not null references public.profiles (id) on delete cascade,
  recipient_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default pg_catalog.now(),
  constraint friend_requests_no_self check (requester_id <> recipient_id)
);

-- Only one pending request may exist between a pair, in either direction.
create unique index friend_requests_one_per_pair
  on public.friend_requests (
    (least(requester_id, recipient_id)),
    (greatest(requester_id, recipient_id))
  );
create index friend_requests_recipient_created
  on public.friend_requests (recipient_id, created_at desc);
create index friend_requests_requester_created
  on public.friend_requests (requester_id, created_at desc);

alter table public.friend_requests enable row level security;
revoke all on table public.friend_requests from public, anon, authenticated;
grant select on table public.friend_requests to authenticated;

create policy "Participants can read their friend requests"
  on public.friend_requests
  for select
  to authenticated
  using (
    (select auth.uid()) = requester_id
    or (select auth.uid()) = recipient_id
  );

create table public.friendships (
  user_one_id uuid not null references public.profiles (id) on delete cascade,
  user_two_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default pg_catalog.now(),
  constraint friendships_pkey primary key (user_one_id, user_two_id),
  constraint friendships_canonical_pair check (user_one_id < user_two_id)
);

create index friendships_user_two
  on public.friendships (user_two_id, user_one_id);

alter table public.friendships enable row level security;
revoke all on table public.friendships from public, anon, authenticated;
grant select on table public.friendships to authenticated;

create policy "Users can read their own friendships"
  on public.friendships
  for select
  to authenticated
  using (
    (select auth.uid()) = user_one_id
    or (select auth.uid()) = user_two_id
  );

create table public.user_blocks (
  blocker_id uuid not null references public.profiles (id) on delete cascade,
  blocked_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default pg_catalog.now(),
  constraint user_blocks_pkey primary key (blocker_id, blocked_id),
  constraint user_blocks_no_self check (blocker_id <> blocked_id)
);

create index user_blocks_blocked_by
  on public.user_blocks (blocked_id, blocker_id);

alter table public.user_blocks enable row level security;
revoke all on table public.user_blocks from public, anon, authenticated;
grant select on table public.user_blocks to authenticated;

-- Block lists are private to the person who created each block.
create policy "Users can read blocks they created"
  on public.user_blocks
  for select
  to authenticated
  using ((select auth.uid()) = blocker_id);

-- Every relationship mutation goes through a SECURITY DEFINER operation.
-- Pair-scoped advisory locks serialize competing requests, accepts, removals,
-- and blocks. All functions use a fixed empty search_path and qualified names.

create function public.send_friend_request(p_recipient_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $function$
declare
  caller_id uuid := auth.uid();
  pair_lock bigint;
begin
  if caller_id is null then
    raise exception using errcode = '28000', message = 'Authentication required';
  end if;
  if p_recipient_id is null or caller_id = p_recipient_id then
    raise exception using errcode = '22023', message = 'Choose another player';
  end if;

  pair_lock := pg_catalog.hashtextextended(
    (case when caller_id < p_recipient_id then caller_id::text else p_recipient_id::text end) || ':' ||
    (case when caller_id < p_recipient_id then p_recipient_id::text else caller_id::text end), 0
  );
  perform pg_catalog.pg_advisory_xact_lock(pair_lock);

  if not exists (select 1 from public.profiles p where p.id = p_recipient_id) then
    raise exception using errcode = '23503', message = 'Player profile not found';
  end if;
  if exists (
    select 1 from public.user_blocks b
    where (b.blocker_id = caller_id and b.blocked_id = p_recipient_id)
       or (b.blocker_id = p_recipient_id and b.blocked_id = caller_id)
  ) then
    raise exception using errcode = '42501', message = 'This player cannot receive a request';
  end if;
  if exists (
    select 1 from public.friendships f
    where f.user_one_id = least(caller_id, p_recipient_id)
      and f.user_two_id = greatest(caller_id, p_recipient_id)
  ) then
    raise exception using errcode = '23505', message = 'You are already friends';
  end if;
  if exists (
    select 1 from public.friend_requests r
    where (r.requester_id = caller_id and r.recipient_id = p_recipient_id)
       or (r.requester_id = p_recipient_id and r.recipient_id = caller_id)
  ) then
    raise exception using errcode = '23505', message = 'A request already exists between these players';
  end if;

  insert into public.friend_requests (requester_id, recipient_id)
  values (caller_id, p_recipient_id);
end;
$function$;

create function public.accept_friend_request(p_request_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $function$
declare
  caller_id uuid := auth.uid();
  request_row public.friend_requests%rowtype;
  pair_lock bigint;
begin
  if caller_id is null then
    raise exception using errcode = '28000', message = 'Authentication required';
  end if;
  select r.* into request_row
  from public.friend_requests r
  where r.id = p_request_id and r.recipient_id = caller_id;
  if not found then
    raise exception using errcode = 'P0002', message = 'Incoming request not found';
  end if;

  pair_lock := pg_catalog.hashtextextended(
    (case when request_row.requester_id < caller_id then request_row.requester_id::text else caller_id::text end) || ':' ||
    (case when request_row.requester_id < caller_id then caller_id::text else request_row.requester_id::text end), 0
  );
  perform pg_catalog.pg_advisory_xact_lock(pair_lock);

  select r.* into request_row
  from public.friend_requests r
  where r.id = p_request_id and r.recipient_id = caller_id
  for update;
  if not found then
    raise exception using errcode = 'P0002', message = 'Incoming request is no longer available';
  end if;
  if exists (
    select 1 from public.user_blocks b
    where (b.blocker_id = caller_id and b.blocked_id = request_row.requester_id)
       or (b.blocker_id = request_row.requester_id and b.blocked_id = caller_id)
  ) then
    raise exception using errcode = '42501', message = 'This request can no longer be accepted';
  end if;

  insert into public.friendships (user_one_id, user_two_id)
  values (least(caller_id, request_row.requester_id), greatest(caller_id, request_row.requester_id));
  delete from public.friend_requests r where r.id = p_request_id;
end;
$function$;

create function public.decline_friend_request(p_request_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $function$
declare
  caller_id uuid := auth.uid();
  request_row public.friend_requests%rowtype;
  pair_lock bigint;
begin
  if caller_id is null then
    raise exception using errcode = '28000', message = 'Authentication required';
  end if;
  select r.* into request_row
  from public.friend_requests r
  where r.id = p_request_id and r.recipient_id = caller_id;
  if not found then
    raise exception using errcode = 'P0002', message = 'Incoming request not found';
  end if;

  pair_lock := pg_catalog.hashtextextended(
    (case when request_row.requester_id < caller_id then request_row.requester_id::text else caller_id::text end) || ':' ||
    (case when request_row.requester_id < caller_id then caller_id::text else request_row.requester_id::text end), 0
  );
  perform pg_catalog.pg_advisory_xact_lock(pair_lock);
  delete from public.friend_requests r
  where r.id = p_request_id and r.recipient_id = caller_id;
  if not found then
    raise exception using errcode = 'P0002', message = 'Incoming request is no longer available';
  end if;
end;
$function$;

create function public.cancel_friend_request(p_request_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $function$
declare
  caller_id uuid := auth.uid();
  request_row public.friend_requests%rowtype;
  pair_lock bigint;
begin
  if caller_id is null then
    raise exception using errcode = '28000', message = 'Authentication required';
  end if;
  select r.* into request_row
  from public.friend_requests r
  where r.id = p_request_id and r.requester_id = caller_id;
  if not found then
    raise exception using errcode = 'P0002', message = 'Outgoing request not found';
  end if;

  pair_lock := pg_catalog.hashtextextended(
    (case when caller_id < request_row.recipient_id then caller_id::text else request_row.recipient_id::text end) || ':' ||
    (case when caller_id < request_row.recipient_id then request_row.recipient_id::text else caller_id::text end), 0
  );
  perform pg_catalog.pg_advisory_xact_lock(pair_lock);
  delete from public.friend_requests r
  where r.id = p_request_id and r.requester_id = caller_id;
  if not found then
    raise exception using errcode = 'P0002', message = 'Outgoing request is no longer available';
  end if;
end;
$function$;

create function public.remove_friend(p_friend_user_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $function$
declare
  caller_id uuid := auth.uid();
  pair_lock bigint;
begin
  if caller_id is null then
    raise exception using errcode = '28000', message = 'Authentication required';
  end if;
  if p_friend_user_id is null or caller_id = p_friend_user_id then
    raise exception using errcode = '22023', message = 'Choose another player';
  end if;
  pair_lock := pg_catalog.hashtextextended(
    (case when caller_id < p_friend_user_id then caller_id::text else p_friend_user_id::text end) || ':' ||
    (case when caller_id < p_friend_user_id then p_friend_user_id::text else caller_id::text end), 0
  );
  perform pg_catalog.pg_advisory_xact_lock(pair_lock);
  delete from public.friendships f
  where f.user_one_id = least(caller_id, p_friend_user_id)
    and f.user_two_id = greatest(caller_id, p_friend_user_id);
end;
$function$;

create function public.block_user(p_blocked_user_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $function$
declare
  caller_id uuid := auth.uid();
  pair_lock bigint;
begin
  if caller_id is null then
    raise exception using errcode = '28000', message = 'Authentication required';
  end if;
  if p_blocked_user_id is null or caller_id = p_blocked_user_id then
    raise exception using errcode = '22023', message = 'Choose another player';
  end if;
  pair_lock := pg_catalog.hashtextextended(
    (case when caller_id < p_blocked_user_id then caller_id::text else p_blocked_user_id::text end) || ':' ||
    (case when caller_id < p_blocked_user_id then p_blocked_user_id::text else caller_id::text end), 0
  );
  perform pg_catalog.pg_advisory_xact_lock(pair_lock);
  if not exists (select 1 from public.profiles p where p.id = p_blocked_user_id) then
    raise exception using errcode = '23503', message = 'Player profile not found';
  end if;

  insert into public.user_blocks (blocker_id, blocked_id)
  values (caller_id, p_blocked_user_id)
  on conflict (blocker_id, blocked_id) do nothing;

  delete from public.friend_requests r
  where (r.requester_id = caller_id and r.recipient_id = p_blocked_user_id)
     or (r.requester_id = p_blocked_user_id and r.recipient_id = caller_id);
  delete from public.friendships f
  where f.user_one_id = least(caller_id, p_blocked_user_id)
    and f.user_two_id = greatest(caller_id, p_blocked_user_id);
end;
$function$;

create function public.unblock_user(p_blocked_user_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $function$
declare
  caller_id uuid := auth.uid();
  pair_lock bigint;
begin
  if caller_id is null then
    raise exception using errcode = '28000', message = 'Authentication required';
  end if;
  if p_blocked_user_id is null or caller_id = p_blocked_user_id then
    raise exception using errcode = '22023', message = 'Choose another player';
  end if;
  pair_lock := pg_catalog.hashtextextended(
    (case when caller_id < p_blocked_user_id then caller_id::text else p_blocked_user_id::text end) || ':' ||
    (case when caller_id < p_blocked_user_id then p_blocked_user_id::text else caller_id::text end), 0
  );
  perform pg_catalog.pg_advisory_xact_lock(pair_lock);
  delete from public.user_blocks b
  where b.blocker_id = caller_id and b.blocked_id = p_blocked_user_id;
end;
$function$;

revoke all on function public.send_friend_request(uuid) from public, anon, authenticated;
revoke all on function public.accept_friend_request(uuid) from public, anon, authenticated;
revoke all on function public.decline_friend_request(uuid) from public, anon, authenticated;
revoke all on function public.cancel_friend_request(uuid) from public, anon, authenticated;
revoke all on function public.remove_friend(uuid) from public, anon, authenticated;
revoke all on function public.block_user(uuid) from public, anon, authenticated;
revoke all on function public.unblock_user(uuid) from public, anon, authenticated;

grant execute on function public.send_friend_request(uuid) to authenticated;
grant execute on function public.accept_friend_request(uuid) to authenticated;
grant execute on function public.decline_friend_request(uuid) to authenticated;
grant execute on function public.cancel_friend_request(uuid) to authenticated;
grant execute on function public.remove_friend(uuid) to authenticated;
grant execute on function public.block_user(uuid) to authenticated;
grant execute on function public.unblock_user(uuid) to authenticated;

commit;
