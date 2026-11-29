begin;

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  username text not null,
  display_name text not null,
  avatar_url text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint profiles_username_format check (
    username = lower(username)
    and username ~ '^[a-z0-9_]{3,20}$'
  ),
  constraint profiles_display_name_length check (
    char_length(btrim(display_name)) between 1 and 50
  )
);

-- The lower() index provides a database-level case-insensitive uniqueness guarantee.
create unique index profiles_username_case_insensitive_unique
  on public.profiles (lower(username));

alter table public.profiles enable row level security;

-- Profiles contain public display data only; email and auth credentials stay in auth.users.
revoke all on table public.profiles from anon, authenticated;
grant select (username, display_name, avatar_url)
  on public.profiles to anon;
grant select (id, username, display_name, avatar_url, created_at, updated_at)
  on public.profiles to authenticated;
grant update (username, display_name, avatar_url)
  on public.profiles to authenticated;

create policy "Public profiles can be read"
  on public.profiles
  for select
  to anon, authenticated
  using (true);

create policy "Users can update their own profile"
  on public.profiles
  for update
  to authenticated
  using ((select auth.uid()) = id)
  with check ((select auth.uid()) = id);

create function public.normalize_profile_fields()
returns trigger
language plpgsql
set search_path = ''
as $function$
begin
  new.username := pg_catalog.lower(pg_catalog.btrim(new.username));
  new.display_name := pg_catalog.btrim(new.display_name);
  new.updated_at := pg_catalog.now();
  return new;
end;
$function$;

create trigger profiles_normalize_before_write
  before insert or update on public.profiles
  for each row execute function public.normalize_profile_fields();

create function public.create_profile_for_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
declare
  normalized_username text := pg_catalog.lower(pg_catalog.btrim(coalesce(new.raw_user_meta_data ->> 'username', '')));
  normalized_display_name text := pg_catalog.btrim(coalesce(new.raw_user_meta_data ->> 'display_name', ''));
begin
  if normalized_username !~ '^[a-z0-9_]{3,20}$' then
    raise exception using errcode = '23514', message = 'Invalid APX username';
  end if;

  if char_length(normalized_display_name) not between 1 and 50 then
    raise exception using errcode = '23514', message = 'Invalid APX display name';
  end if;

  insert into public.profiles (id, username, display_name)
  values (new.id, normalized_username, normalized_display_name);

  return new;
end;
$function$;

revoke all on function public.create_profile_for_new_user() from public, anon, authenticated;

create trigger on_auth_user_created_create_profile
  after insert on auth.users
  for each row execute function public.create_profile_for_new_user();

commit;
