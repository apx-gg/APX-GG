begin;

alter table public.profile_games
  drop constraint profile_games_supported_game,
  add constraint profile_games_supported_game check (
    game_id in ('siege','valorant','cs2','apex','call_of_duty','fortnite','roblox','overwatch2','rocket_league','pubg','the_finals','fragpunk','league_of_legends','dota2')
  );

create or replace function public.create_apx_first_time_signup_data()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
declare
  signup_games jsonb := coalesce(new.raw_user_meta_data -> 'signup_games', '[]'::jsonb);
  identities jsonb := coalesce(new.raw_user_meta_data -> 'player_identities', '[]'::jsonb);
  selected_preferences jsonb := coalesce(new.raw_user_meta_data -> 'apx_preferences', '{}'::jsonb);
  preferences jsonb;
begin
  insert into public.apx_private_player_details(user_id, birthday_month, birthday_day, phone)
  values (
    new.id,
    nullif(new.raw_user_meta_data ->> 'birthday_month', '')::smallint,
    nullif(new.raw_user_meta_data ->> 'birthday_day', '')::smallint,
    nullif(pg_catalog.btrim(new.raw_user_meta_data ->> 'phone'), '')
  ) on conflict(user_id) do nothing;

  preferences := jsonb_build_object(
    'theme', 'system',
    'accent', coalesce(selected_preferences ->> 'accent', '#c1122f'),
    'background', coalesce(selected_preferences ->> 'background', 'apx'),
    'motion', case when selected_preferences ->> 'motion' in ('system','reduced') then selected_preferences ->> 'motion' else 'system' end,
    'contrast', 'standard', 'textSize', 'default',
    'density', 'balanced', 'notificationSound', true, 'appearOffline', false
  );

  insert into public.profile_games(user_id, game_id)
  select new.id, item.value
  from jsonb_array_elements_text(case when jsonb_typeof(signup_games) = 'array' then signup_games else '[]'::jsonb end) item(value)
  where item.value in ('siege','valorant','cs2','apex','call_of_duty','fortnite','roblox','overwatch2','rocket_league','pubg','the_finals','fragpunk','league_of_legends','dota2')
  on conflict(user_id, game_id) do nothing;

  insert into public.apx_onboarding_state(user_id, current_step, answers, status, current_tour_step)
  values (new.id, 11, jsonb_build_object(
    'games', signup_games,
    'identities', identities,
    'preferences', preferences,
    'signup_source', 'conversational_signup'
  ), 'signup_complete', 0)
  on conflict(user_id) do nothing;
  return new;
end;
$function$;

commit;
