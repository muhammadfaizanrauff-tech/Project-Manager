import "server-only";
import { createClient } from "@/lib/supabase/server";
import { createServiceClient } from "@/lib/supabase/service";

/**
 * Every kind of email the app can send. Each one has exactly one row in
 * public.email_templates (schema-v14.sql), seeded with a starter subject and
 * HTML body. The Admin rewrites these from Settings -> Email Templates;
 * nobody else can see or change them.
 */
export const EMAIL_TEMPLATE_KEYS = [
  "welcome_user",
  "welcome_organization",
  "added_to_project",
  "task_assigned",
  "manager_task_assigned",
  "task_edited",
  "task_due_48h",
  "task_due_24h",
  "task_due_4h",
  "admin_digest",
] as const;

export type EmailTemplateKey = (typeof EMAIL_TEMPLATE_KEYS)[number];

export type EmailTemplateRow = {
  id: string;
  key: EmailTemplateKey;
  name: string;
  description: string | null;
  subject: string;
  html_body: string;
  updated_at: string;
  updated_by: string | null;
};

/**
 * Hardcoded fallback used only if a deployment has not yet run
 * schema-v14.sql, or a row is somehow missing. Mirrors the seed data in that
 * file so an email still goes out, in plain form, rather than silently
 * failing on a database the migration has not reached yet.
 */
const FALLBACK: Record<EmailTemplateKey, { subject: string; html: string }> = {
  welcome_user: {
    subject: "Welcome to {{organization_name}}, {{recipient_name}} — your login details",
    html: "<p>Hello {{recipient_name}}, an account has been created for you under {{organization_name}} with the role of {{role}}.</p><p>Email: {{recipient_email}}<br>Password: {{recipient_password}}</p><p><a href=\"{{login_url}}\">Sign in</a></p>",
  },
  welcome_organization: {
    subject: "You have been added to {{organization_name}}",
    html: "<p>Hello {{recipient_name}}, you have been added to {{organization_name}}.</p>",
  },
  added_to_project: {
    subject: "You have been added to {{project_name}}",
    html: "<p>Hello {{recipient_name}}, you have been assigned to the assignment {{project_name}}.</p>",
  },
  task_assigned: {
    subject: "You have been assigned: {{task_name}}",
    html: "<p>Hello {{recipient_name}}, you have been assigned {{task_name}} in {{project_name}}. Status {{status}}, priority {{priority}}, due {{due_date}} ({{timezone}}).</p>",
  },
  manager_task_assigned: {
    subject: "{{assignee_name}} was assigned: {{task_name}}",
    html: "<p>Hello {{recipient_name}}, {{assignee_name}} was just assigned {{task_name}} in {{project_name}}. Status {{status}}, priority {{priority}}, due {{due_date}} ({{timezone}}).</p>",
  },
  task_edited: {
    subject: "Updated: {{task_name}}",
    html: "<p>Hello {{recipient_name}}, {{task_name}} in {{project_name}} was edited by {{actor_name}}. Status {{status}}, priority {{priority}}, assigned to {{assignee_name}}, due {{due_date}} ({{timezone}}).</p>",
  },
  task_due_48h: {
    subject: "Due in 48 hours: {{task_name}}",
    html: "<p>Hello {{recipient_name}}, {{task_name}} in {{project_name}} is due in 48 hours, at {{due_date}} ({{timezone}}).</p>",
  },
  task_due_24h: {
    subject: "Due in 24 hours: {{task_name}}",
    html: "<p>Hello {{recipient_name}}, {{task_name}} in {{project_name}} is due in 24 hours, at {{due_date}} ({{timezone}}).</p>",
  },
  task_due_4h: {
    subject: "Due in 4 hours: {{task_name}}",
    html: "<p>Hello {{recipient_name}}, {{task_name}} in {{project_name}} is due in 4 hours, at {{due_date}} ({{timezone}}).</p>",
  },
  admin_digest: {
    subject: "Daily activity in {{organization_name}}",
    html: "<p>Hello {{recipient_name}}, here is what happened in {{organization_name}} today:</p>{{digest_rows}}",
  },
};

/** Every template, for the Admin's Settings tab. */
export async function listEmailTemplates(): Promise<EmailTemplateRow[]> {
  const supabase = await createClient();
  const { data } = await supabase
    .from("email_templates")
    .select("id, key, name, description, subject, html_body, updated_at, updated_by")
    .order("name");
  return (data ?? []) as EmailTemplateRow[];
}

/**
 * The rendered subject and body for one email, used at send time. Reads with
 * the service client since this runs from fire-and-forget background code
 * that is not always tied to a signed-in request, and falls back to the
 * hardcoded copy above if the row is missing.
 */
export async function getTemplateForSend(
  key: EmailTemplateKey,
): Promise<{ subject: string; html: string }> {
  try {
    const service = createServiceClient();
    const { data } = await service
      .from("email_templates")
      .select("subject, html_body")
      .eq("key", key)
      .maybeSingle();
    if (data) return { subject: data.subject, html: data.html_body };
  } catch {
    // Table may not exist yet on a database that has not run schema-v14.sql.
  }
  return FALLBACK[key];
}

/** Replace every {{token}} with its value; an unknown token is left blank. */
export function renderTemplate(input: string, vars: Record<string, string>): string {
  return input.replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (_match, token: string) => vars[token] ?? "");
}
