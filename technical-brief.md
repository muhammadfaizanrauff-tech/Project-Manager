# ProjectManagerCAC — Technical Brief

**Prepared:** 2026-12-12 · **Audience:** external engineer performing audit & redesign

---

## 1. STACK & DEPLOY

| Layer | Detail |
|-------|--------|
| Framework | Next.js **16.2.10** (App Router), React **19.2.4**, TypeScript |
| Styling | Tailwind CSS **v4** (`@theme inline` in `globals.css`), shadcn/ui (style `base-nova`, `components.json`) |
| Database / Auth | **Supabase** — Postgres, Auth (email/password), Storage (project logos), Row-Level Security |
| Drag-and-drop | `@dnd-kit/core` + `@dnd-kit/sortable` (Kanban board, table row reorder) |
| Charts | `recharts` **3.9.2** (dashboards) |
| Import/Export | `papaparse` (CSV), `xlsx` 0.18.5 (Excel), `jsPDF` + `jspdf-autotable` (PDF) |
| Email | `resend` **6.17.2** — degrades to console warning when `RESEND_API_KEY` is unset |
| Animation | `motion` (Framer Motion fork, **12.42.2**) |
| Hosting | **Vercel** (Hobby plan), project slug `project-manager`, live at `app.projectmanagercac.online` |

**Local dev:** `npm install && npm run dev` → `localhost:3000`. Requires `.env.local` with:
`NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`,
`CREDENTIALS_ENCRYPTION_KEY`, `RESEND_API_KEY` (optional), `CRON_SECRET` (optional),
`NEXT_PUBLIC_APP_NAME` (optional).

**Migrations:** Plain SQL files (`schema.sql`, then `schema-v2.sql` … `schema-v26.sql`) run manually in the Supabase SQL Editor. All are idempotent (`create table if not exists`, `drop policy if exists`). No migration tool, no ORM. `schema-catch-up.sql` concatenates v3-onward for fast onboarding of new environments.

**Tests / CI:** None. No test runner, no CI pipeline, no linting gate. `npm run lint` (ESLint flat config, `next/core-web-vitals` + `next/typescript`) exists but is not automated.

---

## 2. FOLDER MAP

```
├── schema.sql, schema-v2…v26.sql   # DB migrations (run in Supabase SQL Editor)
├── schema-catch-up.sql              # v3+ concatenated for new deploys
├── scripts/                         # One-off setup: seed-admin.mjs, setup-storage.mjs
├── src/
│   ├── proxy.ts                     # Next.js 16 "proxy" (replaces middleware.ts)
│   ├── app/
│   │   ├── layout.tsx               # Root layout (ThemeProvider, fonts)
│   │   ├── page.tsx                 # Marketing landing page
│   │   ├── login/                   # Login form + server action
│   │   ├── change-password/         # Self-service password change
│   │   ├── auth/callback/           # Supabase OAuth callback
│   │   ├── api/cron/send-scheduled-emails/  # Cron-hit email endpoint
│   │   ├── api/v1/[...path]/        # REST API (integration tokens)
│   │   └── (app)/                   # Authenticated shell (requireUser)
│   │       ├── layout.tsx           # Calls requireUser(), renders AppShell
│   │       ├── dashboard/           # Global dashboard + global CSV import
│   │       ├── projects/            # Assignment list/grid, create, per-project workspace
│   │       │   └── [id]/            # Table view, Kanban, project dashboard, task sheet
│   │       ├── settings/            # 12-tab settings (profile → email inbox)
│   │       ├── notifications/       # User notifications + admin event board
│   │       ├── handbook/            # In-app manual (anchor targets for HelpTip)
│   │       └── organizations/[id]/  # Organization detail page
│   ├── components/
│   │   ├── ui/                      # shadcn/ui primitives (button, dialog, etc.)
│   │   ├── app-shell.tsx            # Sidebar + mobile sheet, role-aware nav
│   │   ├── task-chips.tsx           # StatusSelect, PrioritySelect (shared)
│   │   ├── help-tip.tsx             # Contextual help linking to handbook
│   │   ├── notification-bell.tsx    # Header notification badge
│   │   └── marketing/              # Landing-page sections
│   └── lib/
│       ├── supabase/                # 4 client constructors: server, client, middleware, service
│       ├── auth.ts                  # requireUser(), getCurrentProfile(), isImpersonating()
│       ├── crypto.ts                # AES-256-GCM encrypt/decrypt (passwords, impersonation)
│       ├── projects.ts, tasks.ts    # Read-side data fetchers (server-only)
│       ├── notifications.ts         # publishEvent() → project_events + notifications
│       ├── audit.ts                 # recordAudit() → audit_log
│       ├── email.ts                 # Resend transactional email
│       ├── scheduled-emails.ts      # Digest + due-date reminder queue
│       ├── integration-tokens.ts    # API token generate/validate/encrypt
│       ├── organizations.ts         # Org roster helpers (service client)
│       └── export-utils.ts          # CSV, Excel, PDF builders
```

