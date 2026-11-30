begin;

alter table public.profiles
  add column if not exists bio text;

do $bio_constraint$
begin
  if not exists (
    select 1 from pg_catalog.pg_constraint
    where conrelid = 'public.profiles'::regclass
      and conname = 'profiles_bio_length'
  ) then
    alter table public.profiles
      add constraint profiles_bio_length
      check (bio is null or pg_catalog.char_length(pg_catalog.btrim(bio)) <= 280);
  end if;
end;
$bio_constraint$;

grant select (bio) on public.profiles to anon, authenticated;
grant update (bio) on public.profiles to authenticated;

commit;
