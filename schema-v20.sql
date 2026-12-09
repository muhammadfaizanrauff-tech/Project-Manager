-- schema-v20.sql
--
-- A sub-assignment can now carry its own color, picked by whoever renamed it
-- (same permission level — can_access_project via sub_projects_update,
-- unchanged). Nullable, no backfill: a sub-assignment with no color falls
-- back to the same accentFor() hash the UI and the PDF report already use
-- for an un-colored category, so nothing existing needs to change.
--
-- Idempotent — safe to re-run.

alter table public.sub_projects add column if not exists color text;
