begin;

-- Synchronize the public release history, then give the Roadmap verified
-- shipped work and clearly scoped ongoing/next projects.
insert into public.apx_releases(version, status, released_at, published_at)
values
  ('v0.2.1', 'published', '2026-11-30 22:00:00-05', '2026-11-30 22:00:00-05'),
  ('v0.2.2', 'published', pg_catalog.now(), pg_catalog.now())
on conflict (version) do nothing;

insert into public.apx_release_items(release_id, item_type, title, summary, how_to_use, details, position)
select r.id, s.item_type, s.title, s.summary, s.how_to_use, s.details, s.position
from public.apx_releases r
join (values
  ('v0.2.1', 'feature', 'The new APX site, Windows app, and APX Teams are here', 'The APX website and Windows desktop beta are available now, with APX Teams bringing squads a shared home for rosters, channels, and scrims.', array['Visit the APX download hub for the Windows beta.', 'Open APX Web from the new website.', 'Create or join a team workspace in Teams.']::text[], array['The website introduces APX and brings downloads together.', 'The Windows x64 beta is available for Windows 10 and 11.', 'APX Teams adds profiles, rosters, channels, scrims, and shared strategy tools.']::text[], 0),
  ('v0.2.1', 'feature', 'APX Teams gives your squad a home', 'Create a team workspace to organize rosters, channels, scrims, and strategy.', array['Open Teams from Social, create your team, and invite players.']::text[], array['Owners manage profiles, logos, invitations, channels, and member roles.', 'Team spaces include announcements, scrims, activity, and a shared strategy book.', 'Public team profiles respect player visibility settings.']::text[], 1),
  ('v0.2.1', 'feature', 'Friends gets a new social hub', 'Find and organize friends with presence, game filters, favorites, requests, and blocked players.', array['Search Friends by player name or username, filter by game, or switch friend views.']::text[], array['Browse all, online, recently active, favorites, requests, and blocked players.', 'Favorites persist with your APX account.', 'Presence and activity follow player privacy settings.']::text[], 2),
  ('v0.2.1', 'feature', 'Messages gets a cleaner home', 'A more focused Messages layout makes conversations, voice, and shared chat details easier to reach.', array['Search conversations, start a chat, use the emoji picker, or show and hide conversation details.']::text[], array['Conversation cards include presence and recent message context.', 'Collapse conversation details when you want more room for chat.', 'Keep sending, editing, deleting, replying, reacting, pinning, attaching files, and joining voice calls.']::text[], 3),
  ('v0.2.2', 'feature', 'The APX Roadmap is built together', 'See what APX has released, what is in progress, and what is coming next. Player ideas and votes help shape the work ahead.', array['Open Roadmap under Main to browse released work and public checklists.', 'Switch to Community Ideas to submit suggestions and vote on player ideas.', 'Follow projects and choose which roadmap updates reach your APX notifications.']::text[], array['Released features, active projects, and upcoming work share one view.', 'Public checklists show verified progress while staff-only notes stay private.', 'Project follows respect each player’s status, developer update, and release preferences.', 'Community Ideas uses the existing APX Feedback Center and voting system.']::text[], 0),
  ('v0.2.2', 'feature', 'A clearer way to explore APX', 'The sidebar groups APX around the ways players use it every day.', array['Use Main for Home, What’s New, and Roadmap; Social for people and communities; Performance for gameplay tools; and Discover for APX Intel and saved content.']::text[], array['Friends, Messages, Communities, and Teams are together under Social.', 'Gameplay Analysis, My Clips, and Analysis History share Performance.', 'Developer Center follows the existing staff authorization check.']::text[], 1),
  ('v0.2.2', 'improvement', 'The Home page now previews the Roadmap', 'The Home widget follows the featured published Roadmap project.', '{}'::text[], '{}'::text[], 2),
  ('v0.2.2', 'improvement', 'A first-login Roadmap introduction welcomes players', 'After onboarding, players can go straight to the shared development plan.', '{}'::text[], '{}'::text[], 3)
) as s(version, item_type, title, summary, how_to_use, details, position) on s.version = r.version
where not exists (
  select 1 from public.apx_release_items i where i.release_id = r.id and i.title = s.title
);

