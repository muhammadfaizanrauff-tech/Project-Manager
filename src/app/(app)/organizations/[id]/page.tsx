import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Building2, Settings as SettingsIcon } from "lucide-react";

import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyIllustration } from "@/components/empty-illustration";
import { FadeIn } from "@/components/motion/fade-in";
import { HelpTip } from "@/components/help-tip";
import { getCurrentProfile, getCurrentUser } from "@/lib/auth";
import { listFavoriteProjectIds } from "@/lib/favorites";
import { listFolders } from "@/lib/folders";
import { createClient } from "@/lib/supabase/server";
import { listAssignablePeopleWithOrgs, listProjects } from "@/lib/projects";
import { NewProjectDialog } from "../../projects/new-project-dialog";
import { ProjectsGrid } from "../../projects/projects-grid";

export default async function OrganizationWorkspacePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;

  const supabase = await createClient();
  // RLS already limits `organizations` to the caller's own (the Admin sees
  // all of them), so a null result here means "not yours," not "missing."
  const { data: org } = await supabase
    .from("organizations")
    .select("id, name, description, logo_url, timezone")
    .eq("id", id)
    .maybeSingle();

  if (!org) notFound();

  const [profile, user] = await Promise.all([getCurrentProfile(), getCurrentUser()]);
  const canAssignPeople =
    profile?.role === "admin" || profile?.role === "sub_admin" || profile?.role === "manager";
  const isAdmin = profile?.role === "admin";

  const [allProjects, people, favoriteIds, folders] = await Promise.all([
    listProjects(),
    canAssignPeople ? listAssignablePeopleWithOrgs() : Promise.resolve([]),
    user ? listFavoriteProjectIds(user.id) : Promise.resolve([]),
    listFolders(),
  ]);

  const projects = allProjects.filter((p) => p.organization_id === org.id);
  const orgFolders = folders.filter((f) => f.organization_id === org.id);

  return (
    <div className="flex flex-1 flex-col gap-5">
      <FadeIn className="flex flex-col gap-3">
        <Link
          href="/projects"
          className="flex w-fit items-center gap-1.5 text-sm text-muted-foreground transition-colors hover:text-foreground"
        >
          <ArrowLeft className="size-3.5" />
          All assignments
        </Link>

        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex min-w-0 items-start gap-3">
            <Avatar className="size-12 shrink-0 rounded-xl" size="lg">
              {org.logo_url && (
                <AvatarImage src={org.logo_url} className="rounded-xl object-contain" />
              )}
              <AvatarFallback className="rounded-xl bg-primary/10 text-primary">
                <Building2 className="size-5" />
              </AvatarFallback>
            </Avatar>
            <div className="min-w-0">
              <h1 className="flex items-center gap-2 text-2xl font-semibold tracking-tight">
                {org.name}
                <HelpTip topic="organizations" side="right">
                  Everything filed under this organization: its assignments, and from each
                  assignment, its sub-assignments, categories and tasks. Only people assigned to
                  an assignment can open it, even if they belong to this organization.
                </HelpTip>
              </h1>
              <p className="text-sm text-muted-foreground">
                {projects.length} assignment{projects.length === 1 ? "" : "s"}
                {org.description ? ` · ${org.description}` : ""}
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            {isAdmin && (
              <Button
                variant="outline"
                size="sm"
                className="gap-1.5"
                nativeButton={false}
                render={<Link href="/settings" />}
              >
                <SettingsIcon className="size-3.5" />
                Manage organization
              </Button>
            )}
            {canAssignPeople && (
              <NewProjectDialog
                people={people}
                organizations={[{ id: org.id, name: org.name }]}
                defaultOrganizationId={org.id}
                folders={orgFolders.map((f) => ({
                  id: f.id,
                  name: f.name,
                  organization_id: f.organization_id,
                }))}
                canAssignPeople={canAssignPeople}
                isAdmin={isAdmin}
              />
            )}
          </div>
        </div>
      </FadeIn>

      {projects.length === 0 ? (
        <Card className="flex flex-col items-center justify-center gap-3 rounded-md border-dashed py-16 text-center">
          <EmptyIllustration className="h-28 w-auto" />
          <p className="max-w-sm text-sm text-muted-foreground">
            {canAssignPeople
              ? "No assignments in this organization yet. Create one to start adding categories and tasks."
              : "No assignments assigned to you in this organization yet."}
          </p>
        </Card>
      ) : (
        <ProjectsGrid
          projects={projects}
          favoriteIds={favoriteIds}
          folders={orgFolders}
          canManageFolders={canAssignPeople}
        />
      )}
    </div>
  );
}
