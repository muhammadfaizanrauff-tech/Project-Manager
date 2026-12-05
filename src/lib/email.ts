import "server-only";
import { Resend } from "resend";
import { createServiceClient } from "@/lib/supabase/service";
import { getTemplateForSend, renderTemplate, type EmailTemplateKey } from "@/lib/email-templates";
import { DEFAULT_TIMEZONE, formatDueDate } from "@/lib/timezone";

const FROM_ADDRESS = "Project Manager <notifications@updates.projectmanagercac.online>";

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

function layout(title: string, body: string) {
  return `
    <div style="font-family: -apple-system, Segoe UI, sans-serif; max-width: 520px; margin: 0 auto; padding: 24px; color: #18181b;">
      <p style="font-size: 12px; font-weight: 600; letter-spacing: 0.02em; text-transform: uppercase; color: #0f766e; margin: 0 0 12px;">Project Manager</p>
      <h2 style="font-size: 18px; margin: 0 0 12px;">${title}</h2>
      <div style="font-size: 14px; line-height: 1.6; color: #3f3f46;">${body}</div>
    </div>
  `;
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
  const html = layout(subject, renderTemplate(template.html, vars));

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
      "id, name, description, priority, due_date, due_time, assignee_id, project_id, status:status_id(label)",
    )
    .eq("id", taskId)
    .maybeSingle();
  if (!task) return null;

  const status = task.status as unknown as { label: string } | null;
  const project = await projectEmailContext(task.project_id);

  return {
    taskId: task.id,
    taskName: task.name,
    description: task.description,
    priority: task.priority,
    statusLabel: status?.label ?? null,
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
    status: ctx.statusLabel ?? "Not set",
    priority: ctx.priority,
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
    "task_assigned",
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

export async function notifyWelcomeUser(params: {
  userId: string;
  organizationId: string | null;
  role: string;
}) {
  const organizationName = params.organizationId ? await getOrganizationName(params.organizationId) : null;
  const name = await getUserName(params.userId);
  await sendTemplatedEmail(
    "welcome_user",
    params.userId,
    {
      recipient_name: name ?? "there",
      organization_name: organizationName ?? "Project Manager",
      role: params.role,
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
