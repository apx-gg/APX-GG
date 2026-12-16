begin;
-- Shared public evidence only. No user profile, spoiler preferences or other module rows.
create function public.intel_brief(g text) returns table(title text,url text,published timestamptz,retrieved timestamptz,authority text,version text,platforms jsonb,issues jsonb)
language sql stable security definer set search_path='' as $$
 select a.title,a.url,a.published,a.retrieved,public.intel_current_authority(a)->>'name',a.scope->>'gameVersion',a.scope->'platforms',
 coalesce((select jsonb_agg(i.item) from (
 select jsonb_build_object('quote',c->>'text','claim',c->'id','revision',a.revision) item
 from jsonb_array_elements(public.intel_patch_read(a.id,a.revision)->'claims') c
 where c->'tags' ? 'Known' and c->>'text'=c#>>'{citation,quote}' and c#>>'{citation,url}'=a.url
 and c#>>'{citation,article}'=a.id::text and length(c->>'text')<=500 limit 3) i),'[]'::jsonb)
 from public.intel_articles a where auth.uid() is not null and a.game_id=g
 and a.scope->>'status'='confirmed live' and a.published<=now()
 and public.intel_current_authority(a) is not null
 order by a.published desc limit 5
$$;
revoke all on function public.intel_brief from public,anon;
grant execute on function public.intel_brief to authenticated;
commit;
