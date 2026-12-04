begin;

-- Turn the community type selected at creation into a small useful starter
-- layout. Every created channel uses the implemented APX text/announcement
-- channel behavior; no future feature is represented as a working channel.
create or replace function public.apx_create_community(
  p_name text,p_handle text,p_description text default '',p_kind text default 'social',p_visibility text default 'public',
  p_primary_game text default '',p_language text default 'en',p_region text default '',p_guidelines text default '',p_tags text[] default '{}'
)
returns uuid language plpgsql security definer set search_path = '' as $function$
declare
  caller uuid:=(select auth.uid());
  new_community_id uuid;
  category_id uuid;
  normalized_handle text:=lower(btrim(p_handle));
  clean_tags text[];
begin
  if caller is null then raise exception using errcode='28000',message='Sign in to create a community'; end if;
  if char_length(btrim(coalesce(p_name,''))) not between 2 and 48 then raise exception using errcode='22023',message='Community name must be 2–48 characters'; end if;
  if normalized_handle !~ '^[a-z0-9][a-z0-9-]{2,31}$' then raise exception using errcode='22023',message='Community handle must be 3–32 letters, numbers, or hyphens'; end if;
  if normalized_handle=any(array['admin','administrator','moderator','staff','apx','support','help','security','billing','communities','community','settings','roadmap','teams']) then raise exception using errcode='22023',message='This community handle is reserved'; end if;
  if p_kind not in ('friends','competitive','social','creator','game','interest','esports','casual') then raise exception using errcode='22023',message='Choose a supported community type'; end if;
  if p_visibility not in ('public','private','restricted') then raise exception using errcode='22023',message='Choose a supported community visibility'; end if;
  if char_length(coalesce(p_description,''))>500 or char_length(coalesce(p_guidelines,''))>6000 then raise exception using errcode='22023',message='Community description or guidelines are too long'; end if;
  if char_length(coalesce(p_language,'en')) not between 2 and 12 or char_length(coalesce(p_region,''))>80 or char_length(coalesce(p_primary_game,''))>48 then raise exception using errcode='22023',message='Community language, region, or game value is invalid'; end if;
  if cardinality(coalesce(p_tags,'{}'))>10 then raise exception using errcode='22023',message='Choose no more than 10 community tags'; end if;
  select coalesce(array_agg(distinct lower(btrim(t))), '{}') into clean_tags from unnest(coalesce(p_tags,'{}')) as t where btrim(t)<>'';
  if exists(select 1 from public.apx_communities c where c.handle=normalized_handle) then raise exception using errcode='23505',message='That community handle is already in use'; end if;
  if (select count(*) from public.apx_communities c where c.owner_id=caller and c.created_at>now()-interval '24 hours')>=3 then raise exception using errcode='54000',message='You have reached the daily community creation limit'; end if;

  insert into public.apx_communities(owner_id,name,handle,description,kind,visibility,primary_game,language,region,guidelines,tags)
  values(caller,btrim(p_name),normalized_handle,btrim(coalesce(p_description,'')),p_kind,p_visibility,btrim(coalesce(p_primary_game,'')),lower(btrim(coalesce(p_language,'en'))),btrim(coalesce(p_region,'')),btrim(coalesce(p_guidelines,'')),clean_tags)
  returning id into new_community_id;
  insert into public.apx_community_members(community_id,user_id,role) values(new_community_id,caller,'owner');
  insert into public.apx_community_categories(community_id,name,position,created_by) values(new_community_id,'The Lobby',0,caller) returning id into category_id;
  insert into public.apx_community_channels(community_id,category_id,name,description,channel_type,position,created_by)
  values(new_community_id,category_id,'general','The community conversation','text',0,caller),
        (new_community_id,category_id,'announcements','Important community updates','announcement',1,caller);
  if p_kind in ('competitive','esports') then
    insert into public.apx_community_channels(community_id,category_id,name,description,channel_type,position,created_by)
    values(new_community_id,category_id,'strategy','Plans, guides, and callouts','text',2,caller),
          (new_community_id,category_id,'recruitment','Find players and share roster opportunities','text',3,caller);
  elsif p_kind='creator' then
    insert into public.apx_community_channels(community_id,category_id,name,description,channel_type,position,created_by)
    values(new_community_id,category_id,'content','Share work and collaborate on ideas','text',2,caller);
  elsif p_kind='game' then
    insert into public.apx_community_channels(community_id,category_id,name,description,channel_type,position,created_by)
    values(new_community_id,category_id,'guides','Share useful guides and game knowledge','text',2,caller);
  elsif p_kind='interest' then
    insert into public.apx_community_channels(community_id,category_id,name,description,channel_type,position,created_by)
    values(new_community_id,category_id,'setups','Talk hardware, gear, and gaming setups','text',2,caller);
  else
    insert into public.apx_community_channels(community_id,category_id,name,description,channel_type,position,created_by)
    values(new_community_id,category_id,'sessions','Share what you are playing and find a group','text',2,caller);
  end if;
  insert into public.apx_community_audit(community_id,actor_id,action,resource_type,resource_id,details)
  values(new_community_id,caller,'community_created','community',new_community_id,jsonb_build_object('kind',p_kind,'visibility',p_visibility));
  return new_community_id;
