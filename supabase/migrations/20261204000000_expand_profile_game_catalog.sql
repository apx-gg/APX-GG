begin;

-- Keep the profile's selected-game IDs aligned with the APX competitive game
-- catalog, including Roblox, which is already available in the live signup flow.
alter table public.profile_games
  drop constraint profile_games_supported_game,
  add constraint profile_games_supported_game check (
    game_id in (
      'siege',
      'valorant',
      'cs2',
      'apex',
      'call_of_duty',
      'fortnite',
      'roblox',
      'overwatch2',
      'rocket_league',
      'pubg',
      'the_finals',
      'fragpunk',
      'league_of_legends',
      'dota2'
    )
  );

commit;
