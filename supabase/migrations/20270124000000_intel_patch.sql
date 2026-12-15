begin;
create table public.intel_patch_policy(
 singleton boolean primary key default true check(singleton), enabled boolean not null default false,
 live boolean not null default false, rules text not null default 'patch-1.rules-1',
 since_at timestamptz not null default now(), max_bytes int not null default 24000 check(max_bytes between 100 and 64000),
 retry_limit int not null default 2 check(retry_limit between 0 and 5),
 day_usd numeric not null default 0 check(day_usd>=0), month_usd numeric not null default 0 check(month_usd>=0),
 day_requests int not null default 0 check(day_requests>=0),day_tokens int not null default 0 check(day_tokens>=0)
);
insert into public.intel_patch_policy default values;
create table public.intel_patch_jobs(
 id uuid primary key default gen_random_uuid(),article_id uuid not null,revision int not null,
 foreign key(article_id,revision) references public.intel_revisions(article_id,revision),
 rules text not null,body text not null check(octet_length(body)<=64000),priority int not null default 1,
 unique(article_id,revision,rules),
 status text not null default 'pending' check(status in ('pending','extracting','generating','verifying','verified','requires_review','rejected','failed','superseded')),
 attempts int not null default 0, due timestamptz default now(),lease uuid,expires timestamptz,
 reason text,report jsonb,created timestamptz default now(),processed timestamptz,verified_at timestamptz,published_at timestamptz
);
create index intel_patch_due on public.intel_patch_jobs(priority desc,due) where status in ('pending','failed');
create table public.intel_patch_usage(
 id uuid primary key default gen_random_uuid(), job uuid references public.intel_patch_jobs,
 provider text not null,model text not null,stage text not null, reserved_usd numeric not null,
 token_limit int not null, actual_tokens int,created timestamptz default now()
);
create index intel_patch_usage_time on public.intel_patch_usage(created);
create table public.intel_patch_audit(
 id bigint generated always as identity primary key,actor uuid not null,job uuid,action text not null,note text,created timestamptz default now()
);
do $$ declare t text;begin
 foreach t in array array['policy','jobs','usage','audit'] loop
 execute format('alter table public.intel_patch_%s enable row level security',t);
 execute format('revoke all on public.intel_patch_%s from public,anon,authenticated',t);
 execute format('grant select on public.intel_patch_%s to authenticated',t);
 execute format('grant all on public.intel_patch_%s to service_role',t);
 execute format('create policy staff on public.intel_patch_%s for select to authenticated using(public.is_apx_feedback_admin())',t);
 end loop;
end $$;

-- A new revision retires the prior report in the same transaction, even for metadata-only ingestion.
create function public.intel_patch_retire() returns trigger language plpgsql security definer set search_path='' as $$
begin
 update public.intel_patch_jobs set status='superseded',published_at=null,lease=null where article_id=new.id and status<>'superseded';
 return new;
end $$;
create trigger intel_patch_retire after update of revision,digest,state on public.intel_articles
 for each row when(old.revision<>new.revision or old.digest<>new.digest or old.state<>new.state) execute function public.intel_patch_retire();

-- A policy version change invalidates publication without silently spending on backfills.
create function public.intel_patch_rules_changed() returns trigger language plpgsql security definer set search_path='' as $$
begin
 update public.intel_patch_jobs set status='superseded',published_at=null,lease=null where rules<>new.rules and status<>'superseded';
 return new;
end $$;
create trigger intel_patch_rules_changed after update of rules on public.intel_patch_policy
 for each row when(old.rules<>new.rules) execute function public.intel_patch_rules_changed();
revoke all on function public.intel_patch_rules_changed from public,anon,authenticated;

