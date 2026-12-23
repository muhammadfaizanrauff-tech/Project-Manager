import { notFound } from "next/navigation";
import { Building2, CalendarDays, FolderKanban, ListChecks } from "lucide-react";

import { Avatar, AvatarFallback, AvatarGroup, AvatarImage } from "@/components/ui/avatar";
import { FadeIn } from "@/components/motion/fade-in";
import { HelpTip } from "@/components/help-tip";
import { getCurrentProfile } from "@/lib/auth";
import { listImportBatchesForProject } from "@/lib/imports";
import { listOrganizations } from "@/lib/organizations";
import { getProject, listAssignablePeopleWithOrgs } from "@/lib/projects";
import { getProjectWorkspaceData } from "@/lib/tasks";
import { CloneProjectButton } from "./clone-project-button";
import { DeleteProjectButton, EditProjectDialog } from "./project-settings";
import { ProjectWorkspace } from "./project-workspace";

function formatDate(value: string | null) {
  if (!value) return "";
  return new Date(value).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

function initials(name: string | null) {
  if (!name) return "?";
  return name
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join("");
}

export default async function ProjectDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  // `?task=<id>` opens that task's drawer straight away — this is what a
  // notification links to. `?import=<batchId>` pre-filters the table to one
  // import run.
  searchParams: Promise<{ task?: string; import?: string }>;
}) {
  const { id } = await params;
  const { task: initialTaskId, import: initialImportBatchId } = await searchParams;

  const [project, workspace, profile, importBatches] = await Promise.all([
    getProject(id),
    getProjectWorkspaceData(id),
    getCurrentProfile(),
    listImportBatchesForProject(id),
  ]);

  if (!project) notFound();

  // Members add and edit freely (never gated in the UI) but never delete —
  // they raise delete requests instead, including in projects they created.
  const isStaff =
    profile?.role === "admin" || profile?.role === "sub_admin" || profile?.role === "manager";
  const isAdmin = profile?.role === "admin";
  // Deleting structure — the assignment itself, a sub-assignment, a category —
  // is Admin/Sub-Admin only (can_delete_structure, schema-v25.sql). A manager
  // still deletes tasks, and gets the request path for the assignment.
  const canDeleteStructure = isAdmin || profile?.role === "sub_admin";
  // Only managers and above may drag-reorder/regroup categories and
  // sub-projects. Everyone else still sees and uses them, just can't drag.
  const canReorderStructure = isStaff;
  // Mirrors can_edit_project in schema-v6.sql: staff, or whoever created it.
  const canEdit = isStaff || project.created_by === profile?.id;
  // Mirrors can_see_all_tasks in schema-v12.sql exactly, so the UI hides the
  // same things the database does. Anyone else is shown only the tasks they're
  // assigned to or created, and the categories those fall under.
  const canSeeAllTasks =
    isAdmin ||
    project.created_by === profile?.id ||
    project.managers.some((m) => m.id === profile?.id);

  const [people, organizations] = isStaff
    ? await Promise.all([listAssignablePeopleWithOrgs(), listOrganizations()])
    : [[], []];

  // Reaching beyond the project's current roster to assign a sub-assignment,
  // category, or task is a manager+ power (it grants project access to
  // whoever gets picked) — same filter ProjectPeopleFields already applies
  // when staffing a project in the first place.
  const orgPeople = isStaff
    ? people.filter((p) => p.role === "admin" || p.org_ids.includes(project.organization_id ?? ""))
    : undefined;

  return (
    <div className="flex min-w-0 flex-1 flex-col gap-6">
      <FadeIn>
      {/* A Notion page header, not a card: icon beside a large title, the
          properties underneath in grey, and nothing boxing it in. */}
      <header className="flex flex-col gap-4 border-b pb-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex min-w-0 items-center gap-3 sm:gap-4">
            <Avatar className="size-11 shrink-0 rounded-md sm:size-12" size="lg">
              {project.logo_url && (
                <AvatarImage src={project.logo_url} className="rounded-md" />
              )}
              <AvatarFallback className="rounded-md bg-secondary text-muted-foreground">
                <FolderKanban className="size-5" />
              </AvatarFallback>
            </Avatar>
            <div className="min-w-0">
              <h1 className="text-2xl font-bold sm:text-3xl">{project.name}</h1>
              <p className="text-sm text-muted-foreground">
                {project.managers.length > 0
                  ? `Managed by ${project.managers
                      .map((m) => m.full_name ?? "Unnamed")
                      .join(", ")}`
                  : "No manager assigned"}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <AvatarGroup>
              {project.members.slice(0, 5).map((member) => (
                <Avatar key={member.id} className="size-8 ring-2 ring-background">
                  <AvatarFallback className="text-xs">
                    {initials(member.full_name)}
                  </AvatarFallback>
                </Avatar>
              ))}
            </AvatarGroup>
            {project.members.length > 5 && (
              <span className="text-xs text-muted-foreground">
                +{project.members.length - 5} more
              </span>
            )}
            {canEdit && (
              <EditProjectDialog
                project={project}
                people={people}
                organizations={organizations}
                canAssignPeople={isStaff}
                isAdmin={isAdmin}
              />
            )}
            {isStaff && <CloneProjectButton projectId={project.id} />}
            {canEdit && (
              <DeleteProjectButton
                projectId={project.id}
                projectName={project.name}
                canDelete={canDeleteStructure}
              />
            )}
          </div>
        </div>

        <div className="flex flex-wrap gap-4 text-xs text-muted-foreground">
          {project.organization_name && (
            <span className="flex items-center gap-1.5">
              {project.organization_logo_url ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={project.organization_logo_url}
                  alt=""
                  className="size-4 rounded object-contain"
                />
              ) : (
                <Building2 className="size-3.5" />
              )}
              {project.organization_name}
              <HelpTip topic="organizations">
                The organization this assignment belongs to. Only people in it can be staffed
                onto it, plus the Admin, who can be assigned to any assignment.
              </HelpTip>
            </span>
          )}
          <span className="flex items-center gap-1.5">
            <CalendarDays className="size-3.5" />
            Started {formatDate(project.start_date)}
          </span>
          <span className="flex items-center gap-1.5">
            <CalendarDays className="size-3.5" />
            Tentative end {formatDate(project.end_date)}
          </span>
          <span className="flex items-center gap-1.5">
            <ListChecks className="size-3.5" />
            {project.members.length} member{project.members.length === 1 ? "" : "s"}
          </span>
        </div>
      </header>
      </FadeIn>

      <ProjectWorkspace
        projectId={project.id}
        projectName={project.name}
        initialCategories={workspace.categories}
        initialSubProjects={workspace.subProjects}
        initialTasks={workspace.tasks}
        statuses={workspace.statuses}
        members={workspace.members}
        orgPeople={orgPeople}
        initialCommentCounts={workspace.commentCounts}
        initialLabels={workspace.labels}
        canDelete={isStaff}
        canDeleteStructure={canDeleteStructure}
        canReorderStructure={canReorderStructure}
        // Importing is just a faster way of adding tasks, which members have
        // always been able to do one at a time — so it's open to anyone who can
        // open the project. tasks_insert and import_batches_insert both grant
        // on can_access_project, so the database already allowed this; only the
        // UI was hiding the button.
        canImport
        canSeeAllTasks={canSeeAllTasks}
        importBatches={importBatches}
        initialTaskId={initialTaskId}
        initialImportBatchId={initialImportBatchId}
        currentUserId={profile?.id ?? ""}
        currentUserName={profile?.full_name ?? null}
        organizationName={project.organization_name}
      />
    </div>
  );
}