end;
$function$;
revoke all on function public.apx_create_community(text,text,text,text,text,text,text,text,text,text[]) from public,anon;
grant execute on function public.apx_create_community(text,text,text,text,text,text,text,text,text,text[]) to authenticated;

create or replace function public.apx_get_community_join_context(p_request_id uuid)
returns table(community_handle text,status text)
language sql stable security definer set search_path = '' as $function$
  select c.handle,r.status
  from public.apx_community_join_requests r
  join public.apx_communities c on c.id=r.community_id
  where r.id=p_request_id
    and (r.user_id=(select auth.uid()) or public.apx_community_can_manage(r.community_id))
  limit 1;
$function$;
revoke all on function public.apx_get_community_join_context(uuid) from public,anon;
grant execute on function public.apx_get_community_join_context(uuid) to authenticated;

-- Keep the shared roadmap honest as implementation begins. Completed checks
-- describe the audit and foundation only; events, LFG, voice, forums and later
-- ecosystem integrations remain open work.
update public.apx_roadmap_features
set status='in_progress',release_window='In progress',
    description='The first Communities phase now covers real creation, discovery, public/restricted/private membership, invites, channels, and role-checked discussion moderation. Events, structured LFG/LFF, community voice, forums, richer moderation, and broader ecosystem integrations remain upcoming work.',
    updated_by=null,updated_at=now()
where slug='apx-communities' and is_published and archived_at is null;

update public.apx_roadmap_tasks t
set status='released',completed_at=coalesce(t.completed_at,now()),description='Audited APX identity, relationships, Teams, DMs, presence, notification delivery, moderation, and storage for reuse.'
from public.apx_roadmap_features f
where t.feature_id=f.id and f.slug='apx-communities' and t.title='Audit existing APX identity, friends, teams, messages, voice, and moderation';

update public.apx_roadmap_tasks t
set title='Build secure community creation, discovery, and membership',status='in_progress',completed_at=null,
    description='Create public, private, and restricted communities; preview public spaces; join, request approval, and accept secure invitations.'
from public.apx_roadmap_features f
where t.feature_id=f.id and f.slug='apx-communities' and t.title='Build privacy-aware community creation and discovery';

insert into public.apx_roadmap_tasks(feature_id,title,description,status,display_order,is_public)
select f.id,'Open a community home and coordinate in focused text channels','Community profiles, member roles, owner invitations, starter channels, and audited message moderation are in the first foundation.', 'in_progress',2,true
from public.apx_roadmap_features f where f.slug='apx-communities'
and not exists(select 1 from public.apx_roadmap_tasks t where t.feature_id=f.id and t.title='Open a community home and coordinate in focused text channels');

update public.apx_roadmap_tasks t set display_order=3
from public.apx_roadmap_features f where t.feature_id=f.id and f.slug='apx-communities' and t.title='Design useful homes, channels, events, and LFG';
update public.apx_roadmap_tasks t set display_order=4
from public.apx_roadmap_features f where t.feature_id=f.id and f.slug='apx-communities' and t.title='Complete moderation, permissions, accessibility, and scale review';

insert into public.apx_roadmap_tasks(feature_id,title,description,status,display_order,is_public)
select f.id,s.title,s.description,'not_started',s.display_order,true
from public.apx_roadmap_features f
cross join (values
  ('Add community events, calendars, RSVP, and reminders','Time-zone-aware events will use real community hosts and member RSVPs.',5),
  ('Build structured LFG and opt-in player discovery','Game, platform, region, schedule, and player preferences remain user-controlled.',6),
  ('Add community voice spaces using APX voice infrastructure','Reuse existing LiveKit calls and controls; no always-on microphone behavior.',7),
  ('Expand forums, content search, and public discovery','Respect channel access, privacy, blocks, and community visibility.',8),
  ('Connect Teams, APX Intel, Performance, and verified progression','Integrate only when the existing systems can provide real verified data.',9)
) as s(title,description,display_order)
where f.slug='apx-communities'
and not exists(select 1 from public.apx_roadmap_tasks t where t.feature_id=f.id and t.title=s.title);

insert into public.apx_roadmap_audit_log(actor_id,feature_id,action,new_value)
select null,f.id,'community_foundation_started',pg_catalog.to_jsonb(f)
from public.apx_roadmap_features f
where f.slug='apx-communities' and not exists(
  select 1 from public.apx_roadmap_audit_log l where l.feature_id=f.id and l.action='community_foundation_started'
);

commit;
