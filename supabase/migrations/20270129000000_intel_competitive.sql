begin;
create table public.comp_sources(
 id text primary key,game text references public.intel_games not null,owner text not null,url text not null,
 rights text not null,enabled boolean default false not null,hours int default 24 check(hours between 6 and 720) not null,
 attempted timestamptz,success timestamptz,failed boolean default false,unique(id,game));
insert into public.comp_sources(id,game,owner,url,rights) values
 ('ubi','siege','Ubisoft','https://www.ubisoft.com/en-us/esports/rainbow-six/siege','Publisher competition hub. Manual review and republication rights required.'),
 ('esl','cs2','ESL','https://pro.eslgaming.com/tour/cs/','Organizer. ESL competitions only. Authorized export required.'),
 ('riot','valorant','Riot Games','https://valorantesports.com/en-US/','Publisher. VCT coverage subject to permission. No private endpoints.'),
 ('valve','dota2','Valve','https://www.dota2.com/esports/ti14','Publisher archive. TI14 only. Permission required.'),
 ('od','dota2','OpenDota','https://api.opendota.com/api/proMatches','Third party. Delayed game records only. Research staging only. No publication.');
create table public.comp_records(
 id uuid primary key default gen_random_uuid(),source text not null,game text not null,foreign key(source,game) references public.comp_sources(id,game),
 key text generated always as (doc->>'key') stored,
 doc jsonb not null check(octet_length(doc::text)<32000 and doc ?& array['key','name','kind','status','url','proof','published','refs']),
 received timestamptz default now() not null,state text default 'pending' not null check(state in ('pending','approved','superseded','withdrawn','conflict')),
 check(key ~ '^[a-z]+:[a-z0-9_-]{1,70}$'));
create unique index comp_content on public.comp_records(source,md5(doc::text));
create unique index comp_current on public.comp_records(game,key) where state='approved';
create index comp_page on public.comp_records(game,state,received desc,id);
create index comp_identity on public.comp_records(game,key,received desc);
create index comp_refs on public.comp_records using gin((doc->'refs'));
create table public.comp_log(id bigint generated always as identity primary key,source text,record uuid,actor uuid,action text,note text,created timestamptz default now());
create index comp_recent on public.comp_log(source,created desc);
create table public.comp_prefs(user_id uuid default auth.uid() references auth.users on delete cascade,game text references public.intel_games,
 follows text[] default '{}' check(cardinality(follows)<=300 and octet_length(follows::text)<32000),alerts text[] default '{}' check(cardinality(alerts)<=7),
 spoilers boolean default true,primary key(user_id,game));
create table public.comp_seen(user_id uuid default auth.uid() references auth.users on delete cascade,record uuid references public.comp_records,category text check(category in ('Upcoming','Results','Tournaments','Rosters','Rules','Revisions','Cancellations')),primary key(user_id,record,category));
do $$ declare t text;begin
 foreach t in array array['sources','records','log','prefs','seen'] loop
  execute format('alter table public.comp_%s enable row level security',t);
  execute format('revoke all on public.comp_%s from public,anon,authenticated',t);
  execute format('grant select on public.comp_%s to authenticated',t);
  execute format('grant all on public.comp_%s to service_role',t);
 end loop;
end $$;
create policy registry on public.comp_sources for select to authenticated using(true);
create policy visible on public.comp_records for select to authenticated using(public.is_apx_feedback_admin() or
 (state in ('approved','superseded') and exists(select from public.comp_sources s where s.id=source and s.enabled)));
create policy staff on public.comp_log for select to authenticated using(public.is_apx_feedback_admin());
create policy own on public.comp_prefs for all to authenticated using(user_id=auth.uid()) with check(user_id=auth.uid());
create policy own on public.comp_seen for select to authenticated using(user_id=auth.uid());
grant insert,update on public.comp_prefs to authenticated;
create function public.comp_notice(r uuid,c text) returns boolean language plpgsql security definer set search_path='' as $$
begin
 if not exists(select from public.comp_records b join public.comp_sources s on s.id=b.source join public.comp_prefs p on p.game=b.game
 where b.id=r and b.state='approved' and s.enabled and not s.failed and s.success>=now()-make_interval(hours=>s.hours)
 and p.user_id=auth.uid() and c=any(p.alerts)) then return false;end if;
 insert into public.comp_seen values(auth.uid(),r,c) on conflict do nothing;
 return found;
