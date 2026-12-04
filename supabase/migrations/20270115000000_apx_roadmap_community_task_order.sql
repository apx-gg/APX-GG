begin;

-- Keep the in-progress community checklist unique and ordered even when an
-- earlier working copy already used the shorter task names.
delete from public.apx_roadmap_tasks duplicate
using public.apx_roadmap_features feature
where duplicate.feature_id = feature.id
  and feature.slug = 'apx-communities'
  and duplicate.title in (
    'Build opt-in LFF player discovery and preference matching',
    'Build structured LFG and opt-in player discovery',
    'Post structured LFG sessions and manage party requests'
  )
  and exists (
    select 1 from public.apx_roadmap_tasks canonical
    where canonical.feature_id = feature.id
      and canonical.title in (
        'Build opt-in Looking for Friends discovery',
        'Build structured in-community LFG'
      )
  );

update public.apx_roadmap_tasks task
set title = 'Build structured in-community LFG',
    status = 'in_progress',
    description = 'Post open or invite-only sessions with game, platform, region, mode, rank, party size, microphone, duration, expiry, waitlist, request review, notifications, and reporting.',
    display_order = 6,
    completed_at = null,
    updated_at = pg_catalog.now()
from public.apx_roadmap_features feature
where task.feature_id = feature.id
  and feature.slug = 'apx-communities'
  and task.title in ('Build structured LFG and opt-in player discovery', 'Post structured LFG sessions and manage party requests');

update public.apx_roadmap_tasks task
set title = 'Build opt-in Looking for Friends discovery',
    status = 'not_started',
    description = 'Let players choose whether to be discovered and match through selected games, region, platform, playstyle, and availability without exposing private activity.',
    display_order = 7,
    completed_at = null,
    updated_at = pg_catalog.now()
from public.apx_roadmap_features feature
where task.feature_id = feature.id
  and feature.slug = 'apx-communities'
  and task.title in (
    'Build opt-in LFF player discovery and preference matching',
    'Build opt-in Looking for Friends discovery'
  );

update public.apx_roadmap_tasks task
set display_order = case task.title
      when 'Add community voice spaces using APX voice infrastructure' then 8
      when 'Expand forums, content search, and public discovery' then 9
      when 'Connect Teams, APX Intel, Performance, and verified progression' then 10
      else task.display_order
    end,
    updated_at = pg_catalog.now()
from public.apx_roadmap_features feature
where task.feature_id = feature.id
  and feature.slug = 'apx-communities'
  and task.title in (
    'Add community voice spaces using APX voice infrastructure',
    'Expand forums, content search, and public discovery',
    'Connect Teams, APX Intel, Performance, and verified progression'
  );

commit;
