begin;
-- A single bounded dispatcher. Native leases and publication gates remain authoritative.
create table public.intel_ops_config(
 id boolean primary key default true check(id), enabled boolean not null default false,
 retain_days int not null default 60 check(retain_days between 7 and 365),
 retries int not null default 2 check(retries between 0 and 5),
 ttl int not null default 60 check(ttl between 5 and 300));
insert into public.intel_ops_config default values;
create table public.intel_lanes(
 lane text primary key,kind text not null check(kind in ('feed','patch','meta','competition','maintenance')),src text not null,
 enabled boolean not null default false,floor_minutes int not null default 60 check(floor_minutes between 1 and 525600),
 attempted timestamptz,success timestamptz,failures int not null default 0,inactive int not null default 0,
 next_at timestamptz not null default now(),last_error text,latency int,paused boolean not null default false,unique(kind,src));
insert into public.intel_lanes(lane,kind,src,floor_minutes)
 select 'feed/'||id,'feed',id,minutes from public.intel_sources where method='steam'
 union all select 'meta/'||id,'meta',id,hours*60 from public.meta_sources
 union all select 'competition/'||id,'competition',id,hours*60 from public.comp_sources
 union all values ('patch','patch','queue',1),('maintenance','maintenance','history',1440);
create table public.intel_work(
 id uuid primary key default gen_random_uuid(),lane text not null references public.intel_lanes,
 created timestamptz not null default now(),due timestamptz not null,started timestamptz,finished timestamptz,
 state text not null check(state in ('pending','scheduled','processing','verification required','completed','failed','retry scheduled','cancelled','blocked','dead-lettered')),
 attempts int not null default 0,lease uuid,expires timestamptz,native_id uuid,native_time timestamptz,
 reason text,elapsed int,changes int,bytes bigint,cache_hit boolean,actor uuid);
create unique index intel_lane_active on public.intel_work(lane) where finished is null;
create unique index intel_worker_single on public.intel_work(state) where state='processing';
create index intel_work_due on public.intel_work(due) where finished is null;
create index intel_work_recent on public.intel_work(created desc);
create index intel_work_retention on public.intel_work(finished) where finished is not null;
create index intel_batch_state on public.meta_batches(source,state,retrieved desc);
create index intel_patch_delay on public.intel_patch_jobs(published_at) where published_at is not null;
create index comp_upcoming on public.comp_records(game,(doc->>'start')) where state='approved';
create index ask_expiry on public.ask_threads(updated);
do $$ declare t text;begin
 foreach t in array array['intel_ops_config','intel_lanes','intel_work'] loop
  execute format('alter table public.%I enable row level security',t);
  execute format('revoke all on public.%I from public,anon,authenticated',t);
  execute format('grant all on public.%I to service_role',t);
  execute format('create policy staff on public.%I for select to authenticated using(public.is_apx_feedback_admin())',t);
 end loop;
end $$;
grant select on public.intel_lanes,public.intel_ops_config to authenticated;
grant select(id,lane,state,created,due,started,finished,attempts,expires,reason,elapsed,changes,bytes,cache_hit) on public.intel_work to authenticated;
create function public.ops_control(target text,action text,amount int default null) returns void language plpgsql security definer set search_path='' as $$
declare j public.intel_work;
begin
 if auth.uid() is null or public.is_apx_feedback_admin() is not true then raise insufficient_privilege;end if;
 perform 1 from public.intel_ops_config for update;
 if action in ('start','stop') then
  update public.intel_ops_config set enabled=action='start';
  if action='stop' then update public.intel_work set state='cancelled',lease=null,finished=now(),actor=auth.uid() where finished is null;end if;
 elsif action='retention' then update public.intel_ops_config set retain_days=amount;
 elsif action='ttl' then update public.intel_ops_config set ttl=amount;
 elsif action='retries' then update public.intel_ops_config set retries=amount;
 elsif action in ('enable','disable','interval') then
  update public.intel_lanes set enabled=case when action='interval' then enabled else action='enable' end,
   floor_minutes=case when action='interval' then amount else floor_minutes end where lane=target;
  if not found then raise exception 'Unknown lane';end if;
  if action='disable' then update public.intel_work set state='cancelled',lease=null,finished=now(),actor=auth.uid() where lane=target and finished is null;end if;
 elsif action in ('cancel','retry') then
  select * into strict j from public.intel_work where id=target::uuid for update;
  if action='cancel' and j.finished is null then
   update public.intel_work set state='cancelled',finished=now(),lease=null,actor=auth.uid() where id=j.id;
   update public.intel_lanes set paused=true where lane=j.lane;
  elsif action='retry' and j.state in ('failed','blocked','dead-lettered','cancelled','retry scheduled') then
   update public.intel_lanes set paused=false where lane=j.lane;
   update public.intel_work set state='pending',attempts=0,finished=null,lease=null,due=now(),actor=auth.uid() where id=j.id;
  else raise exception 'Ineligible action';end if;
 else raise exception 'Unknown operation';end if;