**Why `/projects` when the UI says "Assignments":** The domain evolved after the routes were created. The URL slug stayed `projects` while the user-facing label was renamed to "Assignments." Sub-projects likewise display as "Sub-Assignments" and categories display as "Categories." A rename of the route would break bookmarks and deep links without functional benefit.

---

## 3. DATA MODEL

Listed in dependency order. All UUIDs, all in `public` schema.

| Table | Purpose | Key columns / relationships |
|-------|---------|---------------------------|
| `profiles` | User record, extends `auth.users` | `id` (FK → auth.users), `full_name`, `role` (admin/sub_admin/manager/member), `avatar_url`, `theme`, `created_by` |
| `credentials` | Reversibly encrypted copy of each user's password | `user_id` (PK, FK → profiles), `encrypted_password` (AES-256-GCM) |
| `organizations` | Tenancy boundary | `id`, `name`, `description`, `logo_url`, `created_by` |
| `organization_members` | Who belongs to which org | `org_id` + `user_id` (composite PK) |
| `projects` | An "Assignment" | `id`, `name`, `organization_id`, `manager_id`, `created_by`, `start_date`, `end_date`, `logo_url` |
| `project_managers` | Many-to-many managers on a project | `project_id` + `user_id` |
| `project_members` | Many-to-many members on a project | `project_id` + `user_id` |
| `project_folders` | Grouping folders for the assignment list (v13) | `id`, `name`, `owner_id`, `position` |
| `sub_projects` | "Sub-Assignments" under a project (v16) | `id`, `project_id`, `name`, `color`, `position`, `assignee_id` |
| `categories` | Grouping inside a sub-project (or directly under a project) | `id`, `project_id`, `sub_project_id`, `name`, `position`, `assignee_id` |
| `tasks` | Work items | `id`, `project_id`, `category_id`, `serial_no`, `name`, `description`, `priority` (enum), `status_id`, `due_date`, `due_time`, `assignee_id`, `estimate_minutes`, `recurrence`, `import_batch_id`, `created_by`, `position` |
| `task_assignees` | Multi-assignee join table (v23) | `task_id` + `user_id` |
| `statuses` | Configurable per-workspace statuses | `id`, `label`, `color`, `position`, `is_done` |
| `subtasks` | Checklist items under a task | `id`, `task_id`, `title`, `done` |
| `comments` | Task comments | `id`, `task_id`, `user_id`, `body`, `created_at` |
| `labels` | Project-scoped labels | `id`, `project_id`, `name`, `color` |
| `task_labels` | M2M tasks ↔ labels | `task_id` + `label_id` |
| `task_dependencies` | Task → dependency links | `task_id` + `depends_on_id` |
| `time_logs` | Manual time entries per task | `id`, `task_id`, `user_id`, `minutes`, `note` |
| `favorites` | Starred projects per user | `user_id` + `project_id` |
| `meeting_links` | Shared recurring call links | `id`, `title`, `url`, `created_by` |
| `notifications` | Per-user notification rows | `id`, `user_id`, `type`, `title`, `body`, `link`, `read_at`, `project_id`, `task_id`, `actor_id` |
| `project_events` | Per-project event log (Admin board) | `id`, `project_id`, `task_id`, `actor_id`, `type`, `title`, `body`, `meta`, `read_by_admin_at` |
| `audit_log` | Actor + action + entity audit trail | `id`, `actor_id`, `action`, `entity_type`, `entity_id`, `meta` |
| `import_batches` | CSV/Excel import run metadata | `id`, `project_id`, `file_name`, `row_count`, `created_by` |
| `activity_log` | Older per-task activity entries (v2) | `id`, `task_id`, `user_id`, `type`, `meta` |
| `delete_requests` | Soft-delete approval workflow (member → admin) | `id`, `task_id`, `project_id`, `requested_by`, `status` |
| `password_change_requests` | Member requests a password change, admin approves (v5) | `id`, `user_id`, `encrypted_password`, `status` |
| `impersonation_log` | Records when admin/manager "switches to" another user (v4) | `id`, `impersonator_id`, `target_id` |
| `email_templates` | Admin-editable email templates (v14) | `id`, `slug`, `subject`, `body_html` |
| `email_log` | Every email the system sent | `id`, `template_slug`, `to_email`, `subject`, `organization_id` |
| `scheduled_emails` | Queued digests and due-date reminders | `id`, `kind`, `task_id`, `send_at`, `sent_at`, `organization_id` |
| `integration_token_requests` | Member/manager requests an API token (v26) | `id`, `user_id`, `name`, `access_level`, `status` |
| `integration_tokens` | Issued API tokens (v26) | `id`, `user_id`, `prefix`, `encrypted_token`, `access_level`, `revoked_at` |

