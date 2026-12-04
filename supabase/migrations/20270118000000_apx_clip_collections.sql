begin;

create table public.apx_clip_collections (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles(id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 64),
  description text not null default '' check (char_length(description) <= 280),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index apx_clip_collections_owner_name
  on public.apx_clip_collections(owner_id, lower(name));
create index apx_clip_collections_owner_recent
  on public.apx_clip_collections(owner_id, updated_at desc);

alter table public.apx_clip_collections enable row level security;
revoke all on public.apx_clip_collections from public, anon, authenticated;
grant select, delete on public.apx_clip_collections to authenticated;
grant insert (owner_id, name, description) on public.apx_clip_collections to authenticated;
grant update (name, description, updated_at) on public.apx_clip_collections to authenticated;

create policy "Players manage their own private clip collections"
  on public.apx_clip_collections for all to authenticated
  using (owner_id = (select auth.uid()))
  with check (owner_id = (select auth.uid()));

create table public.apx_clip_collection_items (
  collection_id uuid not null references public.apx_clip_collections(id) on delete cascade,
  clip_id uuid not null references public.apx_clips(id) on delete cascade,
  owner_id uuid not null references public.profiles(id) on delete cascade,
  position integer not null default 0 check (position >= 0),
  created_at timestamptz not null default now(),
  primary key (collection_id, clip_id)
);
create index apx_clip_collection_items_owner_recent
  on public.apx_clip_collection_items(owner_id, collection_id, position, created_at desc);

alter table public.apx_clip_collection_items enable row level security;
revoke all on public.apx_clip_collection_items from public, anon, authenticated;
grant select, delete on public.apx_clip_collection_items to authenticated;
grant insert (collection_id, clip_id, owner_id, position) on public.apx_clip_collection_items to authenticated;

create policy "Players manage items in their private clip collections"
  on public.apx_clip_collection_items for all to authenticated
  using (
    owner_id = (select auth.uid())
    and exists (
      select 1 from public.apx_clip_collections c
      where c.id = collection_id and c.owner_id = (select auth.uid())
    )
  )
  with check (
    owner_id = (select auth.uid())
    and exists (
      select 1 from public.apx_clip_collections c
      where c.id = collection_id and c.owner_id = (select auth.uid())
    )
    and exists (
      select 1 from public.apx_clips clip
      where clip.id = clip_id and clip.owner_id = (select auth.uid()) and clip.status = 'ready'
    )
  );

commit;