end $$;
create function public.ops_fail(jid uuid,token uuid,code text,delay_seconds int default 0) returns void language plpgsql security definer set search_path='' as $$
declare w public.intel_work;l public.intel_lanes;cfg public.intel_ops_config;blocked boolean;dead boolean;retry_at timestamptz;
begin
 select * into cfg from public.intel_ops_config for update;
 select * into strict w from public.intel_work where id=jid and state='processing' and lease=token for update;
 select * into l from public.intel_lanes where lane=w.lane;
 if code is null or code not in ('rate limited','authorization','transport','extraction','schema','verification','interrupted','missing export','database','disabled') then code:='transport';end if;
 blocked:=code in ('authorization','verification','missing export','disabled');
 dead:=w.attempts>cfg.retries;
 retry_at:=now()+make_interval(secs=>greatest(60*l.floor_minutes,60*(2^least(w.attempts,6))::int,least(delay_seconds,31536000)));
 if l.kind='feed' and exists(select from public.intel_jobs where id=w.native_id and finished is null) then
  if exists(select from public.intel_sources where id=l.src and enabled and verified) and w.started>now()-interval '5 minutes' then
   perform public.intel_finish(w.native_id,jsonb_build_object('failure',code,'delay',least(delay_seconds,31536000)));
  else update public.intel_jobs set finished=now(),failure=code where id=w.native_id;end if;
 elsif l.kind='meta' and w.native_id is not null then
  update public.meta_sources set lease=null,failure='Retrieval or validation failed' where id=l.src and lease=w.native_id;
 elsif l.kind='competition' then update public.comp_sources set failed=true where id=l.src and attempted=w.native_time;
 end if;
 update public.intel_work set state=case when blocked then 'blocked' when dead then 'dead-lettered' else 'failed' end,
 reason=code,elapsed=least(2147483647,greatest(0,extract(epoch from now()-started)*1000))::int,lease=null,
 finished=case when blocked or dead then now() end,due=retry_at where id=jid;
 update public.intel_lanes set paused=blocked or dead,failures=failures+1,last_error=code,next_at=retry_at where lane=l.lane;
end $$;
create function public.ops_claim(rule_version text) returns jsonb language plpgsql security definer set search_path='' as $$
declare cfg public.intel_ops_config;w public.intel_work;l public.intel_lanes;s public.intel_sources;
 payload jsonb;token uuid;native uuid;stamp timestamptz;wait_until timestamptz;