with seed(slug, title, short_description, description, category, status, icon, priority, is_featured, voting_enabled, release_version, release_window) as (
  values
    ('voice-and-group-dms', 'Voice and group DMs', 'Real-time voice and better group conversations bring APX friends together.', 'APX DMs support real-time voice alongside group conversation controls. Players can manage group details and roles, invite people, and see who is speaking from inside a conversation.', 'APX Social', 'released', 'message-square', 10, false, false, 'v0.2', null),
    ('expressive-messaging', 'A more expressive messaging experience', 'Reactions, replies, typing activity, and private nicknames make conversations more personal.', 'APX Messages supports message actions, group typing indicators, and friend nicknames that are private to the player who sets them.', 'APX Social', 'released', 'message-square', 20, false, false, 'v0.2', null),
    ('player-profiles-and-presence', 'Player profiles and presence', 'Give friends context with profile details, selected games, and live presence.', 'Players can customize profile pictures, banners, optional bios, and selected games. Online, Away, and Offline presence updates in real time and respects player privacy.', 'APX Social', 'released', 'users', 30, false, false, 'v0.2', null),
    ('apx-website-and-windows', 'The APX website and Windows desktop beta', 'Explore APX on the web and download the Windows x64 desktop beta.', 'The public APX website introduces the platform and brings downloads together. The Windows desktop beta is available for Windows 10 and 11 x64.', 'APX Desktop', 'released', 'monitor', 40, false, false, 'v0.2.1', null),
    ('apx-teams', 'APX Teams', 'Give your squad a shared home for rosters, channels, scrims, announcements, and strategy.', 'Team workspaces provide profiles, logos, role-based roster controls, invitations, channels, scrims, announcements, and a shared strategy book. Public team details respect player visibility settings.', 'APX Teams', 'released', 'users', 50, false, false, 'v0.2.1', null),
    ('friends-social-hub', 'Friends social hub', 'Search, filter, and organize friends with presence, game filters, favorites, requests, and blocking.', 'The Friends dashboard brings existing relationships, requests, blocking, presence, selected-game filters, and persistent favorites together while respecting privacy settings.', 'APX Social', 'released', 'users', 60, false, false, 'v0.2.1', null),
    ('messages-layout-refresh', 'Messages layout refresh', 'A focused chat layout makes conversations, message controls, and voice easier to reach.', 'The refreshed Messages workspace gives chats more room, keeps the composer balanced, and makes conversation details and voice controls easier to navigate in direct and group conversations.', 'APX Social', 'released', 'message-square', 70, false, false, 'v0.2.1', null),
    ('apx-roadmap-community-ideas', 'APX Roadmap and Community Ideas', 'See shipped work, follow progress, and help shape what APX builds next.', 'The Roadmap brings verified releases, active projects, and upcoming work together. Community Ideas uses the APX Feedback Center so players can submit suggestions and vote. Follows can deliver updates according to player preferences.', 'General improvements', 'released', 'lightbulb', 5, true, false, 'v0.2.2', null),
    ('apx-navigation-refresh', 'APX navigation refresh', 'Find APX destinations under Main, Social, Performance, and Discover.', 'The sidebar groups existing destinations while preserving routes, permissions, responsive behavior, deep links, and notification indicators.', 'General improvements', 'released', 'sparkles', 80, false, false, 'v0.2.2', null),
    ('profile-studio-identity', 'Profile Studio and player identity', 'More control over profile identity, appearance, and account customization.', 'Profile Studio work is expanding identity and customization controls, including a carefully controlled username-change flow. Account and payment steps remain in progress until verified end to end.', 'APX Studio', 'in_progress', 'users', 90, false, true, null, 'In progress'),
    ('apx-store-cosmetics', 'APX Store and cosmetic system', 'Build a persistent way to discover, equip, and customize APX cosmetics.', 'The Store work connects its catalog, player inventory, equipped identity items, and theme customization to APX accounts. Purchases and entitlements will be represented as complete only after service verification.', 'APX Store', 'in_progress', 'sparkles', 100, false, true, null, 'In progress'),
    ('apx-communities', 'APX Communities', 'Build a gaming community space around discovery, identity, activities, and member ownership.', 'The next Communities phase will extend the existing APX architecture with focused community creation, discovery, useful channels, and gaming activities. Privacy, moderation, and reuse of existing profiles, friends, teams, voice, notifications, and storage remain core requirements.', 'APX Communities', 'not_started', 'users', 110, false, true, null, 'Up next')
)
insert into public.apx_roadmap_features(
  title, slug, short_description, description, category, status, icon, priority,
  is_featured, is_published, voting_enabled, release_window, release_reference,
  published_at, released_at
)
select s.title, s.slug, s.short_description, s.description, s.category, s.status,
  s.icon, s.priority, s.is_featured, true, s.voting_enabled, s.release_window, r.id,
  pg_catalog.now(), case when s.status = 'released' then r.released_at else null end
from seed s
left join public.apx_releases r on r.version = s.release_version
where s.status <> 'released' or (r.id is not null and r.status = 'published')
on conflict (slug) do nothing;

