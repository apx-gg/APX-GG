begin;
create table public.meta_sources(
 id text primary key,game text not null references public.intel_games,owner text not null,url text unique not null,
 methodology text not null,rights text not null,official boolean not null,hours int not null check(hours between 6 and 8760),
 enabled boolean not null default false,last_good timestamptz,attempted timestamptz,failure text,
 lease uuid,due timestamptz default now()
);
insert into public.meta_sources(id,game,owner,url,methodology,rights,official,hours) values
 ('ubisoft-notes','siege','Ubisoft','https://www.ubisoft.com/en-us/game/rainbow-six/siege/news-updates/7bfYr7UJrJwiEp7zpQa0dd/y9s42-designers-notes','Designer reports. Presence is conditional on not being banned. Site-aggregated win delta is not win rate. Chart-only figures are not extracted.','Publisher copyright. Public reference only until rights and exact tabular figures reviewed.',true,2160),
 ('faceit','cs2','FACEIT','https://docs.faceit.com/docs/data-api/data/','Match statistics for provider competitions only. Not representative of all CS2 players.','API credentials and provider terms required. No authorized export supplied.',false,168),
 ('riot','valorant','Riot Games','https://developer.riotgames.com/docs/valorant','Approved aggregate match statistics only. No individual account collection.','Production approval and policy compliance required. No API key used.',true,168),
 ('opendota','dota2','OpenDota','https://api.opendota.com/api/heroStats','Recent professional hero counts. No exact period or population denominator.','Public read endpoint. Redistribution and automated use require separate review. No subscription.',false,24);
create table public.meta_batches(
 id uuid primary key default gen_random_uuid(),source text not null references public.meta_sources,
 url text not null check(url like 'https://%'),retrieved timestamptz default now() not null,
 data jsonb not null check(jsonb_typeof(data->'points')='array' and jsonb_array_length(data->'points') between 1 and 500 and octet_length(data::text)<1000000),
 state text not null default 'pending' check(state in ('pending','approved','withdrawn','replaced')),
 digest text not null,replaces uuid references public.meta_batches,unique(source,digest)
);
create index meta_history on public.meta_batches(source,retrieved desc,id);
create table public.meta_log(id bigint generated always as identity primary key,source text references public.meta_sources,batch uuid references public.meta_batches,actor uuid,action text not null,note text,created timestamptz default now());
create index meta_log_recent on public.meta_log(created desc);
create table public.meta_links(
 article uuid not null,revision int not null,claim int not null check(claim>=0),entity text not null check(length(entity) between 1 and 100),
 prior text not null,changed date not null,primary key(article,revision,claim,entity),
 foreign key(article,revision) references public.intel_revisions(article_id,revision)
);
create table public.meta_seen(user_id uuid references auth.users on delete cascade,batch uuid references public.meta_batches,kind text not null check(kind in ('Trend','Emerging','Report','Correction','Balance')),primary key(user_id,batch,kind));
do $$ declare t text;begin
 foreach t in array array['sources','batches','log','links','seen'] loop
  execute format('alter table public.meta_%s enable row level security',t);
  execute format('revoke all on public.meta_%s from public,anon,authenticated',t);
  execute format('grant all on public.meta_%s to service_role',t);
 end loop;
end $$;
grant select(id,game,owner,url,methodology,rights,official,hours,enabled,last_good,failure) on public.meta_sources to authenticated;
grant select on public.meta_batches,public.meta_log,public.meta_seen to authenticated;
create policy registry on public.meta_sources for select to authenticated using(true);
create policy published on public.meta_batches for select to authenticated using(public.is_apx_feedback_admin() or
 (state='approved' and exists(select from public.meta_sources s where s.id=source and s.enabled)));
create policy staff on public.meta_log for select to authenticated using(public.is_apx_feedback_admin());
create policy private on public.meta_seen for select to authenticated using(user_id=auth.uid());

create function public.meta_claim(src text) returns uuid language plpgsql security definer set search_path='' as $$
declare token uuid;
begin
 update public.meta_sources set lease=gen_random_uuid(),attempted=now(),due=now()+interval '1 hour'
 where id=src and enabled and due<=now() returning lease into token;
 return token;
end $$;
create function public.meta_stage(src text,token uuid,link text,payload jsonb,previous uuid) returns uuid
language plpgsql security definer set search_path='' as $$
declare s public.meta_sources;bid uuid;fingerprint text;
begin
 select * into strict s from public.meta_sources where id=src and enabled and lease=token and attempted>=now()-interval '10 minutes' for update;
 if payload is null then
  update public.meta_sources set lease=null,failure='Retrieval or validation failed',due=now()+make_interval(hours=>hours) where id=src;
  insert into public.meta_log(source,action) values(src,'failed');return null;
 end if;
 if link is null or split_part(link,'/',3)<>split_part(s.url,'/',3) or link!~'^https://[a-zA-Z0-9.-]+/[^?#]*$'
 or jsonb_typeof(payload->'points') is distinct from 'array' or nullif(payload->>'method','') is null or nullif(payload->>'limitations','') is null
 then raise exception 'Invalid statistical import';end if;
 if previous is not null and not exists(select from public.meta_batches where id=previous and source=src and state='approved')
 then raise exception 'Invalid correction target';end if;
 fingerprint:=encode(sha256(convert_to(payload::text,'UTF8')),'hex');
 insert into public.meta_batches(source,url,data,digest,replaces) values(src,link,payload,fingerprint,previous)
 on conflict(source,digest) do nothing returning id into bid;
 insert into public.meta_log(source,batch,action) values(src,bid,case when bid is null then 'duplicate' else 'staged' end);
 update public.meta_sources set last_good=now(),failure=null,lease=null,due=now()+make_interval(hours=>hours) where id=src;
 return bid;
