begin;

-- Economy operations require the trusted administrator role. Developer access
-- remains separate and cannot mint or reconfigure currency.
create or replace function public.is_apx_economy_admin()
returns boolean language sql stable security definer set search_path = '' as $function$
  select coalesce(auth.jwt() -> 'app_metadata' ->> 'apx_role' = 'admin', false)
$function$;
revoke all on function public.is_apx_economy_admin() from public, anon;
grant execute on function public.is_apx_economy_admin() to authenticated;

-- APX economy: every balance change is represented by an immutable ledger row.
-- Client roles receive read access to their own state, never direct write access.
create table public.apx_economy_rewards (
  reward_code text primary key check (reward_code ~ '^[a-z0-9_]{2,48}$'),
  title text not null check (char_length(btrim(title)) between 2 and 80),
  currency text not null check (currency in ('points', 'xp')),
  amount integer not null check (amount > 0),
  period text not null default 'activity' check (period in ('daily', 'weekly', 'activity', 'once')),
  enabled boolean not null default true,
  max_per_user_period integer not null default 1 check (max_per_user_period between 1 and 100),
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now()
);

create table public.apx_economy_wallets (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  points_balance bigint not null default 0 check (points_balance >= 0),
  lifetime_points_earned bigint not null default 0 check (lifetime_points_earned >= 0),
  lifetime_points_spent bigint not null default 0 check (lifetime_points_spent >= 0),
  updated_at timestamptz not null default now()
);

create table public.apx_currency_ledger (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete restrict,
  transaction_type text not null check (transaction_type in ('reward', 'purchase', 'admin_adjustment', 'reversal')),
  amount bigint not null check (amount <> 0),
  balance_before bigint not null check (balance_before >= 0),
  balance_after bigint not null check (balance_after >= 0),
  source text not null check (char_length(btrim(source)) between 2 and 120),
  activity_id uuid,
  idempotency_key uuid not null,
  metadata jsonb not null default '{}'::jsonb check (jsonb_typeof(metadata) = 'object'),
  created_at timestamptz not null default now(),
  constraint apx_currency_ledger_balance_math check (balance_after = balance_before + amount),
  constraint apx_currency_ledger_idempotent unique (user_id, idempotency_key)
);
create index apx_currency_ledger_user_history on public.apx_currency_ledger(user_id, created_at desc);

create table public.apx_xp_ledger (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete restrict,
  amount bigint not null check (amount > 0),
  source text not null check (char_length(btrim(source)) between 2 and 120),
  activity_id uuid,
  idempotency_key uuid not null,
  metadata jsonb not null default '{}'::jsonb check (jsonb_typeof(metadata) = 'object'),
  created_at timestamptz not null default now(),
  constraint apx_xp_ledger_idempotent unique (user_id, idempotency_key)
);
create index apx_xp_ledger_user_history on public.apx_xp_ledger(user_id, created_at desc);

create table public.apx_reward_claims (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete restrict,
  reward_code text not null references public.apx_economy_rewards(reward_code) on delete restrict,
  currency text not null check (currency in ('points', 'xp')),
  amount integer not null check (amount > 0),
  period_key date not null,
  activity_id uuid,
  idempotency_key uuid not null,
  created_at timestamptz not null default now(),
  constraint apx_reward_claims_idempotent unique(user_id, idempotency_key)
);
create unique index apx_reward_claims_activity_unique
  on public.apx_reward_claims(user_id, reward_code, activity_id) where activity_id is not null;
create index apx_reward_claims_user_history on public.apx_reward_claims(user_id, created_at desc);

create table public.apx_daily_streaks (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  current_streak integer not null default 0 check (current_streak >= 0),
  best_streak integer not null default 0 check (best_streak >= current_streak),
  last_claim_date date,
  updated_at timestamptz not null default now()
);

create table public.apx_level_thresholds (
  level integer primary key check (level between 1 and 1000),
  xp_required bigint not null unique check (xp_required >= 0)
);

