-- ═══════════════════════════════════════════════════════════════════════
-- Project Manager — FULL SCHEMA (schema.sql + schema-v2.sql + schema-catch-up.sql)
--
-- Paste this ONCE in Supabase: Dashboard → SQL Editor → New query → Run.
-- Everything is idempotent — safe to re-run on a database that already has
-- some or all of it applied.
-- ═══════════════════════════════════════════════════════════════════════


-- ═════════════════════════════════════════════════════════════════════
-- PART 1: schema.sql — base tables, functions, triggers, RLS, seed data
-- ═════════════════════════════════════════════════════════════════════

create extension if not exists "pgcrypto";

-- ── Types ─────────────────────────────────────────────────────────────────
do $$ begin
  create type public.app_role as enum ('admin', 'manager', 'member');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.task_priority as enum ('high', 'medium', 'low');
exception when duplicate_object then null; end $$;

-- ── Tables ────────────────────────────────────────────────────────────────
create table if not exists public.profiles (
  id          uuid primary key references auth.users(id) on delete cascade,
  full_name   text,
  role        public.app_role not null default 'member',
  avatar_url  text,
  theme       text not null default 'light',
  created_at  timestamptz not null default now()
);

create table if not exists public.credentials (
  user_id            uuid primary key references public.profiles(id) on delete cascade,
  encrypted_password text not null,
  updated_at         timestamptz not null default now()
);

create table if not exists public.projects (
  id          uuid primary key default gen_random_uuid(),
  name        text not null,
  logo_url    text,
  manager_id  uuid references public.profiles(id),
  created_by  uuid references public.profiles(id),
  start_date  date not null default current_date,
  end_date    date,
  created_at  timestamptz not null default now()
);

create table if not exists public.project_members (
  project_id  uuid references public.projects(id) on delete cascade,
  user_id     uuid references public.profiles(id) on delete cascade,
  primary key (project_id, user_id)
);

create table if not exists public.categories (
  id          uuid primary key default gen_random_uuid(),
  project_id  uuid not null references public.projects(id) on delete cascade,
  name        text not null,
  position    int not null default 0,
  created_at  timestamptz not null default now()
);

create table if not exists public.statuses (
  id        uuid primary key default gen_random_uuid(),
  label     text not null unique,
  color     text not null,
  position  int not null default 0
);

