begin;
create table public.ask_preferences(
 owner uuid primary key default auth.uid() references auth.users on delete cascade,
 days int not null default 30 check(days in (1,7,30,90,365)),personal boolean not null default true);
create table public.ask_threads(
 id uuid primary key default gen_random_uuid(),owner uuid default auth.uid() not null references auth.users on delete cascade,
 title text not null check(length(trim(title)) between 1 and 100),game text references public.intel_games not null,
 turns jsonb not null check(jsonb_typeof(turns)='array' and jsonb_array_length(turns)<=40 and octet_length(turns::text)<=512000),
 updated timestamptz not null default now());
create index ask_recent on public.ask_threads(owner,updated desc,id);
create table public.ask_config(
 singleton boolean primary key default true check(singleton),enabled boolean not null default true,
 provider text not null default 'simulation' check(provider='simulation'),model text not null default 'selector' check(model in ('selector','compact')),
 requests int not null default 40 check(requests between 0 and 500),
 tokens int not null default 200000 check(tokens between 0 and 10000000),
 daily bigint not null default 3000000 check(daily between 0 and 1000000000),
 monthly bigint not null default 60000000 check(monthly between 0 and 30000000000),
 parallel int not null default 8 check(parallel between 1 and 50),
 price numeric not null default 0 check(price between 0 and 1000));
insert into public.ask_config default values;
create table public.ask_modes(mode text primary key,items int not null check(items between 1 and 20),
 context_size int not null check(context_size between 0 and 6),cap int not null check(cap between 1024 and 32000),
 research_requests int not null check(research_requests between 0 and 500));
insert into public.ask_modes values ('Quick',3,1,4096,40),('Detailed',8,3,12000,30),('Research',16,5,24000,6);
create table public.ask_allowances(owner uuid primary key references auth.users on delete cascade,
 requests int check(requests between 0 and 500),tokens int check(tokens between 0 and 10000000),research boolean not null default true);
create table public.ask_usage(
 id uuid primary key default gen_random_uuid(),owner uuid references auth.users on delete set null,
 started timestamptz not null default now(),model text not null,mode text not null,reserved int not null,
 estimated_tokens int,estimated_cost numeric,billed numeric,status text not null default 'active',rate numeric not null);
create index ask_daily on public.ask_usage(started);
create index ask_owner on public.ask_usage(owner,started);
do $$ declare t text;begin
 foreach t in array array['preferences','threads','config','modes','allowances','usage'] loop
  execute format('alter table public.ask_%s enable row level security',t);
  execute format('revoke all on public.ask_%s from public,anon,authenticated',t);
  execute format('grant all on public.ask_%s to service_role',t);
 end loop;
end $$;
grant select,insert,update,delete on public.ask_threads,public.ask_preferences to authenticated;
create policy own on public.ask_preferences for all to authenticated using(owner=auth.uid()) with check(owner=auth.uid());
create function public.ask_stamp() returns trigger language plpgsql set search_path='' as $$
begin new.updated=now();return new;end $$;
create trigger ask_stamp before insert or update on public.ask_threads for each row execute function public.ask_stamp();
create function public.ask_prune() returns void language sql security definer set search_path='' as $$
 delete from public.ask_threads t where t.owner=auth.uid() and
 t.updated<now()-make_interval(days=>coalesce((select days from public.ask_preferences p where p.owner=t.owner),30))
$$;
create function public.ask_search(term text,pg int) returns table(id uuid,title text,game text)
language sql stable security invoker set search_path='' as $$
 select t.id,t.title,t.game from public.ask_threads t where t.owner=auth.uid() and
 (term='' or position(lower(left(term,80)) in lower(t.title))>0 or exists(
 select from jsonb_array_elements(t.turns) v where position(lower(left(term,80)) in lower(concat_ws(' ',v->>'question',v->'answer'->>'summary',v->'answer'->>'facts')))>0))
 order by t.updated desc,t.id limit 20 offset 20*least(10000,greatest(pg,0))
$$;
revoke all on function public.ask_search from public,anon;
grant execute on function public.ask_search to authenticated;
create policy own on public.ask_threads for all to authenticated using(owner=auth.uid() and
 updated>=now()-make_interval(days=>coalesce((select days from public.ask_preferences where owner=auth.uid()),30))) with check(owner=auth.uid());
