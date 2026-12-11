import "server-only";
import { createServiceClient } from "@/lib/supabase/service";
import {
  getUserName,
  loadTaskEmailContext,
  notifyDueReminder,
  notifyTaskEdited,
  sendTemplatedEmail,
} from "@/lib/email";
import { projectLeads } from "@/lib/notifications";
import { dueDateToInstant, localDateKey, localHour } from "@/lib/timezone";

function startOfLocalDay(timeZone: string): Date {
  return dueDateToInstant(localDateKey(timeZone), "00:00:00", timeZone);
}

const FIFTEEN_MINUTES_MS = 15 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;
const REMINDER_HOURS = [48, 24, 4] as const;
const ADMIN_DIGEST_HOUR = 9;

/**
 * A task was just edited. Replace any digest already waiting to go out for
 * this task with a fresh one 15 minutes from now — so a burst of quick
 * edits collapses into a single email instead of one per save, and the
 * email always reflects the task's latest state because it is sent by
 * re-reading the task, not from anything stored on this row.
 */
export async function queueTaskEditedDigest(taskId: string, actorName: string | null) {
  const service = createServiceClient();

  const { data: task } = await service.from("tasks").select("project_id").eq("id", taskId).maybeSingle();
  if (!task) return;

  const { data: project } = await service
    .from("projects")
    .select("organization_id")
    .eq("id", task.project_id)
    .maybeSingle();

  await service
    .from("scheduled_emails")
    .delete()
    .eq("task_id", taskId)
    .eq("kind", "task_edited")
    .is("sent_at", null);

  await service.from("scheduled_emails").insert({
    kind: "task_edited",
    task_id: taskId,
    organization_id: project?.organization_id ?? null,
    send_at: new Date(Date.now() + FIFTEEN_MINUTES_MS).toISOString(),
    payload: { actorName },
  });
}

/**
 * Recompute the 48, 24 and 4 hour reminders for a task's current due date,
 * replacing whatever was queued before — called whenever a task is created
 * or edited with a due date. A reminder whose moment has already passed (the
 * due date was set less than, say, 24 hours out) is simply not queued.
 */
export async function queueDueReminders(taskId: string) {
  const service = createServiceClient();

  await service
    .from("scheduled_emails")
    .delete()
    .in("kind", ["task_due_48h", "task_due_24h", "task_due_4h"])
    .eq("task_id", taskId)
    .is("sent_at", null);

  const ctx = await loadTaskEmailContext(taskId);
  if (!ctx || !ctx.dueDate) return;

  const dueInstant = dueDateToInstant(ctx.dueDate, ctx.dueTime, ctx.timezone);
  const now = Date.now();

  const rows = REMINDER_HOURS.map((hours) => ({
    kind: `task_due_${hours}h`,
    task_id: taskId,
    organization_id: ctx.organizationId,
    send_at: new Date(dueInstant.getTime() - hours * HOUR_MS).toISOString(),
    payload: { hoursBefore: hours },
  })).filter((row) => new Date(row.send_at).getTime() > now);

  if (rows.length > 0) {
    await service.from("scheduled_emails").insert(rows);
  }
}

/** Who should hear about one task's edit or due reminder: every assignee and
 *  the project's managers. Admins get the daily digest instead, see
 *  sendAdminDigests below, so they are deliberately left out here. */
async function taskRecipients(taskId: string, projectId: string): Promise<string[]> {
  const service = createServiceClient();
  const [{ data: task }, { data: assigneeRows }, leads] = await Promise.all([
    service.from("tasks").select("assignee_id").eq("id", taskId).maybeSingle(),
    service.from("task_assignees").select("user_id").eq("task_id", taskId),
    projectLeads(projectId),
  ]);
  return Array.from(
    new Set(
      [task?.assignee_id, ...(assigneeRows ?? []).map((r) => r.user_id), ...leads].filter(
        (id): id is string => Boolean(id),
      ),
    ),
  );
}

/**
 * The cron route's main job: send whatever is due. Each row is claimed with
 * an atomic update (sent_at set only if still null) before it is sent, so two
 * overlapping cron invocations can never send the same row twice.
 */
