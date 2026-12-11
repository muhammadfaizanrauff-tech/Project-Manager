-- schema-v24.sql
--
-- Hotfix for schema-v23.sql: adding/editing a task failed with "infinite
-- recursion detected in policy for relation tasks", and everything that
-- reads tasks got noticeably slower.
--
-- Cause, both symptoms, one mistake: schema-v23.sql checked task_assignees
-- from inside policies with plain inline subqueries instead of going through
-- security definer functions, which is how every other cross-table RLS check
-- in this schema avoids exactly this (can_view_task, can_access_project,
-- can_see_all_tasks -- see CLAUDE.md).
--
--  * The loop: task_assignees_write was one "for all" policy, and "for all"
--    covers SELECT. Its condition selected from public.tasks, while
--    tasks_select/tasks_update now selected from task_assignees -- so reading
--    tasks evaluated task_assignees' policy, which read tasks, which
--    evaluated task_assignees' policy, forever.
--  * The slowness: even without the loop, "exists (select ... from
--    task_assignees)" inside tasks_select makes every scanned task row
--    evaluate task_assignees' own RLS, which calls can_view_task(), which
--    goes back to tasks for more lookups. Per row.
--
-- Fix: two small security definer functions, so both checks run as the
-- function owner and never re-enter another table's policies.
--
-- Idempotent -- safe to re-run.

-- ── 1. The two helpers ──────────────────────────────────────────────────
-- "Is the signed-in user one of this task's assignees?" — replaces the
-- inline subquery in the tasks policies below.
create or replace function public.is_task_assignee(tid uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.task_assignees ta
     where ta.task_id = tid and ta.user_id = auth.uid()
  );
$$;

-- task_id -> project_id -> can_access_project, all inside one definer
-- function, so the lookup never re-triggers tasks' own RLS.
create or replace function public.can_access_task(tid uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.tasks t
     where t.id = tid and public.can_access_project(t.project_id)
  );
$$;

-- ── 2. task_assignees policies, through the helper ──────────────────────
-- Split per command: the old single "for all" policy also applied to SELECT,
-- which is half of what made the loop.
drop policy if exists "task_assignees_write" on public.task_assignees;
drop policy if exists "task_assignees_insert" on public.task_assignees;
drop policy if exists "task_assignees_update" on public.task_assignees;
drop policy if exists "task_assignees_delete" on public.task_assignees;

create policy "task_assignees_insert" on public.task_assignees
  for insert with check (public.can_access_task(task_id));
create policy "task_assignees_update" on public.task_assignees
  for update using (public.can_access_task(task_id)) with check (public.can_access_task(task_id));
create policy "task_assignees_delete" on public.task_assignees
  for delete using (public.can_access_task(task_id));

-- task_assignees_select (schema-v23.sql) is untouched: it already went
-- through can_view_task(), itself security definer, so it was never part of
-- the loop.

-- ── 3. tasks policies and can_view_task, through the helper ─────────────
-- Same visibility rule as schema-v23.sql, one function call instead of a
-- correlated subquery that dragged another table's RLS in with it.
create or replace function public.can_view_task(tid uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1
      from public.tasks t
     where t.id = tid
       and (
         public.can_see_all_tasks(t.project_id)
         or t.assignee_id = auth.uid()
         or t.created_by = auth.uid()
         or public.is_task_assignee(t.id)
       )
  );
$$;

drop policy if exists "tasks_select" on public.tasks;
create policy "tasks_select" on public.tasks
  for select using (
    public.can_see_all_tasks(project_id)
    or assignee_id = auth.uid()
    or created_by = auth.uid()
    or public.is_task_assignee(tasks.id)
  );

drop policy if exists "tasks_update" on public.tasks;
create policy "tasks_update" on public.tasks
  for update using (
    public.can_see_all_tasks(project_id)
    or assignee_id = auth.uid()
    or created_by = auth.uid()
    or public.is_task_assignee(tasks.id)
  );

-- ── 4. The index the new lookups want ───────────────────────────────────
-- The primary key already covers task_id; this is for the other direction,
-- "which tasks is this person on", which is_task_assignee and the dashboard
-- both ask.
create index if not exists task_assignees_user_idx on public.task_assignees (user_id);
