begin;

alter table public.apx_community_channels
  drop constraint if exists apx_community_channels_channel_type_check;

alter table public.apx_community_channels
  add constraint apx_community_channels_channel_type_check
  check (channel_type in ('text','announcement','voice'));

create or replace function public.apx_create_community_channel(
  p_community_id uuid,
  p_name text,
  p_description text default '',
  p_type text default 'text'
)
returns uuid language plpgsql security definer set search_path = '' as $function$
declare
  caller uuid := (select auth.uid());
  clean_name text := lower(regexp_replace(btrim(p_name),'\s+','-','g'));
  category uuid;
  channel_id uuid;
begin
  if caller is null or not public.apx_community_can_manage(p_community_id) then
    raise exception using errcode='42501',message='Only community owners and admins can create channels';
  end if;
  if clean_name !~ '^[a-z0-9][a-z0-9-]{1,31}$' then
    raise exception using errcode='22023',message='Channel names must be 2–32 letters, numbers, or hyphens';
  end if;
  if p_type not in ('text','announcement','voice') then
    raise exception using errcode='22023',message='Choose a supported channel type';
  end if;
  if char_length(coalesce(p_description,''))>240 then
    raise exception using errcode='22023',message='Channel description must be 240 characters or fewer';
  end if;
  select c.id into category from public.apx_community_categories c
    where c.community_id=p_community_id order by c.position,c.created_at limit 1;
  if category is null then
    raise exception using errcode='P0002',message='Community category not found';
  end if;
  insert into public.apx_community_channels(community_id,category_id,name,description,channel_type,position,created_by)
  select p_community_id,category,clean_name,btrim(coalesce(p_description,'')),p_type,coalesce(max(ch.position),-1)+1,caller
    from public.apx_community_channels ch where ch.community_id=p_community_id returning id into channel_id;
  insert into public.apx_community_audit(community_id,actor_id,action,resource_type,resource_id,details)
    values(p_community_id,caller,'channel_created','channel',channel_id,jsonb_build_object('name',clean_name,'type',p_type));
  return channel_id;
end;
$function$;
revoke all on function public.apx_create_community_channel(uuid,text,text,text) from public,anon;
grant execute on function public.apx_create_community_channel(uuid,text,text,text) to authenticated;

drop policy if exists "Members write community messages" on public.apx_community_messages;
create policy "Members write community messages" on public.apx_community_messages for insert to authenticated
  with check (
    author_id=(select auth.uid())
    and public.apx_community_is_member(community_id)
    and not public.apx_community_blocked(author_id)
    and exists(
      select 1 from public.apx_community_channels c
      where c.id=channel_id and c.community_id=apx_community_messages.community_id
        and c.archived_at is null and c.channel_type <> 'voice'
        and (c.channel_type='text' or public.apx_community_can_manage(c.community_id))
    )
  );

commit;
