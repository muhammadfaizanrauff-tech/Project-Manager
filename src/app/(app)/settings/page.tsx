import { FadeIn } from "@/components/motion/fade-in";
import { HelpTip } from "@/components/help-tip";
import { listMyAudit } from "@/lib/audit";
import { getCurrentProfile, getCurrentUser } from "@/lib/auth";
import { listEmailTemplates } from "@/lib/email-templates";
import { listImportBatches } from "@/lib/imports";
import { listOrganizationsWithMembers } from "@/lib/organizations";
import { createClient } from "@/lib/supabase/server";
import { listManagedUsers } from "@/lib/users-admin";
import type { DeleteRequestRow } from "./delete-requests-tab";
import { listEmailLog } from "./email-actions";
import type { TokenRequestRow, TokenRow } from "./integrations-tab";
import type { PasswordRequestRow } from "./password-requests-tab";
import { SettingsTabs } from "./settings-tabs";

export default async function SettingsPage() {
  const [profile, user] = await Promise.all([getCurrentProfile(), getCurrentUser()]);
  const role = profile?.role ?? "member";
  const isStaff = role === "admin" || role === "sub_admin" || role === "manager";

  const supabase = await createClient();

  const [
    users,
    statuses,
    meetingLinksRes,
    deleteRequestsRes,
    passwordRequestsRes,
    organizations,
    importBatches,
    auditEntries,
    emailTemplates,
    emailLog,
    tokenRequestsRes,
    myTokensRes,
    allTokensRes,
  ] = await Promise.all([
    isStaff && user
      ? listManagedUsers(user.id, role as "admin" | "sub_admin" | "manager")
      : Promise.resolve([]),
    role === "admin"
      ? supabase.from("statuses").select("id, label, color, position").order("position")
      : Promise.resolve({ data: [] }),
    supabase
      .from("meeting_links")
      .select("id, label, url, created_at")
      .is("project_id", null)
      .order("created_at"),
    // delete_requests_select/_update (schema-v18.sql) scope a Sub-Admin to
    // their own organization's requests, so this query reads through the
    // caller's own RLS view exactly like the Admin's does — just a smaller
    // result set.
    role === "admin" || role === "sub_admin"
      ? supabase
          .from("delete_requests")
          .select(
            "id, task_name, kind, created_at, project:project_id(id, name), organization:organization_id(id, name), requester:requested_by(full_name)",
          )
          .eq("status", "pending")
          .order("created_at")
      : Promise.resolve({ data: [] }),
    // Password requests carry a user's chosen password — stays Admin-only
    // regardless of org, credential exposure is a different tier than
    // organization-scoped visibility.
    role === "admin"
      ? supabase
          .from("password_change_requests")
          .select("id, created_at, user:user_id(id, full_name)")
          .eq("status", "pending")
          .order("created_at")
      : Promise.resolve({ data: [] }),
    role === "admin" || role === "sub_admin" ? listOrganizationsWithMembers() : Promise.resolve([]),
    isStaff ? listImportBatches() : Promise.resolve([]),
    // Everyone's own activity — RLS keeps this to the caller's own rows.
    listMyAudit(),
    // Templates are shared workspace-wide, so editing one isn't an
    // organization-scoped action — stays Admin-only.
    role === "admin" ? listEmailTemplates() : Promise.resolve([]),
    // email_log_select_admin (schema-v18.sql) scopes a Sub-Admin to their
    // own organization_id.
    role === "admin" || role === "sub_admin" ? listEmailLog() : Promise.resolve([]),
    // Integration token requests: Admin sees all pending, everyone else sees
    // their own pending (RLS handles this via itr_select).
    role === "admin"
      ? supabase
          .from("integration_token_requests")
          .select("id, name, access_level, reason, created_at, requester:requested_by(full_name)")
          .eq("status", "pending")
          .order("created_at")
      : Promise.resolve({ data: [] }),
    // My own tokens.
    user
      ? supabase
          .from("integration_tokens")
          .select("id, name, prefix, access_level, last_used_at, revoked_at, created_at, owner:user_id(id, full_name)")
          .eq("user_id", user.id)
          .order("created_at", { ascending: false })
      : Promise.resolve({ data: [] }),
    // Admin: every token across all users.
    role === "admin"
      ? supabase
          .from("integration_tokens")
          .select("id, name, prefix, access_level, last_used_at, revoked_at, created_at, owner:user_id(id, full_name)")
          .order("created_at", { ascending: false })
      : Promise.resolve({ data: [] }),
  ]);

  return (
    <div className="flex flex-1 flex-col gap-5">
      <FadeIn>
        {/* No subtitle here any more — every tab now states what it's for in
            its own SettingsSection header, so a generic one just doubled up. */}
        <h1 className="flex items-center gap-2 text-2xl font-semibold tracking-tight">
          Settings
          <HelpTip topic="settings" side="right">
            Your profile and password, plus, depending on your role, organizations, users,
            workflow statuses, import history and pending requests.
          </HelpTip>
        </h1>
      </FadeIn>

      <SettingsTabs
        role={role}
        currentUserId={user?.id ?? ""}
        profile={{
          fullName: profile?.full_name ?? "",
          email: user?.email ?? "",
        }}
        users={users}
        statuses={statuses.data ?? []}
        meetingLinks={meetingLinksRes.data ?? []}
        deleteRequests={(deleteRequestsRes.data ?? []) as unknown as DeleteRequestRow[]}
        passwordRequests={(passwordRequestsRes.data ?? []) as unknown as PasswordRequestRow[]}
        organizations={organizations}
        importBatches={importBatches}
        auditEntries={auditEntries}
        emailTemplates={emailTemplates}
        emailLog={emailLog}
        tokenRequests={(tokenRequestsRes.data ?? []) as unknown as TokenRequestRow[]}
        myTokens={(myTokensRes.data ?? []) as unknown as TokenRow[]}
        allTokens={(allTokensRes.data ?? []) as unknown as TokenRow[]}
      />
    </div>
  );
}
