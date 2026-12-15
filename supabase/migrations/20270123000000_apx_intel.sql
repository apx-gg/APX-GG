begin;
create table public.intel_games(
 id text primary key, title text unique not null, aliases text[] not null, developer text not null,
 publisher text not null, platforms text[] not null, website text not null check(website like 'https://%'),
 competitive_url text check(competitive_url like 'https://%'), created_at timestamptz default now()
);
create table public.intel_sources(
 id text primary key, game_id text not null references public.intel_games, name text not null,
 url text unique not null check(url like 'https://%'), category text not null,
 method text not null check(method in ('link','steam')), app_id integer unique,
 verified boolean not null default false, enabled boolean not null default false,
 minutes int not null default 120 check(minutes between 30 and 10080), limitation text not null,
 attempted timestamptz, succeeded timestamptz, failures int not null default 0,
 due timestamptz not null default now(), retry_after timestamptz, etag text, modified text,
 check(not enabled or (method='steam' and app_id is not null and verified)),
 unique(id,game_id)
);
create index intel_due on public.intel_sources(due) where enabled;
create table public.intel_categories(name text primary key);
insert into public.intel_categories values ('Patch notes'),('Hotfix'),('Balance'),('Gameplay'),('Ranked'),('Competitive'),('Maintenance'),('Known issues'),('Developer'),('Events'),('Security'),('Game news');
create table public.intel_articles(
 id uuid primary key default gen_random_uuid(), source_id text not null, game_id text not null,
 foreign key(source_id,game_id) references public.intel_sources(id,game_id),
 gid text not null, title text not null check(length(title) between 1 and 400),
 url text not null check(url like 'https://%'), published timestamptz, retrieved timestamptz not null default now(),
 digest text not null, categories text[] not null, revision integer not null default 1,
 state text not null default 'verified' check(state in ('verified','revised','corrected','outdated','unverified')),
 unique(source_id,gid), unique(game_id,url)
);
create index intel_feed on public.intel_articles(published desc nulls last,id);
create index intel_game_feed on public.intel_articles(game_id,published desc nulls last);
create index intel_tags on public.intel_articles using gin(categories);
create table public.intel_revisions(
 article_id uuid references public.intel_articles, revision int, snapshot jsonb not null,
 recorded timestamptz default now(), primary key(article_id,revision)
);
create table public.intel_jobs(
 id uuid primary key default gen_random_uuid(),source_id text not null references public.intel_sources,
 started timestamptz not null default now(), finished timestamptz, failure text,
 duplicates int default 0, additions int default 0, revisions int default 0
);
create unique index intel_single on public.intel_jobs(source_id) where finished is null;
create index intel_recent on public.intel_jobs(started desc);
create table public.intel_reviews(
 id bigint generated always as identity primary key,source_id text references public.intel_sources,
 reviewer uuid not null, recorded timestamptz default now(), decision jsonb not null
);
create table public.intel_preferences(
 user_id uuid references auth.users on delete cascade,game_id text references public.intel_games,
 following boolean not null, updated timestamptz default now(),primary key(user_id,game_id)
);
create table public.intel_saved(
 user_id uuid references auth.users on delete cascade,article_id uuid references public.intel_articles on delete cascade,
 saved timestamptz default now(),primary key(user_id,article_id)
);
create table public.intel_notifications(
 user_id uuid primary key references auth.users on delete cascade,
 enabled boolean not null default false, categories text[] default '{}',updated timestamptz default now()
);
do $$
declare t text;
begin
 foreach t in array array['games','categories','sources','articles','jobs','reviews','revisions','preferences','saved','notifications'] loop
  execute format('alter table public.intel_%s enable row level security',t);
  execute format('revoke all on public.intel_%s from public,anon,authenticated',t);
  execute format('grant all on public.intel_%s to service_role',t);
  execute format('grant select on public.intel_%s to authenticated',t);
  if t in ('preferences','saved','notifications') then
   execute format('grant insert,update,delete on public.intel_%s to authenticated',t);
   execute format('create policy own on public.intel_%s for all to authenticated using(user_id=auth.uid()) with check(user_id=auth.uid())',t);
  elsif t in ('jobs','reviews','revisions') then
   execute format('create policy staff on public.intel_%s for select to authenticated using(public.is_apx_feedback_admin())',t);
  elsif t <> 'articles' then
   execute format('create policy shared on public.intel_%s for select to authenticated using(true)',t);
  end if;
 end loop;