---

## 4. PERMISSIONS

### Roles

`app_role` enum: **admin**, **sub_admin** (added app-side, stored as the same DB column), **manager**, **member**. Enforcement is split:

- **RLS policies** (Postgres) — the real authorization layer. Every table has `alter table … enable row level security`. Policies call `security definer` helper functions to avoid recursion: `is_admin()`, `is_manager()`, `can_access_project(pid)`, `can_manage_project(pid)`, `shares_org(uid)`, `shares_project(uid)`.
- **App-level `requireRole()`** — a server-action guard in `src/app/(app)/settings/actions.ts` that reads the caller's profile role and throws if insufficient. Used for admin-only operations like password reveal and user management.

### RLS policy summary (one line each)

**profiles:** SELECT → self, admin, shares_org, shares_project. UPDATE → self or admin. DELETE → admin only. Sub-admin can update non-admin profiles.
**credentials:** SELECT → admin only (service-client reads bypass this for the app server).
**organizations:** SELECT → admin or member of org. INSERT/UPDATE/DELETE → admin (sub-admin can update orgs they belong to, v16).
**organization_members:** SELECT → admin or same-org member. WRITE → admin only.
**projects:** SELECT → admin, creator, assigned manager, assigned member (`can_access_project`). INSERT → authenticated + org membership check. UPDATE → admin or `can_manage_project`. DELETE → admin or `can_manage_project`.
**project_managers / project_members:** SELECT/WRITE → gated by `can_access_project` or `can_manage_project`.
**sub_projects:** SELECT/INSERT/UPDATE/DELETE → `can_access_project` for reads, `can_manage_project` for writes.
**categories:** SELECT → `can_access_project`. INSERT/UPDATE/DELETE → `can_manage_project`.
**tasks:** SELECT → `can_access_project`. INSERT → `can_access_project`. UPDATE → `can_access_project`. DELETE → admin or `can_manage_project`.
**task_assignees:** SELECT → `can_access_project`. WRITE → `can_access_project`.
**comments:** SELECT → `can_access_project`. INSERT → `can_access_project`. DELETE → author, admin, or project manager.
**statuses:** SELECT → all authenticated. WRITE → admin only.
**notifications:** SELECT → own rows only. INSERT → service client. UPDATE → own rows.
**project_events:** SELECT → admin only. INSERT → service client. UPDATE → admin.
**audit_log:** SELECT → own rows or admin.
**import_batches:** SELECT/INSERT/DELETE → `can_access_project`.
**delete_requests, password_change_requests:** SELECT → requestor or admin. INSERT → authenticated. UPDATE → admin.
**integration_tokens / integration_token_requests:** SELECT → own or admin. WRITE → own or admin.

