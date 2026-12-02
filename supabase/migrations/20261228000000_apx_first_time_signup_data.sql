begin;

alter table public.apx_onboarding_state
  add column status text not null default 'tour_complete'
    check (status in ('signup_complete', 'tour_in_progress', 'tour_complete')),
  add column tour_version integer not null default 1,
  add column current_tour_step smallint not null default 7 check (current_tour_step between 0 and 7),
  add column tour_completed_at timestamptz;

update public.apx_onboarding_state
set status = 'tour_complete', tour_completed_at = coalesce(tour_completed_at, completed_at, now())
where completed_at is not null;

create table public.apx_private_player_details (
  user_id uuid primary key references auth.users(id) on delete cascade,
  birthday_month smallint,
  birthday_day smallint,
  phone text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint apx_birthday_valid check (
    (birthday_month is null and birthday_day is null)
    or (birthday_month between 1 and 12 and birthday_day between 1 and
      case birthday_month
        when 2 then 29
        when 4 then 30 when 6 then 30 when 9 then 30 when 11 then 30
        else 31
      end)
  ),
  constraint apx_private_phone_length check (phone is null or char_length(phone) between 3 and 32)
);

alter table public.apx_private_player_details enable row level security;
revoke all on public.apx_private_player_details from public, anon, authenticated;
grant select, insert on public.apx_private_player_details to authenticated;
grant update (birthday_month, birthday_day, phone) on public.apx_private_player_details to authenticated;
create policy "Players access only their private signup details"
  on public.apx_private_player_details for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

create function public.create_apx_first_time_signup_data()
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
    'motion', 'system', 'contrast', 'standard', 'textSize', 'default',
    'density', 'balanced', 'notificationSound', true, 'appearOffline', false
  );

  insert into public.profile_games(user_id, game_id)
  select new.id, item.value
  from jsonb_array_elements_text(case when jsonb_typeof(signup_games) = 'array' then signup_games else '[]'::jsonb end) item(value)
  where item.value in ('siege','valorant','cs2','apex','call_of_duty','fortnite','overwatch2','rocket_league','pubg','the_finals','fragpunk','league_of_legends','dota2')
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
revoke all on function public.create_apx_first_time_signup_data() from public, anon, authenticated;
create trigger on_auth_user_created_first_time_data
  after insert on auth.users
  for each row execute function public.create_apx_first_time_signup_data();

commit;
