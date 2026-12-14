"use client";

import { useState, useTransition } from "react";
import { Check, Copy, Key, Loader2, Plus, ShieldAlert, Trash2, X } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { HelpTip } from "@/components/help-tip";
import type { Role } from "@/lib/auth";
import { SettingsSection } from "./settings-section";
import {
  approveTokenRequest,
  generateAdminToken,
  rejectTokenRequest,
  requestIntegrationToken,
  revokeToken,
} from "./integration-actions";

export type TokenRequestRow = {
  id: string;
  name: string;
  access_level: string;
  reason: string | null;
  created_at: string;
  requester: { full_name: string | null } | null;
};

export type TokenRow = {
  id: string;
  name: string;
  prefix: string;
  access_level: string;
  last_used_at: string | null;
  revoked_at: string | null;
  created_at: string;
  owner: { id: string; full_name: string | null } | null;
};

const ACCESS_LABELS: Record<string, string> = {
  read: "Read only",
  read_write: "Read & Write",
};

function RelativeTime({ date }: { date: string }) {
  const d = new Date(date);
  return <span title={d.toLocaleString()}>{d.toLocaleDateString()}</span>;
}

export function IntegrationsTab({
  role,
  requests,
  tokens,
  allTokens,
  users,
}: {
  role: Role;
  requests: TokenRequestRow[];
  tokens: TokenRow[];
  allTokens: TokenRow[];
  users: { id: string; full_name: string | null }[];
}) {
  const isAdmin = role === "admin";

  return (
    <div className="flex flex-col gap-8">
      <MyTokensSection tokens={tokens} />
      <RequestTokenSection />
      {isAdmin && <PendingRequestsSection requests={requests} />}
      {isAdmin && <GenerateTokenSection users={users} />}
      {isAdmin && allTokens.length > 0 && <AllTokensSection tokens={allTokens} />}
    </div>
  );
}

// ── My Tokens ───────────────────────────────────────────────────────────

function MyTokensSection({ tokens }: { tokens: TokenRow[] }) {
  const [list, setList] = useState(tokens);
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [, startTransition] = useTransition();

  function handleRevoke(id: string) {
    setPendingId(id);
    startTransition(async () => {
      const result = await revokeToken(id);
      if (!("error" in result)) {
        setList((prev) => prev.map((t) => (t.id === id ? { ...t, revoked_at: new Date().toISOString() } : t)));
      }
      setPendingId(null);
    });
  }

  const active = list.filter((t) => !t.revoked_at);
  const revoked = list.filter((t) => t.revoked_at);

  return (
    <SettingsSection
      title="My Tokens"
      description={
        <>
          Your integration tokens for API access.{" "}
          <HelpTip topic="integrations">
            Tokens let external tools access your data through the REST API.
          </HelpTip>
        </>
      }
    >
      {active.length === 0 && revoked.length === 0 && (
        <p className="text-sm text-muted-foreground">
          You don&apos;t have any tokens yet. Request one below.
        </p>
      )}
      {active.length > 0 && (
        <div className="flex flex-col gap-2">
          {active.map((t) => (
            <div
              key={t.id}
              className="flex items-center justify-between gap-3 rounded-lg border p-3"
            >
              <div className="flex min-w-0 flex-col gap-0.5">
                <span className="text-sm font-medium">{t.name}</span>
                <span className="font-mono text-xs text-muted-foreground">
                  {t.prefix}...
                </span>
                <div className="flex gap-2 text-xs text-muted-foreground">
                  <Badge variant="outline" className="text-[10px]">
                    {ACCESS_LABELS[t.access_level] ?? t.access_level}
                  </Badge>
                  {t.last_used_at && (
                    <span>
                      Last used <RelativeTime date={t.last_used_at} />
                    </span>
                  )}
                </div>
              </div>
              <Button
                variant="ghost"
                size="icon"
                className="shrink-0 text-destructive hover:text-destructive"
                disabled={pendingId === t.id}
                onClick={() => handleRevoke(t.id)}
              >
                {pendingId === t.id ? (
                  <Loader2 className="size-4 animate-spin" />
                ) : (
                  <Trash2 className="size-4" />
                )}
              </Button>
            </div>
          ))}
        </div>
      )}
      {revoked.length > 0 && (
        <details className="text-sm">
          <summary className="cursor-pointer text-muted-foreground">
            {revoked.length} revoked token{revoked.length !== 1 && "s"}
          </summary>
          <div className="mt-2 flex flex-col gap-1">
            {revoked.map((t) => (
              <div key={t.id} className="flex items-center gap-2 text-muted-foreground line-through">
                <span>{t.name}</span>
                <span className="font-mono text-xs">{t.prefix}...</span>
              </div>
            ))}
          </div>
        </details>
      )}
    </SettingsSection>
  );
}