grant select,update on public.ask_config,public.ask_modes to authenticated;
create policy staff on public.ask_config for all to authenticated using(public.is_apx_feedback_admin()) with check(public.is_apx_feedback_admin());
create policy staff on public.ask_modes for all to authenticated using(public.is_apx_feedback_admin()) with check(public.is_apx_feedback_admin());
create function public.ask_report() returns table(model text,mode text,status text,requests bigint,reserved bigint,estimated bigint,cost numeric,billed numeric,last_seen timestamptz)
language sql security definer set search_path='' as $$
 select u.model,u.mode,case when u.status='active' and u.started<now()-interval '60 seconds' then 'expired' else u.status end,
 count(*),sum(u.reserved),sum(u.estimated_tokens),sum(u.estimated_cost),sum(u.billed),max(u.started)
 from public.ask_usage u where public.is_apx_feedback_admin() and u.started>=date_trunc('month',now()) group by 1,2,3
$$;
create function public.ask_reserve(actor uuid,requested text) returns jsonb language plpgsql security definer set search_path='' as $$
declare cfg public.ask_config;m public.ask_modes;a public.ask_allowances;ticket uuid;d timestamptz:=date_trunc('day',now());n int;
begin
 select * into strict cfg from public.ask_config for update;
 select * into strict m from public.ask_modes where mode=requested;
 select * into a from public.ask_allowances where owner=actor;
 if actor is null or not cfg.enabled or (requested='Research' and a.research is false) then raise exception 'Unavailable';end if;
 n:=least(m.cap,case when cfg.model='compact' then 6000 else 32000 end);
 if exists(select from public.ask_usage where started>=d and owner=actor having count(*)>=coalesce(a.requests,cfg.requests)
  or count(*) filter(where mode=requested)>=m.research_requests or coalesce(sum(reserved),0)+n>coalesce(a.tokens,cfg.tokens))
 or exists(select from public.ask_usage where started>=date_trunc('month',now()) having coalesce(sum(reserved),0)+n>cfg.monthly
  or coalesce(sum(reserved) filter(where started>=d),0)+n>cfg.daily)
 or exists(select from public.ask_usage where started>now()-interval '60 seconds' and status='active'
  having count(*)>=cfg.parallel or count(*) filter(where owner=actor)>0)
 then raise exception 'Budget or concurrency limit';end if;
 insert into public.ask_usage(owner,model,mode,reserved,rate) values(actor,cfg.model,requested,n,cfg.price) returning id into ticket;
 return to_jsonb(m)||jsonb_build_object('ticket',ticket,'provider',cfg.provider,'model',cfg.model,'cap',n);
end $$;
create function public.ask_finish(ticket uuid,outcome text,units int) returns void language sql security definer set search_path='' as $$
 update public.ask_usage set status=outcome,estimated_tokens=units,estimated_cost=rate*units/1000000 where id=ticket and status='active' and units between 0 and reserved
$$;
revoke all on function public.ask_reserve,public.ask_finish,public.ask_report,public.ask_prune from public,anon,authenticated;
grant execute on function public.ask_reserve,public.ask_finish to service_role;
grant execute on function public.ask_report,public.ask_prune to authenticated;
create function public.ask_pool(g text,n int,focus text) returns jsonb language sql stable security definer set search_path='' as $$
 select jsonb_build_object(
 'articles',coalesce((select jsonb_agg(to_jsonb(i)) from (
 select a.id,a.game_id,a.scope,a.title,a.url,a.revision,a.source_id,a.published,a.retrieved,public.intel_current_authority(a) authority,
 public.intel_patch_read(a.id,a.revision) report
 from public.intel_articles a where a.game_id=g and public.intel_current_authority(a) is not null
 order by (a.id::text=focus) desc,a.published desc nulls last limit least(greatest(n,1),20)) i),'[]'),
 'stats',coalesce((select jsonb_agg(to_jsonb(i)) from (
 select to_jsonb(s)-'lease' as source,to_jsonb(b) as batch from public.meta_batches b join public.meta_sources s on s.id=b.source
 where s.game=g and s.enabled and b.state='approved' and s.failure is null
 order by b.retrieved desc limit least(greatest(n,1),6)) i),'[]'),
 'links',coalesce((select jsonb_agg(l) from public.meta_patches(g) l),'[]'),
 'events',coalesce((select jsonb_agg(to_jsonb(i)) from (
 select to_jsonb(s) as source,b.doc,b.received,b.id from public.comp_records b join public.comp_sources s on s.id=b.source
 where b.game=g and b.state='approved' and s.enabled and not s.failed and s.id<>'od'
 order by (b.key=focus or b.doc->'refs' ? focus) desc,b.received desc limit least(greatest(n,1),20)) i),'[]'),
 'prefs',(select settings from public.intel_profiles where user_id=auth.uid()),
 'competition',(select jsonb_build_object('follows',follows,'spoilers',spoilers) from public.comp_prefs where user_id=auth.uid() and game=g),
 'personal',coalesce((select personal from public.ask_preferences where owner=auth.uid()),true))
 where auth.uid() is not null
$$;
revoke all on function public.ask_pool from public,anon;
grant execute on function public.ask_pool to authenticated;
commit;