### Representative policy snippet

```sql
-- schema-v10.sql: projects are visible only to admin, their
-- creator, an assigned manager, or an assigned member.
create policy "projects_select" on public.projects
  for select using (
    public.is_admin()
    or created_by = auth.uid()
    or public.is_project_manager(projects.id, auth.uid())
    or exists (
      select 1 from public.project_members pm
      where pm.project_id = projects.id
        and pm.user_id = auth.uid()
    )
  );
```

---

## 5. AUTH & PASSWORDS

### How passwords are stored

Passwords are **reversibly encrypted**, not hashed. `src/lib/crypto.ts` uses Node's `crypto` module with **AES-256-GCM**. The 256-bit encryption key comes from the env var `CREDENTIALS_ENCRYPTION_KEY` (a hex string, server-only, never stored in the database). Every user's plaintext password is encrypted at sign-up / password change and stored in `public.credentials.encrypted_password` as a base64 blob containing `[12-byte IV | 16-byte auth tag | ciphertext]`.

### Encrypt / decrypt snippet

```ts
// src/lib/crypto.ts
export function encryptPassword(plain: string) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key(), iv);
  const encrypted = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([iv, tag, encrypted]).toString("base64");
}

export function decryptPassword(encoded: string) {
  const buf = Buffer.from(encoded, "base64");
  const iv = buf.subarray(0, 12);
  const tag = buf.subarray(12, 28);
  const encrypted = buf.subarray(28);
  const decipher = crypto.createDecipheriv("aes-256-gcm", key(), iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(encrypted), decipher.final()]).toString("utf8");
}
```

### Who can view passwords

Only **Admin** role. The server action `revealUserPassword()` in `src/app/(app)/settings/actions.ts` calls `await requireRole("admin")` before decrypting. The UI is in the Users tab (`settings/users-tab.tsx`): an admin clicks "View password" on any user row, which calls the action and displays the plaintext in a dialog.

### Password requests

Members and managers cannot change their own password directly (there is no self-service reset that returns the plaintext). Instead they submit a `password_change_requests` row containing their desired new password (encrypted with the same AES-256-GCM). The admin reviews these in the **Password Requests** tab (`settings/password-requests-tab.tsx`), can reveal the requested password, and approve or reject. Approving calls `supabase.auth.admin.updateUserById` with the decrypted value and upserts the credentials row.

### Audit logging of password operations

Password **changes** (`changeUserPassword`) are recorded via `recordAudit()` with action `password.change`. Password **reveals** (`revealUserPassword`) are **not** audited — there is no `recordAudit` call wrapping the reveal action. No re-authentication is required before viewing a password.

### 2FA

**Does not exist.** The app relies solely on email/password via Supabase Auth. The `schema.sql` comment recommends enabling 2FA on the admin account, but no TOTP/WebAuthn flow is implemented.

### Impersonation

Admins and managers can "switch to" another user (`src/app/(app)/impersonate-actions.ts`). The impersonator's real session tokens are AES-encrypted into a cookie (`pm_impersonator`) using the same `crypto.ts` cipher, and a new Supabase session is created as the target user. Logged in `impersonation_log`.

---

## 6. KEY SCREENS