create function public.intel_patch_ingest(job uuid,result jsonb) returns void language plpgsql security definer set search_path='' as $$
declare src text;p public.intel_patch_policy;
begin
 select source_id into strict src from public.intel_jobs where id=job;
 perform public.intel_finish(job,result);
 select * into p from public.intel_patch_policy;
 if not p.enabled or result ? 'failure' then return;end if;
 insert into public.intel_patch_jobs(article_id,revision,rules,body,priority)
 select a.id,a.revision,p.rules,
 case when octet_length(i->>'evidence')<=p.max_bytes then i->>'evidence' else '' end,
 case when a.categories && array['Patch notes','Hotfix'] then 3 when a.categories && array['Balance','Gameplay','Ranked'] then 2 else 1 end
 from jsonb_array_elements(result->'items') i join public.intel_articles a on a.source_id=src and a.gid=i->>'gid' and a.digest=i->>'digest'
 where a.state in ('verified','revised','corrected') and a.retrieved>=p.since_at
 and (a.published>=p.since_at or a.revision>1 and exists(select from public.intel_patch_jobs j where j.article_id=a.id))
 and a.retrieved=now() on conflict do nothing;
end $$;

create function public.intel_patch_claim(rule_version text) returns jsonb language plpgsql security definer set search_path='' as $$
declare p public.intel_patch_policy;j public.intel_patch_jobs;a public.intel_articles;
begin
 select * into p from public.intel_patch_policy where enabled and rules=rule_version;
 if not found then return null;end if;
 update public.intel_patch_jobs set status='failed',lease=null,reason='Worker lease expired',due=now()
 where lease is not null and expires<=now();
 select q.* into j from public.intel_patch_jobs q join public.intel_articles b on b.id=q.article_id and b.revision=q.revision
 join public.intel_sources s on b.source_id=s.id and s.verified and s.enabled
 where b.state in ('verified','corrected','revised') and q.rules=p.rules and q.status in ('pending','failed')
 and q.attempts<=p.retry_limit and q.due<=now() order by q.priority desc,q.created limit 1 for update of q skip locked;
 if not found then return null;end if;
 select * into a from public.intel_articles where id=j.article_id;
 update public.intel_patch_jobs set status='extracting',lease=gen_random_uuid(),expires=now()+interval '3 minutes',
 attempts=attempts+1,reason=null,report=null,processed=now() where id=j.id returning * into j;
 return to_jsonb(j)||jsonb_build_object('game_id',a.game_id,'url',a.url,'max_bytes',p.max_bytes,'live',p.live);
end $$;

create function public.intel_patch_step(jid uuid,token uuid,next_state text,payload jsonb) returns void
 language plpgsql security definer set search_path='' as $$
declare j public.intel_patch_jobs;
begin
 select q.* into strict j from public.intel_patch_jobs q join public.intel_patch_policy p on p.enabled and p.rules=q.rules
 join public.intel_articles a on a.id=q.article_id and a.revision=q.revision join public.intel_sources s on s.id=a.source_id and s.enabled and s.verified
 where q.id=jid and q.lease=token and q.expires>now() for update of q;
 if next_state not in ('failed','requires_review','rejected') and (j.status,next_state) not in
 (('extracting','generating'),('generating','verifying'),('verifying','verified')) then raise exception 'Invalid transition';end if;
 if next_state='verified' and (payload->>'version' is distinct from j.rules or payload->>'article_id' is distinct from j.article_id::text
 or payload->>'revision' is distinct from j.revision::text or coalesce(payload->>'mode','') not in ('rules','live')
 or jsonb_typeof(payload->'claims') is distinct from 'array' or jsonb_array_length(payload->'claims')=0
 or jsonb_typeof(payload->'plan') is distinct from 'object' or jsonb_typeof(payload->'perspectives') is distinct from 'object'
 or payload->'issues' is distinct from '[]'::jsonb) then raise exception 'Invalid report';end if;
 update public.intel_patch_jobs set status=next_state,report=payload,reason=left(payload->>'reason',300),
 verified_at=case when next_state='verified' then now() end,
 lease=case when next_state in ('generating','verifying') then token end,
 due=now()+make_interval(mins=>(2^attempts)::int) where id=jid;
end $$;

