-- schema-v27.sql
--
-- Performance indexes for common query patterns identified during the
-- performance audit. All idempotent — safe to re-run.
--
-- Run in Supabase: Dashboard -> SQL Editor -> New query -> paste -> Run.
-- Rollback: DROP INDEX IF EXISTS <name>; for each index below.

-- ── Task queries ────────────────────────────────────────────────────────
-- getProjectWorkspaceData: tasks by project, ordered by position
create index if not exists tasks_project_position_idx
  on public.tasks (project_id, position);

-- Dashboard: tasks by status (for done/overdue aggregation)
create index if not exists tasks_project_status_idx
  on public.tasks (project_id, status_id);

-- Dashboard: tasks by assignee (workload queries)
create index if not exists tasks_assignee_idx
  on public.tasks (assignee_id) where assignee_id is not null;

-- Due date queries (reminders, overdue checks)
create index if not exists tasks_due_date_idx
  on public.tasks (due_date) where due_date is not null;

-- Task category grouping
create index if not exists tasks_category_position_idx
  on public.tasks (category_id, position);

-- ── Comment counts ──────────────────────────────────────────────────────
-- Counting comments per task (the most frequent comment query)
create index if not exists comments_task_idx
  on public.comments (task_id);

-- ── Project membership ─────────────────────────────────────────────────
-- listProjects: member counts per project
create index if not exists project_members_project_idx
  on public.project_members (project_id);

-- project_managers lookups by project
create index if not exists project_managers_project_idx
  on public.project_managers (project_id);

-- project_managers lookups by user (isAccessible check)
create index if not exists project_managers_user_idx
  on public.project_managers (user_id);

-- project_members lookups by user
create index if not exists project_members_user_idx
  on public.project_members (user_id);

-- ── Notifications ──────────────────────────────────────────────────────
-- Unread notification count (layout query on every page load)
create index if not exists notifications_user_unread_idx
  on public.notifications (user_id)
  where read_at is null;

-- ── Favorites ──────────────────────────────────────────────────────────
-- Favorites lookup by user (layout query)
create index if not exists favorites_user_idx
  on public.favorites (user_id);

-- ── Categories ─────────────────────────────────────────────────────────
-- Category listing by project
create index if not exists categories_project_position_idx
  on public.categories (project_id, position);

-- ── Sub-projects ───────────────────────────────────────────────────────
create index if not exists sub_projects_project_position_idx
  on public.sub_projects (project_id, position);

-- ── Task assignees (multi-assign) ──────────────────────────────────────
create index if not exists task_assignees_task_idx
  on public.task_assignees (task_id);

-- ── Labels ─────────────────────────────────────────────────────────────
create index if not exists labels_project_idx
  on public.labels (project_id);

-- ── Subtasks / checklist ───────────────────────────────────────────────
create index if not exists subtasks_task_idx
  on public.subtasks (task_id);

-- ── Dependencies ───────────────────────────────────────────────────────
create index if not exists task_dependencies_task_idx
  on public.task_dependencies (task_id);

create index if not exists task_dependencies_depends_idx
  on public.task_dependencies (depends_on_task_id);

-- ── Time logs ──────────────────────────────────────────────────────────
create index if not exists time_logs_task_idx
  on public.time_logs (task_id);

-- ── Scheduled emails ───────────────────────────────────────────────────
-- The cron job queries by send_at and sent status
create index if not exists scheduled_emails_pending_idx
  on public.scheduled_emails (send_at)
  where sent_at is null;