end $$;
create policy eligible on public.intel_articles for select to authenticated using(
 (state <> 'unverified' and exists(select from public.intel_sources s where s.id=source_id and s.verified))
 or public.is_apx_feedback_admin());

create function public.intel_configure(src text, approve boolean, active boolean, interval_minutes int, refresh boolean)
returns void language plpgsql security definer set search_path='' as $$
begin
 if auth.uid() is null or public.is_apx_feedback_admin() is not true then raise insufficient_privilege; end if;
 perform 1 from public.intel_sources where id=src for update;
 if not found then raise exception 'Unknown source'; end if;
 update public.intel_sources set verified=approve,enabled=active,minutes=interval_minutes,
 due=case when refresh or (active and not enabled) then now() else due end where id=src;
 if not active then
  update public.intel_jobs set finished=now(),failure='Disabled' where source_id=src and finished is null;
 end if;
 insert into public.intel_reviews(source_id,reviewer,decision) values(src,auth.uid(),
 jsonb_build_object('verified',approve,'enabled',active,'minutes',interval_minutes,'refresh',refresh));
end $$;
revoke all on function public.intel_configure from public,anon;
grant execute on function public.intel_configure to authenticated;

create function public.intel_claim() returns setof jsonb language plpgsql security definer set search_path='' as $$
declare s public.intel_sources; j uuid;
begin
 if not pg_try_advisory_xact_lock(7184962) then return; end if;
 update public.intel_jobs set finished=now(),failure='Lease expired' where finished is null and started<now()-interval '5 minutes';
 if exists(select from public.intel_jobs where finished is null) then return; end if;
 for s in select * from public.intel_sources where enabled and verified and method='steam' and due<=now()
  and (retry_after is null or retry_after<=now()) and (attempted is null or attempted<=now()-interval '5 minutes')
  order by due,id limit 10 for update skip locked loop
  insert into public.intel_jobs(source_id) values(s.id) returning id into j;
  update public.intel_sources set attempted=now() where id=s.id;
  return next to_jsonb(s)||jsonb_build_object('job',j);
 end loop;
end $$;
create function public.intel_finish(job uuid, result jsonb) returns void language plpgsql security definer set search_path='' as $$
declare s public.intel_sources; a public.intel_articles; item jsonb; tags text[]; d int:=0; n int:=0; r int:=0; wait_seconds int;
begin
 select * into strict s from public.intel_sources where id=(select source_id from public.intel_jobs where id=job) and enabled and verified for update;
 perform 1 from public.intel_jobs where id=job and finished is null and started>=now()-interval '5 minutes' for update;
 if not found then raise exception 'Inactive lease'; end if;
 if result ? 'failure' then
  wait_seconds:=greatest(300*(2^least(s.failures,8))::int,(result->>'delay')::int);
  update public.intel_sources set failures=failures+1,retry_after=now()+make_interval(secs=>wait_seconds),due=now()+make_interval(secs=>wait_seconds) where id=s.id;
 else
  if jsonb_typeof(result->'items') is distinct from 'array' or jsonb_array_length(result->'items')>20 then raise exception 'Invalid batch'; end if;
  for item in select * from jsonb_array_elements(result->'items') loop
   tags:=array(select jsonb_array_elements_text(item->'categories'));
   if cardinality(tags)=0 or exists(select unnest(tags) except select name from public.intel_categories) then raise exception 'Invalid category';end if;
   select * into a from public.intel_articles where source_id=s.id and gid=item->>'gid';
   if not found then
    insert into public.intel_articles(source_id,game_id,gid,title,url,published,digest,categories)
     values(s.id,s.game_id,item->>'gid',item->>'title',item->>'url',(item->>'published')::timestamptz,item->>'digest',tags) returning * into a;
    n:=n+1;
   elsif a.digest=item->>'digest' then d:=d+1;continue;
   else
    update public.intel_articles set title=item->>'title',url=item->>'url',published=(item->>'published')::timestamptz,
     retrieved=now(),digest=item->>'digest',categories=tags,revision=revision+1,state=case when state='unverified' then state else 'revised' end
     where id=a.id returning * into a;
    r:=r+1;
   end if;
   insert into public.intel_revisions values(a.id,a.revision,to_jsonb(a),now());
  end loop;
  update public.intel_sources set failures=0,succeeded=now(),due=now()+make_interval(mins=>minutes),retry_after=null,
   etag=case when result ? 'unchanged' then etag else result->>'etag' end,
   modified=case when result ? 'unchanged' then modified else result->>'modified' end where id=s.id;
 end if;
 update public.intel_jobs set finished=now(),failure=result->>'failure',duplicates=d,additions=n,revisions=r where id=job;
