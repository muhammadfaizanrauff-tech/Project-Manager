-- schema-v21.sql
--
-- Resets the workflow to exactly five statuses, matching what was asked for
-- in Settings → Statuses: Not Started (grey), Started (yellow), Pending
-- (red), Done (green), Feedback needed (blue).
--
-- Any other existing status is removed, but never by a bare DELETE —
-- tasks.status_id has no "on delete" clause (schema.sql), so deleting a
-- status any task still points at would fail with a foreign key violation.
-- Every such task is unlinked (status_id set to null, same fallback the UI
-- already shows as "Not set") before its status row is removed.
--
-- "Feedback needed" replaces the old "Waiting for Feedback"/"Feedback Asked"
-- pair as the one label that emails a manager on a status change
-- (NOTIFY_STATUS_LABELS, task-actions.ts) — updated in the same release.
--
-- Idempotent — safe to re-run.

do $$
declare
  keep text[] := array['Not Started', 'Started', 'Pending', 'Done', 'Feedback needed'];
begin
  update public.tasks
     set status_id = null
   where status_id in (select id from public.statuses where label <> all(keep));

  delete from public.statuses where label <> all(keep);
end $$;

insert into public.statuses (label, color, position) values
  ('Not Started', '#94a3b8', 0),
  ('Started', '#eab308', 1),
  ('Pending', '#ef4444', 2),
  ('Done', '#16a34a', 3),
  ('Feedback needed', '#0b6e99', 4)
on conflict (label) do update
  set color = excluded.color,
      position = excluded.position;