begin
 select * into cfg from public.intel_ops_config for update;
 if not cfg.enabled then return null;end if;
 for w in select * from public.intel_work where state='processing' and expires<=now() loop
  perform public.ops_fail(w.id,w.lease,'interrupted',0);
 end loop;
 if exists(select from public.intel_work where state='processing') then return null;end if;
 update public.intel_work set state='retry scheduled' where state='failed';
 insert into public.intel_work(lane,state,due)
 select lane,case when next_at<=now() then 'pending' else 'scheduled' end,next_at from public.intel_lanes
 where enabled and not paused order by next_at limit 200 on conflict do nothing;
 select q.* into w from public.intel_work q join public.intel_lanes k using(lane)
 where q.finished is null and q.due<=now() and k.enabled and not k.paused order by q.due,q.created,q.lane limit 1 for update of q skip locked;
 if not found then return null;end if;
 select * into l from public.intel_lanes where lane=w.lane;
 wait_until:=greatest(l.next_at,l.attempted+make_interval(mins=>l.floor_minutes));
 if wait_until<=now() then
  if l.kind='feed' then
   select * into s from public.intel_sources where id=l.src and verified and enabled and method='steam' and exists(select from public.intel_authorities a where a.source_id=l.src and a.endpoint=intel_sources.url and a.identity_name=intel_sources.name and a.app_id=intel_sources.app_id) for update;
   if found then
    wait_until:=greatest(s.due,s.retry_after,s.attempted+interval '5 minutes');
    if wait_until<=now() then
     update public.intel_jobs set finished=now(),failure='Lease expired' where source_id=s.id and finished is null and started<=now()-interval '5 minutes';
     insert into public.intel_jobs(source_id) values(s.id) on conflict do nothing returning id into native;
     if native is not null then
      update public.intel_sources set attempted=now() where id=s.id;
      payload:=to_jsonb(s);
     end if;
    end if;
   end if;
  elsif l.kind='patch' then
   if exists(select from public.intel_patch_policy where enabled and not live and rules=rule_version) then
    payload:=public.intel_patch_trusted_claim(rule_version);
    if payload is null then wait_until:=now()+make_interval(mins=>l.floor_minutes);
    else native:=(payload->>'id')::uuid;end if;
   end if;
  elsif l.kind='meta' then
   select due into wait_until from public.meta_sources where id=l.src and enabled;
   if found and wait_until<=now() then
    native:=public.meta_claim(l.src);
    select to_jsonb(m)-'lease' into payload from public.meta_sources m where id=l.src and native is not null;
   end if;
  elsif l.kind='competition' and l.src<>'od' then
   select coalesce(attempted+make_interval(hours=>hours),now()) into wait_until from public.comp_sources where id=l.src and enabled;
   if found and wait_until<=now() then
    stamp:=public.comp_claim(l.src);
    select to_jsonb(c) into payload from public.comp_sources c where id=l.src and stamp is not null;
   end if;
  elsif l.kind='maintenance' then payload:='{}';end if;
 end if;
 if wait_until>now() then update public.intel_work set state='scheduled',due=wait_until where id=w.id;return null;end if;
 token:=gen_random_uuid();
 update public.intel_work set state='processing',attempts=attempts+1,started=now(),expires=now()+interval '90 seconds',
 lease=token,native_id=native,native_time=stamp where id=w.id;
 update public.intel_lanes set attempted=now() where lane=l.lane;
 if payload is null then perform public.ops_fail(w.id,token,'disabled',0);return null;end if;
 return jsonb_build_object('jid',w.id,'token',token,'kind',l.kind,'source',payload);
end $$;
create function public.ops_complete(jid uuid,token uuid,result jsonb,transfer bigint default null) returns void language plpgsql security definer set search_path='' as $$
declare w public.intel_work;l public.intel_lanes;n int:=0;state_next text:='completed';period_min int;cfg public.intel_ops_config;
 step jsonb;source_game text;hot boolean;interval_base int;stamp uuid;rev uuid;
begin
 select * into strict cfg from public.intel_ops_config where enabled for update;
 select * into strict w from public.intel_work where id=jid and state='processing' and lease=token and expires>clock_timestamp() for update;
 select * into strict l from public.intel_lanes where lane=w.lane and enabled for update;
 if l.kind='feed' then
  if result ? 'failure' then raise exception 'Use failure path';end if;
  perform public.intel_integrity_finish(w.native_id,result,true);
  select additions+revisions into n from public.intel_jobs where id=w.native_id;
  select game_id,minutes into source_game,interval_base from public.intel_sources where id=l.src;
 elsif l.kind='meta' then
  stamp:=public.meta_stage(l.src,w.native_id,result->>'url',result->'data',(result->>'replaces')::uuid);
  n:=case when stamp is null then 0 else 1 end;
  select game,hours*60 into source_game,interval_base from public.meta_sources where id=l.src;
 elsif l.kind='competition' then
  n:=public.comp_stage(l.src,w.native_time,result);
  select game,hours*60 into source_game,interval_base from public.comp_sources where id=l.src;
 elsif l.kind='patch' then
  select lease into strict rev from public.intel_patch_jobs where id=w.native_id and lease=(result->>'lease')::uuid and expires>now();
  if jsonb_array_length(result->'steps') not between 1 and 3 then raise exception 'Invalid stages';end if;
  for step in select * from jsonb_array_elements(result->'steps') loop
   perform public.intel_patch_step(w.native_id,rev,step->>'state',step->'data');
  end loop;
  if step->>'state' not in ('verified','requires_review','rejected','failed') then raise exception 'Incomplete';end if;
  state_next:='verification required';n:=1;
 else
  delete from public.intel_work where id in (select id from public.intel_work where state in ('cancelled','completed') and finished<now()-make_interval(days=>cfg.retain_days) order by finished limit 500);
  get diagnostics n=row_count;
  delete from public.ask_threads where id in (select t.id from public.ask_threads t left join public.ask_preferences p on p.owner=t.owner
   where t.updated<now()-make_interval(days=>coalesce(p.days,30)) order by t.updated limit 200);
 end if;
 if l.kind in ('competition','meta') and n>0 then state_next:='verification required';end if;
 hot:=exists(select from public.comp_records b join public.comp_sources s on s.id=b.source where b.game=source_game and s.enabled and not s.failed
  and s.success>=now()-make_interval(hours=>s.hours) and b.state='approved' and b.doc->>'status'='Confirmed'
  and b.doc->>'start' between to_char(now() at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS"Z"') and to_char((now()+interval '24 hours') at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS"Z"'));
 period_min:=greatest(l.floor_minutes,coalesce(interval_base,1));
 if l.kind='feed' and interval_base is not null and n=0 and not hot then
  period_min:=greatest(period_min,least(interval_base*2-1,interval_base+interval_base*least(3,(l.inactive+1)/2)/4));
 end if;
 update public.intel_lanes set attempted=w.started,success=now(),failures=0,last_error=null,inactive=case when n=0 then inactive+1 else 0 end,
  latency=extract(epoch from clock_timestamp()-w.started)*1000,next_at=now()+make_interval(mins=>period_min) where lane=l.lane;
 update public.intel_work set state=state_next,finished=now(),elapsed=extract(epoch from clock_timestamp()-w.started)*1000,
 changes=n,lease=null,bytes=transfer,cache_hit=case when l.kind='feed' then coalesce((result->>'unchanged')::boolean,false) end,
 reason=case when l.kind='patch' then step->>'state' end where id=jid;
