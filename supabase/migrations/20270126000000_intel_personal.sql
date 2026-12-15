begin;
create table public.intel_profiles(
 user_id uuid primary key references auth.users on delete cascade,
 settings jsonb not null default '{}' check(jsonb_typeof(settings)='object' and octet_length(settings::text)<=65536),
 last_brief timestamptz
);
create table public.intel_feedback(
 user_id uuid references auth.users on delete cascade,
 article_id uuid references public.intel_articles on delete cascade,
 choice text check(choice in ('More like this','Less like this','Not relevant','Hide this article')),
 opened timestamptz, brief_revision int, notice_revision int,
 primary key(user_id,article_id)
);
create index intel_continue on public.intel_feedback(user_id,opened desc) where opened is not null;
create index intel_recent_saved on public.intel_saved(user_id,saved desc);
create index intel_corrections on public.intel_articles(superseded_by) where superseded_by is not null;
create index intel_game_recent on public.intel_articles(game_id,retrieved desc,id);
create index intel_recent_articles on public.intel_articles(retrieved desc,id);
alter table public.intel_profiles enable row level security;
alter table public.intel_feedback enable row level security;
revoke all on public.intel_profiles,public.intel_feedback from public,anon,authenticated;
grant select,delete on public.intel_profiles,public.intel_feedback to authenticated;
grant insert(user_id,settings),update(user_id,settings) on public.intel_profiles to authenticated;
grant insert(user_id,article_id,choice,opened),update(user_id,article_id,choice,opened) on public.intel_feedback to authenticated;
create policy own on public.intel_profiles for all to authenticated using(user_id=auth.uid()) with check(user_id=auth.uid());
create policy own on public.intel_feedback for all to authenticated using(user_id=auth.uid()) with check(user_id=auth.uid());

create function public.intel_reset_personal(clear_profile boolean) returns void language plpgsql security definer set search_path='' as $$
begin
 if auth.uid() is null then raise insufficient_privilege;end if;
 if clear_profile then
  delete from public.intel_feedback where user_id=auth.uid();
  delete from public.intel_preferences where user_id=auth.uid();
  delete from public.intel_profiles where user_id=auth.uid();
  delete from public.intel_notifications where user_id=auth.uid();
 else
  update public.intel_feedback set choice=null where user_id=auth.uid() and choice is not null;
 end if;
end $$;

-- Expose only small signals from current public reports, never private evidence or other users' choices.
create function public.intel_personal_pool(game text default null) returns setof jsonb
language sql stable security definer set search_path='' as $$
 with recent as (
  select id from public.intel_articles where (game is null or game_id=game)
  order by retrieved desc,id limit 120
 ), saved as (
  select article_id from public.intel_saved where user_id=auth.uid() order by saved desc limit 20
 ), reading as (
  select article_id from public.intel_feedback where user_id=auth.uid() and opened is not null order by opened desc limit 20
 ), pool as (select * from recent union select * from saved union select * from reading)
 select (to_jsonb(a)-'digest'-'gid')||jsonb_build_object(
  'intel_saved',case when s.article_id is null then '[]'::jsonb else jsonb_build_array(jsonb_build_object('article_id',a.id)) end,
  'replaces',exists(select from public.intel_articles old where old.superseded_by=a.id),
  'saved_at',s.saved,'feedback',f.choice,'opened',f.opened,'briefed',f.brief_revision,'notified',f.notice_revision,
  'reviewed',j.published_at,'signals',coalesce((select jsonb_agg(jsonb_build_object('text',c->'text','tags',c->'tags','impact',c->'impact','relevance',c->'relevance'))
  from jsonb_array_elements(j.report->'claims') c),'[]'::jsonb))
 from pool join public.intel_articles a on a.id=pool.id
 left join public.intel_saved s on s.article_id=a.id and s.user_id=auth.uid()
 left join public.intel_feedback f on f.article_id=a.id and f.user_id=auth.uid()
 left join public.intel_patch_jobs j on j.article_id=a.id and j.revision=a.revision and j.status='verified'
 and j.published_at is not null and j.rules=(select rules from public.intel_patch_policy) and public.intel_cited(j)
 where auth.uid() is not null and (game is null or a.game_id=game) and public.intel_current_authority(a) is not null
 and a.scope->>'unsafe'='false' and a.scope->>'mixed'='false'
$$;