| Screen | File(s) | Data loading |
|--------|---------|-------------|
| **Landing page** | `src/app/page.tsx` (365 LOC) | Static — no data fetch, pure marketing |
| **Login** | `src/app/login/page.tsx` + `login-form.tsx` | Client form → server action (`actions.ts`) → `supabase.auth.signInWithPassword` |
| **Global Dashboard** | `src/app/(app)/dashboard/page.tsx` → `global-dashboard.tsx` (728 LOC) | Server Component calls `src/lib/dashboard.ts` (cross-project stats). No realtime. |
| **Assignments list** | `src/app/(app)/projects/page.tsx` → `projects-grid.tsx` | Server Component calls `src/lib/projects.ts` → `src/lib/folders.ts` |
| **Assignment Table view** | `projects/[id]/page.tsx` → `project-workspace.tsx` → `table-view.tsx` (1,708 LOC) | Server Component pre-fetches tasks/categories/sub-projects/statuses/members; passes as props. No realtime subscription. |
| **Kanban** | `projects/[id]/kanban-view.tsx` (788 LOC) | Dynamically imported (`next/dynamic`), same server-fetched props from workspace |
| **Assignment Dashboard** | `projects/[id]/project-dashboard.tsx` | Dynamically imported, same server-fetched props, recharts for charts |
| **Task modal (sheet)** | `projects/[id]/task-sheet.tsx` (438 LOC) + `task-sheet-checklist.tsx`, `task-sheet-links.tsx`, `task-sheet-time.tsx` | Opens as a drawer, populated from parent state; extras (checklist, time logs, links) fetched on-demand via `extras-fetch-actions.ts` |
| **Notifications** | `notifications/page.tsx` → `notification-list.tsx` + `admin-event-board.tsx` | Server fetch of `notifications` table (user) / `project_events` (admin Kanban board). No realtime/websocket. |
| **Settings** | `settings/page.tsx` → `settings-tabs.tsx` (12 tabs total) | Server Component fetches profile, orgs, users, statuses, templates, tokens, etc. Each tab is its own Client Component file. |
| **Handbook** | `handbook/page.tsx` → `handbook-content.tsx` + `system-map.tsx` | Static content, no data fetch. Section IDs are `<HelpTip>` anchor targets. |

**Realtime:** There are **no** Supabase Realtime subscriptions anywhere in the codebase. All data is fetched server-side and passed down as props. Updates appear after `revalidatePath` triggers a server re-render on the next navigation.

---

## 7. TABLE VIEW

**File:** `src/app/(app)/projects/[id]/table-view.tsx` (1,708 lines) + `table-toolbar.tsx`.

**Columns:** Defined in `table-toolbar.tsx` as a static array:
```ts
export type ColumnKey = "description" | "priority" | "status" | "dueDate" | "comments";
export const ALL_COLUMNS: { key: ColumnKey; label: string }[] = [
  { key: "description", label: "Description" },
  { key: "priority",    label: "Priority" },
  { key: "status",      label: "Status" },
  { key: "dueDate",     label: "Due date" },
  { key: "comments",    label: "Comments" },
];
```

Three additional columns are always visible (not toggleable): checkbox, serial number, and task name. Column widths are set via Tailwind classes on each `<td>` — there is no resizable-column system or width persistence.

**Collapse state:** Categories and sub-projects start **collapsed** on every page load (line 694: `const [expanded, setExpanded] = useState<Set<string>>(new Set())`). The expanded set is tracked in React state only — it is **not persisted** to the database, localStorage, or URL. Navigating away and back resets everything to collapsed.

**Row rendering:** Each row is wrapped in `memo(TaskRow)` for performance; callbacks are pre-stabilized so React.memo is not defeated by fresh closures. Drag-and-drop reordering uses `@dnd-kit/sortable`.

---

## 8. THEME & DESIGN SYSTEM

**Token source:** `src/app/globals.css` using Tailwind v4's `@theme inline` block. Two layers of tokens:

1. **Tailwind/shadcn tokens** — standard `--background`, `--foreground`, `--primary`, `--accent`, `--sidebar-*`, `--chart-1…5`, `--destructive`, etc. These feed all `bg-primary`, `text-muted-foreground` utilities.
2. **`--ds-*` tokens** — custom design-system values (`--ds-radius-*`, `--ds-shadow-*`, `--ds-page-max`, `--ds-gradient-*`, `--ds-ease-*`, `--ds-duration-*`) used by the marketing landing page and global layout. These have no Tailwind utility equivalents and are referenced directly in CSS/inline styles.

