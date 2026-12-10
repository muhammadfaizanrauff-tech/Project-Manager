import "server-only";
import { Resend } from "resend";
import { createServiceClient } from "@/lib/supabase/service";
import { getTemplateForSend, renderTemplate, type EmailTemplateKey } from "@/lib/email-templates";
import { DEFAULT_TIMEZONE, formatDueDate } from "@/lib/timezone";

const FROM_ADDRESS = "Project Manager <notifications@updates.projectmanagercac.online>";
const LOGIN_URL = "https://app.projectmanagercac.online/login";

function getResend() {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) return null;
  return new Resend(apiKey);
}

type LogFields = {
  organizationId?: string | null;
  projectId?: string | null;
  taskId?: string | null;
};

async function logEmail(
  templateKey: string,
  subject: string,
  recipientId: string,
  recipientEmail: string | null,
  status: "sent" | "skipped" | "failed",
  error: string | null,
  fields: LogFields,
) {
  try {
    const service = createServiceClient();
    await service.from("email_log").insert({
      organization_id: fields.organizationId ?? null,
      project_id: fields.projectId ?? null,
      task_id: fields.taskId ?? null,
      recipient_id: recipientId,
      recipient_email: recipientEmail,
      template_key: templateKey,
      subject,
      status,
      error,
    });
  } catch (err) {
    // The organization inbox is a convenience, never the thing that gates an
    // actual send, so a logging failure is only ever a console warning.
    console.warn("[email] could not write email_log row:", err);
  }
}

async function getUserEmail(userId: string): Promise<string | null> {
  const service = createServiceClient();
  const { data } = await service.auth.admin.getUserById(userId);
  return data.user?.email ?? null;
}

