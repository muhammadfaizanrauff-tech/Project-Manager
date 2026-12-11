-- schema-v23.sql
--
-- Three things the user asked for together: a sub-assignment assignable to
-- anybody in its organization, a category assignable to one person, and a
-- task assignable to *multiple* people — all picked from the organization,
-- not just whoever already happens to be staffed on the project. The part
-- that ties them together: picking someone who isn't on the project yet has
-- to actually grant them access, or "assigned" would mean nothing for them.
-- That grant (an insert into project_members) happens in the app layer
-- (src/lib/project-access.ts), not here — this file only adds the columns/
-- table being assigned to, and widens task visibility to match the new
-- task_assignees table so a newly-added collaborator can act on their task
-- immediately, belt-and-suspenders alongside that access grant.
--
-- Idempotent — safe to re-run.

alter table public.sub_projects add column if not exists assigned_to uuid references public.profiles(id) on delete set null;
alter table public.categories add column if not exists assigned_to uuid references public.profiles(id) on delete set null;

-- ── Multi-assignee tasks ─────────────────────────────────────────────────
-- tasks.assignee_id stays as the single "primary assignee" column — every
-- existing single-assignee code path (dashboard workload, recurrence,
-- due-date reminders, email template vars) keeps reading it unchanged. This
-- table is the real, multi-person source of truth for the UI and for who
-- gets notified; the app layer keeps assignee_id in sync as the first
-- person in the list.
create table if not exists public.task_assignees (
  task_id    uuid not null references public.tasks(id) on delete cascade,
  user_id    uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (task_id, user_id)
);
alter table public.task_assignees enable row level security;

drop policy if exists "task_assignees_select" on public.task_assignees;
create policy "task_assignees_select" on public.task_assignees
  for select using (public.can_view_task(task_id));
drop policy if exists "task_assignees_write" on public.task_assignees;
create policy "task_assignees_write" on public.task_assignees
  for all using (
    exists (select 1 from public.tasks t where t.id = task_id and public.can_access_project(t.project_id))
  )
  with check (
    exists (select 1 from public.tasks t where t.id = task_id and public.can_access_project(t.project_id))
  );

-- Every task that already has a single assignee shows that person in the
-- new multi-assignee list too, with zero behavior change for existing tasks.
insert into public.task_assignees (task_id, user_id)
select id, assignee_id from public.tasks
where assignee_id is not null
on conflict do nothing;

-- ── Widen task visibility to the new table (schema-v12.sql's shape) ──────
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
         or exists (select 1 from public.task_assignees ta where ta.task_id = t.id and ta.user_id = auth.uid())
       )
  );
$$;

drop policy if exists "tasks_select" on public.tasks;
create policy "tasks_select" on public.tasks
  for select using (
    public.can_see_all_tasks(project_id)
    or assignee_id = auth.uid()
    or created_by = auth.uid()
    or exists (select 1 from public.task_assignees ta where ta.task_id = tasks.id and ta.user_id = auth.uid())
  );

drop policy if exists "tasks_update" on public.tasks;
create policy "tasks_update" on public.tasks
  for update using (
    public.can_see_all_tasks(project_id)
    or assignee_id = auth.uid()
    or created_by = auth.uid()
    or exists (select 1 from public.task_assignees ta where ta.task_id = tasks.id and ta.user_id = auth.uid())
  );

-- Left alone on purpose: tasks_insert/tasks_delete, and every comments/
-- subtasks/task_dependencies/etc. policy — they all already key off
-- can_view_task(), which was just widened above, so they inherit this for
-- free with no redefinition needed.
