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