with seed(slug, title, description, status, display_order) as (
  values
    ('voice-and-group-dms', 'Start direct and group voice calls from APX Messages', 'Call participation and controls stay with the conversation.', 'released', 0),
    ('voice-and-group-dms', 'Manage group details, members, and roles', 'Group controls support shared conversations with clear permissions.', 'released', 1),
    ('expressive-messaging', 'React, reply, and use message actions', 'Common conversation actions are available from the message itself.', 'released', 0),
    ('expressive-messaging', 'Use group typing activity and private friend nicknames', 'These features reuse APX messaging and identity systems.', 'released', 1),
    ('player-profiles-and-presence', 'Customize profile pictures, banners, bios, and selected games', 'Profile fields remain optional and privacy-aware.', 'released', 0),
    ('player-profiles-and-presence', 'Share Online, Away, or Offline presence with friends', 'Presence updates use APX’s real-time system.', 'released', 1),
    ('apx-website-and-windows', 'Launch the public APX website and download hub', 'A public entry point introduces APX and its available downloads.', 'released', 0),
    ('apx-website-and-windows', 'Provide the Windows x64 desktop beta', 'Available for Windows 10 and 11.', 'released', 1),
    ('apx-teams', 'Create teams, invite players, and manage roster roles', 'Team controls use existing APX accounts and permissions.', 'released', 0),
    ('apx-teams', 'Coordinate in channels, announcements, scrims, and strategy', 'Team workspaces bring competitive planning together.', 'released', 1),
    ('friends-social-hub', 'Search and filter friends by name, presence, and selected game', 'Search and filters work over existing friend relationships.', 'released', 0),
    ('friends-social-hub', 'Save favorites and manage requests and blocked players', 'Favorites persist while existing request and blocking behavior remains.', 'released', 1),
    ('messages-layout-refresh', 'Give the conversation and composer a balanced layout', 'The composer and adjacent controls align as one workspace.', 'released', 0),
    ('messages-layout-refresh', 'Use matching voice controls in direct and group calls', 'One-to-one calls share the voice layout used in group conversations.', 'released', 1),
    ('apx-roadmap-community-ideas', 'Publish release-backed features and public progress', 'Roadmap cards distinguish shipped work from current work.', 'released', 0),
    ('apx-roadmap-community-ideas', 'Connect player ideas, votes, follows, and update preferences', 'Community Ideas uses the existing APX Feedback Center.', 'released', 1),
    ('apx-navigation-refresh', 'Group destinations without changing their routes', 'Main, Social, Performance, and Discover retain deep links and active states.', 'released', 0),
    ('apx-navigation-refresh', 'Keep Developer Center limited to authorized accounts', 'Staff visibility follows the existing role check.', 'released', 1),
    ('profile-studio-identity', 'Expand profile identity and appearance controls', 'Keep public profile fields distinct from private account details.', 'in_progress', 0),
    ('profile-studio-identity', 'Verify username-change limits and payment flow end to end', 'Account and payment steps remain incomplete until fully validated.', 'not_started', 1),
    ('apx-store-cosmetics', 'Connect the catalog, inventory, and equipped cosmetics', 'Preserve account ownership for player items.', 'in_progress', 0),
    ('apx-store-cosmetics', 'Complete cosmetic themes and purchase entitlement checks', 'Only verified service behavior will be marked complete.', 'not_started', 1),
    ('apx-communities', 'Audit existing APX identity, friends, teams, messages, voice, and moderation', 'Reuse existing accounts, relationships, presence, notifications, and storage.', 'not_started', 0),
    ('apx-communities', 'Build privacy-aware community creation and discovery', 'Support public, private, restricted, game, and interest spaces.', 'not_started', 1),
    ('apx-communities', 'Design useful homes, channels, events, and LFG', 'Prioritize active gaming content without empty modules.', 'not_started', 2),
    ('apx-communities', 'Complete moderation, permissions, accessibility, and scale review', 'Participation must stay safe, clear, and performant.', 'not_started', 3)
)
insert into public.apx_roadmap_tasks(feature_id, title, description, status, display_order, is_public, completed_at)
select f.id, s.title, s.description, s.status, s.display_order, true,
  case when s.status = 'released' then f.released_at else null end
from seed s
join public.apx_roadmap_features f on f.slug = s.slug
where not exists (
  select 1 from public.apx_roadmap_tasks t where t.feature_id = f.id and t.title = s.title
);

insert into public.apx_roadmap_audit_log(actor_id, feature_id, action, new_value)
select null, f.id, 'launch_content_published', pg_catalog.to_jsonb(f)
from public.apx_roadmap_features f
where f.slug in (
  'voice-and-group-dms', 'expressive-messaging', 'player-profiles-and-presence',
  'apx-website-and-windows', 'apx-teams', 'friends-social-hub',
  'messages-layout-refresh', 'apx-roadmap-community-ideas', 'apx-navigation-refresh',
  'profile-studio-identity', 'apx-store-cosmetics', 'apx-communities'
)
and not exists (
  select 1 from public.apx_roadmap_audit_log log
  where log.feature_id = f.id and log.action = 'launch_content_published'
);

commit;