**Dark mode:** Toggled via a `.dark` class on `<html>` (managed by `src/components/theme-provider.tsx` wrapping `next-themes`). The `.dark` block in `globals.css` overrides all light tokens (line 182+). Custom variant: `@custom-variant dark (&:is(.dark *))`.

**Status / priority colors:** Statuses have a user-configurable `color` column in the `statuses` table, rendered via `StatusSelect` and `PrioritySelect` in `src/components/task-chips.tsx`. Priority uses a hardcoded style map (`PRIORITY_STYLES`). Fallback accent colors for categories/sub-projects come from `src/lib/colors.ts` — a deterministic hash of the entity ID into a fixed 6-color palette.

**Shared UI:** `src/components/ui/` contains 20+ shadcn/ui primitives. App-level shared components (`app-shell.tsx`, `task-chips.tsx`, `help-tip.tsx`, `notification-bell.tsx`, `empty-illustration.tsx`, `multi-select.tsx`) live in `src/components/`.

---

## 9. INTEGRATIONS

### GHL (GoHighLevel)

**Not integrated.** There is no GHL code, webhook handler, or OAuth flow anywhere in the codebase. The MCP server `claude.ai GHL` is listed in the environment but requires separate authorization and is not wired to this app.

### Email sending

- **Transactional email:** `src/lib/email.ts` (466 LOC) via Resend. Called fire-and-forget from task actions. Templates stored in `email_templates` table, editable from Settings → Email Templates (`settings/email-templates-tab.tsx`).
- **Scheduled emails:** `src/lib/scheduled-emails.ts` manages a queue in the `scheduled_emails` table. Two kinds: (a) 15-minute "task edited" digests that collapse rapid edits into one email, (b) 48h/24h/4h due-date reminders. Plus a daily Admin digest sent at 9 AM local time.
- **Email inbox:** Settings → Email Inbox (`settings/email-inbox-tab.tsx`, `settings/email-actions.ts`) shows the `email_log` table — a read-only record of every email sent. Admin only.
- **Trigger:** A single cron endpoint `src/app/api/cron/send-scheduled-emails/route.ts` processes the queue. It's hit by an external scheduler (cron-job.org) every few minutes via `GET` with `Authorization: Bearer <CRON_SECRET>`. Vercel's own cron is too infrequent (Hobby plan = once/day).

### Meeting links

Shared workspace links stored in `meeting_links` table. CRUD in `settings/meeting-links-tab.tsx`. No calendar integration — just URL storage.

### API / Integrations tab

**New (v26).** `src/app/api/v1/[...path]/route.ts` exposes a REST API authenticated by bearer tokens (`pmk_*` prefix). Tokens are AES-encrypted in `integration_tokens`, managed via the Settings → Integrations tab (`settings/integrations-tab.tsx`). Members/managers request tokens; admins approve. Endpoints: `GET /api/v1/me`, `GET /api/v1/organizations`, `GET /api/v1/projects`, `GET /api/v1/projects/:id/tasks`, `POST` and `PATCH` for tasks and comments. Auth logic in `src/lib/api-auth.ts`, token generation/validation in `src/lib/integration-tokens.ts`.

### CSV / Excel import

Per-project: `projects/[id]/import-dialog.tsx` → `import-actions.ts`. Global: `dashboard/global-import-dialog.tsx` → `import-data-actions.ts`. Writes an `import_batches` row before inserting tasks; each task carries `import_batch_id`. Filter by batch is supported in the table toolbar.

### JSON import/export

`projects/[id]/json-actions.ts` — full project structure export (sub-projects, categories, tasks) as JSON, and import from same format. Used for project cloning across environments.

### Exports

`projects/[id]/export-menu.tsx` triggers CSV, Excel, or PDF export. Build logic in `src/lib/export-utils.ts`. PDF uses `jsPDF` with `jspdf-autotable`, includes the project logo and sub-project color coding.

### Recurring tasks