create table if not exists public.tasks (
  id           uuid primary key default gen_random_uuid(),
  project_id   uuid not null references public.projects(id) on delete cascade,
  category_id  uuid references public.categories(id) on delete set null,
  serial_no    int not null,
  name         text not null,
  description  text,
  priority     public.task_priority not null default 'medium',
  status_id    uuid references public.statuses(id),
  due_date     date,
  assignee_id  uuid references public.profiles(id),
  position     int not null default 0,
  created_by   uuid references public.profiles(id),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

create table if not exists public.comments (
  id          uuid primary key default gen_random_uuid(),
  task_id     uuid not null references public.tasks(id) on delete cascade,
  author_id   uuid references public.profiles(id),
  body        text not null,
  created_at  timestamptz not null default now()
);

create table if not exists public.meeting_links (
  id          uuid primary key default gen_random_uuid(),
  project_id  uuid references public.projects(id) on delete cascade,
  label       text not null,
  url         text not null,
  created_by  uuid references public.profiles(id),
  created_at  timestamptz not null default now()
);

-- ── Helper functions ──────────────────────────────────────────────────────
create or replace function public.current_role()
returns public.app_role language sql stable security definer set search_path = public as $$
  select role from public.profiles where id = auth.uid();
$$;

create or replace function public.is_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select public.current_role() = 'admin';
$$;

create or replace function public.is_manager()
returns boolean language sql stable security definer set search_path = public as $$
  select public.current_role() = 'manager';
$$;

create or replace function public.can_access_project(pid uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.is_admin()
    or exists (select 1 from public.projects p where p.id = pid and p.manager_id = auth.uid())
    or exists (select 1 from public.projects p where p.id = pid and p.created_by = auth.uid())
    or exists (select 1 from public.project_members pm where pm.project_id = pid and pm.user_id = auth.uid());
$$;

create or replace function public.can_manage_project(pid uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.is_admin()
    or (public.is_manager() and exists (
      select 1 from public.projects p
      where p.id = pid and (p.manager_id = auth.uid() or p.created_by = auth.uid())
    ));
$$;

-- ── Triggers ──────────────────────────────────────────────────────────────
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, full_name, role)
  values (
    new.id,
    new.raw_user_meta_data->>'full_name',
    coalesce(new.raw_user_meta_data->>'role', 'member')::public.app_role
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute procedure public.handle_new_user();

create or replace function public.set_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists tasks_set_updated_at on public.tasks;
create trigger tasks_set_updated_at
  before update on public.tasks
  for each row execute procedure public.set_updated_at();

create or replace function public.set_task_serial()
returns trigger language plpgsql as $$
begin
  if new.serial_no is null then
    select coalesce(max(serial_no), 0) + 1 into new.serial_no
    from public.tasks where project_id = new.project_id;
  end if;
  return new;
end;
$$;

drop trigger if exists tasks_set_serial on public.tasks;
create trigger tasks_set_serial
  before insert on public.tasks
  for each row execute procedure public.set_task_serial();

-- ── Row-Level Security ────────────────────────────────────────────────────
alter table public.profiles enable row level security;
alter table public.credentials enable row level security;
alter table public.projects enable row level security;
alter table public.project_members enable row level security;
alter table public.categories enable row level security;
alter table public.statuses enable row level security;
alter table public.tasks enable row level security;
alter table public.comments enable row level security;
alter table public.meeting_links enable row level security;

drop policy if exists "profiles_select_all_authenticated" on public.profiles;
create policy "profiles_select_all_authenticated" on public.profiles
  for select using (auth.uid() is not null);

drop policy if exists "profiles_update_self" on public.profiles;
create policy "profiles_update_self" on public.profiles
  for update using (auth.uid() = id);

drop policy if exists "profiles_update_admin" on public.profiles;
create policy "profiles_update_admin" on public.profiles
  for update using (public.is_admin());

drop policy if exists "profiles_delete_admin" on public.profiles;
create policy "profiles_delete_admin" on public.profiles
  for delete using (public.is_admin());

drop policy if exists "credentials_select_admin" on public.credentials;
create policy "credentials_select_admin" on public.credentials
  for select using (public.is_admin());

drop policy if exists "projects_select" on public.projects;
create policy "projects_select" on public.projects
  for select using (public.can_access_project(id));

drop policy if exists "projects_insert" on public.projects;
create policy "projects_insert" on public.projects
  for insert with check (public.is_admin() or public.is_manager());

drop policy if exists "projects_update" on public.projects;
create policy "projects_update" on public.projects
  for update using (public.can_manage_project(id));

drop policy if exists "projects_delete" on public.projects;
create policy "projects_delete" on public.projects
  for delete using (public.can_manage_project(id));

drop policy if exists "project_members_select" on public.project_members;
create policy "project_members_select" on public.project_members
  for select using (public.can_access_project(project_id));

drop policy if exists "project_members_insert" on public.project_members;
create policy "project_members_insert" on public.project_members
  for insert with check (public.can_manage_project(project_id));

drop policy if exists "project_members_delete" on public.project_members;
create policy "project_members_delete" on public.project_members
  for delete using (public.can_manage_project(project_id));

drop policy if exists "categories_select" on public.categories;
create policy "categories_select" on public.categories
  for select using (public.can_access_project(project_id));

drop policy if exists "categories_insert" on public.categories;
create policy "categories_insert" on public.categories
  for insert with check (public.can_access_project(project_id));

drop policy if exists "categories_update" on public.categories;
create policy "categories_update" on public.categories
  for update using (public.can_manage_project(project_id));

drop policy if exists "categories_delete" on public.categories;
create policy "categories_delete" on public.categories
  for delete using (public.can_manage_project(project_id));

drop policy if exists "statuses_select" on public.statuses;
create policy "statuses_select" on public.statuses
  for select using (auth.uid() is not null);

drop policy if exists "statuses_write_admin" on public.statuses;
create policy "statuses_write_admin" on public.statuses
  for all using (public.is_admin()) with check (public.is_admin());

drop policy if exists "tasks_select" on public.tasks;
create policy "tasks_select" on public.tasks
  for select using (public.can_access_project(project_id));

drop policy if exists "tasks_insert" on public.tasks;
create policy "tasks_insert" on public.tasks
  for insert with check (public.can_access_project(project_id));

drop policy if exists "tasks_update" on public.tasks;
create policy "tasks_update" on public.tasks
  for update using (public.can_access_project(project_id));

drop policy if exists "tasks_delete" on public.tasks;
create policy "tasks_delete" on public.tasks
  for delete using (public.can_manage_project(project_id));

drop policy if exists "comments_select" on public.comments;
create policy "comments_select" on public.comments
  for select using (
    exists (select 1 from public.tasks t where t.id = task_id and public.can_access_project(t.project_id))
  );

drop policy if exists "comments_insert" on public.comments;
create policy "comments_insert" on public.comments
  for insert with check (
    exists (select 1 from public.tasks t where t.id = task_id and public.can_access_project(t.project_id))
  );

drop policy if exists "comments_delete" on public.comments;
create policy "comments_delete" on public.comments
  for delete using (
    exists (select 1 from public.tasks t where t.id = task_id and public.can_manage_project(t.project_id))
  );

drop policy if exists "meeting_links_select" on public.meeting_links;
create policy "meeting_links_select" on public.meeting_links
  for select using (project_id is null or public.can_access_project(project_id));

drop policy if exists "meeting_links_write" on public.meeting_links;
create policy "meeting_links_write" on public.meeting_links
  for all using (
    (project_id is null and (public.is_admin() or public.is_manager()))
    or (project_id is not null and public.can_manage_project(project_id))
  )
  with check (
    (project_id is null and (public.is_admin() or public.is_manager()))
    or (project_id is not null and public.can_manage_project(project_id))
  );

-- ── Realtime ──────────────────────────────────────────────────────────────
do $$ begin
  alter publication supabase_realtime add table public.tasks;
exception when duplicate_object then null; end $$;

do $$ begin
  alter publication supabase_realtime add table public.categories;
exception when duplicate_object then null; end $$;

do $$ begin
  alter publication supabase_realtime add table public.comments;
exception when duplicate_object then null; end $$;

-- ── Seed default statuses ─────────────────────────────────────────────────
insert into public.statuses (label, color, position) values
  ('Not Started', '#64748b', 0),
  ('Started', '#0ea5e9', 1),
  ('In Progress', '#6366f1', 2),
  ('Pending', '#f59e0b', 3),
  ('Pending Approval', '#eab308', 4),
  ('Waiting for Feedback', '#a855f7', 5),
  ('Feedback Asked', '#ec4899', 6),
  ('Done', '#16a34a', 7)
on conflict (label) do nothing;


-- ═════════════════════════════════════════════════════════════════════
-- PART 2: schema-v2.sql — subtasks, time logs, labels, dependencies,
--         recurrence, activity log, favorites, notifications
-- ═════════════════════════════════════════════════════════════════════

alter table public.tasks add column if not exists estimate_minutes int;
alter table public.tasks add column if not exists recurrence text not null default 'none';
alter table public.tasks add column if not exists recurrence_parent_id uuid references public.tasks(id) on delete set null;

do $$ begin
  alter table public.tasks add constraint tasks_recurrence_check
    check (recurrence in ('none', 'daily', 'weekly', 'monthly'));
exception when duplicate_object then null; end $$;

create table if not exists public.subtasks (
  id          uuid primary key default gen_random_uuid(),
  task_id     uuid not null references public.tasks(id) on delete cascade,
  name        text not null,
  is_done     boolean not null default false,
  position    int not null default 0,
  created_at  timestamptz not null default now()
);

create table if not exists public.task_dependencies (
  task_id             uuid not null references public.tasks(id) on delete cascade,
  depends_on_task_id  uuid not null references public.tasks(id) on delete cascade,
  created_at          timestamptz not null default now(),
  primary key (task_id, depends_on_task_id),
  check (task_id <> depends_on_task_id)
);

create table if not exists public.labels (
  id          uuid primary key default gen_random_uuid(),
  project_id  uuid not null references public.projects(id) on delete cascade,
  name        text not null,
  color       text not null,
  created_at  timestamptz not null default now()
);

create table if not exists public.task_labels (
  task_id   uuid not null references public.tasks(id) on delete cascade,
  label_id  uuid not null references public.labels(id) on delete cascade,
  primary key (task_id, label_id)
);

create table if not exists public.time_logs (
  id          uuid primary key default gen_random_uuid(),
  task_id     uuid not null references public.tasks(id) on delete cascade,
  user_id     uuid references public.profiles(id),
  minutes     int not null check (minutes > 0),
  note        text,
  logged_at   timestamptz not null default now()
);

create table if not exists public.activity_log (
  id          uuid primary key default gen_random_uuid(),
  task_id     uuid not null references public.tasks(id) on delete cascade,
  actor_id    uuid references public.profiles(id),
  action      text not null,
  meta        jsonb,
  created_at  timestamptz not null default now()
);

create table if not exists public.favorites (
  user_id     uuid not null references public.profiles(id) on delete cascade,
  project_id  uuid not null references public.projects(id) on delete cascade,
  created_at  timestamptz not null default now(),
  primary key (user_id, project_id)
);

create table if not exists public.notifications (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references public.profiles(id) on delete cascade,
  type        text not null,
  title       text not null,
  body        text,
  link        text,
  read_at     timestamptz,
  created_at  timestamptz not null default now()
);

create or replace function public.task_project_id(tid uuid)
returns uuid language sql stable security definer set search_path = public as $$
  select project_id from public.tasks where id = tid;
$$;

alter table public.subtasks enable row level security;
alter table public.task_dependencies enable row level security;
alter table public.labels enable row level security;
alter table public.task_labels enable row level security;
alter table public.time_logs enable row level security;
alter table public.activity_log enable row level security;
alter table public.favorites enable row level security;
alter table public.notifications enable row level security;

drop policy if exists "subtasks_select" on public.subtasks;
create policy "subtasks_select" on public.subtasks
  for select using (public.can_access_project(public.task_project_id(task_id)));
drop policy if exists "subtasks_insert" on public.subtasks;
create policy "subtasks_insert" on public.subtasks
  for insert with check (public.can_access_project(public.task_project_id(task_id)));
drop policy if exists "subtasks_update" on public.subtasks;
create policy "subtasks_update" on public.subtasks
  for update using (public.can_access_project(public.task_project_id(task_id)));
drop policy if exists "subtasks_delete" on public.subtasks;
create policy "subtasks_delete" on public.subtasks
  for delete using (public.can_access_project(public.task_project_id(task_id)));

drop policy if exists "task_dependencies_select" on public.task_dependencies;
create policy "task_dependencies_select" on public.task_dependencies
  for select using (public.can_access_project(public.task_project_id(task_id)));
drop policy if exists "task_dependencies_insert" on public.task_dependencies;
create policy "task_dependencies_insert" on public.task_dependencies
  for insert with check (public.can_access_project(public.task_project_id(task_id)));
drop policy if exists "task_dependencies_delete" on public.task_dependencies;
create policy "task_dependencies_delete" on public.task_dependencies
  for delete using (public.can_access_project(public.task_project_id(task_id)));

drop policy if exists "labels_select" on public.labels;
create policy "labels_select" on public.labels
  for select using (public.can_access_project(project_id));
drop policy if exists "labels_insert" on public.labels;
create policy "labels_insert" on public.labels
  for insert with check (public.can_access_project(project_id));
drop policy if exists "labels_delete" on public.labels;
create policy "labels_delete" on public.labels
  for delete using (public.can_manage_project(project_id));

drop policy if exists "task_labels_select" on public.task_labels;
create policy "task_labels_select" on public.task_labels
  for select using (public.can_access_project(public.task_project_id(task_id)));
drop policy if exists "task_labels_insert" on public.task_labels;
create policy "task_labels_insert" on public.task_labels
  for insert with check (public.can_access_project(public.task_project_id(task_id)));
drop policy if exists "task_labels_delete" on public.task_labels;
create policy "task_labels_delete" on public.task_labels
  for delete using (public.can_access_project(public.task_project_id(task_id)));

drop policy if exists "time_logs_select" on public.time_logs;
create policy "time_logs_select" on public.time_logs
  for select using (public.can_access_project(public.task_project_id(task_id)));
drop policy if exists "time_logs_insert" on public.time_logs;
create policy "time_logs_insert" on public.time_logs
  for insert with check (public.can_access_project(public.task_project_id(task_id)));
drop policy if exists "time_logs_delete" on public.time_logs;
create policy "time_logs_delete" on public.time_logs
  for delete using (user_id = auth.uid() or public.can_manage_project(public.task_project_id(task_id)));

drop policy if exists "activity_log_select" on public.activity_log;
create policy "activity_log_select" on public.activity_log
  for select using (public.can_access_project(public.task_project_id(task_id)));
drop policy if exists "activity_log_insert" on public.activity_log;
create policy "activity_log_insert" on public.activity_log
  for insert with check (public.can_access_project(public.task_project_id(task_id)));

drop policy if exists "favorites_all_own" on public.favorites;
create policy "favorites_all_own" on public.favorites
  for all using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists "notifications_select_own" on public.notifications;
create policy "notifications_select_own" on public.notifications
  for select using (user_id = auth.uid());
drop policy if exists "notifications_update_own" on public.notifications;
create policy "notifications_update_own" on public.notifications
  for update using (user_id = auth.uid());
drop policy if exists "notifications_insert_authenticated" on public.notifications;
create policy "notifications_insert_authenticated" on public.notifications
  for insert with check (auth.uid() is not null);

do $$ begin
  alter publication supabase_realtime add table public.notifications;
exception when duplicate_object then null; end $$;

do $$ begin
  alter publication supabase_realtime add table public.subtasks;
exception when duplicate_object then null; end $$;


-- ═════════════════════════════════════════════════════════════════════
-- PART 3: schema-catch-up.sql (v3 through v27)
-- Everything below is the full contents of schema-catch-up.sql.
-- ═════════════════════════════════════════════════════════════════════

-- (v3 through v27 follow, all idempotent)



-- ─────────────────────────────────────────────────────────────────────
-- schema-v3.sql
-- ─────────────────────────────────────────────────────────────────────

-- Project Manager — schema addition for delete requests. Members can't
-- delete tasks directly; instead they submit a request that an Admin
-- reviews and approves/rejects from Settings → Delete Requests.
-- Idempotent — safe to re-run.
-- Run in Supabase: Dashboard → SQL Editor → New query → paste → Run.

create table if not exists public.delete_requests (
  id           uuid primary key default gen_random_uuid(),
  task_id      uuid references public.tasks(id) on delete set null,
  project_id   uuid not null references public.projects(id) on delete cascade,
  requested_by uuid references public.profiles(id) on delete set null,
  task_name    text not null,
  status       text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  created_at   timestamptz not null default now(),
  resolved_at  timestamptz
);

alter table public.delete_requests enable row level security;

drop policy if exists "delete_requests_select" on public.delete_requests;
create policy "delete_requests_select" on public.delete_requests
  for select using (public.is_admin() or requested_by = auth.uid());

drop policy if exists "delete_requests_insert" on public.delete_requests;
create policy "delete_requests_insert" on public.delete_requests
  for insert with check (public.can_access_project(project_id));

drop policy if exists "delete_requests_update" on public.delete_requests;
create policy "delete_requests_update" on public.delete_requests
  for update using (public.is_admin());

do $$ begin
  alter publication supabase_realtime add table public.delete_requests;
exception when duplicate_object then null; end $$;


-- ─────────────────────────────────────────────────────────────────────
-- schema-v4.sql
-- ─────────────────────────────────────────────────────────────────────

-- Project Manager — schema additions for cross-manager read-only visibility and
-- an impersonation audit trail. Idempotent — safe to re-run.
-- Run in Supabase: Dashboard → SQL Editor → New query → paste → Run.

-- ── Managers can view (read-only) other managers' projects/tasks/comments ──
-- The Admin's own personally-managed projects stay invisible to managers —
-- this is keyed off the *project's assigned manager's role*, not a separate
-- "private" flag, so nothing needs backfilling on existing rows.
create or replace function public.can_view_project(pid uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.can_access_project(pid)
    or (
      public.is_manager()
      and exists (
        select 1 from public.projects p
        join public.profiles mgr on mgr.id = p.manager_id
        where p.id = pid and mgr.role = 'manager'
      )
    );
$$;

drop policy if exists "projects_select" on public.projects;
create policy "projects_select" on public.projects
  for select using (public.can_view_project(id));

drop policy if exists "project_members_select" on public.project_members;
create policy "project_members_select" on public.project_members
  for select using (public.can_view_project(project_id));

drop policy if exists "categories_select" on public.categories;
create policy "categories_select" on public.categories
  for select using (public.can_view_project(project_id));

drop policy if exists "tasks_select" on public.tasks;
create policy "tasks_select" on public.tasks
  for select using (public.can_view_project(project_id));

drop policy if exists "comments_select" on public.comments;
create policy "comments_select" on public.comments
  for select using (
    exists (select 1 from public.tasks t where t.id = task_id and public.can_view_project(t.project_id))
  );

-- The one write action a cross-viewing manager gets: feedback comments.
drop policy if exists "comments_insert" on public.comments;
create policy "comments_insert" on public.comments
  for insert with check (
    exists (select 1 from public.tasks t where t.id = task_id and public.can_view_project(t.project_id))
  );

-- Every other write policy (projects/tasks/categories/project_members
-- insert/update/delete) is intentionally left on can_access_project /
-- can_manage_project — unchanged — so this really is read-only.

-- ── Impersonation audit trail ───────────────────────────────────────────
-- "Switch to" (src/app/(app)/impersonate-actions.ts) logs into here so
-- there's a record of who acted as whom and when, given how much trust
-- full act-as impersonation carries. Admin-only visibility; no UI reads
-- this yet, it's just captured in case it's ever needed.
create table if not exists public.impersonation_log (
  id          uuid primary key default gen_random_uuid(),
  actor_id    uuid references public.profiles(id) on delete set null,
  target_id   uuid references public.profiles(id) on delete set null,
  started_at  timestamptz not null default now(),
  ended_at    timestamptz
);

alter table public.impersonation_log enable row level security;

drop policy if exists "impersonation_log_select_admin" on public.impersonation_log;
create policy "impersonation_log_select_admin" on public.impersonation_log
  for select using (public.is_admin());

-- Written exclusively via the service-role client from impersonate-actions.ts
-- (which bypasses RLS after verifying the caller's role itself, same pattern
-- as every other service-role write in this codebase) — no insert/update
-- policy needed for anon/authenticated roles.


-- ─────────────────────────────────────────────────────────────────────
-- schema-v5.sql
-- ─────────────────────────────────────────────────────────────────────

-- Project Manager — two additions:
--   1. any user (including members) can create their own projects, and
--      whoever created a project owns it for permission purposes;
--   2. self-service password changes become requests an Admin approves.
-- Idempotent — safe to re-run.
-- Run in Supabase: Dashboard → SQL Editor → New query → paste → Run.

-- ── Who "owns" a project ────────────────────────────────────────────────
-- The assigned manager if there is one, otherwise whoever created it. This
-- is what decides how much of a project other managers may see.
create or replace function public.project_owner_role(pid uuid)
returns public.app_role language sql stable security definer set search_path = public as $$
  select coalesce(
    (select pr.role from public.projects p
       join public.profiles pr on pr.id = p.manager_id
      where p.id = pid),
    (select pr.role from public.projects p
       join public.profiles pr on pr.id = p.created_by
      where p.id = pid)
  );
$$;

-- ── Any signed-in user may create a project ─────────────────────────────
drop policy if exists "projects_insert" on public.projects;
create policy "projects_insert" on public.projects
  for insert with check (auth.uid() is not null);

-- ── Ownership grants access, regardless of role ─────────────────────────
-- Adds two things to the previous definition:
--   1. the creator can work in their own project even if they're a member;
--   2. managers get full access to member-owned projects, matching the
--      "managers oversee users" rule (admin-owned projects stay private,
--      and other managers' projects stay read-only via can_view_project).
create or replace function public.can_access_project(pid uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.is_admin()
    or exists (select 1 from public.projects p where p.id = pid and p.manager_id = auth.uid())
    or exists (select 1 from public.projects p where p.id = pid and p.created_by = auth.uid())
    or exists (select 1 from public.project_members pm where pm.project_id = pid and pm.user_id = auth.uid())
    or (public.is_manager() and public.project_owner_role(pid) = 'member');
$$;

create or replace function public.can_manage_project(pid uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.is_admin()
    or exists (select 1 from public.projects p where p.id = pid and p.created_by = auth.uid())
    or (public.is_manager() and (
      exists (select 1 from public.projects p where p.id = pid and p.manager_id = auth.uid())
      or public.project_owner_role(pid) = 'member'
    ));
$$;

-- can_view_project (schema-v4.sql) is unchanged — it still layers read-only
-- cross-manager visibility on top of can_access_project. Every policy calls
-- these functions rather than inlining the logic, so redefining them here is
-- enough; no policies need rewriting.

-- ── Password change requests ────────────────────────────────────────────
-- A user setting their own password no longer applies it directly; it files
-- a request the Admin approves from Settings → Password Requests. The
-- proposed password is stored with the same AES-256-GCM encryption used by
-- public.credentials (src/lib/crypto.ts) so the Admin can review it before
-- approving and the approval can actually apply it.
create table if not exists public.password_change_requests (
  id                 uuid primary key default gen_random_uuid(),
  user_id            uuid not null references public.profiles(id) on delete cascade,
  encrypted_password text not null,
  status             text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  created_at         timestamptz not null default now(),
  resolved_at        timestamptz
);

alter table public.password_change_requests enable row level security;

-- Rows are written and resolved exclusively by server actions using the
-- service-role client (which encrypts/decrypts with the server-only key),
-- so only a read policy is needed here.
drop policy if exists "password_change_requests_select" on public.password_change_requests;
create policy "password_change_requests_select" on public.password_change_requests
  for select using (public.is_admin() or user_id = auth.uid());

do $$ begin
  alter publication supabase_realtime add table public.password_change_requests;
exception when duplicate_object then null; end $$;


-- ─────────────────────────────────────────────────────────────────────
-- schema-v6.sql
-- ─────────────────────────────────────────────────────────────────────

-- Project Manager — members add and edit freely; only Admins and Managers
-- delete. Idempotent — safe to re-run.
-- Run in Supabase: Dashboard → SQL Editor → New query → paste → Run.

-- schema-v5.sql let whoever created a project manage it, which also handed
-- members the ability to delete. Split those apart:
--   can_manage_project  → "may DELETE things here"  (Admins + Managers only)
--   can_edit_project    → "may CHANGE things here"  (+ the project's creator)
-- Members still route task deletions through delete_requests (schema-v3.sql).

create or replace function public.can_manage_project(pid uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.is_admin()
    or (public.is_manager() and (
      exists (
        select 1 from public.projects p
        where p.id = pid and (p.manager_id = auth.uid() or p.created_by = auth.uid())
      )
      or public.project_owner_role(pid) = 'member'
    ));
$$;

create or replace function public.can_edit_project(pid uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.can_manage_project(pid)
    or exists (select 1 from public.projects p where p.id = pid and p.created_by = auth.uid());
$$;

-- Categories: anyone who can work in the project may add and rename them.
-- (categories_insert already allows this; categories_delete stays
-- Admin/Manager-only via can_manage_project.)
drop policy if exists "categories_update" on public.categories;
create policy "categories_update" on public.categories
  for update using (public.can_access_project(project_id));

-- The project itself: its creator can rename/reschedule it, but projects_delete
-- stays on can_manage_project so they can't delete it.
drop policy if exists "projects_update" on public.projects;
create policy "projects_update" on public.projects
  for update using (public.can_edit_project(id));

-- Unchanged on purpose, so members can add and edit but never delete:
--   tasks_insert / tasks_update      → can_access_project  (add + edit)
--   tasks_delete                     → can_manage_project  (delete requests instead)
--   categories_delete                → can_manage_project
--   projects_delete                  → can_manage_project
--   project_members_insert/delete    → can_manage_project  (staffing is a
--                                      manager job; the UI never offers it
--                                      to members)


-- ─────────────────────────────────────────────────────────────────────
-- schema-v7.sql
-- ─────────────────────────────────────────────────────────────────────

-- Project Manager — delete requests can now cover whole projects, not just
-- tasks. Idempotent — safe to re-run.
-- Run in Supabase: Dashboard → SQL Editor → New query → paste → Run.

-- delete_requests (schema-v3.sql) was task-only. `kind` tells the two apart:
--   'task'    → task_id points at the task to delete
--   'project' → task_id is null; project_id IS the target
-- Existing rows are all task requests, hence the default.
alter table public.delete_requests
  add column if not exists kind text not null default 'task';

do $$ begin
  alter table public.delete_requests
    add constraint delete_requests_kind_check check (kind in ('task', 'project'));
exception when duplicate_object then null; end $$;

-- task_name doubles as the display label for both kinds — it holds the
-- project's name on a 'project' request. It's captured at request time on
-- purpose, so Settings can still say what was deleted after the row it
-- pointed at is gone.
comment on column public.delete_requests.task_name is
  'Display name of whatever is being deleted: the task name, or the project name when kind = ''project''.';

-- Members can't delete a project directly (projects_delete stays on
-- can_manage_project, per schema-v6.sql) but they can ask. The existing
-- delete_requests_insert policy already allows anyone with project access to
-- file a request, so nothing further is needed here.


-- ─────────────────────────────────────────────────────────────────────
-- schema-v8.sql
-- ─────────────────────────────────────────────────────────────────────

-- Project Manager — fix: non-admins couldn't create projects.
-- Idempotent — safe to re-run.
-- Run in Supabase: Dashboard → SQL Editor → New query → paste → Run.

-- The bug: projects_select called can_view_project(id), which looks the row up
-- *in public.projects*. During `insert ... returning` (what the app does to get
-- the new project's id) that self-lookup runs under the statement's snapshot,
-- taken before the row existed — so every check inside returned false and
-- Postgres rejected the row with 42501. Admins never noticed because
-- is_admin() short-circuits before any lookup happens.
--
-- The fix: projects_select now reads the row's own columns (created_by,
-- manager_id) instead of re-querying the table, so there's nothing to be
-- invisible. can_view_project stays as-is for every *other* table's policies,
-- where it inspects an already-committed project row and works correctly.

-- Resolves a project's owning role from ids passed in, rather than from a
-- project id — no lookup in public.projects, so it's snapshot-safe. Security
-- definer keeps it out of profiles' own RLS.
create or replace function public.owner_role_of(p_manager uuid, p_creator uuid)
returns public.app_role language sql stable security definer set search_path = public as $$
  select coalesce(
    (select pr.role from public.profiles pr where pr.id = p_manager),
    (select pr.role from public.profiles pr where pr.id = p_creator)
  );
$$;

drop policy if exists "projects_select" on public.projects;
create policy "projects_select" on public.projects
  for select using (
    public.is_admin()
    or created_by = auth.uid()
    or manager_id = auth.uid()
    or exists (
      select 1 from public.project_members pm
      where pm.project_id = projects.id and pm.user_id = auth.uid()
    )
    -- Managers see everything that isn't the Admin's own: member-owned
    -- projects in full, other managers' read-only (writes stay blocked by the
    -- update/delete policies, which are unchanged).
    or (
      public.is_manager()
      and public.owner_role_of(projects.manager_id, projects.created_by) is distinct from 'admin'
    )
  );


-- ─────────────────────────────────────────────────────────────────────
-- schema-v9.sql
-- ─────────────────────────────────────────────────────────────────────

-- Project Manager — a project can have several managers, not just one.
-- Idempotent — safe to re-run.
-- Run in Supabase: Dashboard → SQL Editor → New query → paste → Run.

-- public.project_managers becomes the source of truth for who manages a
-- project. projects.manager_id is kept and written as the *first* manager, so
-- an older deployment that still selects it keeps working during a rollout —
-- nothing reads it for permission decisions any more.
create table if not exists public.project_managers (
  project_id uuid not null references public.projects(id) on delete cascade,
  user_id    uuid not null references public.profiles(id) on delete cascade,
  primary key (project_id, user_id)
);

-- Carry every existing single manager across.
insert into public.project_managers (project_id, user_id)
select id, manager_id from public.projects where manager_id is not null
on conflict do nothing;

alter table public.project_managers enable row level security;

-- security definer, so calling it from a policy doesn't re-enter RLS.
create or replace function public.is_project_manager(pid uuid, uid uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.project_managers m
    where m.project_id = pid and m.user_id = uid
  );
$$;

-- The owning role of a project: the most privileged of its assigned managers,
-- falling back to whoever created it. app_role is declared admin < manager <
-- member, so min() picks the most privileged. Takes the creator id rather than
-- looking it up, so it stays safe to call while a project row is being
-- inserted (see schema-v8.sql for why that matters).
create or replace function public.owner_role_of_project(pid uuid, p_creator uuid)
returns public.app_role language sql stable security definer set search_path = public as $$
  select coalesce(
    (
      select min(pr.role)
      from public.project_managers m
      join public.profiles pr on pr.id = m.user_id
      where m.project_id = pid
    ),
    (select pr.role from public.profiles pr where pr.id = p_creator)
  );
$$;

create or replace function public.project_owner_role(pid uuid)
returns public.app_role language sql stable security definer set search_path = public as $$
  select public.owner_role_of_project(
    pid,
    (select p.created_by from public.projects p where p.id = pid)
  );
$$;

create or replace function public.can_access_project(pid uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.is_admin()
    or public.is_project_manager(pid, auth.uid())
    or exists (select 1 from public.projects p where p.id = pid and p.created_by = auth.uid())
    or exists (select 1 from public.project_members pm where pm.project_id = pid and pm.user_id = auth.uid())
    or (public.is_manager() and public.project_owner_role(pid) = 'member');
$$;

create or replace function public.can_manage_project(pid uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.is_admin()
    or (public.is_manager() and (
      public.is_project_manager(pid, auth.uid())
      or exists (select 1 from public.projects p where p.id = pid and p.created_by = auth.uid())
      or public.project_owner_role(pid) = 'member'
    ));
$$;

-- Same shape as schema-v8.sql: reads the row's own created_by and consults
-- project_managers (a different table, so it's visible mid-insert) rather than
-- looking the project up in itself.
drop policy if exists "projects_select" on public.projects;
create policy "projects_select" on public.projects
  for select using (
    public.is_admin()
    or created_by = auth.uid()
    or public.is_project_manager(projects.id, auth.uid())
    or exists (
      select 1 from public.project_members pm
      where pm.project_id = projects.id and pm.user_id = auth.uid()
    )
    or (
      public.is_manager()
      and public.owner_role_of_project(projects.id, projects.created_by) is distinct from 'admin'
    )
  );

drop policy if exists "project_managers_select" on public.project_managers;
create policy "project_managers_select" on public.project_managers
  for select using (public.can_view_project(project_id));

drop policy if exists "project_managers_write" on public.project_managers;
create policy "project_managers_write" on public.project_managers
  for all using (public.can_manage_project(project_id))
  with check (public.can_manage_project(project_id));



-- ─────────────────────────────────────────────────────────────────────
-- schema-v10.sql
-- ─────────────────────────────────────────────────────────────────────

-- ═══════════════════════════════════════════════════════════════════════
-- Project Manager — schema v10
--
-- The big one. Adds Organizations as the top of the hierarchy, removes every
-- "default" visibility rule, and adds the tables behind audit logging, import
-- history and in-app notifications.
--
--   Organization  →  Projects  →  Categories  →  Tasks  →  Subtasks
--
-- Idempotent — safe to re-run.
-- Run in Supabase: Dashboard → SQL Editor → New query → paste → Run.
-- Requires schema.sql … schema-v9.sql (or schema-catch-up.sql) first.
-- ═══════════════════════════════════════════════════════════════════════


-- ─────────────────────────────────────────────────────────────────────
-- 1. Organizations
-- ─────────────────────────────────────────────────────────────────────
-- An organization is a tenancy boundary: one of the companies the Admin
-- works with. The Admin creates organizations and staffs them; a Manager
-- placed in one can see that organization's people (to staff projects with)
-- and nothing outside it.
--
-- Belonging to an organization does NOT grant sight of its projects. That
-- still requires being assigned to the project itself — see can_access_project
-- below. Organization membership only controls *who you can see*, project
-- assignment controls *what you can see*.

create table if not exists public.organizations (
  id          uuid primary key default gen_random_uuid(),
  name        text not null,
  description text,
  logo_url    text,
  created_by  uuid references public.profiles(id) on delete set null,
  created_at  timestamptz not null default now()
);

create table if not exists public.organization_members (
  org_id     uuid not null references public.organizations(id) on delete cascade,
  user_id    uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (org_id, user_id)
);

create index if not exists organization_members_user_idx
  on public.organization_members (user_id);

alter table public.projects
  add column if not exists organization_id uuid references public.organizations(id) on delete set null;

create index if not exists projects_organization_idx
  on public.projects (organization_id);

-- Which organization a user created a profile under. Informational — the
-- authoritative link is organization_members — but it records provenance for
-- users a Manager creates.
alter table public.profiles
  add column if not exists created_by uuid references public.profiles(id) on delete set null;


-- ─────────────────────────────────────────────────────────────────────
-- 2. Organization helper functions
-- ─────────────────────────────────────────────────────────────────────
-- All security definer: policies call them, so they must not re-enter RLS.

create or replace function public.is_org_member(oid uuid, uid uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.organization_members om
    where om.org_id = oid and om.user_id = uid
  );
$$;

-- Do I share at least one organization with this user?
create or replace function public.shares_org(uid uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1
    from public.organization_members mine
    join public.organization_members theirs on theirs.org_id = mine.org_id
    where mine.user_id = auth.uid() and theirs.user_id = uid
  );
$$;

-- Do I share at least one project with this user? Covers both rosters
-- (assigned managers and staffed members) in either direction, so people
-- working together can always see each other's names even if an
-- organization link is missing.
create or replace function public.shares_project(uid uuid)
returns boolean language sql stable security definer set search_path = public as $$
  with mine as (
    select project_id from public.project_members where user_id = auth.uid()
    union
    select project_id from public.project_managers where user_id = auth.uid()
  ), theirs as (
    select project_id from public.project_members where user_id = uid
    union
    select project_id from public.project_managers where user_id = uid
  )
  select exists (select 1 from mine join theirs using (project_id));
$$;

-- The organization a project belongs to, resolved without touching
-- public.projects' own RLS.
create or replace function public.project_org_id(pid uuid)
returns uuid language sql stable security definer set search_path = public as $$
  select organization_id from public.projects where id = pid;
$$;


-- ─────────────────────────────────────────────────────────────────────
-- 3. Backfill: existing deployments get one organization holding everything
-- ─────────────────────────────────────────────────────────────────────
-- Without this, applying v10 to a live database would orphan every existing
-- project and empty every user picker. Runs only when no organization exists,
-- so re-running the file after you've created real organizations is a no-op.

do $$
declare
  default_org uuid;
begin
  if not exists (select 1 from public.organizations) then
    insert into public.organizations (name, description, created_by)
    values (
      'Main Organization',
      'Created automatically when Organizations were introduced. Everything that existed beforehand lives here — rename it, or move projects into new organizations.',
      (select id from public.profiles where role = 'admin' order by created_at limit 1)
    )
    returning id into default_org;

    insert into public.organization_members (org_id, user_id)
    select default_org, id from public.profiles
    on conflict do nothing;

    update public.projects set organization_id = default_org where organization_id is null;
  end if;
end $$;


-- ─────────────────────────────────────────────────────────────────────
-- 4. Project access — every "default view" rule removed
-- ─────────────────────────────────────────────────────────────────────
-- Previously a Manager could see every project not owned by the Admin, and
-- had full write access to any member-owned project. Both are gone. Access is
-- now explicit and identical in shape for every role:
--
--   you are an assigned manager  ·  you created it  ·  you are a staffed member
--
-- The Admin still sees everything. Nobody else sees anything they weren't
-- put on.

create or replace function public.can_access_project(pid uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.is_admin()
    or public.is_project_manager(pid, auth.uid())
    or exists (select 1 from public.projects p where p.id = pid and p.created_by = auth.uid())
    or exists (select 1 from public.project_members pm where pm.project_id = pid and pm.user_id = auth.uid());
$$;

-- "May delete things here". Admins, plus Managers assigned to (or who
-- created) this project. A member who created a project can edit it but still
-- routes deletions through delete_requests — see can_edit_project.
create or replace function public.can_manage_project(pid uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.is_admin()
    or (public.is_manager() and (
      public.is_project_manager(pid, auth.uid())
      or exists (select 1 from public.projects p where p.id = pid and p.created_by = auth.uid())
    ));
$$;

create or replace function public.can_edit_project(pid uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.can_manage_project(pid)
    or exists (select 1 from public.projects p where p.id = pid and p.created_by = auth.uid());
$$;

-- Cross-manager read-only visibility (schema-v4.sql) is retired. The function
-- stays — many policies call it — but it no longer widens anything beyond
-- can_access_project.
create or replace function public.can_view_project(pid uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.can_access_project(pid);
$$;

-- Same snapshot-safety shape as schema-v8/v9: read the row's own columns and
-- consult other tables, never re-query public.projects from inside its own
-- policy (that breaks `insert ... returning`).
drop policy if exists "projects_select" on public.projects;
create policy "projects_select" on public.projects
  for select using (
    public.is_admin()
    or created_by = auth.uid()
    or public.is_project_manager(projects.id, auth.uid())
    or exists (
      select 1 from public.project_members pm
      where pm.project_id = projects.id and pm.user_id = auth.uid()
    )
  );

-- Anyone signed in may still create a project, but it has to land in an
-- organization they actually belong to.
drop policy if exists "projects_insert" on public.projects;
create policy "projects_insert" on public.projects
  for insert with check (
    auth.uid() is not null
    and (
      organization_id is null
      or public.is_admin()
      or public.is_org_member(organization_id, auth.uid())
    )
  );


-- ─────────────────────────────────────────────────────────────────────
-- 5. Who can see whom
-- ─────────────────────────────────────────────────────────────────────
-- profiles used to be readable by every signed-in user, which leaked one
-- company's staff list to another's Manager. Now: yourself, the Admin
-- (always visible so their comments and assignments render with a name),
-- anyone in an organization you share, and anyone on a project you share.

drop policy if exists "profiles_select_all_authenticated" on public.profiles;
drop policy if exists "profiles_select" on public.profiles;
create policy "profiles_select" on public.profiles
  for select using (
    auth.uid() is not null
    and (
      id = auth.uid()
      or role = 'admin'
      or public.is_admin()
      or public.shares_org(id)
      or public.shares_project(id)
    )
  );

alter table public.organizations enable row level security;
alter table public.organization_members enable row level security;

drop policy if exists "organizations_select" on public.organizations;
create policy "organizations_select" on public.organizations
  for select using (public.is_admin() or public.is_org_member(id, auth.uid()));

-- Only the Admin creates, renames or removes organizations.
drop policy if exists "organizations_write_admin" on public.organizations;
create policy "organizations_write_admin" on public.organizations
  for all using (public.is_admin()) with check (public.is_admin());

drop policy if exists "organization_members_select" on public.organization_members;
create policy "organization_members_select" on public.organization_members
  for select using (public.is_admin() or public.is_org_member(org_id, auth.uid()));

-- Staffing an organization is an Admin job. Managers who create a user get
-- them added to the Manager's own organizations by the server action, using
-- the service-role client.
drop policy if exists "organization_members_write_admin" on public.organization_members;
create policy "organization_members_write_admin" on public.organization_members
  for all using (public.is_admin()) with check (public.is_admin());


-- ─────────────────────────────────────────────────────────────────────
-- 6. Audit log — account-scoped, never visible to a Manager
-- ─────────────────────────────────────────────────────────────────────
-- A record of what each person did, readable by that person and by the Admin.
-- Deliberately NOT readable by a project's managers: it's the account
-- holder's own record of their work, not a supervision tool. (The Admin can
-- also just switch into an account, at which point auth.uid() is that user
-- and they see the same feed the user sees.)

create table if not exists public.audit_log (
  id           uuid primary key default gen_random_uuid(),
  actor_id     uuid references public.profiles(id) on delete cascade,
  action       text not null,
  entity_type  text not null,
  entity_id    uuid,
  entity_name  text,
  project_id   uuid references public.projects(id) on delete set null,
  project_name text,
  meta         jsonb,
  created_at   timestamptz not null default now()
);

create index if not exists audit_log_actor_created_idx
  on public.audit_log (actor_id, created_at desc);

alter table public.audit_log enable row level security;

drop policy if exists "audit_log_select_own_or_admin" on public.audit_log;
create policy "audit_log_select_own_or_admin" on public.audit_log
  for select using (actor_id = auth.uid() or public.is_admin());

-- Rows are written server-side with the service-role client so entries can't
-- be forged or suppressed from the browser; no insert policy is granted.


-- ─────────────────────────────────────────────────────────────────────
-- 7. Import history
-- ─────────────────────────────────────────────────────────────────────
-- One row per import run, and a back-reference on every task it created, so
-- "show me only what came in from this file" is a single filter.

create table if not exists public.import_batches (
  id            uuid primary key default gen_random_uuid(),
  project_id    uuid not null references public.projects(id) on delete cascade,
  file_name     text not null,
  source        text not null default 'csv',
  imported_by   uuid references public.profiles(id) on delete set null,
  row_count     int not null default 0,
  created_count int not null default 0,
  warnings      jsonb,
  created_at    timestamptz not null default now()
);

create index if not exists import_batches_project_idx
  on public.import_batches (project_id, created_at desc);

alter table public.tasks
  add column if not exists import_batch_id uuid references public.import_batches(id) on delete set null;

create index if not exists tasks_import_batch_idx
  on public.tasks (import_batch_id);

alter table public.import_batches enable row level security;

drop policy if exists "import_batches_select" on public.import_batches;
create policy "import_batches_select" on public.import_batches
  for select using (public.can_access_project(project_id));

drop policy if exists "import_batches_insert" on public.import_batches;
create policy "import_batches_insert" on public.import_batches
  for insert with check (public.can_access_project(project_id));

drop policy if exists "import_batches_delete" on public.import_batches;
create policy "import_batches_delete" on public.import_batches
  for delete using (public.can_manage_project(project_id));


-- ─────────────────────────────────────────────────────────────────────
-- 8. Notifications
-- ─────────────────────────────────────────────────────────────────────
-- Two tables working together:
--
--   project_events  — one row per thing that happened, scoped to a project.
--                     This is what the Admin's per-project Kanban board reads.
--   notifications   — one row per *person who should hear about it*, which is
--                     what each user's own notification tab reads.
--
-- Splitting them keeps the Admin board free of the duplicate rows you'd get
-- from fanning one comment out to four recipients.

create table if not exists public.project_events (
  id             uuid primary key default gen_random_uuid(),
  project_id     uuid not null references public.projects(id) on delete cascade,
  task_id        uuid references public.tasks(id) on delete set null,
  actor_id       uuid references public.profiles(id) on delete set null,
  type           text not null,
  title          text not null,
  body           text,
  meta           jsonb,
  read_by_admin_at timestamptz,
  created_at     timestamptz not null default now()
);

create index if not exists project_events_project_created_idx
  on public.project_events (project_id, created_at desc);

alter table public.project_events enable row level security;

drop policy if exists "project_events_select" on public.project_events;
create policy "project_events_select" on public.project_events
  for select using (public.is_admin() or public.can_access_project(project_id));

drop policy if exists "project_events_insert" on public.project_events;
create policy "project_events_insert" on public.project_events
  for insert with check (public.can_access_project(project_id));

-- Only the Admin marks board cards as read; it's their board.
drop policy if exists "project_events_update_admin" on public.project_events;
create policy "project_events_update_admin" on public.project_events
  for update using (public.is_admin()) with check (public.is_admin());

-- Enough context on a notification to render it and to deep-link straight to
-- the task it's about.
alter table public.notifications add column if not exists event_id   uuid references public.project_events(id) on delete cascade;
alter table public.notifications add column if not exists project_id uuid references public.projects(id) on delete cascade;
alter table public.notifications add column if not exists task_id    uuid references public.tasks(id) on delete set null;
alter table public.notifications add column if not exists actor_id   uuid references public.profiles(id) on delete set null;

create index if not exists notifications_user_created_idx
  on public.notifications (user_id, created_at desc);

do $$ begin
  alter publication supabase_realtime add table public.project_events;
exception when duplicate_object then null; end $$;


-- ─────────────────────────────────────────────────────────────────────
-- 9. Notes on what deliberately did NOT change
-- ─────────────────────────────────────────────────────────────────────
--   tasks_insert / tasks_update   → can_access_project  (members add + edit)
--   tasks_delete                  → can_manage_project  (delete requests)
--   categories_delete             → can_manage_project
--   projects_delete               → can_manage_project
--   project_members_*             → can_access/can_manage_project
--
-- All of those call the functions redefined in section 4, so tightening the
-- functions tightened every policy at once — no policy rewrites needed.


-- schema-v11.sql
--
-- Categories: one name per project, enforced by the database.
--
-- Nothing stopped a project from holding two categories called the same thing,
-- and people kept ending up with them: a double-click on Add, a retried Server
-- Action, two people typing the same name at once. The application side is now
-- idempotent (createCategory in task-actions.ts looks the name up first), but
-- an application check can never close the window between two inserts that are
-- already in flight. This does.
--
-- Idempotent like every other schema file here — safe to re-run.

-- 1. Fold any duplicates that already exist into the oldest row of each name,
--    so the index below can actually be created. Tasks are moved across first;
--    nothing is deleted that still has work attached to it.
with ranked as (
  select
    id,
    project_id,
    lower(btrim(name)) as key,
    first_value(id) over (
      partition by project_id, lower(btrim(name))
      order by created_at, id
    ) as keeper
  from public.categories
)
update public.tasks t
   set category_id = r.keeper
  from ranked r
 where t.category_id = r.id
   and r.id <> r.keeper;

with ranked as (
  select
    id,
    first_value(id) over (
      partition by project_id, lower(btrim(name))
      order by created_at, id
    ) as keeper
  from public.categories
)
delete from public.categories c
 using ranked r
 where c.id = r.id
   and r.id <> r.keeper;

-- 2. Names are compared the way people read them: case- and whitespace-
--    insensitive, so "Design", "design" and " Design " are the same category.
create unique index if not exists categories_project_name_unique
  on public.categories (project_id, lower(btrim(name)));

-- Note for the app side: a violation surfaces as Postgres error 23505, which
-- createCategory/renameCategory treat as "someone else already made it" rather
-- than as a failure.


-- schema-v12.sql
--
-- Task-level visibility.
--
-- Until now, being on a project meant seeing everything in it: tasks_select
-- granted on can_access_project, which includes every project_members row. A
-- person added to a project to work on three tasks could read all four hundred.
--
-- From here a task is visible to the people who have something to do with it:
--
--   * the Admin;
--   * the project's managers, and whoever created the project — they run it,
--     so they keep the complete picture;
--   * the person the task is assigned to;
--   * the person who created the task.
--
-- Everyone else on the project sees nothing of it. Note what that means in
-- practice while most tasks have no assignee: a member's view is essentially
-- "the tasks I made", which is the intended default.
--
-- Idempotent like every other schema file here — safe to re-run.

-- ── 1. Two helpers ──────────────────────────────────────────────────────
-- Split deliberately: `can_see_all_tasks` is the project-wide half, and is the
-- only part tasks' own policy may use — it consults public.projects and
-- public.project_managers but never public.tasks, so it can't recurse into the
-- policy it's being evaluated for.
create or replace function public.can_see_all_tasks(pid uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.is_admin()
    or public.is_project_manager(pid, auth.uid())
    or exists (select 1 from public.projects p where p.id = pid and p.created_by = auth.uid());
$$;

-- The per-task question, for the tables that hang off a task (comments,
-- checklist items, time logs, …). Security definer, so it reads public.tasks
-- without being filtered by tasks_select — which is the point: it *is* the
-- definition of tasks_select, applied from somewhere else.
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
       )
  );
$$;

-- ── 2. The tasks themselves ─────────────────────────────────────────────
-- Written against the row's own columns plus can_see_all_tasks, never against
-- public.tasks — same snapshot-safety shape as schema-v8/v9/v10, so
-- `insert ... returning` keeps working.
drop policy if exists "tasks_select" on public.tasks;
create policy "tasks_select" on public.tasks
  for select using (
    public.can_see_all_tasks(project_id)
    or assignee_id = auth.uid()
    or created_by = auth.uid()
  );

-- Editing follows seeing. Without this a member could still write to a task
-- they can't read, by id.
drop policy if exists "tasks_update" on public.tasks;
create policy "tasks_update" on public.tasks
  for update using (
    public.can_see_all_tasks(project_id)
    or assignee_id = auth.uid()
    or created_by = auth.uid()
  );

-- Left alone on purpose:
--   tasks_insert  → can_access_project   (anyone on the project may add work;
--                                         they then see it as its creator)
--   tasks_delete  → can_manage_project   (members raise delete_requests)

-- ── 3. Everything hanging off a task ────────────────────────────────────
-- These all granted on can_access_project, so tightening tasks_select alone
-- would have left the comment thread, checklist and time log of an invisible
-- task readable by id. Each one now asks the same question the task does.
drop policy if exists "comments_select" on public.comments;
create policy "comments_select" on public.comments
  for select using (public.can_view_task(task_id));
drop policy if exists "comments_insert" on public.comments;
create policy "comments_insert" on public.comments
  for insert with check (public.can_view_task(task_id));

drop policy if exists "subtasks_select" on public.subtasks;
create policy "subtasks_select" on public.subtasks
  for select using (public.can_view_task(task_id));
drop policy if exists "subtasks_insert" on public.subtasks;
create policy "subtasks_insert" on public.subtasks
  for insert with check (public.can_view_task(task_id));
drop policy if exists "subtasks_update" on public.subtasks;
create policy "subtasks_update" on public.subtasks
  for update using (public.can_view_task(task_id));
drop policy if exists "subtasks_delete" on public.subtasks;
create policy "subtasks_delete" on public.subtasks
  for delete using (public.can_view_task(task_id));

drop policy if exists "task_dependencies_select" on public.task_dependencies;
create policy "task_dependencies_select" on public.task_dependencies
  for select using (public.can_view_task(task_id));
drop policy if exists "task_dependencies_insert" on public.task_dependencies;
create policy "task_dependencies_insert" on public.task_dependencies
  for insert with check (public.can_view_task(task_id));
drop policy if exists "task_dependencies_delete" on public.task_dependencies;
create policy "task_dependencies_delete" on public.task_dependencies
  for delete using (public.can_view_task(task_id));

drop policy if exists "task_labels_select" on public.task_labels;
create policy "task_labels_select" on public.task_labels
  for select using (public.can_view_task(task_id));
drop policy if exists "task_labels_insert" on public.task_labels;
create policy "task_labels_insert" on public.task_labels
  for insert with check (public.can_view_task(task_id));
drop policy if exists "task_labels_delete" on public.task_labels;
create policy "task_labels_delete" on public.task_labels
  for delete using (public.can_view_task(task_id));

drop policy if exists "time_logs_select" on public.time_logs;
create policy "time_logs_select" on public.time_logs
  for select using (public.can_view_task(task_id));
drop policy if exists "time_logs_insert" on public.time_logs;
create policy "time_logs_insert" on public.time_logs
  for insert with check (public.can_view_task(task_id));
-- time_logs_delete stays "your own entry, or a manager's" — unchanged.

drop policy if exists "activity_log_select" on public.activity_log;
create policy "activity_log_select" on public.activity_log
  for select using (public.can_view_task(task_id));
drop policy if exists "activity_log_insert" on public.activity_log;
create policy "activity_log_insert" on public.activity_log
  for insert with check (public.can_view_task(task_id));

-- Deliberately unchanged:
--   categories_select → can_access_project. Categories are headings, not work;
--     a member still sees the project's structure, with only their own tasks
--     under it. The UI hides the ones that come back empty for them.
--   labels_select     → can_access_project, for the same reason.
--   delete_requests   → already Admin-or-your-own on select.


-- schema-v13.sql
--
-- Folders, one level above projects.
--
-- The hierarchy becomes Organization → Folder → Project → Category → Task.
-- A folder is filing, not permission: putting a project in a folder changes
-- nothing about who can open it. can_access_project() is still exactly the
-- project's managers, its members, its creator, and the Admin — a folder full
-- of projects is *not* a way to grant someone access to them.
--
-- Folders belong to an organization, which is what makes "which folder should
-- this person's project go in" answerable without asking them: their
-- organization has a default folder, and every organization gets one here.
--
-- Idempotent like every other schema file here — safe to re-run.

-- ── 1. The table ────────────────────────────────────────────────────────
create table if not exists public.project_folders (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  name            text not null,
  position        int not null default 0,
  -- Where projects land when nobody picked a folder. Exactly one per
  -- organization, enforced by the partial unique index below.
  is_default      boolean not null default false,
  created_by      uuid references public.profiles(id) on delete set null,
  created_at      timestamptz not null default now()
);

-- Case-insensitive: "Client Work" and "client work" in one organization are
-- the same folder as far as a person reading the list is concerned.
create unique index if not exists project_folders_org_name_idx
  on public.project_folders (organization_id, lower(name));

create unique index if not exists project_folders_one_default_idx
  on public.project_folders (organization_id) where is_default;

-- ── 2. Projects point at a folder ───────────────────────────────────────
-- Nullable, and `on delete set null`: existing projects predate folders, and
-- deleting a folder must never take projects with it. A null folder_id shows
-- in the UI as "Unfiled".
alter table public.projects
  add column if not exists folder_id uuid references public.project_folders(id) on delete set null;

create index if not exists projects_folder_idx on public.projects (folder_id);

-- ── 3. Every organization gets a default folder ─────────────────────────
-- Guarded by `not exists` rather than `on conflict`, so re-running this file
-- never renames or duplicates a default folder someone has since edited.
insert into public.project_folders (organization_id, name, is_default, position)
select o.id, 'General', true, 0
  from public.organizations o
 where not exists (
   select 1
     from public.project_folders f
    where f.organization_id = o.id
      and f.is_default
 );

-- Existing projects are filed into their own organization's default folder, so
-- nobody opens the page after this migration to find everything "Unfiled".
update public.projects p
   set folder_id = f.id
  from public.project_folders f
 where p.folder_id is null
   and p.organization_id is not null
   and f.organization_id = p.organization_id
   and f.is_default;

-- ── 4. Integrity ────────────────────────────────────────────────────────
-- A project must not sit in a folder belonging to a different organization.
-- Deliberately lenient about nulls: project creation inserts the row and only
-- then stamps the organization on it in one edge case (see `fileAfterInsert`
-- in projects/actions.ts), and that intermediate state has to be allowed.
create or replace function public.projects_folder_matches_org()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  folder_org uuid;
begin
  if new.folder_id is null or new.organization_id is null then
    return new;
  end if;

  select organization_id into folder_org
    from public.project_folders
   where id = new.folder_id;

  if folder_org is not null and folder_org <> new.organization_id then
    raise exception 'That folder belongs to a different organization.';
  end if;

  return new;
end;
$$;

drop trigger if exists projects_folder_org_check on public.projects;
create trigger projects_folder_org_check
  before insert or update of folder_id, organization_id on public.projects
  for each row execute function public.projects_folder_matches_org();

-- The default folder is the fallback the whole feature leans on, so it can't
-- be deleted out from under everyone. Rename it freely; it just has to exist.
--
-- The organizations check is what keeps `delete from organizations` working:
-- the folder rows go with it via `on delete cascade`, and that cascade runs
-- this trigger. By then the parent row is already gone in this transaction, so
-- "the organization still exists" is precisely the difference between someone
-- deleting a folder they shouldn't and an organization taking its own folders
-- with it. Security definer so the lookup isn't filtered by RLS.
create or replace function public.project_folders_guard_default()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if old.is_default and exists (
    select 1 from public.organizations o where o.id = old.organization_id
  ) then
    raise exception 'An organization''s default folder cannot be deleted.';
  end if;
  return old;
end;
$$;

drop trigger if exists project_folders_guard_default_delete on public.project_folders;
create trigger project_folders_guard_default_delete
  before delete on public.project_folders
  for each row execute function public.project_folders_guard_default();

-- ── 5. Who may do what ──────────────────────────────────────────────────
-- Seeing folders follows organization membership, exactly like organizations
-- themselves (schema-v10). Creating and editing them is an Admin or a Manager
-- of that organization — a member files projects into existing folders but
-- doesn't invent new ones.
create or replace function public.can_manage_folders(oid uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.is_admin()
      or (public.is_manager() and public.is_org_member(oid, auth.uid()));
$$;

alter table public.project_folders enable row level security;

drop policy if exists "project_folders_select" on public.project_folders;
create policy "project_folders_select" on public.project_folders
  for select using (
    public.is_admin() or public.is_org_member(organization_id, auth.uid())
  );

drop policy if exists "project_folders_insert" on public.project_folders;
create policy "project_folders_insert" on public.project_folders
  for insert with check (public.can_manage_folders(organization_id));

drop policy if exists "project_folders_update" on public.project_folders;
create policy "project_folders_update" on public.project_folders
  for update using (public.can_manage_folders(organization_id))
  with check (public.can_manage_folders(organization_id));

drop policy if exists "project_folders_delete" on public.project_folders;
create policy "project_folders_delete" on public.project_folders
  for delete using (public.can_manage_folders(organization_id));

-- Moving a project between folders is an edit of the project, so it is already
-- governed by projects_update → can_manage_project(). No new policy needed:
-- whoever may rename a project may re-file it.


-- ════════════════════════════════════════════════════════════════════════
-- schema-v14.sql
-- ════════════════════════════════════════════════════════════════════════

-- Project Manager — schema v14: email notifications.
--
-- Adds an organization level timezone, a due time on tasks (so a due date
-- reminder has a clock time to count down from), editable HTML email
-- templates, a per organization sent mail log visible only to Admins, and a
-- queue table the reminder cron job reads from.

-- ── Organization timezone ────────────────────────────────────────────────
-- Every organization gets its own timezone, defaulting to Pakistan time as
-- the overall product default. Used for every date shown in an email and for
-- working out when a due date reminder should fire.
alter table public.organizations
  add column if not exists timezone text not null default 'Asia/Karachi';

-- ── Task due time ─────────────────────────────────────────────────────────
-- due_date alone has no clock time, so a 48, 24 or 4 hour countdown has
-- nothing to count down from. This is nullable so existing rows are not
-- broken by the migration; the app asks for a due time on every new task
-- going forward and falls back to 5 PM in the organization's timezone for any
-- older task that still has none.
alter table public.tasks
  add column if not exists due_time time;

-- ── Email templates ───────────────────────────────────────────────────────
-- One row per kind of email the app sends. Subject and body are HTML with
-- {{placeholder}} tokens filled in at send time. Seeded with a starter
-- template per key below; the Admin can rewrite any of them from Settings.
create table if not exists public.email_templates (
  id          uuid primary key default gen_random_uuid(),
  key         text not null unique,
  name        text not null,
  description text,
  subject     text not null,
  html_body   text not null,
  updated_by  uuid references public.profiles(id) on delete set null,
  updated_at  timestamptz not null default now()
);

alter table public.email_templates enable row level security;

drop policy if exists "email_templates_select_admin" on public.email_templates;
create policy "email_templates_select_admin" on public.email_templates
  for select using (public.is_admin());

drop policy if exists "email_templates_update_admin" on public.email_templates;
create policy "email_templates_update_admin" on public.email_templates
  for update using (public.is_admin()) with check (public.is_admin());

-- Rows are seeded by this file with the service role; nobody else inserts or
-- deletes a template, there is always exactly one row per key.

-- ── Email log (the organization inbox) ───────────────────────────────────
-- One row per email actually sent (or attempted), so an Admin can see
-- everything that went out for their organization. Never readable by a
-- Manager or Member, matching audit_log's own account scoped visibility.
create table if not exists public.email_log (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid references public.organizations(id) on delete set null,
  project_id      uuid references public.projects(id) on delete set null,
  task_id         uuid references public.tasks(id) on delete set null,
  recipient_id    uuid references public.profiles(id) on delete set null,
  recipient_email text,
  template_key    text not null,
  subject         text not null,
  status          text not null default 'sent',
  error           text,
  created_at      timestamptz not null default now()
);

create index if not exists email_log_org_created_idx
  on public.email_log (organization_id, created_at desc);

alter table public.email_log enable row level security;

drop policy if exists "email_log_select_admin" on public.email_log;
create policy "email_log_select_admin" on public.email_log
  for select using (public.is_admin());

-- Rows are written server-side with the service-role client, so there is no
-- insert policy — nobody can forge or suppress an entry from the browser.

-- ── Scheduled email queue ─────────────────────────────────────────────────
-- Holds the 15 minute delayed "task was edited" digest and the 48, 24 and 4
-- hour due date reminders. A periodic job (src/app/api/cron) reads whatever
-- is due and sends it. Never read or written from the browser, so it carries
-- no select policy at all.
create table if not exists public.scheduled_emails (
  id              uuid primary key default gen_random_uuid(),
  kind            text not null,
  task_id         uuid references public.tasks(id) on delete cascade,
  organization_id uuid references public.organizations(id) on delete cascade,
  send_at         timestamptz not null,
  sent_at         timestamptz,
  payload         jsonb,
  created_at      timestamptz not null default now()
);

create index if not exists scheduled_emails_due_idx
  on public.scheduled_emails (send_at) where sent_at is null;

-- One pending row per task and kind — editing a task again, or the due date
-- moving, replaces the old pending row instead of piling up duplicates.
create unique index if not exists scheduled_emails_task_kind_pending_idx
  on public.scheduled_emails (task_id, kind) where sent_at is null and task_id is not null;

alter table public.scheduled_emails enable row level security;
-- No policies at all: only the service-role client (the cron route) ever
-- touches this table.

-- ── Seed default templates ───────────────────────────────────────────────
insert into public.email_templates (key, name, description, subject, html_body) values
(
  'welcome_user',
  'Welcome, new account',
  'Sent once, the moment an Admin or Manager creates a new account.',
  'Welcome to {{organization_name}}, {{recipient_name}}',
  '<p>Hello {{recipient_name}},</p><p>An account has been created for you on Project Manager, under <strong>{{organization_name}}</strong>, with the role of <strong>{{role}}</strong>.</p><p>Sign in to get started.</p>'
),
(
  'welcome_organization',
  'Added to an organization',
  'Sent when an existing user is placed into another organization.',
  'You have been added to {{organization_name}}',
  '<p>Hello {{recipient_name}},</p><p>You have been added to the organization <strong>{{organization_name}}</strong> ({{timezone}} timezone).</p>'
),
(
  'added_to_project',
  'Added to a project',
  'Sent when a person is assigned to a project.',
  'You have been added to {{project_name}}',
  '<p>Hello {{recipient_name}},</p><p>You have been assigned to the project <strong>{{project_name}}</strong>, under {{organization_name}}.</p>'
),
(
  'task_assigned',
  'Task assigned',
  'Sent the moment a task is created or reassigned to someone.',
  'You have been assigned: {{task_name}}',
  '<p>Hello {{recipient_name}},</p><p>You have been assigned the task <strong>{{task_name}}</strong> in <strong>{{project_name}}</strong>.</p><table style="width:100%;border-collapse:collapse;margin-top:12px;"><tr><td style="padding:4px 0;color:#71717a;">Description</td><td style="padding:4px 0;">{{task_description}}</td></tr><tr><td style="padding:4px 0;color:#71717a;">Status</td><td style="padding:4px 0;">{{status}}</td></tr><tr><td style="padding:4px 0;color:#71717a;">Priority</td><td style="padding:4px 0;">{{priority}}</td></tr><tr><td style="padding:4px 0;color:#71717a;">Due</td><td style="padding:4px 0;">{{due_date}} ({{timezone}})</td></tr></table>'
),
(
  'task_edited',
  'Task edited (summary)',
  'Sent 15 minutes after the last edit to a task, summarizing what the task now looks like.',
  'Updated: {{task_name}}',
  '<p>Hello {{recipient_name}},</p><p><strong>{{task_name}}</strong> in <strong>{{project_name}}</strong> was recently edited by {{actor_name}}.</p><table style="width:100%;border-collapse:collapse;margin-top:12px;"><tr><td style="padding:4px 0;color:#71717a;">Description</td><td style="padding:4px 0;">{{task_description}}</td></tr><tr><td style="padding:4px 0;color:#71717a;">Status</td><td style="padding:4px 0;">{{status}}</td></tr><tr><td style="padding:4px 0;color:#71717a;">Priority</td><td style="padding:4px 0;">{{priority}}</td></tr><tr><td style="padding:4px 0;color:#71717a;">Assigned to</td><td style="padding:4px 0;">{{assignee_name}}</td></tr><tr><td style="padding:4px 0;color:#71717a;">Due</td><td style="padding:4px 0;">{{due_date}} ({{timezone}})</td></tr></table>'
),
(
  'task_due_48h',
  'Due reminder, 48 hours',
  'Sent 48 hours before a task is due.',
  'Due in 48 hours: {{task_name}}',
  '<p>Hello {{recipient_name}},</p><p><strong>{{task_name}}</strong> in <strong>{{project_name}}</strong> is due in 48 hours, at {{due_date}} ({{timezone}}).</p><table style="width:100%;border-collapse:collapse;margin-top:12px;"><tr><td style="padding:4px 0;color:#71717a;">Description</td><td style="padding:4px 0;">{{task_description}}</td></tr><tr><td style="padding:4px 0;color:#71717a;">Status</td><td style="padding:4px 0;">{{status}}</td></tr><tr><td style="padding:4px 0;color:#71717a;">Priority</td><td style="padding:4px 0;">{{priority}}</td></tr></table>'
),
(
  'task_due_24h',
  'Due reminder, 24 hours',
  'Sent 24 hours before a task is due.',
  'Due in 24 hours: {{task_name}}',
  '<p>Hello {{recipient_name}},</p><p><strong>{{task_name}}</strong> in <strong>{{project_name}}</strong> is due in 24 hours, at {{due_date}} ({{timezone}}).</p><table style="width:100%;border-collapse:collapse;margin-top:12px;"><tr><td style="padding:4px 0;color:#71717a;">Description</td><td style="padding:4px 0;">{{task_description}}</td></tr><tr><td style="padding:4px 0;color:#71717a;">Status</td><td style="padding:4px 0;">{{status}}</td></tr><tr><td style="padding:4px 0;color:#71717a;">Priority</td><td style="padding:4px 0;">{{priority}}</td></tr></table>'
),
(
  'task_due_4h',
  'Due reminder, 4 hours',
  'Sent 4 hours before a task is due.',
  'Due in 4 hours: {{task_name}}',
  '<p>Hello {{recipient_name}},</p><p><strong>{{task_name}}</strong> in <strong>{{project_name}}</strong> is due in 4 hours, at {{due_date}} ({{timezone}}).</p><table style="width:100%;border-collapse:collapse;margin-top:12px;"><tr><td style="padding:4px 0;color:#71717a;">Description</td><td style="padding:4px 0;">{{task_description}}</td></tr><tr><td style="padding:4px 0;color:#71717a;">Status</td><td style="padding:4px 0;">{{status}}</td></tr><tr><td style="padding:4px 0;color:#71717a;">Priority</td><td style="padding:4px 0;">{{priority}}</td></tr></table>'
),
(
  'admin_digest',
  'Admin daily digest',
  'One rollup per organization per day, sent to every Admin instead of every single task email.',
  'Daily activity in {{organization_name}}',
  '<p>Hello {{recipient_name}},</p><p>Here is what happened in <strong>{{organization_name}}</strong> today:</p>{{digest_rows}}'
)
on conflict (key) do nothing;

-- schema-v15.sql
insert into public.email_templates (key, name, description, subject, html_body) values
(
  'manager_task_assigned',
  'Task assigned (manager notice)',
  'Sent to a project''s managers when someone else on the project is assigned a task.',
  '{{assignee_name}} was assigned: {{task_name}}',
  '<p>Hello {{recipient_name}},</p><p><strong>{{assignee_name}}</strong> was just assigned the task <strong>{{task_name}}</strong> in <strong>{{project_name}}</strong>.</p><table style="width:100%;border-collapse:collapse;margin-top:12px;"><tr><td style="padding:4px 0;color:#71717a;">Description</td><td style="padding:4px 0;">{{task_description}}</td></tr><tr><td style="padding:4px 0;color:#71717a;">Status</td><td style="padding:4px 0;">{{status}}</td></tr><tr><td style="padding:4px 0;color:#71717a;">Priority</td><td style="padding:4px 0;">{{priority}}</td></tr><tr><td style="padding:4px 0;color:#71717a;">Due</td><td style="padding:4px 0;">{{due_date}} ({{timezone}})</td></tr></table>'
)
on conflict (key) do nothing;

-- schema-v16.sql
--
-- Sub-projects, one level below projects, and a new Sub-Admin role.
--
-- The hierarchy becomes Organization → Project → Sub-Project → Category →
-- Task. A sub-project is structure, not filing — same trust boundary as a
-- category always sat at, so its RLS is a direct copy of categories'.
-- categories.sub_project_id is added and backfilled here, but RLS keeps
-- reading categories.project_id this release; see the closing notes.
--
-- Sub-Admin sits between Admin and Manager: full control of their own
-- organization (projects, sub-projects, members, reports) but never
-- cross-org, and never able to touch an Admin/Sub-Admin profile row or
-- promote anyone into those roles, or delete/create an organization.
-- is_admin() stays first in every OR chain touched below, so nothing an
-- Admin could already see or do loses visibility — a Sub-Admin's access is
-- additive.
--
-- Idempotent like every other schema file here — safe to re-run.

-- ── 0. The role ─────────────────────────────────────────────────────────
-- Must run before anything below references the literal 'sub_admin'.
-- Positional AFTER matters: owner_role_of_project()/project_owner_role()
-- (schema-v5.sql/schema-v9.sql) use min(role) to mean "most privileged
-- wins", relying on enum declaration order (admin < manager < member).
-- Placing sub_admin right after admin gives admin < sub_admin < manager <
-- member, the correct ranking. Confirmed the only enum-order-sensitive spot
-- in the codebase; is_admin()/is_manager()/current_role() all use plain `=`.
alter type public.app_role add value if not exists 'sub_admin' after 'admin';

-- Required: a new enum value is only usable once the transaction that added
-- it has committed. The Supabase SQL editor runs a whole pasted script as
-- one transaction, so without this explicit commit, every statement below
-- that references the literal 'sub_admin' fails with "unsafe use of new
-- value of enum type" even though the ALTER TYPE above it already ran.
commit;

-- ── 1. Helper functions ─────────────────────────────────────────────────
create or replace function public.is_sub_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select public.current_role() = 'sub_admin';
$$;

-- Admin always; a sub_admin only within an organization they belong to.
-- Never cross-org — this is the one load-bearing guarantee of the role.
create or replace function public.can_manage_org(oid uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.is_admin()
    or (public.is_sub_admin() and public.is_org_member(oid, auth.uid()));
$$;

-- ── 2. sub_projects table ───────────────────────────────────────────────
create table if not exists public.sub_projects (
  id         uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  name       text not null,
  position   int not null default 0,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);

create unique index if not exists sub_projects_project_name_idx
  on public.sub_projects (project_id, lower(btrim(name)));

alter table public.sub_projects enable row level security;

-- ── 3. categories.sub_project_id — added, backfilled, not yet authoritative ─
alter table public.categories
  add column if not exists sub_project_id uuid references public.sub_projects(id) on delete cascade;

create index if not exists categories_sub_project_idx
  on public.categories (sub_project_id);

-- ── 4. Backfill: one default "General" sub-project per existing project ──
insert into public.sub_projects (project_id, name, position, created_by)
select p.id, 'General', 0, p.created_by
  from public.projects p
 where not exists (
   select 1 from public.sub_projects sp where sp.project_id = p.id
 );

update public.categories c
   set sub_project_id = sp.id
  from public.sub_projects sp
 where c.sub_project_id is null
   and sp.project_id = c.project_id
   and sp.name = 'General';

-- ── 5. RLS for sub_projects — direct copy of categories' current shape ──
drop policy if exists "sub_projects_select" on public.sub_projects;
create policy "sub_projects_select" on public.sub_projects
  for select using (public.can_view_project(project_id));

drop policy if exists "sub_projects_insert" on public.sub_projects;
create policy "sub_projects_insert" on public.sub_projects
  for insert with check (public.can_access_project(project_id));

drop policy if exists "sub_projects_update" on public.sub_projects;
create policy "sub_projects_update" on public.sub_projects
  for update using (public.can_access_project(project_id));

drop policy if exists "sub_projects_delete" on public.sub_projects;
create policy "sub_projects_delete" on public.sub_projects
  for delete using (public.can_manage_project(project_id));

-- ── 6. can_access_project / can_manage_project — org-scoped sub_admin ────
-- A project with organization_id is null (legacy/unfiled) is deliberately
-- NOT reachable by a sub_admin through this branch: their power is scoped
-- to a named organization, and an orgless project has none. Admin remains
-- the fallback for those. Conservative by design.
create or replace function public.can_access_project(pid uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.is_admin()
    or (public.is_sub_admin() and exists (
      select 1 from public.projects p
      where p.id = pid and p.organization_id is not null
        and public.is_org_member(p.organization_id, auth.uid())
    ))
    or public.is_project_manager(pid, auth.uid())
    or exists (select 1 from public.projects p where p.id = pid and p.created_by = auth.uid())
    or exists (select 1 from public.project_members pm where pm.project_id = pid and pm.user_id = auth.uid());
$$;

create or replace function public.can_manage_project(pid uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.is_admin()
    or (public.is_sub_admin() and exists (
      select 1 from public.projects p
      where p.id = pid and p.organization_id is not null
        and public.is_org_member(p.organization_id, auth.uid())
    ))
    or (public.is_manager() and (
      public.is_project_manager(pid, auth.uid())
      or exists (select 1 from public.projects p where p.id = pid and p.created_by = auth.uid())
    ));
$$;
-- can_view_project stays "= can_access_project" (schema-v10.sql) and
-- inherits the sub_admin branch automatically; no redefinition needed.

-- ── 7. organizations / organization_members — admin-exclusive ops stay so ─
-- Org creation and deletion are destructive/cross-cutting and stay
-- Admin-only. Org update (rename, logo, timezone) and membership management
-- (adding team members, including new sub-admins, to one's own org) open to
-- a sub_admin via can_manage_org().
drop policy if exists "organizations_write_admin" on public.organizations;
drop policy if exists "organizations_insert_admin" on public.organizations;
drop policy if exists "organizations_update_org" on public.organizations;
drop policy if exists "organizations_delete_admin" on public.organizations;

create policy "organizations_insert_admin" on public.organizations
  for insert with check (public.is_admin());

create policy "organizations_update_org" on public.organizations
  for update using (public.can_manage_org(id)) with check (public.can_manage_org(id));

create policy "organizations_delete_admin" on public.organizations
  for delete using (public.is_admin());

drop policy if exists "organization_members_write_admin" on public.organization_members;
create policy "organization_members_write_admin" on public.organization_members
  for all using (public.can_manage_org(org_id)) with check (public.can_manage_org(org_id));

-- ── 8. profiles — a brand-new, narrower sub_admin policy, never merged ───
-- into profiles_update_admin/profiles_delete_admin, which stay Admin-only,
-- untouched. The using/with check symmetry below structurally blocks a
-- sub_admin from touching an admin's or peer sub_admin's row, and from
-- promoting anyone into either role, without special-casing the role
-- column. User deletion stays Admin-exclusive (irreversible; "manage" here
-- means edit, not delete).
drop policy if exists "profiles_update_sub_admin" on public.profiles;
create policy "profiles_update_sub_admin" on public.profiles
  for update using (
    public.is_sub_admin()
    and profiles.role <> 'admin'
    and profiles.role <> 'sub_admin'
    and public.shares_org(profiles.id)
  )
  with check (
    public.is_sub_admin()
    and profiles.role <> 'admin'
    and profiles.role <> 'sub_admin'
    and public.shares_org(profiles.id)
  );

-- ── 9. projects_select — every org member sees a project row exists ─────
-- One added clause does double duty: it satisfies both "every org member
-- can see a project row exists" (so Phase 2 can render it as a greyed,
-- locked card) and "a sub_admin can see every project in their org" (a
-- sub_admin is always a member of their own org, so no separate clause is
-- needed here). can_access_project/can_manage_project above still gate
-- *detail* access narrower than this row-exists visibility — nothing
-- nested (categories/sub_projects/tasks) is widened by this change.
drop policy if exists "projects_select" on public.projects;
create policy "projects_select" on public.projects
  for select using (
    public.is_admin()
    or created_by = auth.uid()
    or public.is_project_manager(projects.id, auth.uid())
    or exists (
      select 1 from public.project_members pm
      where pm.project_id = projects.id and pm.user_id = auth.uid()
    )
    or (organization_id is not null and public.is_org_member(organization_id, auth.uid()))
  );

-- ── What deliberately did NOT change in this release ─────────────────────
-- * categories_select/_insert/_update/_delete still key off categories.
--   project_id, not the new sub_project_id — switching that join is a
--   Phase 2 hook, once UI actually writes sub_project_id as primary.
-- * profiles_update_admin / profiles_delete_admin are untouched and remain
--   strictly Admin-only; a sub_admin never deletes a user.
-- * Organization creation and deletion remain Admin-only.
-- * Promoting or demoting anyone to/from 'admin' or 'sub_admin' remains
--   impossible for a sub_admin (structurally, via profiles_update_sub_admin's
--   role <> 'admin'/'sub_admin' conditions on both sides).
-- * categories/tasks/sub_projects *detail* visibility was NOT widened by
--   the projects_select change above — only the project row itself is now
--   visible to every org member; opening it still requires
--   can_access_project().

-- schema-v17.sql
--
-- Fixes categories.sub_project_id's delete behavior from schema-v16.sql.
-- "on delete cascade" would destroy every category in a sub-project when that
-- sub-project is deleted. Every other container-delete here unlinks rather
-- than destroys (tasks.category_id is "on delete set null") — match that.

alter table public.categories drop constraint if exists categories_sub_project_id_fkey;
alter table public.categories
  add constraint categories_sub_project_id_fkey
  foreign key (sub_project_id) references public.sub_projects(id) on delete set null;

-- schema-v18.sql
--
-- Four follow-ups, all extending sub_admin where the underlying data already
-- has an organization to scope by, plus one deliberate reversal:
--
-- 1. delete_requests: a sub_admin may see and resolve requests for projects
--    in their own organization (previously admin-only, mirrored exactly).
-- 2. email_log: a sub_admin may read their own organization's sent-email log
--    (the table already carries organization_id — schema-v14.sql — this was
--    simply never read by anyone but the Admin).
-- 3. project_events: a sub_admin may mark their own organization's board
--    cards read (the select side already allowed this via can_access_project;
--    only the update side was still admin-only).
-- 4. profiles_update_sub_admin (schema-v16.sql): loosened so a sub_admin may
--    promote a manager or member they can already edit into a sub_admin
--    themselves — the original request asked for this explicitly ("the
--    organisation can add their own team members with the sub admin level
--    access"). Still never admin, and still never touches an existing
--    admin/sub_admin row — only the *new* value's ceiling moved.
--
-- Idempotent — safe to re-run.

-- ── 1. delete_requests ───────────────────────────────────────────────────
drop policy if exists "delete_requests_select" on public.delete_requests;
create policy "delete_requests_select" on public.delete_requests
  for select using (
    public.is_admin()
    or requested_by = auth.uid()
    or (
      public.is_sub_admin()
      and exists (
        select 1 from public.projects p
        where p.id = delete_requests.project_id
          and p.organization_id is not null
          and public.is_org_member(p.organization_id, auth.uid())
      )
    )
  );

drop policy if exists "delete_requests_update" on public.delete_requests;
create policy "delete_requests_update" on public.delete_requests
  for update using (
    public.is_admin()
    or (
      public.is_sub_admin()
      and exists (
        select 1 from public.projects p
        where p.id = delete_requests.project_id
          and p.organization_id is not null
          and public.is_org_member(p.organization_id, auth.uid())
      )
    )
  );

-- ── 2. email_log ──────────────────────────────────────────────────────────
drop policy if exists "email_log_select_admin" on public.email_log;
create policy "email_log_select_admin" on public.email_log
  for select using (
    public.is_admin()
    or (
      public.is_sub_admin()
      and organization_id is not null
      and public.is_org_member(organization_id, auth.uid())
    )
  );

-- ── 3. project_events ─────────────────────────────────────────────────────
drop policy if exists "project_events_update_admin" on public.project_events;
create policy "project_events_update_admin" on public.project_events
  for update using (public.is_admin() or public.can_access_project(project_id))
  with check (public.is_admin() or public.can_access_project(project_id));

-- ── 4. profiles_update_sub_admin ─────────────────────────────────────────
-- using (unchanged): a sub_admin may still only start from a manager/member
-- row in a shared organization — they can never select an existing
-- admin/sub_admin row to begin with.
-- with check (loosened): the new role may now be 'sub_admin' too, not just
-- manager/member — 'admin' is still never reachable.
drop policy if exists "profiles_update_sub_admin" on public.profiles;
create policy "profiles_update_sub_admin" on public.profiles
  for update using (
    public.is_sub_admin()
    and profiles.role <> 'admin'
    and profiles.role <> 'sub_admin'
    and public.shares_org(profiles.id)
  )
  with check (
    public.is_sub_admin()
    and profiles.role <> 'admin'
    and public.shares_org(profiles.id)
  );

-- schema-v19.sql
--
-- Refreshes the wording of the email templates seeded by schema-v14/v15.sql
-- to say "assignment" instead of "project", matching the UI rename. These
-- are UPDATEs, not the usual "insert ... on conflict do nothing" seed
-- pattern, because the rows already exist in any deployment that ran those
-- files — an insert would never touch them. Each UPDATE is guarded by the
-- exact original text, so it only refreshes a template still at its seeded
-- wording; an Admin's own edit in Settings → Email Templates is left alone.
-- Idempotent — safe to re-run (a second run matches nothing and changes nothing).

update public.email_templates
   set name = 'Added to an assignment',
       description = 'Sent when a person is assigned to an assignment.',
       html_body = '<p>Hello {{recipient_name}},</p><p>You have been assigned to the assignment <strong>{{project_name}}</strong>, under {{organization_name}}.</p>'
 where key = 'added_to_project'
   and name = 'Added to a project'
   and description = 'Sent when a person is assigned to a project.'
   and html_body = '<p>Hello {{recipient_name}},</p><p>You have been assigned to the project <strong>{{project_name}}</strong>, under {{organization_name}}.</p>';

update public.email_templates
   set description = 'Sent to an assignment''s managers when someone else on the assignment is assigned a task.'
 where key = 'manager_task_assigned'
   and description = 'Sent to a project''s managers when someone else on the project is assigned a task.';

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


-- schema-v22.sql
--
-- The "welcome, new account" email (schema-v14.sql) told a new user an
-- account existed but never said what to sign in with. Adds the sign-in
-- email, password, and a link to the login page, so the one email a new
-- user gets is actually enough to log in with — no separate message needed.
--
-- Same guarded-UPDATE pattern as schema-v19.sql: only touches the row if
-- it's still at its original seeded wording, so an Admin's own rewrite in
-- Settings -> Email Templates is never overwritten.
--
-- Idempotent — safe to re-run.

update public.email_templates
   set subject = 'Welcome to {{organization_name}}, {{recipient_name}} — your login details',
       html_body = '<p>Hello {{recipient_name}},</p><p>An account has been created for you on Project Manager, under <strong>{{organization_name}}</strong>, with the role of <strong>{{role}}</strong>.</p><table style="width:100%;border-collapse:collapse;margin:16px 0;"><tr><td style="padding:4px 0;color:#71717a;">Email</td><td style="padding:4px 0;"><strong>{{recipient_email}}</strong></td></tr><tr><td style="padding:4px 0;color:#71717a;">Password</td><td style="padding:4px 0;"><strong>{{recipient_password}}</strong></td></tr></table><p><a href="{{login_url}}" style="display:inline-block;padding:10px 20px;border-radius:8px;background:#0f766e;color:#ffffff;text-decoration:none;font-weight:600;">Sign in</a></p><p style="font-size:12px;color:#71717a;">Or go to {{login_url}}</p>'
 where key = 'welcome_user'
   and subject = 'Welcome to {{organization_name}}, {{recipient_name}}'
   and html_body = '<p>Hello {{recipient_name}},</p><p>An account has been created for you on Project Manager, under <strong>{{organization_name}}</strong>, with the role of <strong>{{role}}</strong>.</p><p>Sign in to get started.</p>';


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


-- schema-v25.sql
--
-- Two permission changes, both asked for directly.
--
-- 1. Deleting structure is Admin/Sub-Admin only. projects_delete,
--    sub_projects_delete and categories_delete all ran on
--    can_manage_project(), which carries a manager branch -- so a manager
--    could delete an assignment, a sub-assignment or a category. They now
--    run on can_delete_structure(), which is can_manage_project() without
--    that branch.
--
-- 2. A Sub-Admin can ask for an organization to be deleted. Actually
--    deleting one stays Admin-only (organizations_delete_admin from
--    schema-v16.sql is untouched) -- this only gives the request somewhere
--    to live, reusing delete_requests, which schema-v7.sql already made
--    multi-kind when assignments got the same treatment. project_id becomes
--    nullable because an organization request has no project.
--
-- Idempotent -- safe to re-run.

-- ── 1. Deleting structure ───────────────────────────────────────────────
-- can_manage_project() minus the manager branch. It reads public.projects
-- from inside a policy on public.projects, which is safe for exactly the
-- reason can_manage_project() already does it: security definer, so the
-- lookup runs as the function owner and never re-enters the policy being
-- evaluated. (See schema-v24.sql for what happens when that rule is broken.)
create or replace function public.can_delete_structure(pid uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.is_admin()
    or (public.is_sub_admin() and exists (
      select 1 from public.projects p
      where p.id = pid
        and p.organization_id is not null
        and public.is_org_member(p.organization_id, auth.uid())
    ));
$$;

drop policy if exists "projects_delete" on public.projects;
create policy "projects_delete" on public.projects
  for delete using (public.can_delete_structure(id));

drop policy if exists "sub_projects_delete" on public.sub_projects;
create policy "sub_projects_delete" on public.sub_projects
  for delete using (public.can_delete_structure(project_id));

drop policy if exists "categories_delete" on public.categories;
create policy "categories_delete" on public.categories
  for delete using (public.can_delete_structure(project_id));

-- Left alone on purpose: tasks_delete stays on can_manage_project(), so a
-- manager still deletes a task directly and a member still raises a delete
-- request for one. That split was the point of this change, not collateral.

-- ── 2. Organization delete requests ─────────────────────────────────────
alter table public.delete_requests alter column project_id drop not null;
alter table public.delete_requests
  add column if not exists organization_id uuid references public.organizations(id) on delete cascade;

alter table public.delete_requests drop constraint if exists delete_requests_kind_check;
alter table public.delete_requests
  add constraint delete_requests_kind_check check (kind in ('task', 'project', 'organization'));

-- The insert policy was can_access_project(project_id) alone, which is NULL
-- -- so not true -- for a request that has no project. An organization
-- request comes from whoever may manage that organization, Admin or one of
-- its Sub-Admins, which is exactly what can_manage_org() already answers.
drop policy if exists "delete_requests_insert" on public.delete_requests;
create policy "delete_requests_insert" on public.delete_requests
  for insert with check (
    (project_id is not null and public.can_access_project(project_id))
    or (
      kind = 'organization'
      and organization_id is not null
      and public.can_manage_org(organization_id)
    )
  );

-- delete_requests_select and _update are deliberately untouched, and that
-- is what makes this a request rather than a back door: the Sub-Admin sees
-- their own row through "requested_by = auth.uid()", the Admin sees every
-- row, and schema-v18.sql's Sub-Admin branch on _update joins through
-- public.projects, which is false when project_id is null. So a Sub-Admin
-- cannot resolve an organization request -- only the Admin can.
-- schema-v26.sql
--
-- Integration tokens: a token-based API authentication system.
-- Anyone can request a token; only the Admin approves. Approved tokens
-- grant programmatic read or read+write access to everything the holder
-- can see in the app (same RLS-equivalent scope as their browser session,
-- enforced in application code since API callers have no Supabase session).
--
-- Idempotent — safe to re-run.
-- Run in Supabase: Dashboard -> SQL Editor -> New query -> paste -> Run.

-- ── Token requests ──────────────────────────────────────────────────────

create table if not exists public.integration_token_requests (
  id            uuid primary key default gen_random_uuid(),
  requested_by  uuid not null references public.profiles(id) on delete cascade,
  name          text not null,
  access_level  text not null default 'read'
                  check (access_level in ('read', 'read_write')),
  reason        text,
  status        text not null default 'pending'
                  check (status in ('pending', 'approved', 'rejected')),
  created_at    timestamptz not null default now(),
  resolved_at   timestamptz,
  resolved_by   uuid references public.profiles(id) on delete set null
);

alter table public.integration_token_requests enable row level security;

drop policy if exists "itr_select" on public.integration_token_requests;
create policy "itr_select" on public.integration_token_requests
  for select using (public.is_admin() or requested_by = auth.uid());

drop policy if exists "itr_insert" on public.integration_token_requests;
create policy "itr_insert" on public.integration_token_requests
  for insert with check (requested_by = auth.uid());

drop policy if exists "itr_update" on public.integration_token_requests;
create policy "itr_update" on public.integration_token_requests
  for update using (public.is_admin());

do $$ begin
  alter publication supabase_realtime add table public.integration_token_requests;
exception when duplicate_object then null; end $$;

-- ── Tokens ──────────────────────────────────────────────────────────────

create table if not exists public.integration_tokens (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid not null references public.profiles(id) on delete cascade,
  request_id      uuid references public.integration_token_requests(id) on delete set null,
  name            text not null,
  prefix          text not null,
  encrypted_token text not null,
  access_level    text not null default 'read'
                    check (access_level in ('read', 'read_write')),
  last_used_at    timestamptz,
  revoked_at      timestamptz,
  created_at      timestamptz not null default now()
);

alter table public.integration_tokens enable row level security;

-- Users see their own tokens; Admin sees all. No insert/update/delete
-- policies — all writes go through the service client in server actions.
drop policy if exists "it_select" on public.integration_tokens;
create policy "it_select" on public.integration_tokens
  for select using (public.is_admin() or user_id = auth.uid());

do $$ begin
  alter publication supabase_realtime add table public.integration_tokens;
exception when duplicate_object then null; end $$;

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
