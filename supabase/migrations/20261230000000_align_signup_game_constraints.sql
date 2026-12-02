begin;

-- Keep profile_games in sync with the complete game catalog used by signup.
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
