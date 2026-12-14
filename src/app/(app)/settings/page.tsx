import { FadeIn } from "@/components/motion/fade-in";
import { HelpTip } from "@/components/help-tip";
import { requireUserAndProfile } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { SettingsTabs } from "./settings-tabs";

export default async function SettingsPage() {
  const { user, profile } = await requireUserAndProfile();
  const role = profile?.role ?? "member";
  const isStaff = role === "admin" || role === "sub_admin" || role === "manager";
  const canManageOrg = role === "admin" || role === "sub_admin";

  // Only fetch badge counts upfront — the actual tab data loads on demand.
  const supabase = await createClient();
  const [importCountRes, deleteCountRes, passwordCountRes] = await Promise.all([
    isStaff
      ? supabase.from("import_batches").select("id", { count: "exact", head: true })
      : Promise.resolve({ count: 0 }),
    canManageOrg
      ? supabase.from("delete_requests").select("id", { count: "exact", head: true }).eq("status", "pending")
      : Promise.resolve({ count: 0 }),
    role === "admin"
      ? supabase.from("password_change_requests").select("id", { count: "exact", head: true }).eq("status", "pending")
      : Promise.resolve({ count: 0 }),
  ]);

  const meetingLinksRes = await supabase
    .from("meeting_links")
    .select("id, label, url, created_at")
    .is("project_id", null)
    .order("created_at");

  return (
    <div className="flex flex-1 flex-col gap-5">
      <FadeIn>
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
        meetingLinks={meetingLinksRes.data ?? []}
        badgeCounts={{
          imports: importCountRes.count ?? 0,
          deleteRequests: deleteCountRes.count ?? 0,
          passwordRequests: passwordCountRes.count ?? 0,
        }}
      />
    </div>
  );
}
