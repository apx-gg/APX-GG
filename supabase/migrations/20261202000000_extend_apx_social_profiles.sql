begin;

-- Phase 1 allowed the four launch games. Phase 2 adds a few more catalog IDs
-- and the editable details shown on a public player profile.
alter table public.profile_games
  drop constraint profile_games_supported_game,
  add column if not exists is_main boolean not null default false,
  add column if not exists platform text,
  add column if not exists in_game_username text,
  add column if not exists last_played_at timestamptz,
  add column if not exists updated_at timestamptz not null default pg_catalog.now(),
  add constraint profile_games_supported_game check (
    game_id in (
      'siege', 'valorant', 'cs2', 'apex', 'call_of_duty', 'fortnite', 'roblox',
      'overwatch2', 'rocket_league', 'pubg', 'the_finals', 'fragpunk',
      'league_of_legends', 'dota2'
    )
  ),
  add constraint profile_games_platform_length check (
    platform is null or char_length(pg_catalog.btrim(platform)) between 1 and 32
  ),
  add constraint profile_games_gamertag_length check (
    in_game_username is null or char_length(pg_catalog.btrim(in_game_username)) between 1 and 64
  );

create unique index if not exists profile_games_one_main_per_user
  on public.profile_games (user_id)
  where is_main;

grant update (platform, in_game_username, last_played_at)
  on table public.profile_games to authenticated;
grant select (is_main, platform, in_game_username, last_played_at, updated_at)
  on table public.profile_games to authenticated;

drop policy if exists "Users can update their own game details" on public.profile_games;
create policy "Users can update their own game details"
  on public.profile_games
  for update
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create function public.normalize_profile_game_details()
returns trigger
language plpgsql
set search_path = ''
as $function$
begin
  new.platform := nullif(pg_catalog.btrim(new.platform), '');
  new.in_game_username := nullif(pg_catalog.btrim(new.in_game_username), '');
  if new.last_played_at is not null and new.last_played_at > pg_catalog.now() then
    raise exception using errcode = '22023', message = 'Last played time cannot be in the future';
  end if;
  new.updated_at := pg_catalog.now();
  return new;
end;
$function$;

revoke all on function public.normalize_profile_game_details() from public, anon, authenticated;

drop trigger if exists profile_games_normalize_before_write on public.profile_games;
create trigger profile_games_normalize_before_write
  before insert or update on public.profile_games
  for each row execute function public.normalize_profile_game_details();

create function public.set_main_profile_game(p_game_id text)
returns void
language plpgsql
security definer
set search_path = ''
as $function$
declare
  caller_id uuid := auth.uid();
begin
  if caller_id is null then
    raise exception using errcode = '28000', message = 'Authentication required';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(caller_id::text, 0)
  );

  if not exists (
    select 1 from public.profile_games g
    where g.user_id = caller_id and g.game_id = p_game_id
  ) then
    raise exception using errcode = 'P0002', message = 'Add this game to your profile first';
  end if;

  update public.profile_games g
  set is_main = false
  where g.user_id = caller_id and g.is_main and g.game_id <> p_game_id;

  update public.profile_games g
  set is_main = true
  where g.user_id = caller_id and g.game_id = p_game_id;
end;
$function$;

create function public.get_player_relationship_status(p_target_user_id uuid)
returns text
language plpgsql
stable
security definer
set search_path = ''
as $function$
declare
  caller_id uuid := auth.uid();
begin
  if caller_id is null then
    raise exception using errcode = '28000', message = 'Authentication required';
  end if;
  if p_target_user_id is null then
    raise exception using errcode = '22023', message = 'Player is required';
  end if;
  if caller_id = p_target_user_id then
    return 'self';
  end if;
  if exists (
    select 1 from public.user_blocks b
    where (b.blocker_id = caller_id and b.blocked_id = p_target_user_id)
       or (b.blocker_id = p_target_user_id and b.blocked_id = caller_id)
  ) then
    return 'blocked';
  end if;
  if exists (
    select 1 from public.friendships f
    where f.user_one_id = least(caller_id, p_target_user_id)
      and f.user_two_id = greatest(caller_id, p_target_user_id)
  ) then
    return 'friends';
  end if;
  if exists (
    select 1 from public.friend_requests r
    where r.requester_id = p_target_user_id
      and r.recipient_id = caller_id
  ) then
    return 'incoming_request';
  end if;
  if exists (
    select 1 from public.friend_requests r
    where r.requester_id = caller_id
      and r.recipient_id = p_target_user_id
  ) then
    return 'outgoing_request';
  end if;
  return 'none';
end;
$function$;

revoke all on function public.set_main_profile_game(text) from public, anon, authenticated;
revoke all on function public.get_player_relationship_status(uuid) from public, anon, authenticated;
grant execute on function public.set_main_profile_game(text) to authenticated;
grant execute on function public.get_player_relationship_status(uuid) to authenticated;

commit;
