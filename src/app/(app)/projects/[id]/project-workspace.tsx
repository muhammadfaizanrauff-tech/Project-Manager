"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import dynamic from "next/dynamic";
import { LayoutDashboard, LayoutGrid, Table as TableIcon } from "lucide-react";

import { HelpTip } from "@/components/help-tip";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { createClient } from "@/lib/supabase/client";
import { upsertById } from "@/lib/utils";
import type { ImportBatch } from "@/lib/imports";
import type { AssignablePerson } from "@/lib/projects";
import type { CategoryRecord, Status, SubProjectRecord, TaskRecord } from "@/lib/tasks";
import { AddSubProjectButton } from "./add-sub-project-button";
import { listComments } from "./comment-actions";
import { ExportMenu } from "./export-menu";
import { ImportDialog } from "./import-dialog";
import { TableView } from "./table-view";
import { TaskSheet } from "./task-sheet";

// Table is the default view — Kanban (dnd-kit) and Dashboard (recharts) are
// only ever needed once someone actually switches to that tab, so they're
// loaded on demand instead of bundled with the default Table view.
const KanbanView = dynamic(() => import("./kanban-view").then((m) => m.KanbanView), {
  loading: () => <Skeleton className="h-96 w-full rounded-md" />,
});
const ProjectDashboard = dynamic(
  () => import("./project-dashboard").then((m) => m.ProjectDashboard),
  { loading: () => <Skeleton className="h-96 w-full rounded-md" /> },
);

