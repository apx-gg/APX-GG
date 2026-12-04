begin;

-- The initial username is assigned when a profile is created. Track the one
-- free rename separately from public profile data so users cannot edit their
-- allowance through the Data API.
create table public.apx_username_change_allowances (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  username_set_at timestamptz not null,
  free_change_used boolean not null default false,
  free_change_used_at timestamptz
);

insert into public.apx_username_change_allowances (user_id, username_set_at)
select id, created_at from public.profiles
on conflict (user_id) do nothing;

create function public.apx_seed_username_change_allowance()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
begin
  insert into public.apx_username_change_allowances (user_id, username_set_at)
  values (new.id, new.created_at)
  on conflict (user_id) do nothing;
  return new;
end;
$function$;
revoke all on function public.apx_seed_username_change_allowance() from public, anon, authenticated;

create trigger apx_seed_username_change_allowance_after_profile
  after insert on public.profiles
  for each row execute function public.apx_seed_username_change_allowance();

-- Enforce the allowance even if another authorized profile update path writes
-- profiles.username directly. PostgreSQL table-level UPDATE grants override
-- column-level REVOKE statements, so the row trigger is the source of truth.
create function public.apx_enforce_username_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
declare
  caller_id uuid := auth.uid();
  free_change_used boolean;
  paid_change_id uuid;
begin
  new.username := pg_catalog.lower(pg_catalog.btrim(new.username));
  if new.username is not distinct from old.username then
    return new;
  end if;
  if caller_id is null or caller_id <> old.id then
    raise exception using errcode = '42501', message = 'Username changes must be made by the account owner';
  end if;
  if new.username !~ '^[a-z0-9_]{3,20}$' then
    raise exception using errcode = '23514', message = 'Username must be 3 to 20 characters using letters, numbers, or underscores';
  end if;

  insert into public.apx_username_change_allowances (user_id, username_set_at)
  values (old.id, old.created_at)
  on conflict (user_id) do nothing;
  select allowance.free_change_used
    into free_change_used
  from public.apx_username_change_allowances allowance
  where allowance.user_id = old.id
  for update;

  if not free_change_used then
    update public.apx_username_change_allowances
    set free_change_used = true, free_change_used_at = pg_catalog.now()
    where user_id = old.id;
  else
    select payment.id into paid_change_id
    from public.apx_username_change_payments payment
    where payment.user_id = old.id
      and payment.payment_status = 'paid'
      and payment.amount_cents = 100
      and payment.currency = 'usd'
      and payment.used_at is null
    order by payment.paid_at, payment.created_at
    limit 1
    for update;
    if paid_change_id is null then
      raise exception using errcode = 'P0001', message = 'Your free username change has been used. Each additional username change costs $1.';
    end if;
    update public.apx_username_change_payments
    set used_at = pg_catalog.now()
    where id = paid_change_id;
  end if;
  return new;
end;
$function$;
revoke all on function public.apx_enforce_username_change() from public, anon, authenticated;
create trigger apx_enforce_username_change_before_update
  before update of username on public.profiles
  for each row execute function public.apx_enforce_username_change();

create table public.apx_username_change_payments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  stripe_checkout_session_id text not null unique,
  stripe_payment_intent_id text unique,
  payment_status text not null default 'pending'
    check (payment_status in ('pending', 'paid', 'expired', 'refunded')),
  amount_cents integer not null default 100 check (amount_cents = 100),
  currency text not null default 'usd' check (currency = 'usd'),
  created_at timestamptz not null default now(),
  paid_at timestamptz,
  used_at timestamptz
);
create unique index apx_username_change_one_open_purchase_per_user
  on public.apx_username_change_payments (user_id)
  where payment_status in ('pending', 'paid') and used_at is null;
create index apx_username_change_payments_user_history
  on public.apx_username_change_payments (user_id, created_at desc);

alter table public.apx_username_change_allowances enable row level security;
alter table public.apx_username_change_payments enable row level security;
revoke all on table public.apx_username_change_allowances from public, anon, authenticated;
revoke all on table public.apx_username_change_payments from public, anon, authenticated;
grant all on table public.apx_username_change_allowances to service_role;
grant all on table public.apx_username_change_payments to service_role;