end $$;
create function public.comp_review(src text,r uuid,decision text,note text,h int) returns void language plpgsql security definer set search_path='' as $$
declare b public.comp_records; old public.comp_records;s public.comp_sources;
begin
 if auth.uid() is null or public.is_apx_feedback_admin() is not true then raise insufficient_privilege;end if;
 if length(trim(coalesce(note,''))) not between 10 and 500 then raise exception 'Review required';end if;
 select * into strict s from public.comp_sources where id=src for update;
 if decision in ('enable','disable','interval') then
  update public.comp_sources set enabled=case when decision='interval' then enabled else decision='enable' end,hours=h where id=src;
 else
  select * into strict b from public.comp_records where id=r and source=src for update;
  if decision='approve' and b.state in ('pending','conflict') and s.enabled and src<>'od' then
   if b.doc->>'published' is null or b.doc->>'status' not in ('Confirmed','Tentative','Postponed','Cancelled','Completed')
    or b.doc->>'url' not like s.url||'%' or jsonb_typeof(b.doc->'proof')<>'object'
    or nullif(b.doc->>'excerpt','') is null or exists(
     select from jsonb_each_text(b.doc) f where f.key not in ('key','url','refs','proof','replaces','excerpt')
      and (nullif(b.doc->'proof'->>f.key,'') is null or position(f.value in (b.doc->'proof'->>f.key))=0
       or position((b.doc->'proof'->>f.key) in (b.doc->>'excerpt'))=0))
    or exists(select from public.comp_records x where x.game=b.game and x.key=b.key and x.state='conflict' and x.id<>b.id) then raise exception 'Unsupported';end if;
   select * into old from public.comp_records where game=b.game and key=b.key and state='approved' for update;
   if found then
    if old.doc->>'kind'<>b.doc->>'kind' or (b.doc->>'published')::timestamptz<(old.doc->>'published')::timestamptz
     or b.doc->>'replaces' is distinct from old.id::text then raise exception 'Explicit current revision required';end if;
    update public.comp_records set state='superseded' where id=old.id;
   end if;
   if b.doc->>'kind' in ('Team','Player') and exists(select from public.comp_records x where x.game=b.game and x.state='approved'
     and x.doc->>'kind'=b.doc->>'kind' and lower(x.doc->>'name')=lower(b.doc->>'name')) then raise exception 'Resolve duplicate identity';end if;
   update public.comp_records set state='approved' where id=r;
  elsif decision='conflict' then
   update public.comp_records set state='conflict' where game=b.game and key=b.key and state in ('approved','pending');
  elsif decision='withdraw' then update public.comp_records set state='withdrawn' where id=r;
  else raise exception 'Invalid decision';end if;
 end if;
 insert into public.comp_log(source,record,actor,action,note) values(src,r,auth.uid(),decision,note);
 update public.intel_feed_epoch set changed=now();
end $$;
revoke all on function public.comp_review,public.comp_notice from public,anon;
grant execute on function public.comp_review,public.comp_notice to authenticated;
create function public.comp_claim(src text) returns timestamptz language sql security definer set search_path='' as $$
 update public.comp_sources set attempted=now() where id=src and enabled and (attempted is null or attempted<=now()-make_interval(hours=>hours)) returning attempted
$$;
create function public.comp_stage(src text,token timestamptz,items jsonb) returns integer language plpgsql security definer set search_path='' as $$
declare s public.comp_sources;n int:=0;
begin
 select * into strict s from public.comp_sources where id=src and enabled and attempted=token and attempted>now()-interval '5 minutes' and (success is null or success<token) for update;
 if items is not null then
  if jsonb_array_length(items) not between 1 and 100 then raise exception 'Batch limit';end if;
  insert into public.comp_records(source,game,doc) select src,s.game,v from jsonb_array_elements(items) v on conflict do nothing;
  get diagnostics n=row_count;
  -- A divergent schedule or result without an explicit revision needs reconciliation.
  update public.comp_records a set state='conflict'
   where a.game=s.game and a.state in ('pending','approved') and exists(
    select from public.comp_records b where b.game=a.game and b.key=a.key and b.id<>a.id
     and b.state in ('pending','approved') and (a.source=src or b.source=src)
     and a.doc->>'replaces' is distinct from b.id::text and b.doc->>'replaces' is distinct from a.id::text
     and (a.doc->>'start',a.doc->>'status',a.doc->>'score',a.doc->>'result')
       is distinct from (b.doc->>'start',b.doc->>'status',b.doc->>'score',b.doc->>'result'));
  if found then update public.intel_feed_epoch set changed=now();end if;
 end if;
 update public.comp_sources set failed=items is null,success=case when items is null then success else now() end where id=src;
 insert into public.comp_log(source,action,note) values(src,case when items is null then 'failed' else 'ingested' end,n::text);
 return n;
end $$;
revoke all on function public.comp_claim,public.comp_stage from public,anon,authenticated;
grant execute on function public.comp_claim,public.comp_stage to service_role;
commit;
