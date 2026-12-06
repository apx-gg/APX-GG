begin;

with studio as (
  insert into public.apx_roadmap_features(
    title,slug,short_description,description,category,status,icon,priority,
    is_featured,is_published,voting_enabled,release_window,published_at
  ) values (
    'APX Studio',
    'apx-studio',
    'Build a creator workspace for local capture, editing, event markers, and team review.',
    'APX Studio is becoming the workspace for capture, editing, and gameplay review. The v0.3.1 foundation adds a web workspace, browser capture, local media organization, a nondestructive editor, and manual highlight markers. The larger integration is still in progress: native desktop recording and replay, supported live game-event providers, automatic event highlights, and consent-based team Multi-POV review. Gameplay events stay opt-in, and footage remains local unless a player chooses to share it.',
    'APX Studio',
    'in_progress',
    'monitor',
    120,
    false,
    true,
    true,
    'In progress',
    pg_catalog.now()
  ) on conflict (slug) do update set
    title=excluded.title,
    short_description=excluded.short_description,
    description=excluded.description,
    category=excluded.category,
    status=excluded.status,
    icon=excluded.icon,
    priority=excluded.priority,
    is_published=true,
    voting_enabled=true,
    release_window=excluded.release_window,
    published_at=coalesce(public.apx_roadmap_features.published_at,excluded.published_at),
    updated_by=null,
    updated_at=pg_catalog.now()
  returning id
), studio_tasks as (
  select s.id as feature_id,t.title,t.description,t.status,t.display_order,t.public_note,t.completed
  from studio s
  cross join (values
    ('Ship the Studio web workspace and editor foundation','Release the browser-first workspace with local browser capture, media organization, nondestructive editor projects, timeline tools, and manual recording markers. Native desktop capture is not part of this milestone.','released',1,'The web workspace and editor foundation ship in APX v0.3.1. Desktop-native recording remains unavailable.',true),
    ('Connect native desktop recording and replay to Studio','Integrate a packaged native capture and replay engine with bounded queues, local persistence, accurate status, and graceful failures.','not_started',2,null,false),
    ('Build the modular event engine and validate a legitimate live provider','Keep manual markers independent while implementing documented, opt-in provider adapters. Do not enable game events until the live source and supported fields are verified.','in_progress',3,'The normalized event model and manual markers are in place. No live game provider or automatic event capture is currently available.',false),
    ('Save automatic highlights from verified game events','Use the existing replay buffer with configurable pre/post windows, overlap handling, accurate partial clips, and clear storage limits.','not_started',4,null,false),
    ('Add consent-based team sessions and synchronized Multi-POV review','Align participant recordings with per-recording offsets, missing-footage handling, team permissions, and explicit sharing consent.','not_started',5,null,false)
  ) as t(title,description,status,display_order,public_note,completed)
)
insert into public.apx_roadmap_tasks(feature_id,title,description,status,display_order,is_public,public_note,completed_at)
select feature_id,title,description,status,display_order,true,public_note,
       case when completed then pg_catalog.now() else null end
from studio_tasks
where not exists (
  select 1 from public.apx_roadmap_tasks existing
  where existing.feature_id=studio_tasks.feature_id and existing.title=studio_tasks.title
);

insert into public.apx_roadmap_audit_log(actor_id,feature_id,action,new_value)
select null,f.id,'studio_roadmap_added',pg_catalog.to_jsonb(f)
from public.apx_roadmap_features f
where f.slug='apx-studio'
  and not exists (
    select 1 from public.apx_roadmap_audit_log l
    where l.feature_id=f.id and l.action='studio_roadmap_added'
  );

commit;