export async function processDueScheduledEmails(limit = 100) {
  const service = createServiceClient();

  const { data: due } = await service
    .from("scheduled_emails")
    .select("id, kind, task_id, payload")
    .is("sent_at", null)
    .lte("send_at", new Date().toISOString())
    .order("send_at")
    .limit(limit);

  for (const row of due ?? []) {
    const { data: claimed } = await service
      .from("scheduled_emails")
      .update({ sent_at: new Date().toISOString() })
      .eq("id", row.id)
      .is("sent_at", null)
      .select("id")
      .maybeSingle();
    if (!claimed) continue; // another run already claimed it

    if (!row.task_id) continue;

    const ctx = await loadTaskEmailContext(row.task_id);
    if (!ctx) continue;

    const recipients = await taskRecipients(row.task_id, ctx.projectId);
    const payload = (row.payload ?? {}) as { actorName?: string | null; hoursBefore?: 48 | 24 | 4 };

    for (const recipientId of recipients) {
      if (row.kind === "task_edited") {
        await notifyTaskEdited({ recipientId, taskId: row.task_id, actorName: payload.actorName ?? null });
      } else if (row.kind === "task_due_48h" || row.kind === "task_due_24h" || row.kind === "task_due_4h") {
        const hoursBefore = row.kind === "task_due_48h" ? 48 : row.kind === "task_due_24h" ? 24 : 4;
        await notifyDueReminder({ recipientId, taskId: row.task_id, hoursBefore });
      }
    }
  }
}

/**
 * One rollup email per organization per day, sent to every Admin instead of
 * every individual task email — the volume tradeoff the Admin signed off on.
 * Built from the same project_events the Admin's in-app board reads, so the
 * digest and the board always agree on what happened.
 */
export async function sendAdminDigests() {
  const service = createServiceClient();
  const { data: orgs } = await service.from("organizations").select("id, name, timezone");

  for (const org of orgs ?? []) {
    const hour = localHour(org.timezone);
    if (hour !== ADMIN_DIGEST_HOUR) continue;

    const startOfDay = startOfLocalDay(org.timezone);
    const { count: alreadySent } = await service
      .from("email_log")
      .select("id", { count: "exact", head: true })
      .eq("organization_id", org.id)
      .eq("template_key", "admin_digest")
      .gte("created_at", startOfDay.toISOString());
    if ((alreadySent ?? 0) > 0) continue;

    const { data: projects } = await service.from("projects").select("id").eq("organization_id", org.id);
    const projectIds = (projects ?? []).map((p) => p.id);
    if (projectIds.length === 0) continue;

    const { data: events } = await service
      .from("project_events")
      .select("title, created_at")
      .in("project_id", projectIds)
      .gte("created_at", startOfDay.toISOString())
      .order("created_at", { ascending: false })
      .limit(100);

    if (!events || events.length === 0) continue;

    const digestRows = events
      .map(
        (e) =>
          `<p style="margin:4px 0;padding:8px 0;border-bottom:1px solid #e4e4e7;">${e.title}</p>`,
      )
      .join("");

    // Every global Admin, plus this organization's own Sub-Admins — a digest
    // is scoped to one organization already, so its Sub-Admin(s) want it as
    // much as the Admin does.
    const [{ data: admins }, { data: orgMembers }] = await Promise.all([
      service.from("profiles").select("id").eq("role", "admin"),
      service
        .from("organization_members")
        .select("profiles:user_id(id, role)")
        .eq("org_id", org.id),
    ]);
    const subAdminIds = (orgMembers ?? [])
      .map((r) => r.profiles as unknown as { id: string; role: string } | null)
      .filter((p) => p?.role === "sub_admin")
      .map((p) => p!.id);
    const recipients = Array.from(new Set([...(admins ?? []).map((a) => a.id), ...subAdminIds]));

    for (const recipientId of recipients) {
      const name = await getUserName(recipientId);
      await sendTemplatedEmail(
        "admin_digest",
        recipientId,
        {
          recipient_name: name ?? "there",
          organization_name: org.name,
          digest_rows: digestRows,
        },
        { organizationId: org.id },
      );
    }
  }
}
