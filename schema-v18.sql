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
