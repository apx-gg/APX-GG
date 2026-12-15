begin;
-- Bind staff approval to a particular source identity, not a mutable verified flag alone.
create table public.intel_authorities(
 source_id text primary key references public.intel_sources,game_id text not null,app_id integer not null,
 endpoint text not null,identity_name text not null,review_id bigint not null references public.intel_reviews
);
alter table public.intel_authorities enable row level security;
revoke all on public.intel_authorities from public,anon,authenticated;
grant select on public.intel_authorities to authenticated;
create policy inspect on public.intel_authorities for select to authenticated using(true);

create function public.intel_bind_authority() returns trigger language plpgsql security definer set search_path='' as $$
begin
 delete from public.intel_authorities where source_id=new.source_id;
 insert into public.intel_authorities
 select id,game_id,app_id,url,name,new.id from public.intel_sources
 where id=new.source_id and verified and method='steam' and new.decision->>'verified'='true'
 and url='https://api.steampowered.com/ISteamNews/GetNewsForApp/v2/?appid='||app_id||'&count=20&maxlength=0&feeds=steam_community_announcements';
 return new;
end $$;
create trigger bind_authority after insert on public.intel_reviews for each row execute function public.intel_bind_authority();

alter table public.intel_articles add column scope jsonb not null default '{"status":"unconfirmed"}',
 add column superseded_by uuid references public.intel_articles;
alter table public.intel_articles add constraint scope_status check(scope->>'status' is not null and scope->>'status' in
 ('confirmed live','announced','scheduled','testing','proposed','disputed','unconfirmed'));

create function public.intel_authorized(a public.intel_articles) returns boolean language sql stable security definer set search_path='' as $$
 select a.superseded_by is null and a.state in ('verified','revised','corrected')
 and a.scope->>'status' not in ('unconfirmed','disputed') and a.gid ~ '^[0-9]{1,24}$'
 and a.url in ('https://store.steampowered.com/news/externalpost/steam_community_announcements/'||a.gid,
 'https://steamstore-a.akamaihd.net/news/externalpost/steam_community_announcements/'||a.gid)
 and exists(select from public.intel_sources s join public.intel_authorities r on r.source_id=s.id
 where s.id=a.source_id and s.verified and s.method='steam' and r.game_id=a.game_id and r.app_id=s.app_id and r.endpoint=s.url and r.identity_name=s.name)
$$;
drop policy eligible on public.intel_articles;
create policy eligible on public.intel_articles for select to authenticated using(public.intel_authorized(intel_articles) or public.is_apx_feedback_admin());

create function public.intel_integrity_finish(job uuid,result jsonb,evidence boolean) returns void language plpgsql security definer set search_path='' as $$
declare src text;
begin
 select source_id into strict src from public.intel_jobs where id=job;
 if evidence then perform public.intel_patch_ingest(job,result);else perform public.intel_finish(job,result);end if;
 if result ? 'failure' then return;end if;
 update public.intel_articles a set scope=i->'scope' from jsonb_array_elements(result->'items') i
 where a.source_id=src and a.gid=i->>'gid' and a.digest=i->>'digest' and (a.scope->>'status'<>'disputed' or a.retrieved=now())
 and a.superseded_by is null and a.scope is distinct from i->'scope';
end $$;
create function public.intel_current_authority(a public.intel_articles) returns jsonb language sql stable security definer set search_path='' as $$
 select jsonb_build_object('game',a.game_id,'id',s.id,'name',s.name,'published',a.published,'retrieved',a.retrieved,
 'digest',a.digest,'gid',a.gid,'title',a.title,'status',a.scope->>'status')
 from public.intel_sources s where s.id=a.source_id and public.intel_authorized(a) and s.enabled and s.failures=0
 and s.succeeded>=now()-make_interval(mins=>2*s.minutes)
$$;

create function public.intel_patch_trusted_claim(rule_version text) returns jsonb language plpgsql security definer set search_path='' as $$
declare j jsonb; authority jsonb;
begin
 j:=public.intel_patch_claim(rule_version);
 if j is null then return null;end if;
 select public.intel_current_authority(a) into authority from public.intel_articles a
 where a.id=(j->>'article_id')::uuid and a.revision=(j->>'revision')::int;
 if authority is null then
  update public.intel_patch_jobs set status='requires_review',lease=null,reason='Missing authority, disputed or unavailable source' where id=(j->>'id')::uuid;
  return null;
 end if;
 return j||jsonb_build_object('authority',authority);
