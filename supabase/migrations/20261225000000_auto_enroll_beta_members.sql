begin;

-- New APX accounts belong to the current beta cohort. Keep enrollment in the
-- database so it applies consistently to web and desktop signups.
create or replace function public.apx_enroll_new_beta_member()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
begin
  insert into public.apx_beta_testers (user_id, added_by, active)
  values (new.id, null, true)
  on conflict (user_id) do nothing;
  return new;
end;
$function$;
revoke all on function public.apx_enroll_new_beta_member() from public, anon, authenticated;

drop trigger if exists apx_auto_enroll_beta_member on auth.users;
create trigger apx_auto_enroll_beta_member
  after insert on auth.users
  for each row execute function public.apx_enroll_new_beta_member();

commit;
