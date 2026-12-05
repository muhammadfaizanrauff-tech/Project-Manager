"use server";

import { revalidatePath } from "next/cache";
import { recordAudit } from "@/lib/audit";
import { getCurrentProfile } from "@/lib/auth";
import type { EmailTemplateKey } from "@/lib/email-templates";
import { createServiceClient } from "@/lib/supabase/service";

async function requireAdmin() {
  const profile = await getCurrentProfile();
  if (!profile || profile.role !== "admin") return null;
  return profile;
}

/** The Admin rewrites a template's subject and HTML body. Everyone else only
 *  ever reads these through the already-rendered emails themselves. */
export async function updateEmailTemplate(
  key: EmailTemplateKey,
  subject: string,
  htmlBody: string,
) {
  const admin = await requireAdmin();
  if (!admin) return { error: "Only the Admin can edit email templates." };

  const trimmedSubject = subject.trim();
  const trimmedBody = htmlBody.trim();
  if (!trimmedSubject) return { error: "Give the email a subject." };
  if (!trimmedBody) return { error: "The email body can't be empty." };

  const service = createServiceClient();
  const { error } = await service
    .from("email_templates")
    .update({ subject: trimmedSubject, html_body: trimmedBody, updated_by: admin.id, updated_at: new Date().toISOString() })
    .eq("key", key);
  if (error) return { error: error.message };

  void recordAudit({
    actorId: admin.id,
    action: "email_template.update",
    entityType: "email_template",
    entityId: key,
    entityName: key,
  });

  revalidatePath("/settings");
  return { ok: true };
}

export type EmailLogRow = {
  id: string;
  template_key: string;
  subject: string;
  status: string;
  error: string | null;
  recipient_email: string | null;
  created_at: string;
  organization_name: string | null;
  project_name: string | null;
  recipient_name: string | null;
};

/** The organization inbox: every email the app has sent, Admin only. */
export async function listEmailLog(limit = 200): Promise<EmailLogRow[]> {
  const admin = await requireAdmin();
  if (!admin) return [];

  const service = createServiceClient();
  const { data } = await service
    .from("email_log")
    .select(
      "id, template_key, subject, status, error, recipient_email, created_at, organization:organization_id(name), project:project_id(name), recipient:recipient_id(full_name)",
    )
    .order("created_at", { ascending: false })
    .limit(limit);

  return (data ?? []).map((row) => {
    const organization = row.organization as unknown as { name: string } | null;
    const project = row.project as unknown as { name: string } | null;
    const recipient = row.recipient as unknown as { full_name: string | null } | null;
    return {
      id: row.id,
      template_key: row.template_key,
      subject: row.subject,
      status: row.status,
      error: row.error,
      recipient_email: row.recipient_email,
      created_at: row.created_at,
      organization_name: organization?.name ?? null,
      project_name: project?.name ?? null,
      recipient_name: recipient?.full_name ?? null,
    };
  });
}