end $$;

-- Match the exact provider digest generated from normalized title, publication date, URL and raw body.
create function public.intel_cited(j public.intel_patch_jobs) returns boolean language plpgsql stable security definer set search_path='' as $$
declare a public.intel_articles; authority jsonb; c jsonb; ref jsonb; n int:=0; fingerprint text; stamp text; position0 int;
begin
 select * into a from public.intel_articles where id=j.article_id and revision=j.revision;
 if not found then return false;end if;
 authority:=public.intel_current_authority(a);
 if authority is null or j.report->>'url' is distinct from a.url or j.report->>'game_id' is distinct from a.game_id
 or j.report->>'version' is distinct from j.rules or j.report->>'revision' is distinct from a.revision::text
 or j.report->>'article_id' is distinct from a.id::text or j.report->'issues' is distinct from '[]'::jsonb
 or j.report->>'mode' not in ('rules','live') or jsonb_typeof(j.report->'claims') is distinct from 'array' then return false;end if;
 stamp:=to_char(a.published at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"');
 fingerprint:='['||to_json(a.title)::text||','||coalesce(to_json(stamp)::text,'null')||','||to_json(a.url)::text||','||to_json(j.body)::text||']';
 if encode(sha256(convert_to(fingerprint,'UTF8')),'hex')<>a.digest then return false;end if;
 for c in select * from jsonb_array_elements(j.report->'claims') loop
  ref:=c->'citation';
  position0:=(ref->>'offset')::int;
  if c->>'id' is distinct from n::text or position0 is null or position0<0 or coalesce(length(c->>'text'),0) not between 1 and 300
   or ref->>'quote' is distinct from c->>'text' or substr(j.body,position0+1,length(c->>'text')) is distinct from c->>'text'
   or (ref-'quote'-'offset') is distinct from (a.scope||jsonb_build_object('source',a.source_id,'name',authority->>'name','article',a.id,
   'game',a.game_id,'revision',a.revision,'url',a.url,'published',a.published,'retrieved',a.retrieved,'digest',a.digest))
   or (c->>'previous' is not null and strpos(c->>'text',c->>'previous')=0)
   or (c->>'updated' is not null and strpos(c->>'text',c->>'updated')=0)
   or exists(select from jsonb_array_elements(c->'values') v where strpos(c->>'text',v->>'literal')=0)
   then return false;end if;
  n:=n+1;
 end loop;
 return n between 1 and 40;
end $$;

create index intel_patch_verified_game on public.intel_patch_jobs((report->>'game_id')) where status='verified';
create function public.intel_gate() returns trigger language plpgsql security definer set search_path='' as $$
declare conflict_ids uuid[];
begin
 if new.status='verifying' and new.report->'claims' is distinct from old.report->'claims' then
  raise exception 'Invalid citation transition';end if;
 if new.status='verified' and (new.report-'reason') is distinct from (old.report-'reason') then
  raise exception 'Invalid citation or changed analysis';end if;
 if new.status='verified' and (old.status<>'verified' or new.published_at is not null or new.report is distinct from old.report)
 and public.intel_cited(new) is not true then raise exception 'Missing or invalid citation';end if;
 -- Narrow cross-post comparison. Do not equate different versions, release stages or platforms.
 if new.status='verified' and old.status='verifying' and new.report#>>'{claims,0,citation,gameVersion}' is not null then
  perform pg_advisory_xact_lock(hashtext(new.report->>'game_id'));
  select array_agg(distinct peer.id) into conflict_ids
  from public.intel_patch_jobs peer
  cross join lateral jsonb_array_elements(peer.report->'claims') prior
  cross join lateral jsonb_array_elements(new.report->'claims') incoming
  where peer.status='verified' and peer.article_id<>new.article_id and peer.rules=new.rules
  and peer.report->>'game_id'=new.report->>'game_id'
  and prior#>>'{citation,gameVersion}'=incoming#>>'{citation,gameVersion}'
  and prior#>'{citation,platforms}'=incoming#>'{citation,platforms}'
  and prior#>>'{citation,status}'=incoming#>>'{citation,status}'
  and prior#>>'{comparison,subject}'=incoming#>>'{comparison,subject}'
  and prior#>>'{comparison,kind}'=incoming#>>'{comparison,kind}'
  and prior#>>'{comparison,result}'<>incoming#>>'{comparison,result}';
  if conflict_ids is not null then
   update public.intel_patch_jobs set status='requires_review',published_at=null,reason='Disputed across official posts' where id=any(conflict_ids);
   new.status:='requires_review';new.reason:='Disputed across official posts';new.verified_at:=null;
   update public.intel_articles set scope=jsonb_set(scope,'{status}','"disputed"')
    where (id=new.article_id and scope->>'correction' is distinct from 'true') or id in (select article_id from public.intel_patch_jobs where id=any(conflict_ids));
  end if;
 end if;
 return new;
end $$;
create trigger gate before update on public.intel_patch_jobs for each row execute function public.intel_gate();

-- Explicit cross-post editorial resolution, distinct from provider revisions of a single post.
create function public.intel_resolve(original uuid,replacement uuid,note text) returns void language plpgsql security definer set search_path='' as $$
declare a public.intel_articles;b public.intel_articles;
begin
 if auth.uid() is null or public.is_apx_feedback_admin() is not true then raise insufficient_privilege;end if;
 if coalesce(length(trim(note)),0)<5 then raise exception 'Review note required';end if;
 select * into strict a from public.intel_articles where id=original and superseded_by is null for update;
 if replacement is null then
  update public.intel_articles set scope=jsonb_set(scope,'{status}','"disputed"') where id=original;
 else
  select * into strict b from public.intel_articles where id=replacement and game_id=a.game_id and id<>original for update;
  if public.intel_current_authority(b) is null or (b.scope->>'correction') is distinct from 'true'
   or (b.published>a.published) is not true then raise exception 'Newer official correction required';end if;
  update public.intel_articles set state='outdated',superseded_by=replacement where id=original;
 end if;
 update public.intel_patch_jobs set published_at=null,lease=null,status='superseded' where article_id=original;
 insert into public.intel_patch_audit(actor,action,note) values(auth.uid(),case when replacement is null then 'dispute' else 'supersede' end,
 original::text||' -> '||coalesce(replacement::text,'disputed')||' '||left(note,500));
end $$;
create or replace function public.intel_patch_read(article uuid,rev int) returns jsonb language sql stable security definer set search_path='' as $$
 select j.report||jsonb_build_object('processed',j.processed,'verified_at',j.verified_at,'published_at',j.published_at)
 from public.intel_patch_jobs j join public.intel_patch_policy p on p.rules=j.rules
 where j.article_id=article and j.revision=rev and j.status='verified' and j.published_at is not null
 and auth.uid() is not null and public.intel_cited(j)
$$;
-- Shared, server-only eligibility boundary. No delivery is scheduled here.
create function public.intel_notice_eligible(article uuid,rev int) returns boolean language sql stable security definer set search_path='' as $$
 select exists(select from public.intel_articles a join public.intel_patch_jobs j on j.article_id=a.id and j.revision=a.revision
 join public.intel_patch_policy p on p.rules=j.rules
 where a.id=article and a.revision=rev and a.scope->>'status'='confirmed live'
 and j.status='verified' and j.published_at is not null and public.intel_cited(j))
$$;
revoke all on function public.intel_notice_eligible from public,anon,authenticated;
grant execute on function public.intel_notice_eligible to service_role;

-- Existing reports without citations must be reviewed before reprocessing.
update public.intel_patch_jobs set published_at=null,status='requires_review',reason='Reverify with authority and citations' where status='verified';
revoke all on function public.intel_bind_authority,public.intel_authorized,public.intel_current_authority,public.intel_cited,public.intel_gate,
 public.intel_integrity_finish,public.intel_patch_trusted_claim,public.intel_resolve from public,anon,authenticated;
grant execute on function public.intel_integrity_finish,public.intel_patch_trusted_claim to service_role;
grant execute on function public.intel_resolve,public.intel_authorized to authenticated;
commit;
