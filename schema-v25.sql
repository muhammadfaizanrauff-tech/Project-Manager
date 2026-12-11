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