create function public.intel_patch_reserve(jid uuid,token uuid,vendor text,model_name text,phase text,cost numeric,tokens int)
returns uuid language plpgsql security definer set search_path='' as $$
declare p public.intel_patch_policy; rid uuid; day_start timestamptz:=date_trunc('day',now(),'UTC');
begin
 select * into strict p from public.intel_patch_policy where enabled and live for update;
 if cost<=0 or tokens<1 or phase not in ('generating','verifying') or not exists(select from public.intel_patch_jobs
 where id=jid and lease=token and status=phase and expires>now() and rules=p.rules) then raise exception 'Not authorized';end if;
 if (select count(*)>=p.day_requests or coalesce(sum(token_limit),0)+tokens>p.day_tokens or coalesce(sum(reserved_usd),0)+cost>p.day_usd
 from public.intel_patch_usage where created>=day_start)
 or (select coalesce(sum(reserved_usd),0)+cost>p.month_usd from public.intel_patch_usage where created>=date_trunc('month',now(),'UTC'))
 then raise exception 'Budget exhausted';end if;
 insert into public.intel_patch_usage(job,provider,model,stage,reserved_usd,token_limit) values(jid,vendor,model_name,phase,cost,tokens) returning id into rid;
 return rid;
end $$;
create function public.intel_patch_admin(jid uuid,operation text,commentary text) returns void
language plpgsql security definer set search_path='' as $$
declare j public.intel_patch_jobs;
begin
 if auth.uid() is null or public.is_apx_feedback_admin() is not true then raise insufficient_privilege;end if;
 if operation='stop' then
  update public.intel_patch_policy set live=false,enabled=false;
  update public.intel_patch_jobs set status='requires_review',lease=null,reason='Emergency stop' where lease is not null;
 else
  select * into strict j from public.intel_patch_jobs where id=jid and status<>'superseded' for update;
  if operation='publish' and j.status='verified' and exists(select from public.intel_articles a join public.intel_sources s on s.id=a.source_id
 where a.id=j.article_id and a.revision=j.revision and s.verified and s.enabled and s.failures=0 and s.succeeded>=now()-make_interval(mins=>2*s.minutes))
 and exists(select from public.intel_patch_policy where rules=j.rules and enabled) then
   update public.intel_patch_jobs set published_at=now() where id=jid;
  elsif operation='withdraw' then
   update public.intel_patch_jobs set published_at=null where id=jid;
  elsif operation in ('cancel','reject') then
   update public.intel_patch_jobs set lease=null,published_at=null,status='rejected',reason=operation where id=jid;
  elsif operation in ('retry','correct') and j.lease is null and length(trim(commentary))>=5 then
   update public.intel_patch_jobs set published_at=null,verified_at=null,status='pending',due=now(),attempts=0,report=null,reason=null where id=jid;
  else raise exception 'Operation unavailable';end if;
 end if;
 insert into public.intel_patch_audit(actor,job,action,note) values(auth.uid(),jid,operation,left(commentary,500));
end $$;

create function public.intel_patch_read(article uuid,rev int) returns jsonb language sql stable security definer set search_path='' as $$
 select j.report||jsonb_build_object('processed',j.processed,'verified_at',j.verified_at,'published_at',j.published_at)
 from public.intel_patch_jobs j join public.intel_articles a on a.id=j.article_id and a.revision=j.revision
 join public.intel_sources s on s.id=a.source_id and s.verified
 join public.intel_patch_policy p on p.rules=j.rules
 where j.article_id=article and j.revision=rev and j.status='verified' and j.published_at is not null
 and a.state in ('verified','corrected','revised') and auth.uid() is not null
 and s.enabled and s.failures=0 and s.succeeded>=now()-make_interval(mins=>2*s.minutes)
$$;

revoke all on function public.intel_patch_claim,public.intel_patch_step,public.intel_patch_reserve,public.intel_patch_ingest,public.intel_patch_retire from public,anon,authenticated;
grant execute on function public.intel_patch_claim,public.intel_patch_step,public.intel_patch_reserve,public.intel_patch_ingest to service_role;
revoke all on function public.intel_patch_admin,public.intel_patch_read from public,anon;
grant execute on function public.intel_patch_admin,public.intel_patch_read to authenticated;
commit;
