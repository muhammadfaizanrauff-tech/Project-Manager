import Link from "next/link";
import dynamic from "next/dynamic";
import { ArrowRight } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyIllustration } from "@/components/empty-illustration";
import { HelpTip } from "@/components/help-tip";
import { Skeleton } from "@/components/ui/skeleton";
import { getCurrentProfile } from "@/lib/auth";
import { getDashboardData } from "@/lib/dashboard";
import { GlobalImportDialog } from "./global-import-dialog";

// recharts is the heaviest dependency on the first page most people land on
// after signing in — split it into its own chunk instead of the route's main
// bundle, same pattern already used for the in-project dashboard tab.
const GlobalDashboard = dynamic(
  () => import("./global-dashboard").then((m) => m.GlobalDashboard),
  { loading: () => <Skeleton className="h-96 w-full rounded-md" /> },
);

const ROLE_BLURB: Record<string, string> = {
  admin: "Everything across every organization and assignment.",
  // Not yet org-wide — can_see_all_tasks (schema-v12) wasn't widened for
  // sub_admin, so their dashboard scope is the same as a manager's today.
  sub_admin: "The assignments you manage and the work happening inside them.",
  manager: "The assignments you manage and the work happening inside them.",
  member: "The assignments you're on and the work assigned to you.",
};

export default async function DashboardPage() {
  const profile = await getCurrentProfile();
  const role = profile?.role ?? "member";
  // Everyone signed in. Import writes through RLS like anything else, so the
  // project picker inside the dialog only lists projects you can already work
  // in — the role check here was hiding a button that was never the thing
  // keeping anyone out.
  const canImport = Boolean(profile);

  // One dashboard for everyone. RLS decides what the numbers cover: the whole
  // workspace for the Admin, assigned projects for everyone else — so a
  // Manager and a Member get the same bird's-eye view of their own slice
  // rather than the stub card this page used to show them.
  const data = await getDashboardData();

  return (
    <div className="flex flex-1 flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-semibold tracking-tight">
            {role === "admin" ? "Global Dashboard" : "Dashboard"}
            <HelpTip topic="dashboard" side="right">
              A bird&apos;s eye view of your work: how much is done, what&apos;s overdue,
              what&apos;s landing this week, who&apos;s carrying what, and what just happened.
              Every tile and chart is scoped to what you have access to.
            </HelpTip>
          </h1>
          <p className="text-sm text-muted-foreground">
            {ROLE_BLURB[role]}
            {profile?.full_name ? ` Signed in as ${profile.full_name}.` : ""}
          </p>
        </div>
        {canImport && <GlobalImportDialog />}
      </div>

      {data.totalProjects === 0 ? (
        <Card className="flex flex-col items-center justify-center gap-3 rounded-md border-dashed py-16 text-center">
          <EmptyIllustration className="h-28 w-auto" />
          <p className="max-w-sm text-sm text-muted-foreground">
            {canImport
              ? "No assignments yet. Create one to start tracking work, you'll see progress, workload and deadlines here as it fills up."
              : "You're not on any assignments yet. Once a manager assigns you to one, it'll show up here along with your tasks."}
          </p>
          {canImport && (
            <Button
              size="sm"
              className="rounded-full"
              nativeButton={false}
              render={<Link href="/projects" />}
            >
              Go to Assignments
              <ArrowRight className="size-3.5" />
            </Button>
          )}
        </Card>
      ) : (
        <GlobalDashboard data={data} />
      )}
    </div>
  );
}
