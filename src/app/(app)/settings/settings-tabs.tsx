"use client";

import { useCallback, useState, useTransition } from "react";
import {
  Activity,
  Building2,
  FileUp,
  Inbox,
  KeyRound,
  Link2,
  Loader2,
  Mail,
  Palette,
  Trash2,
  User,
  Users,
  Video,
} from "lucide-react";

import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import type { Role } from "@/lib/auth";
import type { AuditEntry } from "@/lib/audit-labels";
import type { EmailTemplateRow } from "@/lib/email-templates";
import type { ImportBatch } from "@/lib/imports";
import type { OrganizationDetail } from "@/lib/organizations";
import type { ManagedUser } from "@/lib/users-admin";
import { ActivityTab } from "./activity-tab";
import { DeleteRequestsTab, type DeleteRequestRow } from "./delete-requests-tab";
import type { EmailLogRow } from "./email-actions";
import { EmailInboxTab } from "./email-inbox-tab";
import { EmailTemplatesTab } from "./email-templates-tab";
import { ImportsTab } from "./imports-tab";
import { IntegrationsTab, type TokenRequestRow, type TokenRow } from "./integrations-tab";
import { MeetingLinksTab } from "./meeting-links-tab";
import { OrganizationsTab } from "./organizations-tab";
import { PasswordRequestsTab, type PasswordRequestRow } from "./password-requests-tab";
import { ProfileTab } from "./profile-tab";
import { StatusesTab } from "./statuses-tab";
import { UsersTab } from "./users-tab";
import { fetchSettingsTabData } from "./settings-data-actions";

type TabData = {
  users?: ManagedUser[];
  organizations?: OrganizationDetail[];
  statuses?: { id: string; label: string; color: string; position: number }[];
  importBatches?: ImportBatch[];
  auditEntries?: AuditEntry[];
  deleteRequests?: DeleteRequestRow[];
  passwordRequests?: PasswordRequestRow[];
  emailTemplates?: EmailTemplateRow[];
  emailLog?: EmailLogRow[];
  tokenRequests?: TokenRequestRow[];
  myTokens?: TokenRow[];
  allTokens?: TokenRow[];
};

