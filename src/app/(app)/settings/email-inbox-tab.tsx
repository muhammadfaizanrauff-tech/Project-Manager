"use client";

import { Inbox } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { HelpTip } from "@/components/help-tip";
import type { EmailLogRow } from "./email-actions";
import { SettingsSection } from "./settings-section";

const STATUS_STYLES: Record<string, string> = {
  sent: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400",
  skipped: "bg-amber-500/15 text-amber-700 dark:text-amber-400",
  failed: "bg-destructive/15 text-destructive",
};

export function EmailInboxTab({ entries }: { entries: EmailLogRow[] }) {
  return (
    <SettingsSection
      title="Email inbox"
      width="wide"
      description={
        <>
          Every email the app has sent, across every organization. Visible only to you (the
          Admin), nobody else can see this.
          <HelpTip topic="settings" className="ml-1 align-text-bottom">
            A row marked &ldquo;skipped&rdquo; means the recipient has no email on file, or
            the RESEND_API_KEY isn&apos;t set yet, not that the app failed to try.
          </HelpTip>
        </>
      }
    >
      {entries.length === 0 && (
        <Card className="flex flex-col items-center gap-2 rounded-md border-dashed py-12 text-center">
          <Inbox className="size-8 text-muted-foreground/50" />
          <p className="text-sm text-muted-foreground">No emails have gone out yet.</p>
        </Card>
      )}

      <div className="flex flex-col gap-2">
        {entries.map((entry) => (
          <Card key={entry.id} className="gap-1.5 rounded-md p-3 shadow-none">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="min-w-0 truncate text-sm font-medium">{entry.subject}</p>
              <Badge
                variant="secondary"
                className={`rounded-full border-none font-normal ${STATUS_STYLES[entry.status] ?? ""}`}
              >
                {entry.status}
              </Badge>
            </div>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
              <span>
                To {entry.recipient_name || entry.recipient_email || "someone with no account"}
              </span>
              {entry.organization_name && <span>{entry.organization_name}</span>}
              {entry.project_name && <span>{entry.project_name}</span>}
              <span>{new Date(entry.created_at).toLocaleString()}</span>
            </div>
            {entry.error && <p className="text-xs text-destructive">{entry.error}</p>}
          </Card>
        ))}
      </div>
    </SettingsSection>
  );
}
