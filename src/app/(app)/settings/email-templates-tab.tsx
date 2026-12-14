"use client";

import { useState, useTransition } from "react";
import { Loader2, Mail, Pencil } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { HelpTip } from "@/components/help-tip";
import type { EmailTemplateRow } from "@/lib/email-templates";
import { SettingsSection } from "./settings-section";
import { updateEmailTemplate } from "./email-actions";

const SAMPLE_VARS: Record<string, string> = {
  recipient_name: "Ayesha Khan",
  recipient_email: "ayesha@example.com",
  recipient_password: "••••••••",
  login_url: "https://app.projectmanagercac.online/login",
  organization_name: "Genius Food Purchasing",
  role: "manager",
  project_name: "Warehouse Rollout",
  task_name: "Confirm vendor pricing",
  task_description: "Call the vendor and confirm the quoted rate still holds.",
  status: "In Progress",
  priority: "high",
  due_date: "Dec 9, 2026, 5:00 PM",
  timezone: "Asia/Karachi",
  actor_name: "Bilal Ahmed",
  assignee_name: "Ayesha Khan",
  digest_rows:
    '<p style="margin:4px 0;padding:8px 0;border-bottom:1px solid #e4e4e7;">Bilal Ahmed assigned "Confirm vendor pricing" to Ayesha Khan</p>',
};

function fillSample(input: string): string {
  return input.replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (_m, token: string) => SAMPLE_VARS[token] ?? "");
}

function EditTemplateDialog({ template }: { template: EmailTemplateRow }) {
  const [open, setOpen] = useState(false);
  const [subject, setSubject] = useState(template.subject);
  const [htmlBody, setHtmlBody] = useState(template.html_body);
  const [error, setError] = useState<string | null>(null);
  const [showPreview, setShowPreview] = useState(false);
  const [pending, startTransition] = useTransition();

  function handleSave() {
    setError(null);
    startTransition(async () => {
      const result = await updateEmailTemplate(template.key, subject, htmlBody);
      if (result?.error) setError(result.error);
      else setOpen(false);
    });
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) {
          setSubject(template.subject);
          setHtmlBody(template.html_body);
          setShowPreview(false);
          setError(null);
        }
      }}
    >
      <Button
        variant="outline"
        size="sm"
        className="gap-1.5"
        onClick={() => setOpen(true)}
      >
        <Pencil className="size-3.5" />
        Edit
      </Button>
      <DialogContent className="max-w-full h-[100dvh] w-full rounded-none ring-0 sm:h-auto sm:ring-1 sm:ring-foreground/10 sm:max-w-2xl sm:rounded-lg">
        <DialogHeader>
          <DialogTitle>{template.name}</DialogTitle>
        </DialogHeader>
        <div className="flex flex-col gap-3">
          <p className="text-sm text-muted-foreground">{template.description}</p>

          <div className="flex flex-col gap-1.5">
            <Label>Subject</Label>
            <Input value={subject} onChange={(e) => setSubject(e.target.value)} />
          </div>

          <div className="flex flex-col gap-1.5">
            <Label className="flex items-center gap-1.5">
              HTML body
              <HelpTip topic="settings">
                Use any of the placeholders below, exactly as written, including the double
                curly braces. An unknown placeholder is simply left blank, so a typo never
                breaks the email, it just shows nothing where that word should be.
              </HelpTip>
            </Label>
            <Textarea
              rows={10}
              className="font-mono text-xs"
              value={htmlBody}
              onChange={(e) => setHtmlBody(e.target.value)}
            />
          </div>

          <div className="flex flex-wrap gap-1.5">
            {Object.keys(SAMPLE_VARS).map((key) => (
                <code
                  key={key}
                  className="rounded bg-muted px-1.5 py-0.5 text-[11px] text-muted-foreground"
                >
                  {`{{${key}}}`}
                </code>
              ))}
          </div>

          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="w-fit gap-1.5"
            onClick={() => setShowPreview((v) => !v)}
          >
            <Mail className="size-3.5" />
            {showPreview ? "Hide preview" : "Preview with sample data"}
          </Button>

          {showPreview && (
            <Card className="gap-1 rounded-md p-4 shadow-none">
              <p className="text-xs font-medium text-muted-foreground">{fillSample(subject)}</p>
              <div
                className="mt-2 text-sm"
                // Preview only, built entirely from this organization's own
                // saved template plus fixed sample data, never from anything a
                // visitor supplied.
                dangerouslySetInnerHTML={{ __html: fillSample(htmlBody) }}
              />
            </Card>
          )}

          {error && (
            <p className="rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive">{error}</p>
          )}
        </div>
        <DialogFooter>
          <Button onClick={handleSave} disabled={pending}>
            {pending && <Loader2 className="size-4 animate-spin" />}
            Save template
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function EmailTemplatesTab({ templates }: { templates: EmailTemplateRow[] }) {
  return (
    <SettingsSection
      title="Email templates"
      width="wide"
      description={
        <>
          Every email the app sends, as HTML you can rewrite. Changes apply to the next email
          of that kind that goes out.
          <HelpTip topic="settings" className="ml-1 align-text-bottom">
            Only you (the Admin) can see or edit these. Everyone else only ever sees the
            rendered email in their own inbox.
          </HelpTip>
        </>
      }
    >
      {templates.length === 0 && (
        <Card className="flex flex-col items-center gap-2 rounded-md border-dashed py-12 text-center">
          <Mail className="size-8 text-muted-foreground/50" />
          <p className="text-sm text-muted-foreground">
            No templates yet, run schema-v14.sql in the Supabase SQL editor to seed them.
          </p>
        </Card>
      )}

      <div className="grid gap-3 lg:grid-cols-2">
        {templates.map((template) => (
          <Card key={template.id} className="gap-2 rounded-md p-4 shadow-none">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <h3 className="truncate font-semibold">{template.name}</h3>
                <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                  {template.description}
                </p>
              </div>
              <EditTemplateDialog template={template} />
            </div>
            <p className="truncate text-xs text-muted-foreground">
              Subject: <span className="text-foreground">{template.subject}</span>
            </p>
          </Card>
        ))}
      </div>
    </SettingsSection>
  );
}
