/**
 * The client-safe half of the audit module.
 *
 * `src/lib/audit.ts` is `server-only` — it reaches for the service-role
 * Supabase client — so the types and the presentation helpers live here
 * instead, where the Activity tab (a Client Component) can import them
 * without dragging the service key's module graph into the browser bundle.
 */

export type AuditAction =
  | "task.create"
  | "task.update"
  | "task.status"
  | "task.assign"
  | "task.delete"
  | "task.bulk_update"
  | "task.bulk_delete"
  | "comment.create"
  | "comment.delete"
  | "subtask.create"
  | "subtask.toggle"
  | "subtask.delete"
  | "time.log"
  | "category.create"
  | "category.rename"
  | "category.assign"
  | "category.delete"
  | "sub_project.create"
  | "sub_project.rename"
  | "sub_project.recolor"
  | "sub_project.assign"
  | "sub_project.delete"
  | "project.create"
  | "project.update"
  | "project.move"
  | "project.delete"
  | "project.clone"
  | "folder.create"
  | "import.run"
  | "export.run"
  | "delete_request.create"
  | "delete_request.resolve"
  | "user.create"
  | "user.update"
  | "user.delete"
  | "password.change"
  | "organization.create"
  | "organization.update"
  | "organization.delete"
  | "auth.impersonate_start"
  | "auth.impersonate_end"
  | "email_template.update"
  | "token.request"
  | "token.approve"
  | "token.reject"
  | "token.revoke"
  | "token.generate";

export type AuditEntry = {
  id: string;
  actor_id: string | null;
  action: AuditAction | string;
  entity_type: string;
  entity_id: string | null;
  entity_name: string | null;
  project_id: string | null;
  project_name: string | null;
  meta: Record<string, unknown> | null;
  created_at: string;
};

export type AuditEntryWithActor = AuditEntry & {
  actor_name: string | null;
};

/** Human-readable label for an action code, used by the Activity tables. */
export const AUDIT_LABELS: Record<string, string> = {
  "task.create": "Created a task",
  "task.update": "Edited a task",
  "task.status": "Changed a task's status",
  "task.assign": "Changed a task's assignee",
  "task.delete": "Deleted a task",
  "task.bulk_update": "Bulk-edited tasks",
  "task.bulk_delete": "Bulk-deleted tasks",
  "comment.create": "Wrote a comment",
  "comment.delete": "Deleted a comment",
  "subtask.create": "Added a checklist item",
  "subtask.toggle": "Ticked a checklist item",
  "subtask.delete": "Removed a checklist item",
  "time.log": "Logged time",
  "category.create": "Created a category",
  "category.rename": "Renamed a category",
  "category.assign": "Assigned a category",
  "category.delete": "Deleted a category",
  "sub_project.create": "Created a sub-assignment",
  "sub_project.rename": "Renamed a sub-assignment",
  "sub_project.recolor": "Changed a sub-assignment's color",
  "sub_project.assign": "Assigned a sub-assignment",
  "sub_project.delete": "Deleted a sub-assignment",
  "project.create": "Created an assignment",
  "project.update": "Edited an assignment",
  "project.move": "Moved an assignment to a folder",
  "folder.create": "Created a folder",
  "project.delete": "Deleted an assignment",
  "project.clone": "Cloned an assignment",
  "import.run": "Imported tasks",
  "export.run": "Exported a report",
  "delete_request.create": "Requested a deletion",
  "delete_request.resolve": "Resolved a delete request",
  "user.create": "Created a user",
  "user.update": "Edited a user",
  "user.delete": "Deleted a user",
  "password.change": "Changed a password",
  "organization.create": "Created an organization",
  "organization.update": "Edited an organization",
  "organization.delete": "Deleted an organization",
  "auth.impersonate_start": "Switched into an account",
  "auth.impersonate_end": "Left a switched account",
  "email_template.update": "Edited an email template",
  "token.request": "Requested an integration token",
  "token.approve": "Approved an integration token",
  "token.reject": "Rejected an integration token request",
  "token.revoke": "Revoked an integration token",
  "token.generate": "Generated an integration token",
};

/** Broad grouping used to colour-code and filter the Activity view. */
export function auditCategory(action: string): "create" | "update" | "delete" | "admin" {
  if (action.endsWith(".delete") || action.endsWith(".bulk_delete")) return "delete";
  if (
    action.startsWith("user.") ||
    action.startsWith("organization.") ||
    action.startsWith("password.") ||
    action.startsWith("auth.") ||
    action.startsWith("email_template.") ||
    action.startsWith("token.")
  ) {
    return "admin";
  }
  if (action.endsWith(".create") || action === "import.run" || action === "time.log") {
    return "create";
  }
  return "update";
}
