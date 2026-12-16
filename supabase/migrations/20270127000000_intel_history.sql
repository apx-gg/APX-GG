begin;
-- Reader history exposes metadata only. A withdrawn claim must not reappear in an older snapshot.
create function public.intel_reader_history(article uuid,rev int)
returns table(revision integer,recorded timestamptz,corrects bigint)
language sql stable security definer set search_path='' as $$
 select r.revision,r.recorded,case when r.revision=a.revision then
  (select count(*) from public.intel_articles old where old.superseded_by=a.id) else 0 end
 from public.intel_articles a join public.intel_revisions r on r.article_id=a.id
 where auth.uid() is not null and a.id=article and a.revision=rev and r.revision<=rev
 and public.intel_patch_read(article,rev) is not null order by r.revision desc limit 30
$$;
revoke all on function public.intel_reader_history from public,anon;
grant execute on function public.intel_reader_history to authenticated;
commit;
