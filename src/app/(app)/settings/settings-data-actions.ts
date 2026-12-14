"use server";

import { listMyAudit } from "@/lib/audit";
import { getCurrentProfile, getCurrentUser } from "@/lib/auth";
import { listEmailTemplates } from "@/lib/email-templates";
import { listImportBatches } from "@/lib/imports";
import { listOrganizationsWithMembers } from "@/lib/organizations";
import { createClient } from "@/lib/supabase/server";
import { listManagedUsers } from "@/lib/users-admin";
import { listEmailLog } from "./email-actions";

export async function fetchSettingsTabData(tabId: string) {
  const [profile, user] = await Promise.all([getCurrentProfile(), getCurrentUser()]);
  const role = profile?.role ?? "member";
  const isStaff = role === "admin" || role === "sub_admin" || role === "manager";
  const isAdmin = role === "admin";
  const canManageOrg = isAdmin || role === "sub_admin";
  const supabase = await createClient();

  switch (tabId) {
    case "users": {
      if (!isStaff || !user) return { users: [] };
      const users = await listManagedUsers(user.id, role as "admin" | "sub_admin" | "manager");
      return { users };
    }
    case "organizations": {
      if (!canManageOrg) return { organizations: [] };
      const organizations = await listOrganizationsWithMembers();
      return { organizations };
    }
    case "statuses": {
      if (!isAdmin) return { statuses: [] };
      const { data } = await supabase.from("statuses").select("id, label, color, position").order("position");
      return { statuses: data ?? [] };
    }
    case "imports": {
      if (!isStaff) return { importBatches: [] };
      const importBatches = await listImportBatches();
      return { importBatches };
    }
    case "activity": {
      const auditEntries = await listMyAudit();
      return { auditEntries };
    }
    case "delete-requests": {
      if (!canManageOrg) return { deleteRequests: [] };
      const { data } = await supabase
        .from("delete_requests")
        .select("id, task_name, kind, created_at, project:project_id(id, name), organization:organization_id(id, name), requester:requested_by(full_name)")
        .eq("status", "pending")
        .order("created_at");
      return { deleteRequests: data ?? [] };
    }
    case "password-requests": {
      if (!isAdmin) return { passwordRequests: [] };
      const { data } = await supabase
        .from("password_change_requests")
        .select("id, created_at, user:user_id(id, full_name)")
        .eq("status", "pending")
        .order("created_at");
      return { passwordRequests: data ?? [] };
    }
    case "email-templates": {
      if (!isAdmin) return { emailTemplates: [] };
      const emailTemplates = await listEmailTemplates();
      return { emailTemplates };
    }
    case "email-inbox": {
      if (!canManageOrg) return { emailLog: [] };
      const emailLog = await listEmailLog();
      return { emailLog };
    }
    case "integrations": {
      const tokenRequests = isAdmin
        ? (await supabase
            .from("integration_token_requests")
            .select("id, name, access_level, reason, created_at, requester:requested_by(full_name)")
            .eq("status", "pending")
            .order("created_at")).data ?? []
        : [];
      const myTokens = user
        ? (await supabase
            .from("integration_tokens")
            .select("id, name, prefix, access_level, last_used_at, revoked_at, created_at, owner:user_id(id, full_name)")
            .eq("user_id", user.id)
            .order("created_at", { ascending: false })).data ?? []
        : [];
      const allTokens = isAdmin
        ? (await supabase
            .from("integration_tokens")
            .select("id, name, prefix, access_level, last_used_at, revoked_at, created_at, owner:user_id(id, full_name)")
            .order("created_at", { ascending: false })).data ?? []
        : [];
      return { tokenRequests, myTokens, allTokens };
    }
    default:
      return {};
  }
}