// ── Request Token ───────────────────────────────────────────────────────

function RequestTokenSection() {
  const [name, setName] = useState("");
  const [accessLevel, setAccessLevel] = useState<"read" | "read_write">("read");
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);
  const [pending, startTransition] = useTransition();

  function submit() {
    if (!name.trim() || pending) return;
    setError(null);
    setSuccess(false);
    startTransition(async () => {
      const result = await requestIntegrationToken(name.trim(), accessLevel, reason.trim() || undefined);
      if ("error" in result && result.error) {
        setError(result.error);
      } else {
        setSuccess(true);
        setName("");
        setReason("");
        setAccessLevel("read");
      }
    });
  }

  return (
    <SettingsSection
      title="Request a Token"
      description="Submit a request for a new integration token. The Admin will review and approve it."
    >
      <div className="flex flex-col gap-3">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="token-name">Token name</Label>
          <Input
            id="token-name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder='e.g. "My Claude Desktop"'
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label>Access level</Label>
          <Select value={accessLevel} onValueChange={(v) => v && setAccessLevel(v as typeof accessLevel)}>
            <SelectTrigger className="w-full">
              <SelectValue>
                {(v) => ACCESS_LABELS[v as string] ?? "Select..."}
              </SelectValue>
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="read">Read only</SelectItem>
              <SelectItem value="read_write">Read & Write</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="token-reason">Reason (optional)</Label>
          <Textarea
            id="token-reason"
            rows={2}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="What will this token be used for?"
          />
        </div>
        {error && <p className="text-xs text-destructive">{error}</p>}
        {success && (
          <p className="text-xs text-green-600 dark:text-green-400">
            Request submitted. You&apos;ll receive your token once the Admin approves it.
          </p>
        )}
        <Button onClick={submit} disabled={pending || !name.trim()} className="w-fit">
          {pending && <Loader2 className="size-4 animate-spin" />}
          Submit request
        </Button>
      </div>
    </SettingsSection>
  );
}

// ── Pending Requests (Admin) ────────────────────────────────────────────