create table public.apx_achievements (
  achievement_id text primary key check (achievement_id ~ '^[a-z0-9_]{2,64}$'),
  name text not null check (char_length(btrim(name)) between 2 and 80),
  description text not null check (char_length(description) between 2 and 300),
  icon text not null default 'award',
  category text not null check (category in ('account', 'social', 'competitive', 'community', 'apx', 'seasonal')),
  rarity text not null default 'common' check (rarity in ('common', 'uncommon', 'rare', 'epic', 'legendary')),
  unlock_condition jsonb not null default '{}'::jsonb check (jsonb_typeof(unlock_condition) = 'object'),
  xp_reward integer not null default 0 check (xp_reward >= 0),
  points_reward integer not null default 0 check (points_reward >= 0),
  hidden_until_unlocked boolean not null default false,
  seasonal boolean not null default false,
  permanent boolean not null default true,
  repeatable boolean not null default false,
  enabled boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.apx_user_achievements (
  user_id uuid not null references public.profiles(id) on delete cascade,
  achievement_id text not null references public.apx_achievements(achievement_id) on delete restrict,
  unlocked_at timestamptz,
  progress jsonb not null default '{}'::jsonb check (jsonb_typeof(progress) = 'object'),
  featured_position smallint check (featured_position between 1 and 3),
  source_id uuid,
  updated_at timestamptz not null default now(),
  primary key(user_id, achievement_id),
  constraint apx_user_achievement_feature_slot unique(user_id, featured_position)
);
create index apx_user_achievements_unlocked on public.apx_user_achievements(user_id, unlocked_at desc) where unlocked_at is not null;

create table public.apx_store_catalog (
  item_id text primary key check (item_id ~ '^[a-z0-9_]{2,64}$'),
  name text not null check (char_length(btrim(name)) between 2 and 100),
  description text not null check (char_length(description) between 2 and 500),
  category text not null check (category in ('themes', 'profile_frames', 'nameplates', 'profile_banners', 'cosmetic_effects', 'titles', 'profile_badges', 'backgrounds', 'seasonal')),
  customization_type text not null check (customization_type in ('profile_banner')),
  rarity text not null default 'common' check (rarity in ('common', 'uncommon', 'rare', 'epic', 'legendary')),
  price_points integer not null check (price_points between 1 and 1000000),
  preview_asset_url text not null check (char_length(preview_asset_url) between 1 and 500),
  compatibility jsonb not null default '{}'::jsonb check (jsonb_typeof(compatibility) = 'object'),
  availability text not null default 'available' check (availability in ('available', 'scheduled', 'retired')),
  release_at timestamptz,
  expires_at timestamptz,
  is_permanent boolean not null default true,
  is_limited_edition boolean not null default false,
  is_featured boolean not null default false,
  is_enabled boolean not null default true,
  sort_order integer not null default 0,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint apx_store_catalog_release_window check (expires_at is null or release_at is null or expires_at > release_at),
  constraint apx_store_catalog_no_fake_scarcity check (not is_limited_edition or expires_at is not null)
);
create index apx_store_catalog_browse on public.apx_store_catalog(category, sort_order, created_at desc) where is_enabled;

create table public.apx_store_purchases (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete restrict,
  item_id text not null references public.apx_store_catalog(item_id) on delete restrict,
  price_points integer not null check (price_points > 0),
  idempotency_key uuid not null,
  currency_ledger_id uuid not null unique references public.apx_currency_ledger(id) on delete restrict,
  created_at timestamptz not null default now(),
  constraint apx_store_purchase_idempotent unique(user_id, idempotency_key),
  constraint apx_store_purchase_once unique(user_id, item_id)
);
create index apx_store_purchases_user_history on public.apx_store_purchases(user_id, created_at desc);

create table public.apx_user_inventory (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  item_id text not null references public.apx_store_catalog(item_id) on delete restrict,
  purchase_id uuid unique references public.apx_store_purchases(id) on delete restrict,
  acquired_at timestamptz not null default now(),
  constraint apx_user_inventory_item_unique unique(user_id, item_id)
);
create index apx_user_inventory_user on public.apx_user_inventory(user_id, acquired_at desc);

create table public.apx_equipped_cosmetics (
  user_id uuid not null references public.profiles(id) on delete cascade,
  customization_type text not null check (customization_type in ('profile_banner')),
  item_id text not null,
  equipped_at timestamptz not null default now(),
  primary key(user_id, customization_type),
  constraint apx_equipped_cosmetic_owned foreign key(user_id, item_id)
    references public.apx_user_inventory(user_id, item_id) on delete cascade
);

create table public.apx_seasonal_events (
  event_id text primary key check (event_id ~ '^[a-z0-9_]{2,64}$'),
  name text not null check (char_length(btrim(name)) between 2 and 100),
  description text not null default '',
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  enabled boolean not null default false,
  reward_config jsonb not null default '{}'::jsonb check (jsonb_typeof(reward_config) = 'object'),
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint apx_seasonal_event_dates check (ends_at > starts_at)
);

create table public.apx_economy_admin_audit (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid not null references auth.users(id) on delete restrict,
  action text not null,
  target_user_id uuid references public.profiles(id) on delete set null,
  target_item_id text references public.apx_store_catalog(item_id) on delete set null,
  target_achievement_id text references public.apx_achievements(achievement_id) on delete set null,
  reason text not null check (char_length(btrim(reason)) between 6 and 500),
  changes jsonb not null default '{}'::jsonb check (jsonb_typeof(changes) = 'object'),
  created_at timestamptz not null default now()
);
create index apx_economy_audit_history on public.apx_economy_admin_audit(created_at desc);

-- Seed configurable starting values; administrators change values through RPCs.
insert into public.apx_economy_rewards(reward_code,title,currency,amount,period) values
  ('daily_checkin','Daily APX check-in','points',10,'daily'),
  ('streak_7','7-day streak bonus','points',25,'once'),
  ('streak_14','14-day streak bonus','points',50,'once'),
  ('streak_21','21-day streak bonus','points',75,'once'),
  ('streak_30','30-day streak bonus','points',100,'once'),
  ('weekly_challenge','Verified weekly challenge','points',50,'weekly'),
  ('community_event','Verified community event','points',25,'activity'),
  ('verified_scrim','Verified completed scrim','xp',100,'activity'),
  ('verified_scrim_win','Verified scrim win','xp',175,'activity'),
  ('verified_tournament_win','Verified tournament victory','xp',500,'activity')
on conflict (reward_code) do nothing;

insert into public.apx_level_thresholds(level,xp_required)
select level,
  case when level = 1 then 0 else greatest(100, round(100 * power(level - 1, 1.45))::bigint) end
from generate_series(1,1000) as level
on conflict(level) do nothing;

insert into public.apx_achievements(achievement_id,name,description,icon,category,rarity,unlock_condition,xp_reward,points_reward,hidden_until_unlocked) values
 ('first_friend','First Friend','Add your first APX friend.','users','social','common','{"event":"friend_added","count":1}',100,25,false),
 ('the_regular','The Regular','Show up for seven daily check-ins.','calendar-check','account','uncommon','{"event":"daily_checkin_streak","count":7}',150,50,false),
 ('team_player','Team Player','Complete a verified team activity.','users-round','competitive','uncommon','{"event":"verified_team_activity","count":1}',175,50,false),
 ('community_pillar','Community Pillar','Make a verified contribution to an APX community.','heart-handshake','community','rare','{"event":"verified_community_contribution","count":1}',250,75,false),
 ('founder','APX Founder','Recognized by the APX team for helping build the early community.','sparkles','apx','legendary','{"event":"admin_grant"}',0,0,true)
on conflict (achievement_id) do nothing;

insert into public.apx_store_catalog(item_id,name,description,category,customization_type,rarity,price_points,preview_asset_url,availability,is_permanent,is_featured,sort_order) values
 ('crimson_rift_banner','Crimson Rift','A deep red horizon with a bright APX crimson flare.','profile_banners','profile_banner','uncommon',150,'/media/store/crimson-rift.svg','available',true,true,10),
 ('nightfall_banner','Nightfall','An obsidian field cut by a quiet crimson beam.','profile_banners','profile_banner','common',150,'/media/store/nightfall.svg','available',true,true,20),
 ('overcome_banner','Overcome','A rising red glow for the next challenge.','profile_banners','profile_banner','rare',300,'/media/store/overcome.svg','available',true,false,30)
on conflict (item_id) do nothing;

-- New accounts receive one zero-balance wallet as their profile is created.
create or replace function public.apx_initialize_economy_wallet()
returns trigger language plpgsql security definer set search_path = '' as $function$
begin
  insert into public.apx_economy_wallets(user_id) values(new.id) on conflict(user_id) do nothing;
  return new;
end;
$function$;
revoke all on function public.apx_initialize_economy_wallet() from public, anon, authenticated;
drop trigger if exists apx_initialize_wallet_after_profile on public.profiles;
create trigger apx_initialize_wallet_after_profile after insert on public.profiles
for each row execute function public.apx_initialize_economy_wallet();
insert into public.apx_economy_wallets(user_id) select id from public.profiles on conflict(user_id) do nothing;

create or replace function public.apx_reject_economy_ledger_mutation()
returns trigger language plpgsql set search_path = '' as $function$
begin
  raise exception using errcode='42501', message='Economy ledgers are immutable';
end;
$function$;
revoke all on function public.apx_reject_economy_ledger_mutation() from public, anon, authenticated;
create trigger apx_currency_ledger_immutable before update or delete on public.apx_currency_ledger
for each row execute function public.apx_reject_economy_ledger_mutation();
create trigger apx_xp_ledger_immutable before update or delete on public.apx_xp_ledger
for each row execute function public.apx_reject_economy_ledger_mutation();

-- RLS: read-own for private state, public-read for enabled catalog and equipped cosmetics.
alter table public.apx_economy_rewards enable row level security;
alter table public.apx_economy_wallets enable row level security;
alter table public.apx_currency_ledger enable row level security;
alter table public.apx_xp_ledger enable row level security;
alter table public.apx_reward_claims enable row level security;
alter table public.apx_daily_streaks enable row level security;
alter table public.apx_level_thresholds enable row level security;
alter table public.apx_achievements enable row level security;
alter table public.apx_user_achievements enable row level security;
alter table public.apx_store_catalog enable row level security;
alter table public.apx_store_purchases enable row level security;
alter table public.apx_user_inventory enable row level security;
alter table public.apx_equipped_cosmetics enable row level security;
alter table public.apx_seasonal_events enable row level security;
alter table public.apx_economy_admin_audit enable row level security;

revoke all on public.apx_economy_rewards, public.apx_economy_wallets, public.apx_currency_ledger,
  public.apx_xp_ledger, public.apx_reward_claims, public.apx_daily_streaks, public.apx_level_thresholds,
  public.apx_achievements, public.apx_user_achievements, public.apx_store_catalog,
  public.apx_store_purchases, public.apx_user_inventory, public.apx_equipped_cosmetics,
  public.apx_seasonal_events, public.apx_economy_admin_audit from public, anon, authenticated;

grant select on public.apx_economy_rewards, public.apx_economy_wallets, public.apx_currency_ledger,
  public.apx_xp_ledger, public.apx_reward_claims, public.apx_daily_streaks, public.apx_level_thresholds,
  public.apx_achievements, public.apx_user_achievements, public.apx_store_catalog,
  public.apx_store_purchases, public.apx_user_inventory, public.apx_equipped_cosmetics,
  public.apx_seasonal_events to authenticated;
grant select on public.apx_store_catalog, public.apx_equipped_cosmetics to anon;

create policy apx_economy_rewards_read_enabled on public.apx_economy_rewards for select to authenticated using(enabled);
create policy apx_economy_rewards_read_admin on public.apx_economy_rewards for select to authenticated using(public.is_apx_economy_admin());
create policy apx_wallet_read_self on public.apx_economy_wallets for select to authenticated using(user_id=(select auth.uid()));
create policy apx_currency_ledger_read_self on public.apx_currency_ledger for select to authenticated using(user_id=(select auth.uid()));
create policy apx_xp_ledger_read_self on public.apx_xp_ledger for select to authenticated using(user_id=(select auth.uid()));
create policy apx_reward_claims_read_self on public.apx_reward_claims for select to authenticated using(user_id=(select auth.uid()));
create policy apx_daily_streaks_read_self on public.apx_daily_streaks for select to authenticated using(user_id=(select auth.uid()));
create policy apx_levels_read_authenticated on public.apx_level_thresholds for select to authenticated using(true);
create policy apx_achievements_read_enabled on public.apx_achievements for select to authenticated using(enabled);
create policy apx_user_achievements_read_self on public.apx_user_achievements for select to authenticated using(user_id=(select auth.uid()));
create policy apx_user_achievements_read_featured on public.apx_user_achievements for select to authenticated using(unlocked_at is not null and featured_position is not null);
create policy apx_store_catalog_read_listed on public.apx_store_catalog for select to anon, authenticated using(is_enabled);
create policy apx_store_catalog_read_admin on public.apx_store_catalog for select to authenticated using(public.is_apx_economy_admin());
create policy apx_store_purchases_read_self on public.apx_store_purchases for select to authenticated using(user_id=(select auth.uid()));
create policy apx_inventory_read_self on public.apx_user_inventory for select to authenticated using(user_id=(select auth.uid()));
create policy apx_equipped_cosmetics_read_public on public.apx_equipped_cosmetics for select to anon, authenticated using(true);
create policy apx_seasonal_events_read_active on public.apx_seasonal_events for select to authenticated using(enabled);
create policy apx_economy_audit_admin_read on public.apx_economy_admin_audit for select to authenticated using(public.is_apx_economy_admin());

-- Admin writes are RPC-only. Service-role jobs can use the table owner; browser clients cannot.
revoke insert, update, delete on public.apx_economy_rewards, public.apx_economy_wallets,
  public.apx_currency_ledger, public.apx_xp_ledger, public.apx_reward_claims, public.apx_daily_streaks,
  public.apx_level_thresholds, public.apx_achievements, public.apx_user_achievements,
  public.apx_store_catalog, public.apx_store_purchases, public.apx_user_inventory,
  public.apx_equipped_cosmetics, public.apx_seasonal_events, public.apx_economy_admin_audit
  from public, anon, authenticated;

create or replace function public.apx_period_key(p_period text, p_at timestamptz default now())
returns date language sql immutable set search_path = '' as $function$
  select case p_period
    when 'weekly' then (date_trunc('week', p_at at time zone 'UTC'))::date
    when 'once' then date '0001-01-01'
    else (p_at at time zone 'UTC')::date
  end
$function$;
revoke all on function public.apx_period_key(text,timestamptz) from public, anon, authenticated;

create or replace function public.apx_my_economy_snapshot()
returns jsonb language plpgsql stable security definer set search_path = '' as $function$
declare caller uuid := auth.uid(); wallet public.apx_economy_wallets%rowtype; xp_total bigint; current_level integer; current_threshold bigint; next_threshold bigint; streak public.apx_daily_streaks%rowtype;
begin
  if caller is null then raise exception using errcode='28000', message='Sign in to view APX progression'; end if;
  select * into wallet from public.apx_economy_wallets where user_id=caller;
  if not found then raise exception using errcode='P0002', message='APX wallet is not initialized'; end if;
  select coalesce(sum(amount),0) into xp_total from public.apx_xp_ledger where user_id=caller;
  select level,xp_required into current_level,current_threshold from public.apx_level_thresholds where xp_required<=xp_total order by level desc limit 1;
  select xp_required into next_threshold from public.apx_level_thresholds where level=current_level+1;
  select * into streak from public.apx_daily_streaks where user_id=caller;
  return jsonb_build_object(
    'user_id',caller,'points_balance',wallet.points_balance,'lifetime_points_earned',wallet.lifetime_points_earned,
    'lifetime_points_spent',wallet.lifetime_points_spent,'total_xp',xp_total,'level',coalesce(current_level,1),
    'current_level_xp',coalesce(current_threshold,0),'next_level_xp',next_threshold,
    'xp_into_level',greatest(0,xp_total-coalesce(current_threshold,0)),
    'xp_for_level',case when next_threshold is null then null else next_threshold-coalesce(current_threshold,0) end,
    'current_streak',coalesce(streak.current_streak,0),'best_streak',coalesce(streak.best_streak,0),
    'last_daily_claim',streak.last_claim_date,
    'daily_claim_available',coalesce(streak.last_claim_date is distinct from (now() at time zone 'UTC')::date,true)
  );
end;
$function$;
revoke all on function public.apx_my_economy_snapshot() from public, anon;
grant execute on function public.apx_my_economy_snapshot() to authenticated;

create or replace function public.apx_daily_checkin()
returns jsonb language plpgsql security definer set search_path = '' as $function$
declare caller uuid := auth.uid(); today date := (now() at time zone 'UTC')::date; wallet public.apx_economy_wallets%rowtype; streak public.apx_daily_streaks%rowtype; base_points integer; streak_bonus integer := 0; next_streak integer; claim_id uuid; base_idem uuid; bonus_idem uuid;
begin
  if caller is null then raise exception using errcode='28000', message='Sign in to claim your daily APX reward'; end if;
  insert into public.apx_economy_wallets(user_id) values(caller) on conflict(user_id) do nothing;
  select * into wallet from public.apx_economy_wallets where user_id=caller for update;
  select amount into base_points from public.apx_economy_rewards where reward_code='daily_checkin' and enabled and currency='points';
  if base_points is null then raise exception using errcode='55000', message='Daily rewards are temporarily unavailable'; end if;
  insert into public.apx_daily_streaks(user_id) values(caller) on conflict(user_id) do nothing;
  select * into streak from public.apx_daily_streaks where user_id=caller for update;
  if streak.last_claim_date=today then raise exception using errcode='23505', message='Today’s APX reward has already been claimed'; end if;
  next_streak := case when streak.last_claim_date=today-1 then streak.current_streak+1 else 1 end;
  select amount into streak_bonus from public.apx_economy_rewards where reward_code='streak_'||next_streak::text and enabled and currency='points';
  streak_bonus := coalesce(streak_bonus,0);
  base_idem := gen_random_uuid();
  insert into public.apx_reward_claims(user_id,reward_code,currency,amount,period_key,idempotency_key)
    values(caller,'daily_checkin','points',base_points,today,base_idem) returning id into claim_id;
  insert into public.apx_currency_ledger(user_id,transaction_type,amount,balance_before,balance_after,source,idempotency_key,metadata)
    values(caller,'reward',base_points,wallet.points_balance,wallet.points_balance+base_points,'daily_checkin',base_idem,jsonb_build_object('claim_id',claim_id,'period_key',today));
  update public.apx_economy_wallets set points_balance=points_balance+base_points,lifetime_points_earned=lifetime_points_earned+base_points,updated_at=now() where user_id=caller returning * into wallet;
  if streak_bonus>0 then
    bonus_idem := gen_random_uuid();
    insert into public.apx_reward_claims(user_id,reward_code,currency,amount,period_key,idempotency_key)
      values(caller,'streak_'||next_streak::text,'points',streak_bonus,today,bonus_idem);
    insert into public.apx_currency_ledger(user_id,transaction_type,amount,balance_before,balance_after,source,idempotency_key,metadata)
      values(caller,'reward',streak_bonus,wallet.points_balance,wallet.points_balance+streak_bonus,'daily_streak_milestone',bonus_idem,jsonb_build_object('streak',next_streak,'period_key',today));
    update public.apx_economy_wallets set points_balance=points_balance+streak_bonus,lifetime_points_earned=lifetime_points_earned+streak_bonus,updated_at=now() where user_id=caller returning * into wallet;
  end if;
  update public.apx_daily_streaks set current_streak=next_streak,best_streak=greatest(best_streak,next_streak),last_claim_date=today,updated_at=now() where user_id=caller returning * into streak;
  insert into public.apx_notifications(recipient_id,actor_id,kind,event_id) values(caller,null,'economy_reward',claim_id) on conflict(recipient_id,kind,event_id) do nothing;
  return jsonb_build_object('points_awarded',base_points+streak_bonus,'streak_bonus',streak_bonus,'points_balance',wallet.points_balance,'current_streak',streak.current_streak,'best_streak',streak.best_streak,'claimed_at',today);
end;
$function$;
revoke all on function public.apx_daily_checkin() from public, anon;
grant execute on function public.apx_daily_checkin() to authenticated;

create or replace function public.apx_purchase_store_item(p_item_id text, p_idempotency_key uuid)
returns jsonb language plpgsql security definer set search_path = '' as $function$
declare caller uuid := auth.uid(); item public.apx_store_catalog%rowtype; wallet public.apx_economy_wallets%rowtype; existing public.apx_store_purchases%rowtype; ledger_id uuid; purchase_id uuid;
begin
  if caller is null then raise exception using errcode='28000', message='Sign in to purchase APX Store items'; end if;
  if p_idempotency_key is null then raise exception using errcode='22023', message='A purchase request key is required'; end if;
  insert into public.apx_economy_wallets(user_id) values(caller) on conflict(user_id) do nothing;
  select * into wallet from public.apx_economy_wallets where user_id=caller for update;
  select * into existing from public.apx_store_purchases where user_id=caller and idempotency_key=p_idempotency_key;
  if found then
    if existing.item_id<>p_item_id then raise exception using errcode='22023', message='This request key was already used for another item'; end if;
    return jsonb_build_object('purchase_id',existing.id,'item_id',existing.item_id,'price_points',existing.price_points,'points_balance',wallet.points_balance,'already_processed',true);
  end if;
  select * into item from public.apx_store_catalog where item_id=p_item_id and is_enabled and availability='available' for share;
  if not found or item.release_at is not null and item.release_at>now() or item.expires_at is not null and item.expires_at<=now() then
    raise exception using errcode='P0002', message='This item is not currently available';
  end if;
  if exists(select 1 from public.apx_user_inventory i where i.user_id=caller and i.item_id=p_item_id) then
    raise exception using errcode='23505', message='You already own this item';
  end if;
  if wallet.points_balance<item.price_points then raise exception using errcode='23514', message='You do not have enough APX Points'; end if;
  insert into public.apx_currency_ledger(user_id,transaction_type,amount,balance_before,balance_after,source,idempotency_key,metadata)
    values(caller,'purchase',-item.price_points,wallet.points_balance,wallet.points_balance-item.price_points,'store_purchase',p_idempotency_key,jsonb_build_object('item_id',item.item_id)) returning id into ledger_id;
  update public.apx_economy_wallets set points_balance=points_balance-item.price_points,lifetime_points_spent=lifetime_points_spent+item.price_points,updated_at=now() where user_id=caller returning * into wallet;
  insert into public.apx_store_purchases(user_id,item_id,price_points,idempotency_key,currency_ledger_id)
    values(caller,item.item_id,item.price_points,p_idempotency_key,ledger_id) returning id into purchase_id;
  insert into public.apx_user_inventory(user_id,item_id,purchase_id) values(caller,item.item_id,purchase_id);
  insert into public.apx_notifications(recipient_id,actor_id,kind,event_id) values(caller,null,'economy_purchase',purchase_id) on conflict(recipient_id,kind,event_id) do nothing;
  return jsonb_build_object('purchase_id',purchase_id,'item_id',item.item_id,'price_points',item.price_points,'points_balance',wallet.points_balance,'already_processed',false);
end;
$function$;
revoke all on function public.apx_purchase_store_item(text,uuid) from public, anon;
grant execute on function public.apx_purchase_store_item(text,uuid) to authenticated;

create or replace function public.apx_equip_cosmetic(p_item_id text)
returns void language plpgsql security definer set search_path = '' as $function$
declare caller uuid := auth.uid(); item public.apx_store_catalog%rowtype;
begin
  if caller is null then raise exception using errcode='28000', message='Sign in to equip APX cosmetics'; end if;
  if p_item_id is null then delete from public.apx_equipped_cosmetics where user_id=caller and customization_type='profile_banner'; return; end if;
  select c.* into item from public.apx_store_catalog c join public.apx_user_inventory i on i.item_id=c.item_id and i.user_id=caller
    where c.item_id=p_item_id and c.customization_type='profile_banner' and c.is_permanent;
  if not found then raise exception using errcode='42501', message='You do not own a compatible profile banner'; end if;
  insert into public.apx_equipped_cosmetics(user_id,customization_type,item_id)
    values(caller,item.customization_type,item.item_id)
    on conflict(user_id,customization_type) do update set item_id=excluded.item_id,equipped_at=now();
end;
$function$;
revoke all on function public.apx_equip_cosmetic(text) from public, anon;
grant execute on function public.apx_equip_cosmetic(text) to authenticated;

create or replace function public.apx_admin_issue_reward(p_user_id uuid,p_reward_code text,p_activity_id uuid,p_idempotency_key uuid,p_reason text)
returns jsonb language plpgsql security definer set search_path = '' as $function$
declare caller uuid:=auth.uid(); reward public.apx_economy_rewards%rowtype; wallet public.apx_economy_wallets%rowtype; v_period_key date; claim_id uuid; ledger_id uuid; claim_count integer; new_level integer; old_level integer; old_xp bigint; new_xp bigint;
begin
  if caller is null or not public.is_apx_economy_admin() then raise exception using errcode='42501',message='Only APX administrators can issue verified rewards'; end if;
  if char_length(btrim(coalesce(p_reason,'')))<6 then raise exception using errcode='22023',message='A reason is required for every administrative reward'; end if;
  select * into reward from public.apx_economy_rewards where reward_code=p_reward_code and enabled for share;
  if not found then raise exception using errcode='P0002',message='Reward configuration is missing or disabled'; end if;
  if reward.period='activity' and p_activity_id is null then raise exception using errcode='22023',message='Verified activity rewards require an activity reference'; end if;
  v_period_key:=public.apx_period_key(reward.period,now());
  insert into public.apx_economy_wallets(user_id) values(p_user_id) on conflict(user_id) do nothing;
  select * into wallet from public.apx_economy_wallets where user_id=p_user_id for update;
  select count(*) into claim_count from public.apx_reward_claims c
    where c.user_id=p_user_id and c.reward_code=p_reward_code and c.period_key=v_period_key;
  if claim_count>=reward.max_per_user_period then
    raise exception using errcode='23505',message='This reward was already issued for the configured period or activity';
  end if;
  insert into public.apx_reward_claims(user_id,reward_code,currency,amount,period_key,activity_id,idempotency_key)
    values(p_user_id,reward.reward_code,reward.currency,reward.amount,v_period_key,p_activity_id,p_idempotency_key) returning id into claim_id;
  if reward.currency='points' then
    insert into public.apx_currency_ledger(user_id,transaction_type,amount,balance_before,balance_after,source,activity_id,idempotency_key,metadata)
      values(p_user_id,'reward',reward.amount,wallet.points_balance,wallet.points_balance+reward.amount,reward.reward_code,p_activity_id,p_idempotency_key,jsonb_build_object('claim_id',claim_id,'admin_reason',btrim(p_reason))) returning id into ledger_id;
    update public.apx_economy_wallets set points_balance=points_balance+reward.amount,lifetime_points_earned=lifetime_points_earned+reward.amount,updated_at=now() where user_id=p_user_id returning * into wallet;
  else
    select coalesce(sum(amount),0) into old_xp from public.apx_xp_ledger where user_id=p_user_id;
    select level into old_level from public.apx_level_thresholds where xp_required<=old_xp order by level desc limit 1;
    insert into public.apx_xp_ledger(user_id,amount,source,activity_id,idempotency_key,metadata)
      values(p_user_id,reward.amount,reward.reward_code,p_activity_id,p_idempotency_key,jsonb_build_object('claim_id',claim_id,'admin_reason',btrim(p_reason))) returning id into ledger_id;
    select coalesce(sum(amount),0) into new_xp from public.apx_xp_ledger where user_id=p_user_id;
    select level into new_level from public.apx_level_thresholds where xp_required<=new_xp order by level desc limit 1;
    if coalesce(new_level,1)>coalesce(old_level,1) then
      insert into public.apx_notifications(recipient_id,actor_id,kind,event_id) values(p_user_id,null,'economy_level',ledger_id) on conflict(recipient_id,kind,event_id) do nothing;
    end if;
  end if;
  insert into public.apx_economy_admin_audit(actor_id,action,target_user_id,reason,changes)
    values(caller,'reward_issued',p_user_id,btrim(p_reason),jsonb_build_object('reward_code',reward.reward_code,'amount',reward.amount,'currency',reward.currency,'activity_id',p_activity_id,'claim_id',claim_id));
  return jsonb_build_object('claim_id',claim_id,'currency',reward.currency,'amount',reward.amount,'points_balance',wallet.points_balance);
end;
$function$;
revoke all on function public.apx_admin_issue_reward(uuid,text,uuid,uuid,text) from public, anon;
grant execute on function public.apx_admin_issue_reward(uuid,text,uuid,uuid,text) to authenticated;

create or replace function public.apx_admin_adjust_points(p_user_id uuid,p_amount integer,p_reason text,p_idempotency_key uuid)
returns jsonb language plpgsql security definer set search_path = '' as $function$
declare caller uuid:=auth.uid(); wallet public.apx_economy_wallets%rowtype; ledger_id uuid;
begin
  if caller is null or not public.is_apx_economy_admin() then raise exception using errcode='42501',message='Only APX administrators can adjust APX Points'; end if;
  if p_amount=0 or abs(p_amount)>1000000 then raise exception using errcode='22023',message='Adjustment must be between -1,000,000 and 1,000,000 points'; end if;
  if char_length(btrim(coalesce(p_reason,'')))<6 then raise exception using errcode='22023',message='A reason is required for every adjustment'; end if;
  insert into public.apx_economy_wallets(user_id) values(p_user_id) on conflict(user_id) do nothing;
  select * into wallet from public.apx_economy_wallets where user_id=p_user_id for update;
  if wallet.points_balance+p_amount<0 then raise exception using errcode='23514',message='Adjustment cannot create a negative balance'; end if;
  insert into public.apx_currency_ledger(user_id,transaction_type,amount,balance_before,balance_after,source,idempotency_key,metadata)
    values(p_user_id,'admin_adjustment',p_amount,wallet.points_balance,wallet.points_balance+p_amount,'admin_adjustment',p_idempotency_key,jsonb_build_object('reason',btrim(p_reason),'admin_id',caller)) returning id into ledger_id;
  update public.apx_economy_wallets set points_balance=points_balance+p_amount,
    lifetime_points_earned=lifetime_points_earned+greatest(p_amount,0),
    lifetime_points_spent=lifetime_points_spent+greatest(-p_amount,0),updated_at=now()
    where user_id=p_user_id returning * into wallet;
  insert into public.apx_economy_admin_audit(actor_id,action,target_user_id,reason,changes)
    values(caller,'points_adjusted',p_user_id,btrim(p_reason),jsonb_build_object('amount',p_amount,'ledger_id',ledger_id));
  return jsonb_build_object('points_balance',wallet.points_balance,'ledger_id',ledger_id);
end;
$function$;
revoke all on function public.apx_admin_adjust_points(uuid,integer,text,uuid) from public, anon;
grant execute on function public.apx_admin_adjust_points(uuid,integer,text,uuid) to authenticated;

create or replace function public.apx_admin_set_store_item(p_item_id text,p_price_points integer,p_enabled boolean,p_reason text)
returns void language plpgsql security definer set search_path = '' as $function$
declare caller uuid:=auth.uid(); old_item public.apx_store_catalog%rowtype;
begin
  if caller is null or not public.is_apx_economy_admin() then raise exception using errcode='42501',message='Only APX administrators can manage Store items'; end if;
  if p_price_points not between 1 and 1000000 or char_length(btrim(coalesce(p_reason,'')))<6 then raise exception using errcode='22023',message='A valid price and reason are required'; end if;
  select * into old_item from public.apx_store_catalog where item_id=p_item_id for update;
  if not found then raise exception using errcode='P0002',message='Store item not found'; end if;
  update public.apx_store_catalog set price_points=p_price_points,is_enabled=p_enabled,updated_at=now() where item_id=p_item_id;
  insert into public.apx_economy_admin_audit(actor_id,action,target_item_id,reason,changes)
    values(caller,'store_item_updated',p_item_id,btrim(p_reason),jsonb_build_object('before',jsonb_build_object('price_points',old_item.price_points,'is_enabled',old_item.is_enabled),'after',jsonb_build_object('price_points',p_price_points,'is_enabled',p_enabled)));
end;
$function$;
revoke all on function public.apx_admin_set_store_item(text,integer,boolean,text) from public, anon;
grant execute on function public.apx_admin_set_store_item(text,integer,boolean,text) to authenticated;

create or replace function public.apx_admin_unlock_achievement(p_user_id uuid,p_achievement_id text,p_reason text,p_source_id uuid default null)
returns jsonb language plpgsql security definer set search_path = '' as $function$
declare caller uuid:=auth.uid(); award public.apx_achievements%rowtype; wallet public.apx_economy_wallets%rowtype; xp_before bigint; old_level integer; new_level integer; award_id uuid:=gen_random_uuid(); points_key uuid:=gen_random_uuid(); xp_key uuid:=gen_random_uuid();
begin
  if caller is null or not public.is_apx_economy_admin() then raise exception using errcode='42501',message='Only APX administrators can verify achievement unlocks'; end if;
  if char_length(btrim(coalesce(p_reason,'')))<6 then raise exception using errcode='22023',message='A reason is required for an achievement grant'; end if;
  select * into award from public.apx_achievements where achievement_id=p_achievement_id and enabled for share;
  if not found then raise exception using errcode='P0002',message='Achievement not found'; end if;
  insert into public.apx_user_achievements(user_id,achievement_id,unlocked_at,source_id)
    values(p_user_id,p_achievement_id,now(),p_source_id) on conflict(user_id,achievement_id) do nothing;
  if not found then raise exception using errcode='23505',message='This achievement has already been unlocked'; end if;
  insert into public.apx_economy_wallets(user_id) values(p_user_id) on conflict(user_id) do nothing;
  select * into wallet from public.apx_economy_wallets where user_id=p_user_id for update;
  if award.points_reward>0 then
    insert into public.apx_currency_ledger(user_id,transaction_type,amount,balance_before,balance_after,source,activity_id,idempotency_key,metadata)
      values(p_user_id,'reward',award.points_reward,wallet.points_balance,wallet.points_balance+award.points_reward,'achievement:'||award.achievement_id,p_source_id,points_key,jsonb_build_object('reason',btrim(p_reason)));
    update public.apx_economy_wallets set points_balance=points_balance+award.points_reward,lifetime_points_earned=lifetime_points_earned+award.points_reward,updated_at=now() where user_id=p_user_id returning * into wallet;
  end if;
  if award.xp_reward>0 then
    select coalesce(sum(amount),0) into xp_before from public.apx_xp_ledger where user_id=p_user_id;
    select level into old_level from public.apx_level_thresholds where xp_required<=xp_before order by level desc limit 1;
    insert into public.apx_xp_ledger(user_id,amount,source,activity_id,idempotency_key,metadata)
      values(p_user_id,award.xp_reward,'achievement:'||award.achievement_id,p_source_id,xp_key,jsonb_build_object('reason',btrim(p_reason)));
    select level into new_level from public.apx_level_thresholds where xp_required<=xp_before+award.xp_reward order by level desc limit 1;
    if coalesce(new_level,1)>coalesce(old_level,1) then insert into public.apx_notifications(recipient_id,actor_id,kind,event_id) values(p_user_id,null,'economy_level',award_id) on conflict do nothing; end if;
  end if;
  insert into public.apx_notifications(recipient_id,actor_id,kind,event_id) values(p_user_id,null,'economy_achievement',award_id) on conflict do nothing;
  insert into public.apx_economy_admin_audit(actor_id,action,target_user_id,reason,changes)
    values(caller,'achievement_unlocked',p_user_id,btrim(p_reason),jsonb_build_object('achievement_id',award.achievement_id,'source_id',p_source_id));
  return jsonb_build_object('achievement_id',award.achievement_id,'points_reward',award.points_reward,'xp_reward',award.xp_reward);
end;
$function$;
revoke all on function public.apx_admin_unlock_achievement(uuid,text,text,uuid) from public, anon;
grant execute on function public.apx_admin_unlock_achievement(uuid,text,text,uuid) to authenticated;

create or replace function public.apx_set_featured_achievements(p_achievement_ids text[])
returns void language plpgsql security definer set search_path = '' as $function$
declare caller uuid:=auth.uid(); award_count integer;
begin
  if caller is null then raise exception using errcode='28000',message='Sign in to feature your APX awards'; end if;
  if coalesce(cardinality(p_achievement_ids),0)>3 then raise exception using errcode='22023',message='You can feature up to three awards'; end if;
  select count(distinct requested.id) into award_count from unnest(coalesce(p_achievement_ids,'{}'::text[])) as requested(id);
  if award_count<>coalesce(cardinality(p_achievement_ids),0) then raise exception using errcode='22023',message='Duplicate awards are not allowed'; end if;
  if exists(select 1 from unnest(coalesce(p_achievement_ids,'{}'::text[])) requested(id)
    where not exists(select 1 from public.apx_user_achievements ua where ua.user_id=caller and ua.achievement_id=requested.id and ua.unlocked_at is not null)) then
    raise exception using errcode='42501',message='Only unlocked awards can be featured';
  end if;
  update public.apx_user_achievements set featured_position=null,updated_at=now() where user_id=caller;
  update public.apx_user_achievements ua set featured_position=featured.position,updated_at=now()
    from (select id,(ordinality)::smallint as position from unnest(coalesce(p_achievement_ids,'{}'::text[])) with ordinality as requested(id,ordinality)) featured
    where ua.user_id=caller and ua.achievement_id=featured.id and ua.unlocked_at is not null;
end;
$function$;
revoke all on function public.apx_set_featured_achievements(text[]) from public, anon;
grant execute on function public.apx_set_featured_achievements(text[]) to authenticated;

create or replace function public.apx_admin_set_reward_config(p_reward_code text,p_amount integer,p_enabled boolean,p_max_per_user_period integer,p_reason text)
returns void language plpgsql security definer set search_path = '' as $function$
declare caller uuid:=auth.uid(); old_reward public.apx_economy_rewards%rowtype;
begin
  if caller is null or not public.is_apx_economy_admin() then raise exception using errcode='42501',message='Only APX administrators can configure rewards'; end if;
  if p_amount not between 1 and 1000000 or p_max_per_user_period not between 1 and 100 or char_length(btrim(coalesce(p_reason,'')))<6 then
    raise exception using errcode='22023',message='Provide a valid reward amount, cap, and reason'; end if;
  select * into old_reward from public.apx_economy_rewards where reward_code=p_reward_code for update;
  if not found then raise exception using errcode='P0002',message='Reward configuration was not found'; end if;
  update public.apx_economy_rewards set amount=p_amount,enabled=p_enabled,max_per_user_period=p_max_per_user_period,updated_by=caller,updated_at=now() where reward_code=p_reward_code;
  insert into public.apx_economy_admin_audit(actor_id,action,reason,changes) values(caller,'reward_config_updated',btrim(p_reason),jsonb_build_object('reward_code',p_reward_code,'before',jsonb_build_object('amount',old_reward.amount,'enabled',old_reward.enabled,'max_per_user_period',old_reward.max_per_user_period),'after',jsonb_build_object('amount',p_amount,'enabled',p_enabled,'max_per_user_period',p_max_per_user_period)));
end;
$function$;
revoke all on function public.apx_admin_set_reward_config(text,integer,boolean,integer,text) from public, anon;
grant execute on function public.apx_admin_set_reward_config(text,integer,boolean,integer,text) to authenticated;

-- Extend the existing notification stream with economy events.
alter table public.apx_notifications drop constraint if exists apx_notifications_kind_valid;
alter table public.apx_notifications add constraint apx_notifications_kind_valid check (kind in (
  'friend_request_received','friend_request_accepted','message','community','feedback_received','feedback_status_changed','feedback_reply',
  'suggestion_status_changed','suggestion_shipped','release_published','developer_bug_report','developer_critical_bug','developer_suggestion',
  'developer_feedback_reply','team_invitation','team_announcement','team_application_received','team_application_decision','team_scrim',
  'team_role_changed','economy_reward','economy_level','economy_achievement','economy_purchase','economy_event'
));

commit;