end $$;
create function public.meta_review(src text,bid uuid,decision text,reason text) returns void
language plpgsql security definer set search_path='' as $$
declare b public.meta_batches;
begin
 if auth.uid() is null or public.is_apx_feedback_admin() is not true then raise insufficient_privilege;end if;
 if length(trim(coalesce(reason,''))) not between 10 and 500 then raise exception 'Review note required';end if;
 perform 1 from public.meta_sources where id=src for update;
 if not found then raise exception 'Missing source';end if;
 if decision in ('enable','disable') then
  update public.meta_sources set enabled=decision='enable',lease=null where id=src;
 else
  select * into strict b from public.meta_batches where id=bid and source=src for update;
  if decision='approve' and b.state='pending' and exists(select from public.meta_sources where id=src and enabled) then
   if b.replaces is not null then
    update public.meta_batches set state='replaced' where id=b.replaces and source=src and state='approved';
    if not found then raise exception 'Stale correction';end if;
   end if;
   update public.meta_batches set state='approved' where id=bid;
  elsif decision='withdraw' and b.state in ('pending','approved') then
   update public.meta_batches set state='withdrawn' where id=bid;
  else raise exception 'Invalid review';end if;
 end if;
 insert into public.meta_log(source,batch,actor,action,note) values(src,bid,auth.uid(),decision,reason);
 update public.intel_feed_epoch set changed=now();
end $$;
-- Operator-reviewed effective date, never inferred from the news publication date.
create function public.meta_patches(g text) returns setof jsonb language sql stable security definer set search_path='' as $$
 select jsonb_build_object('article',l.article,'revision',l.revision,'game',a.game_id,'entity',l.entity,'date',l.changed,
 'from',l.prior,'to',a.scope->>'gameVersion','platform',a.scope->'platforms'->>0,'quote',c->>'text','url',a.url,'claim',l.claim)
 from public.meta_links l join public.intel_articles a on a.id=l.article and a.revision=l.revision
 cross join lateral (select public.intel_patch_read(l.article,l.revision)->'claims'->l.claim as c) q
 where a.game_id=g and public.intel_notice_eligible(a.id,a.revision) and c->>'impact'='Balance adjustment'
 and position(lower(l.entity) in lower(c->>'text'))>0 and a.scope->>'gameVersion' is not null
 and jsonb_array_length(a.scope->'platforms')=1 and l.changed<=current_date and a.scope->>'gameVersion'<>l.prior
 order by l.changed desc limit 40
$$;
-- Staff attest the effective date and previous version against a reviewed snapshot.
create function public.meta_associate(bid uuid,aid uuid,rev int,idx int,subject text,prior_version text,remove_link boolean,reason text)
returns void language plpgsql security definer set search_path='' as $$
declare b public.meta_batches; g text;
begin
 if auth.uid() is null or public.is_apx_feedback_admin() is not true then raise insufficient_privilege;end if;
 if length(trim(coalesce(reason,''))) not between 10 and 500 then raise exception 'Review note required';end if;
 select * into strict b from public.meta_batches where id=bid;
 select game into strict g from public.meta_sources where id=b.source;
 if remove_link then
  delete from public.meta_links where article=aid and revision=rev and claim=idx and entity=subject
   and exists(select from public.intel_articles where id=aid and game_id=g);
  if not found then raise exception 'Unknown association';end if;
 else
  if b.state<>'approved' or nullif(trim(prior_version),'') is null or length(prior_version)>100
   or not exists(select from jsonb_array_elements(b.data->'points') p where p->>'entity'=subject)
   then raise exception 'Missing reviewed entity';end if;
  insert into public.meta_links values(aid,rev,idx,subject,prior_version,(b.data->>'start')::date);
  if not exists(select from public.meta_patches(g) p where p->>'article'=aid::text and p->>'entity'=subject
    and (p->>'claim')::int=idx and p->>'to'=b.data->>'version' and p->>'platform'=b.data->>'platform')
   then raise exception 'Ineligible patch association';end if;
 end if;
 insert into public.meta_log(source,batch,actor,action,note) values(b.source,b.id,auth.uid(),
  case when remove_link then 'unlink' else 'link' end,concat(aid,'/',rev,'/',idx,' ',subject,' ',reason));
 update public.intel_feed_epoch set changed=now();
end $$;
revoke all on function public.meta_associate from public,anon,authenticated;
grant execute on function public.meta_associate to authenticated;
create function public.meta_notice(bid uuid,category text) returns boolean language plpgsql security definer set search_path='' as $$
begin
 if auth.uid() is null or not exists(select from public.meta_batches b join public.meta_sources s on s.id=b.source
 where b.id=bid and b.state='approved' and s.enabled and s.failure is null and s.last_good>=now()-make_interval(hours=>s.hours)
 and b.retrieved>=now()-make_interval(hours=>s.hours) and (category<>'Report' or s.official) and (category<>'Correction' or b.replaces is not null))
 then return false;end if;
 insert into public.meta_seen values(auth.uid(),bid,category) on conflict do nothing;
 return found;
end $$;
revoke all on function public.meta_claim,public.meta_stage,public.meta_review,public.meta_patches,public.meta_notice from public,anon,authenticated;
grant execute on function public.meta_claim,public.meta_stage to service_role;
grant execute on function public.meta_review,public.meta_patches,public.meta_notice to authenticated;
commit;
