begin;

create table public.apx_profile_studio (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  layout text not null default 'classic'
    check (layout in ('classic','minimal','competitive','creator','showcase')),
  accent_color text not null default '#dc123b'
    check (accent_color in ('#dc123b','#d8e1ef','#4287f5','#9a6bff','#39bd89','#e7a23b','#a7a7ad','#ef7293')),
  background_id text not null default 'midnight'
    check (background_id in ('midnight','crimson-eclipse','obsidian','frost','aurora','deep-space','minimal-gradient','solid-black')),
  banner_overlay smallint not null default 34 check (banner_overlay between 0 and 75),
  module_order text[] not null default array['about','favorite_games','team_badge','achievements']::text[],
  module_visibility jsonb not null default '{"about":true,"favorite_games":true,"team_badge":true,"achievements":true}'::jsonb,
  updated_at timestamptz not null default pg_catalog.now(),
  constraint apx_profile_studio_module_order check (
    pg_catalog.cardinality(module_order) <= 4
    and module_order <@ array['about','favorite_games','team_badge','achievements']::text[]
  ),
  constraint apx_profile_studio_module_visibility check (
    pg_catalog.jsonb_typeof(module_visibility) = 'object'
    and module_visibility - array['about','favorite_games','team_badge','achievements']::text[] = '{}'::jsonb
  )
);

create function public.validate_apx_profile_studio()
returns trigger
language plpgsql
set search_path = ''
as $function$
begin
  if pg_catalog.cardinality(new.module_order) <> (
    select pg_catalog.count(distinct requested.module_id)::integer
    from pg_catalog.unnest(new.module_order) as requested(module_id)
  ) then
    raise exception using errcode = '23514', message = 'Profile modules cannot be repeated';
  end if;
  if exists (
    select 1 from pg_catalog.jsonb_each(new.module_visibility) as entry(module_name,module_value)
    where pg_catalog.jsonb_typeof(entry.module_value) <> 'boolean'
  ) then
    raise exception using errcode = '23514', message = 'Profile module visibility values must be boolean';
  end if;
  new.updated_at := pg_catalog.now();
  return new;
end;
$function$;

create trigger apx_profile_studio_validate_before_write
  before insert or update on public.apx_profile_studio
  for each row execute function public.validate_apx_profile_studio();
revoke all on function public.validate_apx_profile_studio() from public, anon, authenticated;

alter table public.apx_profile_studio enable row level security;
revoke all on table public.apx_profile_studio from anon, authenticated;
grant select (user_id,layout,accent_color,background_id,banner_overlay,module_order,module_visibility,updated_at)
  on public.apx_profile_studio to anon, authenticated;
grant insert (user_id,layout,accent_color,background_id,banner_overlay,module_order,module_visibility)
  on public.apx_profile_studio to authenticated;
grant update (layout,accent_color,background_id,banner_overlay,module_order,module_visibility)
  on public.apx_profile_studio to authenticated;

create policy "Profile appearance is public"
  on public.apx_profile_studio for select to anon, authenticated using (true);
create policy "Players can create their own profile appearance"
  on public.apx_profile_studio for insert to authenticated
  with check ((select auth.uid()) = user_id);
create policy "Players can update their own profile appearance"
  on public.apx_profile_studio for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create function public.save_apx_profile_studio(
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

  update public.profiles
  set username = normalized_username,
      display_name = normalized_display_name,
      bio = nullif(pg_catalog.btrim(p_bio), '')
  where id = caller_id and updated_at = p_expected_profile_updated_at
  returning updated_at into profile_updated_at;
  if profile_updated_at is null then
    raise exception using errcode = 'P0001', message = 'Your profile changed on another device. Reload the latest profile before saving.';
  end if;

  insert into public.apx_profile_studio as current_settings
    (user_id,layout,accent_color,background_id,banner_overlay,module_order,module_visibility,updated_at)
  values
    (caller_id,p_layout,p_accent_color,p_background_id,p_banner_overlay::smallint,p_module_order,p_module_visibility,pg_catalog.now())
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

revoke all on function public.save_apx_profile_studio(text,text,text,text,text,text,integer,text[],jsonb,timestamptz) from public, anon, authenticated;
grant execute on function public.save_apx_profile_studio(text,text,text,text,text,text,integer,text[],jsonb,timestamptz) to authenticated;

commit;