end $$;
create function public.intel_cache_ttl() returns int language sql stable security definer set search_path='' as $$
 select ttl from public.intel_ops_config where auth.uid() is not null
$$;
revoke all on function public.intel_cache_ttl from public,anon;
grant execute on function public.intel_cache_ttl to authenticated;
alter table public.ask_usage add column input_estimate int,add column output_estimate int,add column request_key uuid;
create function public.ops_summary() returns jsonb language sql stable security definer set search_path='' as $$
 select jsonb_build_object(
 'meta', (select count(*) from public.meta_batches where state='approved'),
 'competition',(select count(*) from public.comp_records where state='approved'),
 'feed',(select count(*) from public.intel_articles where superseded_by is null),
 'pendingReview',(select count(*) from public.intel_patch_jobs where status='requires_review'),
 'publicationSeconds',(select avg(extract(epoch from published_at-created))::int from public.intel_patch_jobs where published_at>=now()-interval '30 days'),
 'storageBytes',(select sum(pg_total_relation_size(c.oid)) from pg_class c join pg_namespace ns on ns.oid=c.relnamespace where ns.nspname='public' and c.relkind='r' and c.relname ~ '^(intel_|ask_|comp_|meta_)'),
 'estimatedInput',(select sum(input_estimate) from public.ask_usage where started>=date_trunc('month',now())),
 'estimatedOutput',(select sum(output_estimate) from public.ask_usage where started>=date_trunc('month',now())),
 'usage',(select jsonb_agg(x) from public.ask_report() x),
 'monthReserved',(select coalesce(sum(reserved),0) from public.ask_usage where started>=date_trunc('month',now())),
 'dayReserved',(select coalesce(sum(reserved),0) from public.ask_usage where started>=date_trunc('day',now())),
 'limits',(select to_jsonb(c) from public.ask_config c),
 'nodes',(select jsonb_agg(x) from (
 select 'feed/'||id lane,enabled,verified authorized,attempted,succeeded success,failures,minutes ttl from public.intel_sources where method='steam'
 union all select 'meta/'||id,enabled,enabled,attempted,last_good,case when failure is null then 0 else 1 end,hours*60 from public.meta_sources
 union all select 'competition/'||id,enabled,enabled and id<>'od',attempted,success,case when failed then 1 else 0 end,hours*60 from public.comp_sources) x))
 where public.is_apx_feedback_admin() and auth.uid() is not null
$$;
revoke all on function public.ops_control,public.ops_claim,public.ops_complete,public.ops_fail,public.ops_summary from public,anon,authenticated;
grant execute on function public.ops_control,public.ops_summary to authenticated;
grant execute on function public.ops_claim,public.ops_complete,public.ops_fail to service_role;

