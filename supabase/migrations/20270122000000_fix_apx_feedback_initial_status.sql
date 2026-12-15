-- The Feedback Center RPC relies on the table default when creating a report.
alter table public.apx_user_feedback alter column status set default 'submitted';