export function ProjectWorkspace({
  projectId,
  projectName,
  initialCategories,
  initialSubProjects,
  initialTasks,
  statuses,
  members,
  orgPeople,
  initialCommentCounts,
  initialLabels,
  canDelete,
  canDeleteStructure,
  canReorderStructure,
  canImport,
  canSeeAllTasks,
  importBatches,
  initialTaskId,
  initialImportBatchId,
  currentUserName,
  organizationName,
}: {
  projectId: string;
  projectName: string;
  initialCategories: CategoryRecord[];
  initialSubProjects: SubProjectRecord[];
  initialTasks: TaskRecord[];
  statuses: Status[];
  members: { id: string; full_name: string | null; role: string }[];
  /** Everyone in the project's organization — only given to managers+, who
   *  then get it instead of `members` in every assignee picker. A plain
   *  member never receives this, so no picker on this page reaches beyond
   *  the project's current roster for them. */
  orgPeople?: AssignablePerson[];
  initialCommentCounts: Record<string, number>;
  initialLabels: { id: string; project_id: string; name: string; color: string }[];
  /** Covers tasks and comments: manager, sub_admin or admin. A member
   *  raises a delete request instead. */
  canDelete: boolean;
  /** Covers the structure around them — sub-assignments and categories —
   *  which is Admin/Sub-Admin only (can_delete_structure, schema-v25.sql).
   *  Narrower than canDelete on purpose: a manager runs the work inside an
   *  assignment without being able to dismantle it. */
  canDeleteStructure: boolean;
  /** Manager, sub_admin or admin — the only ones who may drag-reorder
   *  categories/sub-projects. Everyone else still sees and uses them. */
  canReorderStructure: boolean;
  canImport: boolean;
  /** False for someone who only sees their own tasks (schema-v12) — the empty
   *  categories left over from that are hidden rather than shown as noise. */
  canSeeAllTasks: boolean;
  importBatches: ImportBatch[];
  initialTaskId?: string;
  initialImportBatchId?: string;
  currentUserName: string | null;
  organizationName: string | null;
}) {
  const [categories, setCategories] = useState(initialCategories);
  const [subProjects, setSubProjects] = useState(initialSubProjects);
  const [tasks, setTasks] = useState(initialTasks);
  const [commentCounts, setCommentCounts] = useState(initialCommentCounts);
  const [labels] = useState(initialLabels);
  const [view, setView] = useState<"table" | "kanban" | "dashboard">("table");
  // `?task=<id>` — following a notification lands here with the drawer already
  // open on the task the notification was about.
  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(initialTaskId ?? null);

  const selectedTask = useMemo(
    () => tasks.find((t) => t.id === selectedTaskId) ?? null,
    [tasks, selectedTaskId],
  );

  useEffect(() => {
    const supabase = createClient();

    const channel = supabase
      .channel(`project-${projectId}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "tasks", filter: `project_id=eq.${projectId}` },
        (payload) => {
          setTasks((prev) => {
            if (payload.eventType === "DELETE") {
              return prev.filter((t) => t.id !== (payload.old as TaskRecord).id);
            }
            // The realtime row has no assignee_ids (task_assignees is a
            // separate table) — carry over what's already known locally
            // rather than wiping the multi-assignee list on every unrelated
            // edit to the task.
            const incoming = payload.new as TaskRecord;
            const existing = prev.find((t) => t.id === incoming.id);
            return upsertById(prev, {
              ...incoming,
              assignee_ids:
                existing?.assignee_ids ?? (incoming.assignee_id ? [incoming.assignee_id] : []),
            });
          });
        },
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "categories", filter: `project_id=eq.${projectId}` },
        (payload) => {
          setCategories((prev) => {
            if (payload.eventType === "DELETE") {
              return prev.filter((c) => c.id !== (payload.old as CategoryRecord).id);
            }
            return upsertById(prev, payload.new as CategoryRecord);
          });
        },
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "sub_projects", filter: `project_id=eq.${projectId}` },
        (payload) => {
          setSubProjects((prev) => {
            if (payload.eventType === "DELETE") {
              return prev.filter((sp) => sp.id !== (payload.old as SubProjectRecord).id);
            }
            return upsertById(prev, payload.new as SubProjectRecord);
          });
        },
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "comments" },
        (payload) => {
          const row = (payload.new ?? payload.old) as { task_id: string } | undefined;
          if (!row) return;
          setCommentCounts((prev) => {
            const current = prev[row.task_id] ?? 0;
            const next =
              payload.eventType === "DELETE" ? Math.max(0, current - 1) : current + (payload.eventType === "INSERT" ? 1 : 0);
            return { ...prev, [row.task_id]: next };
          });
        },
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [projectId]);

  // Stable identities matter here: TableView's rows are memoised, and a fresh
  // closure on every render of this component would defeat that entirely.
  const updateTaskLocal = useCallback((taskId: string, patch: Partial<TaskRecord>) => {
    setTasks((prev) => prev.map((t) => (t.id === taskId ? { ...t, ...patch } : t)));
  }, []);

  const handleOpenTask = useCallback((task: TaskRecord) => {
    setSelectedTaskId(task.id);
  }, []);

  return (
    <div className="flex min-w-0 flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 max-w-full items-center gap-2">
        <Tabs value={view} onValueChange={(v) => setView(v as typeof view)} className="min-w-0">
          <TabsList className="max-w-full flex-wrap group-data-horizontal/tabs:!h-auto">
            <TabsTrigger value="table">
              <TableIcon className="size-3.5" />
              Table
            </TabsTrigger>
            <TabsTrigger value="kanban">
              <LayoutGrid className="size-3.5" />
              Kanban
            </TabsTrigger>
            <TabsTrigger value="dashboard">
              <LayoutDashboard className="size-3.5" />
              Dashboard
            </TabsTrigger>
          </TabsList>
        </Tabs>
        <HelpTip topic="tasks">
          <strong>Table</strong> groups tasks under their categories and lets you edit inline.
          <strong> Kanban</strong> gives each stage a column, To Do, In Progress, Done, with the
          cards inside banded by category, so a category shows up under every stage it has work
          at. Drag a card to change its stage. When there are more stages than fit, the bar under
          the board shows how much is off screen, drag it, or use the arrows at either edge.
          <strong> Dashboard</strong> charts this project on its own.
        </HelpTip>
        </div>

        {view !== "dashboard" && (
          <div className="flex flex-wrap items-center gap-2">
            {canImport && (
              <>
                <ImportDialog projectId={projectId} categories={categories} />
                <HelpTip topic="import-history">
                  Bring tasks in from a CSV, Excel or JSON file. Every import is recorded in
                  Settings → Import History, and you can filter the table to one import later.
                </HelpTip>
              </>
            )}
            <ExportMenu
              projectId={projectId}
              projectName={projectName}
              categories={categories}
              subProjects={subProjects}
              tasks={tasks}
              statuses={statuses}
              generatedBy={currentUserName}
              organizationName={organizationName}
            />
            <HelpTip topic="reports">
              PDF is the report you hand to someone, grouped by category, colour-coded, and
              stamped with your name. Excel is a flat sheet. JSON is a full backup.
            </HelpTip>
            {/* Sits beside Export rather than under the last group of tasks,
                where it used to be — you shouldn't have to scroll a hundred
                rows to start a new group. */}
            {view === "table" && (
              <>
                <AddSubProjectButton
                  projectId={projectId}
                  subProjects={subProjects}
                  onCreated={(subProject) =>
                    setSubProjects((prev) => upsertById(prev, subProject))
                  }
                />
                <HelpTip topic="tasks">
                  Sub-assignments group the categories in this table, and categories group the
                  tasks under them. Each name can only be used once in a project, so adding one
                  that already exists just takes you to it. Rename one from the pencil beside
                  its heading.
                </HelpTip>
              </>
            )}
          </div>
        )}
      </div>

      {view === "table" && (
        <TableView
          projectId={projectId}
          categories={categories}
          subProjects={subProjects}
          tasks={tasks}
          statuses={statuses}
          members={members}
          orgPeople={orgPeople}
          canDelete={canDelete}
          canDeleteStructure={canDeleteStructure}
          canReorderStructure={canReorderStructure}
          canSeeAllTasks={canSeeAllTasks}
          commentCounts={commentCounts}
          onCategoriesChange={setCategories}
          onSubProjectsChange={setSubProjects}
          onTasksChange={setTasks}
          onTaskUpdate={updateTaskLocal}
          onOpenTask={handleOpenTask}
          importBatches={importBatches}
          initialImportBatchId={initialImportBatchId}
        />
      )}
      {view === "kanban" && (
        <KanbanView
          projectId={projectId}
          categories={categories}
          tasks={tasks}
          statuses={statuses}
          commentCounts={commentCounts}
          onTasksChange={setTasks}
          onOpenTask={handleOpenTask}
        />
      )}
      {view === "dashboard" && (
        <ProjectDashboard
          tasks={tasks}
          categories={categories}
          statuses={statuses}
          members={members}
        />
      )}

      <TaskSheet
        task={selectedTask}
        statuses={statuses}
        members={members}
        orgPeople={orgPeople}
        allTasks={tasks}
        projectLabels={labels}
        canDelete={canDelete}
        onOpenChange={(open) => !open && setSelectedTaskId(null)}
        onTaskChange={updateTaskLocal}
        onCommentsChange={(comments) => {
          if (!selectedTask) return;
          setCommentCounts((prev) => ({ ...prev, [selectedTask.id]: comments.length }));
        }}
        fetchComments={listComments}
      />
    </div>
  );
}