Configured per-task (`recurrence`: none/daily/weekly/monthly). When a task is marked with the "done" status, `handleRecurrence()` in `task-actions.ts` (line 592) auto-creates the next occurrence with dates rolled forward. Fire-and-forget, no cron needed.

### Notifications

`src/lib/notifications.ts` — `publishEvent()` writes one `project_events` row + one `notifications` row per recipient. Triggered from task actions (comment, assignment, status change, import, delete request). No push notifications, no WebSocket — users see notifications on page load only.

---

## 10. KNOWN ISSUES

1. **No test suite at all.** Zero unit, integration, or E2E tests. No CI pipeline. The only quality gate is manual `npm run lint`.

2. **No realtime updates.** Despite Supabase Realtime being available, the app never subscribes. Two users editing the same project will overwrite each other's changes on the next `revalidatePath` cycle.

3. **Password reveals are not audited.** `revealUserPassword()` has no `recordAudit()` call. An admin can view any user's plaintext password with no trail. Password *changes* are audited, but *views* are not.

4. **No re-authentication for sensitive operations.** Viewing passwords, impersonating users, and revoking tokens require only the existing session cookie — no password re-entry or step-up auth.

5. **Reversible password storage.** Intentional product decision, but any breach of `CREDENTIALS_ENCRYPTION_KEY` or the Supabase service-role key exposes every user's plaintext password.

6. **1,708-line table-view.tsx.** The largest single component. Mixes rendering, state management, drag-drop, inline editing, filtering, bulk actions, and sub-project/category grouping in one file.

7. **Collapse state not persisted.** Every visit to a project resets all sub-project/category sections to collapsed, which is disruptive for large projects.

8. **No CSRF protection on cron endpoint.** Guarded only by bearer token comparison; no rate limiting, no IP allowlist.

9. **Service client used in API route.** `src/app/api/v1/[...path]/route.ts` authenticates via token then uses a service client that bypasses RLS entirely. Any bug in the endpoint logic grants full DB access.

10. **Email sending is fire-and-forget with no retry.** If Resend is down, the email is silently lost. No dead-letter queue or delivery tracking beyond `email_log`.

11. **No `TODO` / `FIXME` markers in source.** The codebase has zero `TODO` or `FIXME` comments, which either means technical debt is untracked or undocumented.

---

## 11. MOBILE

**Approach:** Responsive Tailwind utilities throughout — `sm:`, `md:`, `lg:` breakpoints. No dedicated mobile components or separate mobile routes.

**Sidebar:** `src/components/app-shell.tsx` renders two versions:
- **Desktop** (`hidden sm:flex`, sticky sidebar with collapsible width, state in localStorage `sidebar-collapsed`).
- **Mobile** (`Sheet` component from shadcn/ui, slides in from left, triggered by hamburger `Menu` icon in a top bar).

**Table view:** The assignment table scrolls horizontally on small screens (`min-w-[840px]` on the `<table>` element). No responsive column hiding or card-based mobile layout.

**Landing page:** Marketing page uses `sm:` / `lg:` breakpoints for responsive bento grid, feature cards, and section padding. Floating UI cards are `hidden sm:block`.

**Weak spots:** The table-heavy project workspace is functional but cramped on mobile. The Kanban board inherits the same horizontal scroll. Settings tabs use a dropdown selector on small screens. No mobile-specific task creation or gesture-based interactions.

---

## RISK SUMMARY

1. **Reversible password encryption** — a single leaked env var (`CREDENTIALS_ENCRYPTION_KEY`) exposes every user's plaintext password with no secondary defense (no 2FA, no re-auth, no view audit trail).
2. **Zero test coverage and no CI** — every deploy is a manual push with no automated safety net; regressions are caught by users.
3. **Service-client API route** — the REST API bypasses all RLS, so any authorization bug in the route handler is a full data breach.
4. **No realtime** — concurrent edits silently overwrite each other; there is no conflict detection or optimistic locking.
5. **1,700-line monolith component** (`table-view.tsx`) — the highest-traffic screen is the hardest to modify safely; a refactor here is a prerequisite for any significant UI redesign.