end $$;
revoke all on function public.intel_claim,public.intel_finish from public,anon,authenticated;
grant execute on function public.intel_claim,public.intel_finish to service_role;
insert into public.intel_games(id,title,aliases,developer,publisher,platforms,website) values ('siege','Rainbow Six Siege','{R6 Siege,Rainbow Six Siege X}','Ubisoft Montreal','Ubisoft','{PC,PlayStation,Xbox}','https://www.ubisoft.com');
insert into public.intel_sources(id,game_id,name,url,category,method,limitation) values ('siege-site','siege','Ubisoft · Rainbow Six Siege','https://www.ubisoft.com/en-us/game/rainbow-six/siege/news-updates','Game news','link','Reference only. No automated collection.');
insert into public.intel_sources(id,game_id,name,url,category,method,app_id,limitation) values ('siege-steam','siege','Rainbow Six Siege · Steam announcements','https://api.steampowered.com/ISteamNews/GetNewsForApp/v2/?appid=359550&count=20&maxlength=0&feeds=steam_community_announcements','Developer','steam',359550,'Latest 20 Steam announcements only. Coverage may differ across platforms.');
insert into public.intel_games(id,title,aliases,developer,publisher,platforms,website) values ('cs2','Counter-Strike 2','{CS2}','Valve','Valve','{PC}','https://www.counter-strike.net');
insert into public.intel_sources(id,game_id,name,url,category,method,limitation) values ('cs2-site','cs2','Valve · Counter-Strike 2','https://www.counter-strike.net/news/updates','Patch notes','link','Reference only. No automated collection.');
insert into public.intel_sources(id,game_id,name,url,category,method,app_id,limitation) values ('cs2-steam','cs2','Counter-Strike 2 · Steam announcements','https://api.steampowered.com/ISteamNews/GetNewsForApp/v2/?appid=730&count=20&maxlength=0&feeds=steam_community_announcements','Developer','steam',730,'Latest 20 Steam announcements only. Coverage may differ across platforms.');
insert into public.intel_games(id,title,aliases,developer,publisher,platforms,website) values ('valorant','Valorant','{VAL}','Riot Games','Riot Games','{PC,PlayStation,Xbox}','https://playvalorant.com');
insert into public.intel_sources(id,game_id,name,url,category,method,limitation) values ('valorant-site','valorant','Riot Games · Valorant','https://playvalorant.com/en-us/news/game-updates/','Patch notes','link','Reference only. No automated collection.');
insert into public.intel_games(id,title,aliases,developer,publisher,platforms,website) values ('call_of_duty','Call of Duty','{CoD}','Activision studios','Activision','{PC,PlayStation,Xbox}','https://www.callofduty.com');
insert into public.intel_sources(id,game_id,name,url,category,method,limitation) values ('call_of_duty-site','call_of_duty','Activision · Call of Duty','https://www.callofduty.com/patchnotes','Patch notes','link','Reference only. No automated collection.');
insert into public.intel_sources(id,game_id,name,url,category,method,app_id,limitation) values ('call_of_duty-steam','call_of_duty','Call of Duty · Steam announcements','https://api.steampowered.com/ISteamNews/GetNewsForApp/v2/?appid=1938090&count=20&maxlength=0&feeds=steam_community_announcements','Developer','steam',1938090,'Latest 20 Steam announcements only. Coverage may differ across platforms.');
insert into public.intel_games(id,title,aliases,developer,publisher,platforms,website) values ('apex','Apex Legends','{Apex}','Respawn Entertainment','Electronic Arts','{PC,PlayStation,Xbox,Switch}','https://www.ea.com');
insert into public.intel_sources(id,game_id,name,url,category,method,limitation) values ('apex-site','apex','Electronic Arts · Apex Legends','https://www.ea.com/games/apex-legends/apex-legends/news','Game news','link','Reference only. No automated collection.');
insert into public.intel_sources(id,game_id,name,url,category,method,app_id,limitation) values ('apex-steam','apex','Apex Legends · Steam announcements','https://api.steampowered.com/ISteamNews/GetNewsForApp/v2/?appid=1172470&count=20&maxlength=0&feeds=steam_community_announcements','Developer','steam',1172470,'Latest 20 Steam announcements only. Coverage may differ across platforms.');
insert into public.intel_games(id,title,aliases,developer,publisher,platforms,website) values ('fortnite','Fortnite','{Fortnite Battle Royale}','Epic Games','Epic Games','{PC,PlayStation,Xbox,Switch,Mobile}','https://www.fortnite.com');
insert into public.intel_sources(id,game_id,name,url,category,method,limitation) values ('fortnite-site','fortnite','Epic Games · Fortnite','https://www.fortnite.com/news','Game news','link','Reference only. No automated collection.');
insert into public.intel_games(id,title,aliases,developer,publisher,platforms,website) values ('league_of_legends','League of Legends','{LoL}','Riot Games','Riot Games','{PC,Mac}','https://www.leagueoflegends.com');
insert into public.intel_sources(id,game_id,name,url,category,method,limitation) values ('league_of_legends-site','league_of_legends','Riot Games · League of Legends','https://www.leagueoflegends.com/en-us/news/tags/patch-notes/','Patch notes','link','Reference only. No automated collection.');
insert into public.intel_games(id,title,aliases,developer,publisher,platforms,website) values ('overwatch2','Overwatch','{Overwatch 2}','Blizzard Entertainment','Blizzard Entertainment','{PC,PlayStation,Xbox,Switch}','https://overwatch.blizzard.com');
insert into public.intel_sources(id,game_id,name,url,category,method,limitation) values ('overwatch2-site','overwatch2','Blizzard Entertainment · Overwatch','https://overwatch.blizzard.com/en-us/news/patch-notes/','Patch notes','link','Reference only. No automated collection.');
insert into public.intel_sources(id,game_id,name,url,category,method,app_id,limitation) values ('overwatch2-steam','overwatch2','Overwatch · Steam announcements','https://api.steampowered.com/ISteamNews/GetNewsForApp/v2/?appid=2357570&count=20&maxlength=0&feeds=steam_community_announcements','Developer','steam',2357570,'Latest 20 Steam announcements only. Coverage may differ across platforms.');
insert into public.intel_games(id,title,aliases,developer,publisher,platforms,website) values ('rocket_league','Rocket League','{RL}','Psyonix','Epic Games','{PC,PlayStation,Xbox,Switch}','https://www.rocketleague.com');
insert into public.intel_sources(id,game_id,name,url,category,method,limitation) values ('rocket_league-site','rocket_league','Epic Games · Rocket League','https://www.rocketleague.com/en/news/','Game news','link','Reference only. No automated collection.');
insert into public.intel_games(id,title,aliases,developer,publisher,platforms,website) values ('marvel_rivals','Marvel Rivals','{Rivals}','NetEase Games','NetEase Games','{PC,PlayStation,Xbox}','https://www.marvelrivals.com');
insert into public.intel_sources(id,game_id,name,url,category,method,limitation) values ('marvel_rivals-site','marvel_rivals','NetEase Games · Marvel Rivals','https://www.marvelrivals.com/news/','Game news','link','Reference only. No automated collection.');
insert into public.intel_sources(id,game_id,name,url,category,method,app_id,limitation) values ('marvel_rivals-steam','marvel_rivals','Marvel Rivals · Steam announcements','https://api.steampowered.com/ISteamNews/GetNewsForApp/v2/?appid=2767030&count=20&maxlength=0&feeds=steam_community_announcements','Developer','steam',2767030,'Latest 20 Steam announcements only. Coverage may differ across platforms.');
insert into public.intel_games(id,title,aliases,developer,publisher,platforms,website) values ('dota2','Dota 2','{Dota}','Valve','Valve','{PC,Mac}','https://www.dota2.com');
insert into public.intel_sources(id,game_id,name,url,category,method,limitation) values ('dota2-site','dota2','Valve · Dota 2','https://www.dota2.com/news','Game news','link','Reference only. No automated collection.');
insert into public.intel_sources(id,game_id,name,url,category,method,app_id,limitation) values ('dota2-steam','dota2','Dota 2 · Steam announcements','https://api.steampowered.com/ISteamNews/GetNewsForApp/v2/?appid=570&count=20&maxlength=0&feeds=steam_community_announcements','Developer','steam',570,'Latest 20 Steam announcements only. Coverage may differ across platforms.');
insert into public.intel_games(id,title,aliases,developer,publisher,platforms,website) values ('pubg','PUBG: Battlegrounds','{PUBG}','PUBG Studios','Krafton','{PC,PlayStation,Xbox}','https://pubg.com');
insert into public.intel_sources(id,game_id,name,url,category,method,limitation) values ('pubg-site','pubg','Krafton · PUBG: Battlegrounds','https://pubg.com/en/news','Game news','link','Reference only. No automated collection.');
insert into public.intel_sources(id,game_id,name,url,category,method,app_id,limitation) values ('pubg-steam','pubg','PUBG: Battlegrounds · Steam announcements','https://api.steampowered.com/ISteamNews/GetNewsForApp/v2/?appid=578080&count=20&maxlength=0&feeds=steam_community_announcements','Developer','steam',578080,'Latest 20 Steam announcements only. Coverage may differ across platforms.');
insert into public.intel_games(id,title,aliases,developer,publisher,platforms,website) values ('battlefield','Battlefield','{BF}','Battlefield Studios','Electronic Arts','{PC,PlayStation,Xbox}','https://www.ea.com');
insert into public.intel_sources(id,game_id,name,url,category,method,limitation) values ('battlefield-site','battlefield','Electronic Arts · Battlefield','https://www.ea.com/games/battlefield','Game news','link','Reference only. No automated collection.');
insert into public.intel_games(id,title,aliases,developer,publisher,platforms,website) values ('minecraft','Minecraft','{Minecraft Java Edition,Minecraft Bedrock Edition}','Mojang Studios','Xbox Game Studios','{PC,Mac,PlayStation,Xbox,Switch,Mobile}','https://www.minecraft.net');
insert into public.intel_sources(id,game_id,name,url,category,method,limitation) values ('minecraft-site','minecraft','Xbox Game Studios · Minecraft','https://www.minecraft.net/en-us/article','Game news','link','Reference only. No automated collection.');
insert into public.intel_games(id,title,aliases,developer,publisher,platforms,website) values ('tarkov','Escape from Tarkov','{EFT}','Battlestate Games','Battlestate Games','{PC}','https://www.escapefromtarkov.com');
insert into public.intel_sources(id,game_id,name,url,category,method,limitation) values ('tarkov-site','tarkov','Battlestate Games · Escape from Tarkov','https://www.escapefromtarkov.com/news','Game news','link','Reference only. No automated collection.');
update public.intel_games set competitive_url='https://valorantesports.com/' where id='valorant';
update public.intel_games set competitive_url='https://lolesports.com/' where id='league_of_legends';
commit;