function PendingRequestsSection({ requests }: { requests: TokenRequestRow[] }) {
  const [list, setList] = useState(requests);
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [revealedToken, setRevealedToken] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [, startTransition] = useTransition();

  function handleApprove(id: string) {
    setPendingId(id);
    setError(null);
    startTransition(async () => {
      const result = await approveTokenRequest(id);
      if ("error" in result && result.error) {
        setError(result.error);
      } else if ("token" in result && result.token) {
        setRevealedToken(result.token);
        setList((prev) => prev.filter((r) => r.id !== id));
      }
      setPendingId(null);
    });
  }

  function handleReject(id: string) {
    setPendingId(id);
    setError(null);
    startTransition(async () => {
      const result = await rejectTokenRequest(id);
      if ("error" in result && result.error) {
        setError(result.error);
      } else {
        setList((prev) => prev.filter((r) => r.id !== id));
      }
      setPendingId(null);
    });
  }

  return (
    <SettingsSection
      title="Pending Token Requests"
      description="Integration token requests from users awaiting your approval."
    >
      {list.length === 0 && (
        <p className="text-sm text-muted-foreground">No pending requests.</p>
      )}
      {error && <p className="text-xs text-destructive">{error}</p>}
      {list.map((r) => (
        <div
          key={r.id}
          className="flex flex-wrap items-center justify-between gap-3 rounded-lg border p-3"
        >
          <div className="flex min-w-0 flex-1 flex-col gap-0.5">
            <span className="text-sm font-medium">{r.name}</span>
            <span className="text-xs text-muted-foreground">
              {r.requester?.full_name ?? "Unknown"} &middot;{" "}
              <Badge variant="outline" className="text-[10px]">
                {ACCESS_LABELS[r.access_level] ?? r.access_level}
              </Badge>
            </span>
            {r.reason && (
              <p className="text-xs text-muted-foreground italic">{r.reason}</p>
            )}
          </div>
          <div className="flex shrink-0 gap-1">
            <Button
              variant="ghost"
              size="icon"
              className="size-9 text-green-600 hover:text-green-700"
              disabled={pendingId === r.id}
              onClick={() => handleApprove(r.id)}
              title="Approve"
            >
              {pendingId === r.id ? (
                <Loader2 className="size-4 animate-spin" />
              ) : (
                <Check className="size-4" />
              )}
            </Button>
            <Button
              variant="ghost"
              size="icon"
              className="size-9 text-destructive hover:text-destructive"
              disabled={pendingId === r.id}
              onClick={() => handleReject(r.id)}
              title="Reject"
            >
              <X className="size-4" />
            </Button>
          </div>
        </div>
      ))}
      <TokenRevealDialog token={revealedToken} onClose={() => setRevealedToken(null)} />
    </SettingsSection>
  );
}

// ── Generate Token (Admin) ──────────────────────────────────────────────