-- Atomic per-revision claims prevent duplicate alerts across tabs. No delivery to another account.
create function public.intel_mark_seen(items jsonb,brief boolean) returns int
language plpgsql security definer set search_path='' as $$
declare x jsonb; a public.intel_articles; count_seen int:=0;
begin
 if auth.uid() is null or jsonb_typeof(items) is distinct from 'array' or jsonb_array_length(items)>160 then raise insufficient_privilege;end if;
 for x in select * from jsonb_array_elements(items) loop
  select * into a from public.intel_articles where id=(x->>'id')::uuid and revision=(x->>'revision')::int;
  if not found or public.intel_current_authority(a) is null or a.scope->>'mixed' is distinct from 'false'
   or a.scope->>'unsafe' is distinct from 'false' or jsonb_array_length(a.scope->'platforms') is distinct from 1
   or (a.scope->>'status'='confirmed live' and a.scope->>'gameVersion' is null) then continue;end if;
  if brief then
   if not public.intel_notice_eligible(a.id,a.revision) and not
    (a.scope->>'status' in ('scheduled','announced') and a.categories && array['Events','Competitive'] and public.intel_patch_read(a.id,a.revision) is not null)
    then continue;end if;
   insert into public.intel_feedback(user_id,article_id,brief_revision) values(auth.uid(),a.id,a.revision)
   on conflict(user_id,article_id) do update set brief_revision=excluded.brief_revision
   where intel_feedback.brief_revision is distinct from excluded.brief_revision;
  else
   if not public.intel_notice_eligible(a.id,a.revision) then continue;end if;
   insert into public.intel_feedback(user_id,article_id,notice_revision) values(auth.uid(),a.id,a.revision)
   on conflict(user_id,article_id) do update set notice_revision=excluded.notice_revision
   where intel_feedback.notice_revision is distinct from excluded.notice_revision;
  end if;
  if found then count_seen:=count_seen+1;end if;
 end loop;
 if brief and count_seen>0 then
  insert into public.intel_profiles(user_id,last_brief) values(auth.uid(),now())
  on conflict(user_id) do update set last_brief=excluded.last_brief;
 end if;
 return count_seen;
end $$;
revoke all on function public.intel_reset_personal,public.intel_personal_pool,public.intel_mark_seen from public,anon;
grant execute on function public.intel_reset_personal,public.intel_personal_pool,public.intel_mark_seen to authenticated;
-- Staff-only exceptions. Never derive a platform or patch version from profile data.
create function public.intel_scope_review() returns table(article uuid,title text,reason text)
language sql stable security invoker set search_path='' as $$
 select a.id,a.title,case
  when a.scope->>'status' in ('disputed','unconfirmed') then a.scope->>'status'
  when a.scope->>'mixed'='true' then 'Multiple versions'
  when a.scope->>'gameVersion' is null then 'Version unspecified'
  else 'Platform applicability unclear' end
 from public.intel_articles a where public.is_apx_feedback_admin() and a.superseded_by is null and
 (a.scope->>'status' in ('disputed','unconfirmed') or a.scope->>'mixed'='true' or
  (a.scope->>'status'='confirmed live' and (a.scope->>'gameVersion' is null or jsonb_array_length(a.scope->'platforms') is distinct from 1)))
 order by a.retrieved desc limit 50
$$;
revoke all on function public.intel_scope_review from public,anon;
grant execute on function public.intel_scope_review to authenticated;

-- Broadcast only a version change, never evidence or per-user activity.
create table public.intel_feed_epoch(id boolean primary key check(id),changed timestamptz not null);
insert into public.intel_feed_epoch values(true,now());
alter table public.intel_feed_epoch enable row level security;
revoke all on public.intel_feed_epoch from public,anon,authenticated;
grant select on public.intel_feed_epoch to authenticated;
create policy shared on public.intel_feed_epoch for select to authenticated using(true);
create function public.intel_expire_feed() returns trigger language plpgsql security definer set search_path='' as $$
begin
 update public.intel_feed_epoch set changed=now() where changed<>now();
 return null;
end $$;
revoke all on function public.intel_expire_feed from public,anon,authenticated;
create trigger intel_article_epoch after insert or update or delete on public.intel_articles for each row execute function public.intel_expire_feed();
create trigger intel_publication_epoch after update of published_at on public.intel_patch_jobs for each row when(old.published_at is distinct from new.published_at) execute function public.intel_expire_feed();
create trigger intel_health_epoch after update of verified,enabled,failures on public.intel_sources for each row
 when(old.verified<>new.verified or old.enabled<>new.enabled or (old.failures=0)<>(new.failures=0)) execute function public.intel_expire_feed();
do $$ begin
 if exists(select from pg_publication where pubname='supabase_realtime' and not puballtables) then
  alter publication supabase_realtime add table public.intel_feed_epoch;
 end if;
end $$;
commit;
