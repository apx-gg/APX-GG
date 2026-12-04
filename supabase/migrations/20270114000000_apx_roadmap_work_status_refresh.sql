begin;

-- Keep published roadmap copy aligned with features that have shipped and
-- active work that is implemented in the current Communities build.
update public.apx_roadmap_features
set short_description = 'Explore APX on the refreshed public site, open APX Web, and download the Windows x64 beta.',
    description = 'The public APX site now presents the platform through a cinematic six-chapter homepage, accessible motion controls, and responsive device-aware download cards. APX Web is available from desktop and mobile browsers, and the Windows desktop beta is available for Windows 10 and 11 x64. Native iOS and Android installers are not available yet.',
    updated_at = pg_catalog.now()
where slug = 'apx-website-and-windows';

insert into public.apx_roadmap_tasks(feature_id, title, description, status, display_order, is_public, completed_at)
select f.id,
  'Refresh the public site with cinematic headlines and device-aware downloads',
  'Cycle through six APX chapters with pause and reduced-motion support. The download hub includes Windows, macOS installer availability, and a Mobile card that opens APX Web; native mobile installers are not available yet.',
  'released', 2, true, f.released_at
from public.apx_roadmap_features f
where f.slug = 'apx-website-and-windows'
  and not exists (
    select 1 from public.apx_roadmap_tasks t
    where t.feature_id = f.id and t.title = 'Refresh the public site with cinematic headlines and device-aware downloads'
  );

update public.apx_roadmap_features
set short_description = 'Build community spaces for discovery, conversation, events, and finding a party.',
    description = 'APX Communities is in active development. The first foundation supports community creation, discovery, public, private, and restricted membership, invitations, role-aware text channels, and moderation controls. Current work adds scheduled events with RSVP and capacity waitlists, plus structured open and invite-only LFG sessions. Community voice, forums, LFF discovery, richer moderation, and ecosystem integrations remain future work.',
    updated_at = pg_catalog.now()
where slug = 'apx-communities';

update public.apx_roadmap_tasks
set status = 'in_progress',
    description = 'Build public, private, and restricted communities with real discovery, preview, join requests, approvals, and targeted invitations.',
    completed_at = null,
    updated_at = pg_catalog.now()
where title = 'Build secure community creation, discovery, and membership'
  and feature_id = (select id from public.apx_roadmap_features where slug = 'apx-communities');

update public.apx_roadmap_tasks
set status = 'in_progress',
    description = 'Community profiles, member roles, staff invitations, starter channels, and audited message moderation are part of the first working foundation.',
    completed_at = null,
    updated_at = pg_catalog.now()
where title = 'Open a community home and coordinate in focused text channels'
  and feature_id = (select id from public.apx_roadmap_features where slug = 'apx-communities');

update public.apx_roadmap_tasks
set title = 'Build community activity surfaces for events and group finding',
    status = 'in_progress',
    description = 'The first community home and text channels are in place. Events and structured LFG are being added as real member activities.',
    completed_at = null,
    updated_at = pg_catalog.now()
where title = 'Design useful homes, channels, events, and LFG'
  and feature_id = (select id from public.apx_roadmap_features where slug = 'apx-communities');

update public.apx_roadmap_tasks
set status = 'in_progress',
    description = 'Message reports, staff moderation, permission checks, and audit records are implemented in the foundation; the broader review queue and member safety tools still need work.',
    completed_at = null,
    updated_at = pg_catalog.now()
where title = 'Complete moderation, permissions, accessibility, and scale review'
  and feature_id = (select id from public.apx_roadmap_features where slug = 'apx-communities');

update public.apx_roadmap_tasks
set title = 'Schedule community events with RSVP and capacity waitlists',
    status = 'in_progress',
    description = 'Implement staff-created, timezone-aware events, member RSVPs, waitlist promotion when seats open, and host or staff cancellation. Automated reminders remain future work.',
    completed_at = null,
    updated_at = pg_catalog.now()
where title = 'Add community events, calendars, RSVP, and reminders'
  and feature_id = (select id from public.apx_roadmap_features where slug = 'apx-communities');

update public.apx_roadmap_tasks
set title = 'Post structured LFG sessions and manage party requests',
    status = 'in_progress',
    description = 'Build open or invite-only sessions with game, platform, region, mode, rank, party size, microphone, duration, expiration, waitlist, request review, notifications, and reporting.',
    completed_at = null,
    updated_at = pg_catalog.now()
where title = 'Build structured LFG and opt-in player discovery'
  and feature_id = (select id from public.apx_roadmap_features where slug = 'apx-communities');

insert into public.apx_roadmap_tasks(feature_id, title, description, status, display_order, is_public)
select f.id,
  'Build opt-in LFF player discovery and preference matching',
  'Let players choose whether to be discovered and match through selected games, region, platform, playstyle, and availability without exposing private activity.',
  'not_started', 10, true
from public.apx_roadmap_features f
where f.slug = 'apx-communities'
  and not exists (
    select 1 from public.apx_roadmap_tasks t
    where t.feature_id = f.id and t.title = 'Build opt-in LFF player discovery and preference matching'
  );

update public.apx_roadmap_features
set short_description = 'Expand player identity, profile showcases, badges, and account customization.',
    description = 'Profile Studio work includes editable player identity, profile appearance, showcase modules, selected games, team identity, and the username-change flow. Players receive one free username change from account creation; each additional change is $1 through Stripe. The payment configuration and full end-to-end verification remain in progress.',
    updated_at = pg_catalog.now()
where slug = 'profile-studio-identity';

update public.apx_roadmap_tasks
set description = 'Add profile identity, appearance, showcase modules, and equipped team identity while keeping private account details separate.',
    updated_at = pg_catalog.now()
where title = 'Expand profile identity and appearance controls'
  and feature_id = (select id from public.apx_roadmap_features where slug = 'profile-studio-identity');

update public.apx_roadmap_tasks
set description = 'Preserve one free username change from account creation and charge $1 for each later change only after Stripe confirms payment. Verify webhook delivery, entitlement use, and the profile save flow end to end.',
    updated_at = pg_catalog.now()
where title = 'Verify username-change limits and payment flow end to end'
  and feature_id = (select id from public.apx_roadmap_features where slug = 'profile-studio-identity');

commit;