-- Reservations are serialized by ask_reserve's singleton lock. Enforce model and estimated USD limits in the same transaction.
alter table public.ask_config add column daily_usd numeric check(daily_usd>=0),add column monthly_usd numeric check(monthly_usd>=0),
 add column selector_daily bigint check(selector_daily>=0),add column compact_daily bigint check(compact_daily>=0);

create unique index ask_unique_request on public.ask_usage(owner,request_key) where request_key is not null;
create function public.ops_budget() returns trigger language plpgsql security definer set search_path='' as $$
declare c public.ask_config;d timestamptz:=date_trunc('day',now());lim bigint;
begin
 select * into strict c from public.ask_config for update;
 lim:=case when new.model='selector' then c.selector_daily else c.compact_daily end;
 if exists(select from public.ask_usage where started>=date_trunc('month',now()) having
 coalesce(sum(reserved) filter(where started>=d and model=new.model),0)+new.reserved>lim or
 coalesce(sum(rate*reserved) filter(where started>=d),0)+new.rate*new.reserved>c.daily_usd*1000000 or
 coalesce(sum(rate*reserved),0)+new.rate*new.reserved>c.monthly_usd*1000000)
 then raise exception 'Budget limit';end if;
 new.request_key:=nullif(current_setting('apx.ask_key',true),'')::uuid;
 return new;
end $$;
create trigger ops_reserve before insert on public.ask_usage for each row execute function public.ops_budget();
create function public.ops_ask(actor uuid,requested text,rid uuid) returns jsonb language plpgsql security definer set search_path='' as $$
begin
 perform set_config('apx.ask_key',rid::text,true);
 return public.ask_reserve(actor,requested);
end $$;
create function public.ops_finish(ticket uuid,outcome text,units int,input_units int) returns void language plpgsql security definer set search_path='' as $$
begin
 update public.ask_usage set input_estimate=least(units,input_units),output_estimate=greatest(0,units-input_units) where id=ticket and status='active';
 perform public.ask_finish(ticket,outcome,units);
end $$;
revoke all on function public.ops_ask,public.ops_finish from public,anon,authenticated;
grant execute on function public.ops_ask,public.ops_finish to service_role;
-- Private grouped foreground scheduling. Store only delivery times, never article bodies.
create table public.intel_dispatch_windows(
 owner uuid primary key references auth.users on delete cascade,
 last_digest timestamptz,last_notice timestamptz, last_count int not null default 0);
alter table public.intel_dispatch_windows enable row level security;
revoke all on public.intel_dispatch_windows from public,anon,authenticated;
create function public.ops_deliver(items jsonb,digest boolean,device_zone text) returns int
language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid();prefs jsonb;tz text;hour_now int;a int;b int;previous timestamptz;cnt int;
begin
 if uid is null then raise insufficient_privilege;end if;
 select settings into prefs from public.intel_profiles where user_id=uid;
 if prefs is null or prefs->>'delivery' is distinct from 'In Intel with reminder' or coalesce(prefs->>'mode','Disabled')='Disabled'
  or digest is distinct from (prefs->>'mode'='Daily briefing only') then return 0;end if;
 tz:=coalesce(nullif(prefs->>'zone',''),device_zone);
 if not exists(select from pg_timezone_names where name=tz) then return 0;end if;
 hour_now:=extract(hour from now() at time zone tz);
 a:=coalesce((prefs->>'quietStart')::int,0);b:=coalesce((prefs->>'quietEnd')::int,0);
 if (a<b and hour_now>=a and hour_now<b) or (a>b and (hour_now>=a or hour_now<b)) then return 0;end if;
 insert into public.intel_dispatch_windows(owner) values(uid) on conflict do nothing;
 select last_digest into previous from public.intel_dispatch_windows where owner=uid for update;
 if digest and (prefs->>'frequency'='Off' or hour_now<coalesce((prefs->>'briefHour')::int,0) or
  (now() at time zone tz)::date-(previous at time zone tz)::date<case when prefs->>'frequency'='Weekly' then 7 else 1 end)
 then return 0;end if;
 cnt:=public.intel_mark_seen(items,false);
 if cnt>0 then update public.intel_dispatch_windows set last_notice=now(),last_digest=case when digest then now() else last_digest end,last_count=cnt where owner=uid;end if;
 return cnt;
end $$;
revoke all on function public.ops_deliver from public,anon;
grant execute on function public.ops_deliver to authenticated;
commit;