function GenerateTokenSection({
  users,
}: {
  users: { id: string; full_name: string | null }[];
}) {
  const [name, setName] = useState("");
  const [accessLevel, setAccessLevel] = useState<"read" | "read_write">("read");
  const [userId, setUserId] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [revealedToken, setRevealedToken] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function submit() {
    if (!name.trim() || pending) return;
    setError(null);
    startTransition(async () => {
      const result = await generateAdminToken(name.trim(), accessLevel, userId || undefined);
      if ("error" in result && result.error) {
        setError(result.error);
      } else if ("token" in result && result.token) {
        setRevealedToken(result.token);
        setName("");
        setUserId("");
      }
    });
  }

  return (
    <SettingsSection
      title="Generate Token"
      description="Create an integration token directly, bypassing the request flow."
      action={
        <div className="flex items-center gap-1 text-xs text-amber-600 dark:text-amber-400">
          <ShieldAlert className="size-3.5" />
          Admin only
        </div>
      }
    >
      <div className="flex flex-col gap-3">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="gen-name">Token name</Label>
          <Input
            id="gen-name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. CI pipeline"
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label>Access level</Label>
          <Select value={accessLevel} onValueChange={(v) => v && setAccessLevel(v as typeof accessLevel)}>
            <SelectTrigger className="w-full">
              <SelectValue>
                {(v) => ACCESS_LABELS[v as string] ?? "Select..."}
              </SelectValue>
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="read">Read only</SelectItem>
              <SelectItem value="read_write">Read & Write</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div className="flex flex-col gap-1.5">
          <Label>For user (blank = yourself)</Label>
          <Select value={userId} onValueChange={(v) => setUserId(v ?? "")}>
            <SelectTrigger className="w-full">
              <SelectValue placeholder="Yourself">
                {(v) => {
                  const id = v as string | null;
                  if (!id) return "Yourself";
                  return users.find((u) => u.id === id)?.full_name ?? "Unnamed";
                }}
              </SelectValue>
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="">Yourself</SelectItem>
              {users.map((u) => (
                <SelectItem key={u.id} value={u.id}>
                  {u.full_name || "Unnamed"}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        {error && <p className="text-xs text-destructive">{error}</p>}
        <Button onClick={submit} disabled={pending || !name.trim()} className="w-fit">
          {pending && <Loader2 className="size-4 animate-spin" />}
          <Plus className="size-4" />
          Generate token
        </Button>
      </div>
      <TokenRevealDialog token={revealedToken} onClose={() => setRevealedToken(null)} />
    </SettingsSection>
  );
}

// ── All Tokens (Admin) ──────────────────────────────────────────────────

function AllTokensSection({ tokens }: { tokens: TokenRow[] }) {
  const [list, setList] = useState(tokens);
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [, startTransition] = useTransition();

  function handleRevoke(id: string) {
    setPendingId(id);
    startTransition(async () => {
      const result = await revokeToken(id);
      if (!("error" in result)) {
        setList((prev) => prev.map((t) => (t.id === id ? { ...t, revoked_at: new Date().toISOString() } : t)));
      }
      setPendingId(null);
    });
  }

  return (
    <SettingsSection title="All Tokens" description="Every token across all users." width="wide">
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b text-left text-xs text-muted-foreground">
              <th className="pb-2 pr-3 font-medium">Name</th>
              <th className="pb-2 pr-3 font-medium">User</th>
              <th className="pb-2 pr-3 font-medium">Prefix</th>
              <th className="pb-2 pr-3 font-medium">Access</th>
              <th className="pb-2 pr-3 font-medium">Status</th>
              <th className="pb-2 font-medium" />
            </tr>
          </thead>
          <tbody>
            {list.map((t) => (
              <tr key={t.id} className="border-b last:border-0">
                <td className="py-2 pr-3">{t.name}</td>
                <td className="py-2 pr-3 text-muted-foreground">
                  {t.owner?.full_name ?? "Unknown"}
                </td>
                <td className="py-2 pr-3 font-mono text-xs text-muted-foreground">
                  {t.prefix}...
                </td>
                <td className="py-2 pr-3">
                  <Badge variant="outline" className="text-[10px]">
                    {ACCESS_LABELS[t.access_level] ?? t.access_level}
                  </Badge>
                </td>
                <td className="py-2 pr-3">
                  {t.revoked_at ? (
                    <Badge variant="destructive" className="text-[10px]">Revoked</Badge>
                  ) : (
                    <Badge className="bg-green-100 text-[10px] text-green-700 dark:bg-green-900/30 dark:text-green-400">
                      Active
                    </Badge>
                  )}
                </td>
                <td className="py-2">
                  {!t.revoked_at && (
                    <Button
                      variant="ghost"
                      size="icon"
                      className="size-7 text-destructive hover:text-destructive"
                      disabled={pendingId === t.id}
                      onClick={() => handleRevoke(t.id)}
                    >
                      {pendingId === t.id ? (
                        <Loader2 className="size-3.5 animate-spin" />
                      ) : (
                        <Trash2 className="size-3.5" />
                      )}
                    </Button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </SettingsSection>
  );
}

// ── Token Reveal Dialog ─────────────────────────────────────────────────

function TokenRevealDialog({
  token,
  onClose,
}: {
  token: string | null;
  onClose: () => void;
}) {
  const [copied, setCopied] = useState(false);

  function copyToken() {
    if (!token) return;
    navigator.clipboard.writeText(token);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  return (
    <Dialog open={!!token} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-full h-[100dvh] w-full rounded-none ring-0 sm:h-auto sm:ring-1 sm:ring-foreground/10 sm:max-w-lg sm:rounded-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Key className="size-4" />
            Token Created
          </DialogTitle>
          <DialogDescription>
            Copy this token now. It will not be shown again.
          </DialogDescription>
        </DialogHeader>
        <div className="flex items-center gap-2 rounded-lg bg-muted p-3">
          <code className="min-w-0 flex-1 break-all text-xs">{token}</code>
          <Button variant="ghost" size="icon" className="shrink-0" onClick={copyToken}>
            {copied ? <Check className="size-4 text-green-600" /> : <Copy className="size-4" />}
          </Button>
        </div>
        <p className="text-xs text-amber-600 dark:text-amber-400">
          This token grants API access as the user it was created for. Store it
          securely — anyone with the token can read (and possibly write) the data
          that user can access.
        </p>
        <DialogFooter>
          <Button onClick={onClose}>Done</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