export function SettingsTabs({
  role,
  currentUserId,
  profile,
  meetingLinks,
  badgeCounts,
}: {
  role: Role;
  currentUserId: string;
  profile: { fullName: string; email: string };
  meetingLinks: { id: string; label: string; url: string }[];
  badgeCounts: { imports: number; deleteRequests: number; passwordRequests: number };
}) {
  const canManageUsers = role === "admin" || role === "sub_admin" || role === "manager";
  const isAdmin = role === "admin";
  const canManageOrg = isAdmin || role === "sub_admin";
  const [tab, setTab] = useState("profile");
  const [loadedTabs, setLoadedTabs] = useState<Record<string, TabData>>({});
  const [pending, startTransition] = useTransition();

  const loadTab = useCallback(
    (tabId: string) => {
      if (tabId === "profile" || tabId === "meetings") return;
      if (loadedTabs[tabId]) return;
      startTransition(async () => {
        const data = await fetchSettingsTabData(tabId);
        setLoadedTabs((prev) => ({ ...prev, [tabId]: data as TabData }));
      });
    },
    [loadedTabs],
  );

  const handleTabChange = useCallback(
    (v: string) => {
      if (!v) return;
      setTab(v);
      loadTab(v);
    },
    [loadTab],
  );

  const tabData = loadedTabs[tab] ?? {};

  const tabs = [
    { value: "profile", label: "Profile", icon: User, show: true, count: 0 },
    { value: "activity", label: "My Activity", icon: Activity, show: true, count: 0 },
    { value: "organizations", label: "Organizations", icon: Building2, show: canManageOrg, count: 0 },
    { value: "users", label: "Users", icon: Users, show: canManageUsers, count: 0 },
    { value: "statuses", label: "Statuses", icon: Palette, show: isAdmin, count: 0 },
    { value: "meetings", label: "Meeting Links", icon: Video, show: true, count: 0 },
    { value: "integrations", label: "Integrations", icon: Link2, show: true, count: 0 },
    { value: "imports", label: "Import History", icon: FileUp, show: canManageUsers, count: badgeCounts.imports },
    { value: "delete-requests", label: "Delete Requests", icon: Trash2, show: canManageOrg, count: badgeCounts.deleteRequests },
    { value: "password-requests", label: "Password Requests", icon: KeyRound, show: isAdmin, count: badgeCounts.passwordRequests },
  ].filter((t) => t.show);

  const emailTabs = [
    { value: "email-templates", label: "Email Templates", icon: Mail, show: isAdmin, count: 0 },
    { value: "email-inbox", label: "Email Inbox", icon: Inbox, show: canManageOrg, count: 0 },
  ].filter((t) => t.show);

  const loadingPlaceholder = pending && !loadedTabs[tab] && tab !== "profile" && tab !== "meetings" ? (
    <div className="flex items-center justify-center py-12">
      <Loader2 className="size-5 animate-spin text-muted-foreground" />
    </div>
  ) : null;

  return (
    <Tabs value={tab} onValueChange={handleTabChange}>
      <div className="sm:hidden">
        <Select value={tab} onValueChange={(v) => v && handleTabChange(v)}>
          <SelectTrigger className="w-full" aria-label="Settings section">
            <SelectValue>
              {(v) =>
                [...tabs, ...emailTabs].find((t) => t.value === v)?.label ?? String(v ?? "")
              }
            </SelectValue>
          </SelectTrigger>
          <SelectContent>
            {[...tabs, ...emailTabs].map((t) => (
              <SelectItem key={t.value} value={t.value}>
                {t.count > 0 ? `${t.label} (${t.count})` : t.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {emailTabs.length > 0 && (
        <TabsList className="mb-2 hidden w-full max-w-full justify-start gap-1 bg-muted/60 p-1 sm:flex">
          {emailTabs.map((t) => (
            <TabsTrigger key={t.value} value={t.value} className="gap-1.5">
              <t.icon className="size-3.5" />
              {t.label}
            </TabsTrigger>
          ))}
        </TabsList>
      )}

      <TabsList className="hidden w-full max-w-full flex-wrap justify-start gap-1 bg-muted/60 p-1 group-data-horizontal/tabs:!h-auto sm:flex">
        {tabs.map((t) => (
          <TabsTrigger key={t.value} value={t.value} className="gap-1.5">
            <t.icon className="size-3.5" />
            {t.label}
            {t.count > 0 && (
              <span className="ml-0.5 rounded-full bg-primary/15 px-1.5 text-[10px] font-semibold text-primary">
                {t.count}
              </span>
            )}
          </TabsTrigger>
        ))}
      </TabsList>

      <TabsContent value="profile" className="pt-4">
        <ProfileTab role={role} fullName={profile.fullName} email={profile.email} />
      </TabsContent>

      {canManageOrg && (
        <TabsContent value="organizations" className="pt-4">
          {loadingPlaceholder ?? (
            <OrganizationsTab
              organizations={tabData.organizations ?? []}
              people={(tabData.users ?? []).map((u: ManagedUser) => ({ id: u.id, full_name: u.full_name, role: u.role }))}
              canCreateOrDelete={isAdmin}
            />
          )}
        </TabsContent>
      )}

      {canManageUsers && (
        <TabsContent value="users" className="pt-4">
          {loadingPlaceholder ?? (
            <UsersTab
              role={role as "admin" | "sub_admin" | "manager"}
              currentUserId={currentUserId}
              users={tabData.users ?? []}
              organizations={(tabData.organizations ?? []).map((o: OrganizationDetail) => ({ id: o.id, name: o.name }))}
            />
          )}
        </TabsContent>
      )}

      <TabsContent value="activity" className="pt-4">
        {loadingPlaceholder ?? (
          <ActivityTab
            entries={tabData.auditEntries ?? []}
            isAdmin={isAdmin}
            people={(tabData.users ?? [])
              .filter((u: ManagedUser) => u.id !== currentUserId)
              .map((u: ManagedUser) => ({ id: u.id, full_name: u.full_name, role: u.role }))}
          />
        )}
      </TabsContent>

      {canManageUsers && (
        <TabsContent value="imports" className="pt-4">
          {loadingPlaceholder ?? <ImportsTab batches={tabData.importBatches ?? []} />}
        </TabsContent>
      )}

      {isAdmin && (
        <TabsContent value="statuses" className="pt-4">
          {loadingPlaceholder ?? <StatusesTab statuses={tabData.statuses ?? []} />}
        </TabsContent>
      )}

      {canManageOrg && (
        <TabsContent value="delete-requests" className="pt-4">
          {loadingPlaceholder ?? <DeleteRequestsTab requests={(tabData.deleteRequests ?? []) as unknown as DeleteRequestRow[]} />}
        </TabsContent>
      )}

      {isAdmin && (
        <TabsContent value="password-requests" className="pt-4">
          {loadingPlaceholder ?? <PasswordRequestsTab requests={(tabData.passwordRequests ?? []) as unknown as PasswordRequestRow[]} />}
        </TabsContent>
      )}

      <TabsContent value="meetings" className="pt-4">
        <MeetingLinksTab links={meetingLinks} canManage={canManageUsers} />
      </TabsContent>

      <TabsContent value="integrations" className="pt-4">
        {loadingPlaceholder ?? (
          <IntegrationsTab
            role={role}
            requests={(tabData.tokenRequests ?? []) as unknown as TokenRequestRow[]}
            tokens={(tabData.myTokens ?? []) as unknown as TokenRow[]}
            allTokens={(tabData.allTokens ?? []) as unknown as TokenRow[]}
            users={(tabData.users ?? []).map((u: ManagedUser) => ({ id: u.id, full_name: u.full_name }))}
          />
        )}
      </TabsContent>

      {isAdmin && (
        <TabsContent value="email-templates" className="pt-4">
          {loadingPlaceholder ?? <EmailTemplatesTab templates={tabData.emailTemplates ?? []} />}
        </TabsContent>
      )}

      {canManageOrg && (
        <TabsContent value="email-inbox" className="pt-4">
          {loadingPlaceholder ?? <EmailInboxTab entries={(tabData.emailLog ?? []) as unknown as EmailLogRow[]} />}
        </TabsContent>
      )}
    </Tabs>
  );
}
