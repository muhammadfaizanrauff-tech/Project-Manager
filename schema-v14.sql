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