export async function getUserName(userId: string): Promise<string | null> {
  const service = createServiceClient();
  const { data } = await service.from("profiles").select("full_name").eq("id", userId).maybeSingle();
  return data?.full_name ?? null;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function chipHtml(background: string, foreground: string, label: string): string {
  return `<span style="display:inline-block;padding:2px 10px;border-radius:999px;font-size:12px;font-weight:600;line-height:1.6;background:${background};color:${foreground};white-space:nowrap;">${escapeHtml(label)}</span>`;
}

// Same hex pairs as PRIORITY_STYLES in src/components/task-chips.tsx, so a
// priority reads the same color in the app and in an email about it.
const PRIORITY_CHIP_STYLES: Record<string, { bg: string; fg: string; label: string }> = {
  high: { bg: "#ffe2dd", fg: "#5d1715", label: "High" },
  medium: { bg: "#fdecc8", fg: "#402c1b", label: "Medium" },
  low: { bg: "#dbeddb", fg: "#1c3829", label: "Low" },
};

function priorityChip(priority: string | null): string {
  const style = priority ? PRIORITY_CHIP_STYLES[priority.toLowerCase()] : undefined;
  if (!style) return chipHtml("#e4e4e7", "#3f3f46", priority || "Not set");
  return chipHtml(style.bg, style.fg, style.label);
}

// Mirrors statusChipStyle in src/components/task-chips.tsx: a 15% wash of the
// workspace's own configured status color, with the full color as the text —
// the status color is per-workspace, so this always matches whatever that
// workspace picked, never a fixed palette.
function statusChip(label: string | null, color: string | null): string {
  if (!label) return chipHtml("#e4e4e7", "#3f3f46", "Not set");
  const hex = color || "#6366f1";
  return chipHtml(`${hex}26`, hex, label);
}

// A due-date reminder gets more urgent-looking the closer it is, the same way
// an overdue project is called out in red elsewhere in the app.
const REMINDER_STYLES: Record<"48h" | "24h" | "4h", { bg: string; fg: string; label: string }> = {
  "48h": { bg: "#dbeafe", fg: "#1e3a8a", label: "Due in 48 hours" },
  "24h": { bg: "#fef3c7", fg: "#78350f", label: "Due in 24 hours" },
  "4h": { bg: "#fee2e2", fg: "#7f1d1d", label: "Due in 4 hours — urgent" },
};

function reminderBanner(kind: "48h" | "24h" | "4h"): string {
  const style = REMINDER_STYLES[kind];
  return `<div style="margin:0 0 16px;padding:8px 14px;border-radius:8px;background:${style.bg};color:${style.fg};font-size:13px;font-weight:600;">${style.label}</div>`;
}

/**
 * Every templated email shares this shell: a brand bar, the subject repeated
 * as a heading, an optional urgency banner (due-date reminders only), the
 * template's own body, and a preheader — the one-line summary inboxes show
 * next to the subject, hidden from the rendered email itself behind
 * `display:none` so it never doubles as visible copy.
 */
function layout(title: string, body: string, preheader: string, banner?: string) {
  return `
    <div style="display:none;max-height:0;overflow:hidden;opacity:0;mso-hide:all;">${escapeHtml(preheader)}</div>
    <div style="font-family: -apple-system, Segoe UI, sans-serif; max-width: 520px; margin: 0 auto; padding: 24px; color: #18181b;">
      <p style="font-size: 12px; font-weight: 600; letter-spacing: 0.02em; text-transform: uppercase; color: #0f766e; margin: 0 0 12px;">Project Manager</p>
      ${banner ?? ""}
      <h2 style="font-size: 18px; margin: 0 0 12px;">${title}</h2>
      <div style="font-size: 14px; line-height: 1.6; color: #3f3f46;">${body}</div>
    </div>
  `;
}

/** One short line per template, shown as the inbox preview next to the
 *  subject — states plainly what the email is about even before it's opened. */
function preheaderFor(key: EmailTemplateKey, vars: Record<string, string>): string {
  switch (key) {
    case "welcome_user":
      return `Your sign-in details for ${vars.organization_name ?? "Project Manager"} are inside.`;
    case "welcome_organization":
      return `You're now part of ${vars.organization_name ?? "an organization"}.`;
    case "added_to_project":
      return `You've been added to the assignment ${vars.project_name ?? ""}.`;
    case "task_assigned":
      return `${vars.task_name ?? "A task"} in ${vars.project_name ?? ""} is now yours.`;
    case "manager_task_assigned":
      return `${vars.assignee_name ?? "A teammate"} was assigned ${vars.task_name ?? "a task"} in ${vars.project_name ?? ""}.`;
    case "task_edited":
      return `${vars.task_name ?? "A task"} in ${vars.project_name ?? ""} was just updated.`;
    case "task_due_48h":
      return `${vars.task_name ?? "A task"} is due in 48 hours.`;
    case "task_due_24h":
      return `${vars.task_name ?? "A task"} is due in 24 hours.`;
    case "task_due_4h":
      return `${vars.task_name ?? "A task"} is due in 4 hours.`;
    case "admin_digest":
      return `Today's activity in ${vars.organization_name ?? "your organization"}.`;
    default:
      return "";
  }
}

/**
 * The one place every templated email passes through: render the Admin's
 * template with the given variables, send it, and record it in email_log
 * (the organization inbox). Used by every notifier below and by the
 * scheduled job in src/lib/scheduled-emails.ts.
 */
export async function sendTemplatedEmail(
  key: EmailTemplateKey,
  recipientId: string,
  vars: Record<string, string>,
  fields: LogFields = {},
) {
  const email = await getUserEmail(recipientId);
  const template = await getTemplateForSend(key);
  const subject = renderTemplate(template.subject, vars);
  const banner =
    key === "task_due_48h" ? reminderBanner("48h") : key === "task_due_24h" ? reminderBanner("24h") : key === "task_due_4h" ? reminderBanner("4h") : undefined;
  const html = layout(subject, renderTemplate(template.html, vars), preheaderFor(key, vars), banner);

  if (!email) {
    await logEmail(key, subject, recipientId, null, "skipped", "No email on file for this user.", fields);
    return;
  }

  const resend = getResend();
  if (!resend) {
    console.warn(`[email] RESEND_API_KEY not set, skipped email to ${email}: "${subject}"`);
    await logEmail(key, subject, recipientId, email, "skipped", "RESEND_API_KEY not set.", fields);
    return;
  }

  try {
    await resend.emails.send({ from: FROM_ADDRESS, to: email, subject, html });
    await logEmail(key, subject, recipientId, email, "sent", null, fields);
  } catch (err) {
    console.error("[email] send failed:", err);
    await logEmail(
      key,
      subject,
      recipientId,
      email,
      "failed",
      err instanceof Error ? err.message : String(err),
      fields,
    );
  }
}

/** Everything an email about one task needs, gathered in one place so every
 *  notifier and the scheduled reminder job read it the same way. */
export type TaskEmailContext = {
  taskId: string;
  taskName: string;
  description: string | null;
  priority: string;
  statusLabel: string | null;
  statusColor: string | null;
  dueDate: string | null;
  dueTime: string | null;
  assigneeId: string | null;
  projectId: string;
  projectName: string;
  organizationId: string | null;
  timezone: string;
};

export async function loadTaskEmailContext(taskId: string): Promise<TaskEmailContext | null> {
  const service = createServiceClient();
  const { data: task } = await service
    .from("tasks")
    .select(
      "id, name, description, priority, due_date, due_time, assignee_id, project_id, status:status_id(label, color)",
    )
    .eq("id", taskId)
    .maybeSingle();
  if (!task) return null;

  const status = task.status as unknown as { label: string; color: string | null } | null;
  const project = await projectEmailContext(task.project_id);

  return {
    taskId: task.id,
    taskName: task.name,
    description: task.description,
    priority: task.priority,
    statusLabel: status?.label ?? null,
    statusColor: status?.color ?? null,
    dueDate: task.due_date,
    dueTime: task.due_time,
    assigneeId: task.assignee_id,
    projectId: task.project_id,
    projectName: project.projectName,
    organizationId: project.organizationId,
    timezone: project.timezone,
  };
}

function taskVars(ctx: TaskEmailContext, extra: Record<string, string> = {}): Record<string, string> {
  return {
    task_name: ctx.taskName,
    task_description: ctx.description || "No description.",
    status: statusChip(ctx.statusLabel, ctx.statusColor),
    priority: priorityChip(ctx.priority),
    project_name: ctx.projectName,
    due_date: ctx.dueDate ? formatDueDate(ctx.dueDate, ctx.dueTime, ctx.timezone) : "No due date",
    timezone: ctx.timezone,
    ...extra,
  };
}

function logFieldsFor(ctx: TaskEmailContext): LogFields {
  return { organizationId: ctx.organizationId, projectId: ctx.projectId, taskId: ctx.taskId };
}

/** A task was just created or reassigned onto someone. */
export async function notifyTaskAssigned(params: { assigneeId: string; taskId: string }) {
  const ctx = await loadTaskEmailContext(params.taskId);
  if (!ctx) return;
  const name = await getUserName(params.assigneeId);
  await sendTemplatedEmail(
    "task_assigned",
    params.assigneeId,
    taskVars(ctx, { recipient_name: name ?? "there", assignee_name: name ?? "them" }),
    logFieldsFor(ctx),
  );
}

/** A project's manager, told that someone else was assigned a task. */
export async function notifyManagerOfAssignment(params: {
  managerId: string;
  taskId: string;
  assigneeName: string;
}) {
  const ctx = await loadTaskEmailContext(params.taskId);
  if (!ctx) return;
  const name = await getUserName(params.managerId);
  await sendTemplatedEmail(
    "manager_task_assigned",
    params.managerId,
    taskVars(ctx, { recipient_name: name ?? "there", assignee_name: params.assigneeName }),
    logFieldsFor(ctx),
  );
}

/** A task's status moved to something worth telling its manager about. */
export async function notifyStatusChange(params: { recipientId: string; taskId: string }) {
  const ctx = await loadTaskEmailContext(params.taskId);
  if (!ctx) return;
  const name = await getUserName(params.recipientId);
  await sendTemplatedEmail(
    "task_edited",
    params.recipientId,
    taskVars(ctx, { recipient_name: name ?? "there", actor_name: "a teammate", assignee_name: "" }),
    logFieldsFor(ctx),
  );
}

/** The 15 minute, debounced "task was edited" summary — queued by
 *  src/lib/scheduled-emails.ts and sent by the cron route. */
export async function notifyTaskEdited(params: {
  recipientId: string;
  taskId: string;
  actorName: string | null;
}) {
  const ctx = await loadTaskEmailContext(params.taskId);
  if (!ctx) return;
  const name = await getUserName(params.recipientId);
  const assigneeName = ctx.assigneeId ? await getUserName(ctx.assigneeId) : null;
  await sendTemplatedEmail(
    "task_edited",
    params.recipientId,
    taskVars(ctx, {
      recipient_name: name ?? "there",
      actor_name: params.actorName ?? "a teammate",
      assignee_name: assigneeName ?? "nobody yet",
    }),
    logFieldsFor(ctx),
  );
}

/** A due date reminder, 48, 24 or 4 hours out — queued and sent the same way. */
export async function notifyDueReminder(params: {
  recipientId: string;
  taskId: string;
  hoursBefore: 48 | 24 | 4;
}) {
  const ctx = await loadTaskEmailContext(params.taskId);
  if (!ctx) return;
  const key: EmailTemplateKey =
    params.hoursBefore === 48 ? "task_due_48h" : params.hoursBefore === 24 ? "task_due_24h" : "task_due_4h";
  const name = await getUserName(params.recipientId);
  await sendTemplatedEmail(key, params.recipientId, taskVars(ctx, { recipient_name: name ?? "there" }), logFieldsFor(ctx));
}

export async function notifyProjectAssigned(params: { userId: string; projectId: string }) {
  const project = await projectEmailContext(params.projectId);
  const name = await getUserName(params.userId);
  await sendTemplatedEmail(
    "added_to_project",
    params.userId,
    {
      recipient_name: name ?? "there",
      project_name: project.projectName,
      organization_name: project.organizationName ?? "your organization",
    },
    { organizationId: project.organizationId, projectId: params.projectId },
  );
}

const ROLE_LABELS: Record<string, string> = {
  admin: "Admin",
  sub_admin: "Sub-Admin",
  manager: "Manager",
  member: "Member",
};

export async function notifyWelcomeUser(params: {
  userId: string;
  organizationId: string | null;
  role: string;
  email: string;
  password: string;
}) {
  const organizationName = params.organizationId ? await getOrganizationName(params.organizationId) : null;
  const name = await getUserName(params.userId);
  await sendTemplatedEmail(
    "welcome_user",
    params.userId,
    {
      recipient_name: name ?? "there",
      organization_name: organizationName ?? "Project Manager",
      role: ROLE_LABELS[params.role] ?? params.role,
      recipient_email: params.email,
      recipient_password: params.password,
      login_url: LOGIN_URL,
    },
    { organizationId: params.organizationId },
  );
}

export async function notifyAddedToOrganization(params: { userId: string; organizationId: string }) {
  const service = createServiceClient();
  const { data: org } = await service
    .from("organizations")
    .select("name, timezone")
    .eq("id", params.organizationId)
    .maybeSingle();
  const name = await getUserName(params.userId);
  await sendTemplatedEmail(
    "welcome_organization",
    params.userId,
    {
      recipient_name: name ?? "there",
      organization_name: org?.name ?? "the organization",
      timezone: org?.timezone ?? DEFAULT_TIMEZONE,
    },
    { organizationId: params.organizationId },
  );
}

async function getOrganizationName(organizationId: string): Promise<string | null> {
  const service = createServiceClient();
  const { data } = await service.from("organizations").select("name").eq("id", organizationId).maybeSingle();
  return data?.name ?? null;
}

/** projectId -> everything an email needs about its project and organization.
 *  Falls back to the default timezone if the project has no organization. */
export async function projectEmailContext(projectId: string): Promise<{
  projectName: string;
  organizationId: string | null;
  organizationName: string | null;
  timezone: string;
}> {
  const service = createServiceClient();
  const { data: project } = await service
    .from("projects")
    .select("name, organization_id")
    .eq("id", projectId)
    .maybeSingle();

  if (!project) {
    return { projectName: "a project", organizationId: null, organizationName: null, timezone: DEFAULT_TIMEZONE };
  }

  if (!project.organization_id) {
    return {
      projectName: project.name,
      organizationId: null,
      organizationName: null,
      timezone: DEFAULT_TIMEZONE,
    };
  }

  const { data: org } = await service
    .from("organizations")
    .select("name, timezone")
    .eq("id", project.organization_id)
    .maybeSingle();

  return {
    projectName: project.name,
    organizationId: project.organization_id,
    organizationName: org?.name ?? null,
    timezone: org?.timezone ?? DEFAULT_TIMEZONE,
  };
}