create function public.get_apx_username_change_status()
returns table (
  free_change_available boolean,
  paid_change_credits integer,
  change_price_cents integer
)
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

  return query
  select not allowance.free_change_used,
         (select pg_catalog.count(*)::integer
          from public.apx_username_change_payments payment
          where payment.user_id = caller_id
            and payment.payment_status = 'paid'
            and payment.used_at is null),
         100
  from public.apx_username_change_allowances allowance
  where allowance.user_id = caller_id;
end;
$function$;
revoke all on function public.get_apx_username_change_status() from public, anon;
grant execute on function public.get_apx_username_change_status() to authenticated;

-- A user can no longer bypass the free/paid allowance by writing to profiles
-- directly. Username changes happen only through the atomic Profile Studio RPC.
revoke update (username) on public.profiles from authenticated;

create or replace function public.save_apx_profile_studio(
  p_username text,
  p_display_name text,
  p_bio text,
  p_layout text,
  p_accent_color text,
  p_background_id text,
  p_banner_overlay integer,
  p_module_order text[],
  p_module_visibility jsonb,
  p_expected_profile_updated_at timestamptz
)
returns timestamptz
language plpgsql
security definer
set search_path = ''
as $function$
declare
  caller_id uuid := auth.uid();
  normalized_username text := pg_catalog.lower(pg_catalog.btrim(p_username));
  normalized_display_name text := pg_catalog.btrim(p_display_name);
  current_username text;
  current_profile_updated_at timestamptz;
  profile_updated_at timestamptz;
  saved_at timestamptz;
begin
  if caller_id is null then
    raise exception using errcode = '28000', message = 'Authentication required';
  end if;
  if normalized_username !~ '^[a-z0-9_]{3,20}$' then
    raise exception using errcode = '23514', message = 'Username must be 3 to 20 characters using letters, numbers, or underscores';
  end if;
  if pg_catalog.char_length(normalized_display_name) not between 1 and 50 then
    raise exception using errcode = '23514', message = 'Display name must be between 1 and 50 characters';
  end if;
  if p_bio is not null and pg_catalog.char_length(pg_catalog.btrim(p_bio)) > 280 then
    raise exception using errcode = '23514', message = 'Bio must be 280 characters or fewer';
  end if;

  select profile.username, profile.updated_at
    into current_username, current_profile_updated_at
  from public.profiles profile
  where profile.id = caller_id
  for update;
  if not found then
    raise exception using errcode = 'P0002', message = 'Your APX profile could not be found';
  end if;
  if current_profile_updated_at is distinct from p_expected_profile_updated_at then
    raise exception using errcode = 'P0001', message = 'Your profile changed on another device. Reload the latest profile before saving.';
  end if;

  update public.profiles
  set username = normalized_username,
      display_name = normalized_display_name,
      bio = nullif(pg_catalog.btrim(p_bio), '')
  where id = caller_id
  returning updated_at into profile_updated_at;
  if profile_updated_at is null then
    raise exception using errcode = 'P0001', message = 'Your profile could not be saved';
  end if;

  insert into public.apx_profile_studio as current_settings
    (user_id, layout, accent_color, background_id, banner_overlay, module_order, module_visibility, updated_at)
  values
    (caller_id, p_layout, p_accent_color, p_background_id, p_banner_overlay::smallint, p_module_order, p_module_visibility, pg_catalog.now())
  on conflict (user_id) do update set
    layout = excluded.layout,
    accent_color = excluded.accent_color,
    background_id = excluded.background_id,
    banner_overlay = excluded.banner_overlay,
    module_order = excluded.module_order,
    module_visibility = excluded.module_visibility,
    updated_at = excluded.updated_at
  returning current_settings.updated_at into saved_at;
  return profile_updated_at;
end;
$function$;

revoke all on function public.save_apx_profile_studio(text, text, text, text, text, text, integer, text[], jsonb, timestamptz) from public, anon, authenticated;
grant execute on function public.save_apx_profile_studio(text, text, text, text, text, text, integer, text[], jsonb, timestamptz) to authenticated;

commit;
