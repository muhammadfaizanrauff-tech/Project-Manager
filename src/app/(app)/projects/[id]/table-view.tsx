"use client";

import {
  memo,
  useCallback,
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
  useTransition,
  type Dispatch,
  type SetStateAction,
} from "react";
import { AnimatePresence, motion } from "motion/react";
import {
  DndContext,
  PointerSensor,
  closestCorners,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import { SortableContext, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import {
  Check,
  CheckSquare,
  ChevronDown,
  Clock,
  GripVertical,
  ListChecks,
  MessageSquare,
  MoreHorizontal,
  Palette,
  Pencil,
  Plus,
  Trash2,
  UserPlus,
  X,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { CategoryDonut } from "@/components/category-donut";
import { PrioritySelect, StatusSelect } from "@/components/task-chips";
import { accentFor } from "@/lib/colors";
import { upsertById } from "@/lib/utils";
import type { ImportBatch } from "@/lib/imports";
import type { CategoryRecord, Status, SubProjectRecord, TaskRecord } from "@/lib/tasks";
import { AddCategoryButton } from "./add-category-button";
import {
  requestBulkTaskDeletion,
  requestTaskDeletion,
} from "./delete-request-actions";
import {
  bulkDeleteTasks,
  bulkUpdateTasks,
  createTask,
  deleteCategory,
  deleteTask,
  renameCategory,
  setCategoryAssignee,
  updateTask,
} from "./task-actions";
import {
  deleteSubProject,
  moveCategory,
  renameSubProject,
  reorderSubProjects,
  setSubProjectAssignee,
  setSubProjectColor,
} from "./sub-project-actions";
import { NewTaskDialog } from "./new-task-dialog";
import type { AssignablePerson } from "@/lib/projects";
import { ALL_COLUMNS, TableToolbar, type ColumnKey, type TaskFilters } from "./table-toolbar";

const UNCATEGORIZED = { id: "__none__", name: "Uncategorized" };
/** Fallback home for a category whose sub-project was deleted (schema-v17.sql
 *  unlinks rather than destroys them) — same sentinel pattern as UNCATEGORIZED. */
const UNGROUPED_SUB_PROJECT = { id: "__ungrouped__", name: "Ungrouped" };
const DEFAULT_FILTERS: TaskFilters = { priorities: [], statusIds: [], importBatchId: null };

type TaskPatch = Parameters<typeof updateTask>[2];

// A finished task stays on the list — you still want to see what got done —
// but it steps back visually so the eye lands on the work that's still open
// above it. It steps back in grey rather than the green wash it used to use:
// Notion never colours a row, only the tag inside it, and the row's own Status
// tag already says "Done" in green.
const DONE_ROW_CLASS =
  "bg-muted text-muted-foreground opacity-70 hover:bg-accent";

// Every row mounts a checkbox, two dropdowns and a date input, so a project
// with a few hundred tasks has well over a thousand interactive components on
// screen. Memoising the row means a state change in the parent (typing in
// search, toggling a filter, selecting one task) only re-renders the rows that
// actually changed. Every callback below is passed in already-stable so the
// memo isn't defeated by a fresh closure each render.
const TaskRow = memo(function TaskRow({
  task,
  statuses,
  visibleColumns,
  canDelete,
  isSelected,
  isDone,
  commentCount,
  deleteRequested,
  onToggleSelect,
  onOpenTask,
  onPatch,
  onDelete,
  onRequestDelete,
}: {
  task: TaskRecord;
  statuses: Status[];
  visibleColumns: Set<ColumnKey>;
  canDelete: boolean;
  isSelected: boolean;
  isDone: boolean;
  commentCount: number;
  deleteRequested: boolean;
  onToggleSelect: (taskId: string) => void;
  onOpenTask: (task: TaskRecord) => void;
  onPatch: (task: TaskRecord, values: TaskPatch) => void;
  onDelete: (task: TaskRecord) => void;
  onRequestDelete: (task: TaskRecord) => void;
}) {
  return (
    <tr
      className={`border-b last:border-0 transition-colors ${
        isDone ? DONE_ROW_CLASS : "hover:bg-accent/60"
      } ${isSelected ? "bg-accent" : ""}`}
    >
      <td className="px-3 py-2">
        <Checkbox checked={isSelected} onCheckedChange={() => onToggleSelect(task.id)} />
      </td>
      <td className="px-3 py-2 text-muted-foreground">{task.serial_no}</td>
      <td className="px-3 py-2 text-xs text-muted-foreground">
        {new Date(task.created_at).toLocaleDateString("en-US", {
          month: "short",
          day: "numeric",
        })}
      </td>
      <td className="px-3 py-2">
        <div className="flex items-center gap-2">
          <button
            className={`text-left font-medium transition-colors hover:text-primary ${
              isDone ? "line-through decoration-muted-foreground/50" : ""
            }`}
            onClick={() => onOpenTask(task)}
          >
            {task.name}
          </button>
          {task.subtask_total > 0 && (
            <span className={`flex shrink-0 items-center gap-0.5 text-[11px] ${task.subtask_done === task.subtask_total ? "text-emerald-600 dark:text-emerald-400" : "text-muted-foreground"}`}>
              <ListChecks className="size-3" />
              {task.subtask_done}/{task.subtask_total}
            </span>
          )}
        </div>
      </td>
      {visibleColumns.has("description") && (
        <td className="max-w-56 truncate px-3 py-2 text-muted-foreground">
          {task.description || ""}
        </td>
      )}
      {visibleColumns.has("priority") && (
        <td className="px-3 py-2">
          <PrioritySelect
            value={task.priority}
            onChange={(priority) => onPatch(task, { priority })}
          />
        </td>
      )}
      {visibleColumns.has("status") && (
        <td className="px-3 py-2">
          <StatusSelect
            value={task.status_id}
            statuses={statuses}
            onChange={(status_id) => onPatch(task, { status_id })}
          />
        </td>
      )}
      {visibleColumns.has("dueDate") && (
        <td className="px-3 py-2">
          <Input
            type="date"
            defaultValue={task.due_date ?? ""}
            onChange={(e) => onPatch(task, { due_date: e.target.value || null })}
            className="h-7 w-full border-none bg-transparent px-1 text-xs shadow-none"
          />
        </td>
      )}
      {visibleColumns.has("comments") && (
        <td className="px-3 py-2">
          <button
            onClick={() => onOpenTask(task)}
            className="flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"
          >
            <MessageSquare className="size-3.5" />
            {commentCount}
          </button>
        </td>
      )}
      {canDelete ? (
        <td className="px-3 py-2">
          <button
            onClick={() => onDelete(task)}
            className="text-muted-foreground hover:text-destructive"
          >
            <Trash2 className="size-3.5" />
          </button>
        </td>
      ) : (
        <td className="px-3 py-2">
          <button
            onClick={() => onRequestDelete(task)}
            disabled={deleteRequested}
            title={deleteRequested ? "Delete request sent" : "Request deletion"}
            className="text-muted-foreground hover:text-destructive disabled:cursor-default disabled:text-primary disabled:hover:text-primary"
          >
            {deleteRequested ? <Clock className="size-3.5" /> : <Trash2 className="size-3.5" />}
          </button>
        </td>
      )}
    </tr>
  );
});

// Below md the table is unusable — 840px of columns in a 360px viewport means
// every dropdown and date field sits off-screen behind a horizontal scroll.
// The same row is rendered as a stacked card instead: identical data, identical
// callbacks, just laid out vertically with touch-sized controls.
const TaskCard = memo(function TaskCard({
  task,
  statuses,
  visibleColumns,
  canDelete,
  isSelected,
  isDone,
  commentCount,
  deleteRequested,
  onToggleSelect,
  onOpenTask,
  onPatch,
  onDelete,
  onRequestDelete,
}: {
  task: TaskRecord;
  statuses: Status[];
  visibleColumns: Set<ColumnKey>;
  canDelete: boolean;
  isSelected: boolean;
  isDone: boolean;
  commentCount: number;
  deleteRequested: boolean;
  onToggleSelect: (taskId: string) => void;
  onOpenTask: (task: TaskRecord) => void;
  onPatch: (task: TaskRecord, values: TaskPatch) => void;
  onDelete: (task: TaskRecord) => void;
  onRequestDelete: (task: TaskRecord) => void;
}) {
  return (
    <div
      className={`flex flex-col gap-2 border-b p-3 last:border-0 ${
        isDone ? DONE_ROW_CLASS : ""
      } ${isSelected ? "bg-accent" : ""}`}
    >
      <div className="flex items-start gap-2.5">
        <span className="flex size-8 shrink-0 items-center justify-center">
          <Checkbox checked={isSelected} onCheckedChange={() => onToggleSelect(task.id)} />
        </span>
        <button
          className="min-w-0 flex-1 text-left"
          onClick={() => onOpenTask(task)}
        >
          <span
            className={`block text-sm font-medium leading-snug ${
              isDone ? "line-through decoration-muted-foreground/50" : ""
            }`}
          >
            {task.name}
          </span>
          <span className="mt-0.5 block text-[11px] text-muted-foreground">
            #{task.serial_no} ·{" "}
            {new Date(task.created_at).toLocaleDateString("en-US", {
              month: "short",
              day: "numeric",
            })}
          </span>
        </button>
        {canDelete ? (
          <button
            onClick={() => onDelete(task)}
            aria-label={`Delete ${task.name}`}
            className="flex size-8 shrink-0 items-center justify-center text-muted-foreground hover:text-destructive"
          >
            <Trash2 className="size-4" />
          </button>
        ) : (
          <button
            onClick={() => onRequestDelete(task)}
            disabled={deleteRequested}
            aria-label={deleteRequested ? "Delete request sent" : `Request deletion of ${task.name}`}
            className="flex size-8 shrink-0 items-center justify-center text-muted-foreground hover:text-destructive disabled:cursor-default disabled:text-primary"
          >
            {deleteRequested ? <Clock className="size-4" /> : <Trash2 className="size-4" />}
          </button>
        )}
      </div>

      {visibleColumns.has("description") && task.description && (
        <p className="line-clamp-2 pl-[2.625rem] text-xs text-muted-foreground">
          {task.description}
        </p>
      )}

      <div className="flex flex-wrap items-center gap-2 pl-[2.625rem]">
        {visibleColumns.has("priority") && (
          <PrioritySelect
            value={task.priority}
            onChange={(priority) => onPatch(task, { priority })}
          />
        )}
        {visibleColumns.has("status") && (
          <StatusSelect
            value={task.status_id}
            statuses={statuses}
            onChange={(status_id) => onPatch(task, { status_id })}
          />
        )}
        {visibleColumns.has("dueDate") && (
          <Input
            type="date"
            aria-label="Due date"
            defaultValue={task.due_date ?? ""}
            onChange={(e) => onPatch(task, { due_date: e.target.value || null })}
            className="h-7 w-auto min-w-0 shrink px-1.5 text-xs"
          />
        )}
        {task.subtask_total > 0 && (
          <span className={`flex h-7 items-center gap-0.5 text-xs ${task.subtask_done === task.subtask_total ? "text-emerald-600 dark:text-emerald-400" : "text-muted-foreground"}`}>
            <ListChecks className="size-3.5" />
            {task.subtask_done}/{task.subtask_total}
          </span>
        )}
        {visibleColumns.has("comments") && (
          <button
            onClick={() => onOpenTask(task)}
            className="flex h-7 items-center gap-1 text-xs text-muted-foreground"
          >
            <MessageSquare className="size-3.5" />
            {commentCount}
          </button>
        )}
      </div>
    </div>
  );
});

/** Generic draggable wrapper, same `useSortable` shape kanban-view.tsx's
 *  TaskCard already uses — a real component (not a plain helper function) so
 *  the hook call is safe no matter how many categories exist or how often
 *  that count changes. The grip handle is handed back via render-prop so the
 *  caller can place it inside its own header markup. */
function SortableItem({
  id,
  disabled,
  children,
}: {
  id: string;
  disabled: boolean;
  children: (grip: React.ReactNode) => React.ReactNode;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id,
    disabled,
  });

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.4 : 1,
  };

  const grip = disabled ? null : (
    <button
      type="button"
      {...attributes}
      {...listeners}
      className="cursor-grab text-muted-foreground hover:text-foreground active:cursor-grabbing"
      aria-label="Drag to reorder"
      title="Drag to reorder"
    >
      <GripVertical className="size-4" />
    </button>
  );

  return (
    <div ref={setNodeRef} style={style}>
      {children(grip)}
    </div>
  );
}

const UNASSIGNED_OPTION = "__unassigned__";

/** Shared by SubProjectSection and the category header below — a single-
 *  person assignee picker, shown only when `people` is given (managers+;
 *  see TableView's `orgPeople`, undefined for a plain member). Picking
 *  someone grants them project access, so this is deliberately not offered
 *  to a viewer who can't do that. */
function AssigneePicker({
  people,
  value,
  onChange,
  label,
}: {
  people: AssignablePerson[] | undefined;
  value: string | null;
  onChange: (userId: string | null) => void;
  label: string;
}) {
  if (!people) return null;
  return (
    <Select
      value={value ?? UNASSIGNED_OPTION}
      onValueChange={(v) => onChange(v === UNASSIGNED_OPTION ? null : v)}
    >
      <SelectTrigger className="h-7 w-auto gap-1 border-none bg-transparent px-1.5 text-xs shadow-none" aria-label={label}>
        {/* Base UI's Value renders the raw value when it isn't told
            otherwise, which for an id-keyed select means a uuid on screen. */}
        <SelectValue placeholder="Unassigned">
          {(v) => {
            const id = v as string | null;
            if (!id || id === UNASSIGNED_OPTION) return "Unassigned";
            return people.find((p) => p.id === id)?.full_name || "Unnamed";
          }}
        </SelectValue>
      </SelectTrigger>
      <SelectContent>
        <SelectItem value={UNASSIGNED_OPTION}>Unassigned</SelectItem>
        {people.map((p) => (
          <SelectItem key={p.id} value={p.id}>
            {p.full_name || "Unnamed"}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

/** One sub-project's outer collapsible section — the level above a category
 *  card. Same visual language, one level up: its own chevron, rename, delete
 *  (gated by `canDeleteStructure` — Admin/Sub-Admin only) and an "Add
 *  category" trigger scoped to it. `readOnly` is for the synthetic Ungrouped
 *  bucket, which can't be renamed, deleted, or dragged. */
function SubProjectSection({
  projectId,
  subProject,
  color,
  assignedTo,
  assignablePeople,
  isCollapsed,
  isRenaming,
  renameValue,
  renameError,
  canDeleteStructure,
  canReorderStructure,
  readOnly,
  categories,
  onToggleCollapsed,
  onStartRename,
  onRenameChange,
  onRenameSubmit,
  onRenameCancel,
  onDelete,
  onColorChange,
  onAssigneeChange,
  onCategoryCreated,
  children,
}: {
  projectId: string;
  subProject: { id: string; name: string };
  color: string | null;
  assignedTo: string | null;
  assignablePeople: AssignablePerson[] | undefined;
  isCollapsed: boolean;
  isRenaming: boolean;
  renameValue: string;
  renameError: string | null;
  canDeleteStructure: boolean;
  canReorderStructure: boolean;
  readOnly: boolean;
  categories: CategoryRecord[];
  onToggleCollapsed: () => void;
  onStartRename: () => void;
  onRenameChange: (value: string) => void;
  onRenameSubmit: () => void;
  onRenameCancel: () => void;
  onDelete: () => void;
  onColorChange: (color: string) => void;
  onAssigneeChange: (userId: string | null) => void;
  onCategoryCreated: (category: CategoryRecord) => void;
  children: React.ReactNode;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: subProject.id,
    disabled: !canReorderStructure || readOnly,
  });
  const { setNodeRef: setDropRef } = useDroppable({ id: `subproject-drop:${subProject.id}` });

  // Whatever hue is picked, it's always applied as a light wash — alpha
  // suffixes on the hex, same "${accent}1f" trick ProjectTile already uses
  // in projects-grid.tsx — rather than a solid block, and it blends against
  // light or dark mode automatically since it's a translucent overlay, not a
  // fixed shade.
  const resolvedColor = color ?? accentFor(subProject.id);
  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.4 : 1,
    backgroundColor: `${resolvedColor}14`,
    borderColor: `${resolvedColor}40`,
  };

  return (
    <section ref={setNodeRef} style={style} className="flex flex-col gap-3 rounded-xl border p-3">
      <div className="flex w-full flex-wrap items-center justify-between gap-2 px-1 py-1">
        <div className="flex min-w-0 flex-1 items-center gap-2">
          {canReorderStructure && !readOnly && (
            <button
              type="button"
              {...attributes}
              {...listeners}
              className="cursor-grab text-muted-foreground hover:text-foreground active:cursor-grabbing"
              aria-label={`Drag to reorder ${subProject.name}`}
              title="Drag to reorder"
            >
              <GripVertical className="size-4" />
            </button>
          )}
          {isRenaming ? (
            <div className="flex min-w-0 flex-1 flex-col gap-1">
              <div className="flex min-w-0 flex-wrap items-center gap-2">
                <Input
                  autoFocus
                  value={renameValue}
                  onChange={(e) => onRenameChange(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") onRenameSubmit();
                    if (e.key === "Escape") onRenameCancel();
                  }}
                  aria-label={`Rename ${subProject.name}`}
                  className="h-8 min-w-0 flex-1"
                />
                <Button size="sm" onClick={onRenameSubmit} disabled={!renameValue.trim()}>
                  <Check className="size-3.5" />
                  Save
                </Button>
                <Button size="sm" variant="ghost" onClick={onRenameCancel}>
                  Cancel
                </Button>
              </div>
              {renameError && <p className="text-xs text-destructive">{renameError}</p>}
            </div>
          ) : (
            <button
              onClick={onToggleCollapsed}
              aria-expanded={!isCollapsed}
              className="flex min-w-0 flex-1 items-center gap-2 text-left"
            >
              <motion.span
                animate={{ rotate: isCollapsed ? -90 : 0 }}
                transition={{ duration: 0.2 }}
                className="shrink-0 text-muted-foreground"
              >
                <ChevronDown className="size-4" />
              </motion.span>
              <h2 className="truncate text-sm font-bold">{subProject.name}</h2>
            </button>
          )}
        </div>

        {!isRenaming && (
          <div className="flex shrink-0 items-center gap-1.5">
            {!readOnly && (
              <AddCategoryButton
                projectId={projectId}
                subProjectId={subProject.id}
                categories={categories}
                onCreated={onCategoryCreated}
              />
            )}
            {/* Desktop: inline controls. Mobile: 3-dot menu. */}
            {!readOnly && (
              <>
                <div className="hidden items-center gap-1.5 sm:flex">
                  <input
                    type="color"
                    value={resolvedColor}
                    onChange={(e) => onColorChange(e.target.value)}
                    aria-label={`Change ${subProject.name}'s color`}
                    title="Change color"
                    className="size-7 shrink-0 cursor-pointer rounded-full border p-0"
                  />
                  <AssigneePicker
                    people={assignablePeople}
                    value={assignedTo}
                    onChange={onAssigneeChange}
                    label={`Assign ${subProject.name}`}
                  />
                  <button
                    onClick={onStartRename}
                    className="flex size-7 items-center justify-center text-muted-foreground hover:text-primary"
                    aria-label={`Rename ${subProject.name}`}
                    title="Rename sub-assignment"
                  >
                    <Pencil className="size-4" />
                  </button>
                  {canDeleteStructure && (
                    <button
                      onClick={onDelete}
                      className="flex size-7 items-center justify-center text-muted-foreground hover:text-destructive"
                      aria-label={`Delete ${subProject.name}`}
                      title="Delete sub-assignment"
                    >
                      <Trash2 className="size-4" />
                    </button>
                  )}
                </div>
                <div className="sm:hidden">
                  <DropdownMenu>
                    <DropdownMenuTrigger
                      render={
                        <button
                          type="button"
                          className="flex size-8 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
                          aria-label={`Actions for ${subProject.name}`}
                        >
                          <MoreHorizontal className="size-4" />
                        </button>
                      }
                    />
                    <DropdownMenuContent align="end" className="w-48">
                      <DropdownMenuItem onClick={onStartRename}>
                        <Pencil className="size-3.5" />
                        Rename
                      </DropdownMenuItem>
                      <DropdownMenuItem
                        onSelect={(e) => e.preventDefault()}
                      >
                        <Palette className="size-3.5" />
                        Change color
                        <input
                          type="color"
                          value={resolvedColor}
                          onChange={(e) => onColorChange(e.target.value)}
                          className="ml-auto size-5 cursor-pointer rounded border-0 p-0"
                        />
                      </DropdownMenuItem>
                      {canDeleteStructure && (
                        <>
                          <DropdownMenuSeparator />
                          <DropdownMenuItem onClick={onDelete} className="text-destructive focus:text-destructive">
                            <Trash2 className="size-3.5" />
                            Delete
                          </DropdownMenuItem>
                        </>
                      )}
                    </DropdownMenuContent>
                  </DropdownMenu>
                </div>
              </>
            )}
          </div>
        )}
      </div>

      {!isCollapsed && (
        <div ref={setDropRef} className="flex min-w-0 flex-col gap-3">
          {children}
        </div>
      )}
    </section>
  );
}

export function TableView({
  projectId,
  categories,
  subProjects,
  tasks,
  statuses,
  members,
  orgPeople,
  currentUserId,
  canDelete,
  canDeleteStructure,
  canReorderStructure,
  canSeeAllTasks,
  commentCounts,
  onCategoriesChange,
  onSubProjectsChange,
  onTasksChange,
  onTaskUpdate,
  onOpenTask,
  importBatches,
  initialImportBatchId,
}: {
  projectId: string;
  categories: CategoryRecord[];
  subProjects: SubProjectRecord[];
  tasks: TaskRecord[];
  statuses: Status[];
  /** Who a new task can be assigned to from the Add task dialog. */
  members: { id: string; full_name: string | null; role: string }[];
  /** Everyone in the project's organization — passed only for managers+, who
   *  get this instead of `members` in every assignee picker on this page. */
  orgPeople?: AssignablePerson[];
  currentUserId?: string;
  /** Tasks and comments: manager, sub_admin or admin. */
  canDelete: boolean;
  /** Sub-assignments and categories: Admin/Sub-Admin only
   *  (can_delete_structure, schema-v25.sql). */
  canDeleteStructure: boolean;
  /** Manager, sub_admin or admin — the only ones who may drag-reorder
   *  categories/sub-projects. Everyone else still sees and uses them. */
  canReorderStructure: boolean;
  /** False when the viewer only gets their own tasks (schema-v12), which is
   *  worth saying out loud — otherwise a project looks like it lost its work. */
  canSeeAllTasks: boolean;
  commentCounts: Record<string, number>;
  importBatches: ImportBatch[];
  /** From `?import=<id>` — arriving from the import history pre-filters the table. */
  initialImportBatchId?: string;
  // Setter-shaped so handlers can update functionally and stay dependency-free
  // (and therefore referentially stable for the memoised rows).
  onCategoriesChange: Dispatch<SetStateAction<CategoryRecord[]>>;
  onSubProjectsChange: Dispatch<SetStateAction<SubProjectRecord[]>>;
  onTasksChange: Dispatch<SetStateAction<TaskRecord[]>>;
  onTaskUpdate: (taskId: string, patch: Partial<TaskRecord>) => void;
  onOpenTask: (task: TaskRecord) => void;
}) {
  const [newTaskName, setNewTaskName] = useState<Record<string, string>>({});
  // Tracked as "which are open" rather than "which are closed" so everything
  // starts collapsed on every visit — a project with a dozen categories is a
  // wall of rows otherwise. Nothing is persisted: closed is the state you get
  // each time you log in or open the project, by request.
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState("");
  const [renameError, setRenameError] = useState<string | null>(null);
  const [expandedSubProjects, setExpandedSubProjects] = useState<Set<string>>(new Set());
  const [subProjectRenamingId, setSubProjectRenamingId] = useState<string | null>(null);
  const [subProjectRenameValue, setSubProjectRenameValue] = useState("");
  const [subProjectRenameError, setSubProjectRenameError] = useState<string | null>(null);
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
  );
  /** Which category the Add task dialog is currently adding to. */
  const [addTaskTo, setAddTaskTo] = useState<CategoryRecord | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [requestedDeleteIds, setRequestedDeleteIds] = useState<Set<string>>(new Set());
  const [filters, setFilters] = useState<TaskFilters>(DEFAULT_FILTERS);
  // Deliberately not persisted like filters/columns are — a search you typed
  // last week shouldn't silently hide tasks when you come back.
  const [search, setSearch] = useState("");
  const [visibleColumns, setVisibleColumns] = useState<Set<ColumnKey>>(
    new Set(ALL_COLUMNS.map((c) => c.key)),
  );
  const [, startTransition] = useTransition();

  useEffect(() => {
    const storedFilters = localStorage.getItem(`table-filters-${projectId}`);
    // Merged over the defaults rather than used as-is: filters saved before
    // the import filter existed have no importBatchId key at all.
    if (storedFilters) {
      setFilters({ ...DEFAULT_FILTERS, ...JSON.parse(storedFilters) });
    }
    const storedColumns = localStorage.getItem(`table-columns-${projectId}`);
    if (storedColumns) setVisibleColumns(new Set(JSON.parse(storedColumns)));
    // A batch id in the URL always wins — you followed a link to see exactly
    // that import, so a stale saved filter mustn't override it.
    if (initialImportBatchId) {
      setFilters((prev) => ({ ...prev, importBatchId: initialImportBatchId }));
    }
  }, [projectId, initialImportBatchId]);

  // "Everything starts closed" shouldn't mean a category you just added stays
  // hidden, so anything that turns up after the first render — your own new
  // category, or someone else's arriving over Realtime — opens itself.
  const knownCategoryIds = useRef<Set<string> | null>(null);
  useEffect(() => {
    const ids = categories.map((c) => c.id);
    if (knownCategoryIds.current === null) {
      knownCategoryIds.current = new Set(ids);
      return;
    }
    const fresh = ids.filter((id) => !knownCategoryIds.current!.has(id));
    knownCategoryIds.current = new Set(ids);
    if (fresh.length === 0) return;
    setExpanded((prev) => {
      const next = new Set(prev);
      fresh.forEach((id) => next.add(id));
      return next;
    });
  }, [categories]);

  const knownSubProjectIds = useRef<Set<string> | null>(null);
  useEffect(() => {
    const ids = subProjects.map((sp) => sp.id);
    if (knownSubProjectIds.current === null) {
      knownSubProjectIds.current = new Set(ids);
      return;
    }
    const fresh = ids.filter((id) => !knownSubProjectIds.current!.has(id));
    knownSubProjectIds.current = new Set(ids);
    if (fresh.length === 0) return;
    setExpandedSubProjects((prev) => {
      const next = new Set(prev);
      fresh.forEach((id) => next.add(id));
      return next;
    });
  }, [subProjects]);

  function updateFilters(next: TaskFilters) {
    setFilters(next);
    localStorage.setItem(`table-filters-${projectId}`, JSON.stringify(next));
  }

  function updateVisibleColumns(next: Set<ColumnKey>) {
    setVisibleColumns(next);
    localStorage.setItem(`table-columns-${projectId}`, JSON.stringify(Array.from(next)));
  }

  // The input stays bound to `search` so typing is always instant; the
  // expensive re-filter runs against the deferred value and is allowed to lag
  // a frame behind rather than blocking each keystroke.
  const deferredSearch = useDeferredValue(search);
  const query = deferredSearch.trim().toLowerCase();

  const statusLabelById = useMemo(
    () => new Map(statuses.map((s) => [s.id, s.label.toLowerCase()])),
    [statuses],
  );

  const filteredTasks = useMemo(
    () =>
      tasks.filter((t) => {
        if (filters.priorities.length > 0 && !filters.priorities.includes(t.priority))
          return false;
        if (
          filters.statusIds.length > 0 &&
          !(t.status_id && filters.statusIds.includes(t.status_id))
        )
          return false;
        if (filters.importBatchId && t.import_batch_id !== filters.importBatchId) return false;
        if (query) {
          const haystack = [
            t.name,
            t.description ?? "",
            `#${t.serial_no}`,
            String(t.serial_no),
            t.priority,
            t.status_id ? statusLabelById.get(t.status_id) ?? "" : "",
            t.due_date ?? "",
          ]
            .join(" ")
            .toLowerCase();
          if (!haystack.includes(query)) return false;
        }
        return true;
      }),
    [tasks, filters, query, statusLabelById],
  );

  // Statuses are configurable rows, not an enum, so "finished" is matched on
  // the label the same way the rest of the app does it.
  const doneStatusIds = useMemo(
    () => new Set(statuses.filter((s) => s.label === "Done").map((s) => s.id)),
    [statuses],
  );

  const isDone = useCallback(
    (task: TaskRecord) => Boolean(task.status_id && doneStatusIds.has(task.status_id)),
    [doneStatusIds],
  );

  const groups = useMemo(
    () =>
      [...categories, UNCATEGORIZED as CategoryRecord].map((cat) => ({
        category: cat,
        tasks: filteredTasks
          .filter((t) => (t.category_id ?? UNCATEGORIZED.id) === cat.id)
          // Two rules, in order: unfinished work sits above anything already
          // done, and within each half the newest task is first. `position`
          // only breaks ties now — it still drives the Kanban ordering, but in
          // the table it meant new tasks landed at the bottom of a long list.
          .sort((a, b) => {
            const doneA = isDone(a);
            const doneB = isDone(b);
            if (doneA !== doneB) return doneA ? 1 : -1;
            const byCreated =
              new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
            if (byCreated !== 0) return byCreated;
            return b.position - a.position;
          }),
      })),
    [categories, filteredTasks, isDone],
  );

  // Two nesting levels: each sub-project owns an ordered slice of `groups`,
  // and anything whose sub-project was deleted (schema-v17.sql unlinks rather
  // than destroys) falls back to the Ungrouped bucket. Uncategorized sits
  // parallel to sub-projects, not inside one — it isn't under any category,
  // so it isn't under any sub-project either.
  const subProjectSections = useMemo(() => {
    const ordered = [...subProjects].sort((a, b) => a.position - b.position);
    const bySubProject = new Map(ordered.map((sp) => [sp.id, { subProject: sp, groups: [] as typeof groups }]));
    const ungrouped: typeof groups = [];
    for (const g of groups) {
      if (g.category.id === UNCATEGORIZED.id) continue;
      const bucket = g.category.sub_project_id && bySubProject.get(g.category.sub_project_id);
      if (bucket) bucket.groups.push(g);
      else ungrouped.push(g);
    }
    return {
      sections: Array.from(bySubProject.values()),
      ungrouped,
      uncategorized: groups.find((g) => g.category.id === UNCATEGORIZED.id) ?? null,
    };
  }, [groups, subProjects]);

  function toggleSubProjectCollapsed(subProjectId: string) {
    setExpandedSubProjects((prev) => {
      const next = new Set(prev);
      if (next.has(subProjectId)) next.delete(subProjectId);
      else next.add(subProjectId);
      return next;
    });
  }

  function startSubProjectRename(subProject: SubProjectRecord) {
    setSubProjectRenamingId(subProject.id);
    setSubProjectRenameValue(subProject.name);
    setSubProjectRenameError(null);
  }

  function handleSubProjectRename(subProjectId: string) {
    const name = subProjectRenameValue.trim();
    const current = subProjects.find((sp) => sp.id === subProjectId);
    if (!name || name === current?.name) {
      setSubProjectRenamingId(null);
      return;
    }

    startTransition(async () => {
      const result = await renameSubProject(projectId, subProjectId, name);
      if (result.error) {
        setSubProjectRenameError(result.error);
        return;
      }
      if (result.data) {
        onSubProjectsChange((prev) => upsertById(prev, result.data as SubProjectRecord));
      }
      setSubProjectRenamingId(null);
      setSubProjectRenameError(null);
    });
  }

  function handleSubProjectColorChange(subProjectId: string, color: string) {
    onSubProjectsChange((prev) =>
      prev.map((sp) => (sp.id === subProjectId ? { ...sp, color } : sp)),
    );
    startTransition(() => {
      setSubProjectColor(projectId, subProjectId, color);
    });
  }

  function handleSubProjectAssigneeChange(subProjectId: string, userId: string | null) {
    onSubProjectsChange((prev) =>
      prev.map((sp) => (sp.id === subProjectId ? { ...sp, assigned_to: userId } : sp)),
    );
    startTransition(() => {
      setSubProjectAssignee(projectId, subProjectId, userId);
    });
  }

  function handleDeleteSubProject(subProjectId: string) {
    onSubProjectsChange((prev) => prev.filter((sp) => sp.id !== subProjectId));
    onCategoriesChange((prev) =>
      prev.map((c) => (c.sub_project_id === subProjectId ? { ...c, sub_project_id: null } : c)),
    );
    startTransition(() => {
      deleteSubProject(projectId, subProjectId);
    });
  }

  // Shared by sub-project reorder and category reorder/regroup — disambiguated
  // by which id list the dragged item's id shows up in, same "fully renumber
  // the touched container" shape kanban-view.tsx uses for task drag-drop.
  function handleStructureDragEnd(event: DragEndEvent) {
    const { active, over } = event;
    if (!over) return;
    const activeId = String(active.id);
    const overId = String(over.id);
    if (activeId === overId) return;

    if (subProjects.some((sp) => sp.id === activeId)) {
      const ids = subProjects.map((sp) => sp.id).sort((a, b) => {
        const pa = subProjects.find((sp) => sp.id === a)!.position;
        const pb = subProjects.find((sp) => sp.id === b)!.position;
        return pa - pb;
      });
      const overIsSubProject = subProjects.some((sp) => sp.id === overId);
      if (!overIsSubProject) return;
      const from = ids.indexOf(activeId);
      const to = ids.indexOf(overId);
      if (from === -1 || to === -1) return;
      const reordered = [...ids];
      const [moved] = reordered.splice(from, 1);
      reordered.splice(to, 0, moved);

      onSubProjectsChange((prev) => {
        const byId = new Map(prev.map((sp) => [sp.id, sp]));
        return reordered.map((id, i) => ({ ...byId.get(id)!, position: i }));
      });
      startTransition(() => {
        reorderSubProjects(projectId, reordered);
      });
      return;
    }

    const activeCategory = categories.find((c) => c.id === activeId);
    if (!activeCategory) return;

    let targetSubProjectId: string | null = null;
    const overCategory = categories.find((c) => c.id === overId);
    if (overCategory) {
      targetSubProjectId = overCategory.sub_project_id;
    } else if (overId.startsWith("subproject-drop:")) {
      targetSubProjectId = overId.slice("subproject-drop:".length);
    } else if (subProjects.some((sp) => sp.id === overId)) {
      targetSubProjectId = overId;
    }
    // The Ungrouped bucket isn't a real sub_projects row (it's the fallback
    // display for a category whose sub-project was deleted) — there's no
    // valid id to persist a drop there against, so it's not a drop target.
    if (!targetSubProjectId || targetSubProjectId === UNGROUPED_SUB_PROJECT.id) return;

    const destination = categories
      .filter((c) => c.sub_project_id === targetSubProjectId && c.id !== activeCategory.id)
      .sort((a, b) => a.position - b.position);
    const overIndex = overCategory ? destination.findIndex((c) => c.id === overCategory.id) : -1;
    const insertAt = overIndex === -1 ? destination.length : overIndex;
    destination.splice(insertAt, 0, { ...activeCategory, sub_project_id: targetSubProjectId });

    const patched = destination.map((c, i) => ({ ...c, sub_project_id: targetSubProjectId, position: i }));
    const untouched = categories.filter(
      (c) => c.id !== activeCategory.id && c.sub_project_id !== targetSubProjectId,
    );
    onCategoriesChange([...untouched, ...patched]);

    const moved = patched.find((c) => c.id === activeCategory.id)!;
    startTransition(() => {
      moveCategory(projectId, moved.id, {
        subProjectId: moved.sub_project_id as string,
        position: moved.position,
      });
    });
  }

  function toggleCollapsed(categoryId: string) {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(categoryId)) next.delete(categoryId);
      else next.add(categoryId);
      return next;
    });
  }

  const toggleSelected = useCallback((taskId: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(taskId)) next.delete(taskId);
      else next.add(taskId);
      return next;
    });
  }, []);

  function startRename(category: CategoryRecord) {
    setRenamingId(category.id);
    setRenameValue(category.name);
    setRenameError(null);
  }

  function handleRename(categoryId: string) {
    const name = renameValue.trim();
    const current = categories.find((c) => c.id === categoryId);
    if (!name || name === current?.name) {
      setRenamingId(null);
      return;
    }

    startTransition(async () => {
      const result = await renameCategory(projectId, categoryId, name);
      if (result.error) {
        setRenameError(result.error);
        return;
      }
      if (result.data) {
        onCategoriesChange((prev) => upsertById(prev, result.data as CategoryRecord));
      }
      setRenamingId(null);
      setRenameError(null);
    });
  }

  function handleCategoryAssigneeChange(categoryId: string, userId: string | null) {
    onCategoriesChange((prev) =>
      prev.map((c) => (c.id === categoryId ? { ...c, assigned_to: userId } : c)),
    );
    startTransition(() => {
      setCategoryAssignee(projectId, categoryId, userId);
    });
  }

  function handleAddTask(categoryId: string) {
    const name = (newTaskName[categoryId] ?? "").trim();
    if (!name) return;
    setNewTaskName((prev) => ({ ...prev, [categoryId]: "" }));
    startTransition(async () => {
      const result = await createTask(
        projectId,
        categoryId === UNCATEGORIZED.id ? null : categoryId,
        name,
      );
      if (result.data) onTasksChange((prev) => upsertById(prev, result.data as TaskRecord));
    });
  }

  const handleDeleteTask = useCallback(
    (task: TaskRecord) => {
      onTasksChange((prev) => prev.filter((t) => t.id !== task.id));
      startTransition(() => {
        deleteTask(projectId, task.id);
      });
    },
    [onTasksChange, projectId, startTransition],
  );

  const handleRequestDelete = useCallback(
    (task: TaskRecord) => {
      setRequestedDeleteIds((prev) => new Set(prev).add(task.id));
      startTransition(() => {
        requestTaskDeletion(projectId, task.id, task.name);
      });
    },
    [projectId, startTransition],
  );

  function handleDeleteCategory(categoryId: string) {
    onCategoriesChange((prev) => prev.filter((c) => c.id !== categoryId));
    startTransition(() => {
      deleteCategory(projectId, categoryId);
    });
  }

  const patch = useCallback(
    (task: TaskRecord, values: TaskPatch) => {
      onTaskUpdate(task.id, values);
      startTransition(() => {
        updateTask(projectId, task.id, values);
      });
    },
    [onTaskUpdate, projectId, startTransition],
  );

  function bulkSetPriority(priority: "high" | "medium" | "low") {
    const ids = Array.from(selected);
    onTasksChange((prev) => prev.map((t) => (ids.includes(t.id) ? { ...t, priority } : t)));
    startTransition(() => {
      bulkUpdateTasks(projectId, ids, { priority });
    });
  }

  function bulkSetStatus(statusId: string) {
    const ids = Array.from(selected);
    onTasksChange((prev) =>
      prev.map((t) => (ids.includes(t.id) ? { ...t, status_id: statusId } : t)),
    );
    startTransition(() => {
      bulkUpdateTasks(projectId, ids, { status_id: statusId });
    });
  }

  function bulkDelete() {
    const ids = Array.from(selected);
    onTasksChange((prev) => prev.filter((t) => !ids.includes(t.id)));
    setSelected(new Set());
    startTransition(() => {
      bulkDeleteTasks(projectId, ids);
    });
  }

  function bulkRequestDelete() {
    const targets = tasks.filter((t) => selected.has(t.id));
    setRequestedDeleteIds((prev) => {
      const next = new Set(prev);
      targets.forEach((t) => next.add(t.id));
      return next;
    });
    setSelected(new Set());
    startTransition(() => {
      requestBulkTaskDeletion(
        projectId,
        targets.map((t) => ({ id: t.id, name: t.name })),
      );
    });
  }

  const colSpan = 2 + 1 + visibleColumns.size + 2;

  // Collapsed-by-default and searching don't mix: the toolbar would report
  // "12 results" above twelve closed groups. While a search or filter is on,
  // any group that still has matches shows them.
  const isFiltering =
    query.length > 0 ||
    filters.priorities.length > 0 ||
    filters.statusIds.length > 0 ||
    Boolean(filters.importBatchId);

  // Pulled out of the old inline `.map()` callback so the same category-card
  // JSX can be called from three places now (a sub-project's section, the
  // Ungrouped bucket, and the standalone Uncategorized group) without
  // duplicating it. Unchanged body otherwise, just wrapped in SortableItem so
  // dragging is scoped to a real component (TableView's render can't call
  // useSortable itself inside a loop).
  function renderGroup(
    { category, tasks: groupTasks }: { category: CategoryRecord; tasks: TaskRecord[] },
    index: number,
  ) {
    if (category.id === UNCATEGORIZED.id && groupTasks.length === 0) return null;
    const isCollapsed = isFiltering
      ? groupTasks.length === 0
      : !expanded.has(category.id);
    const isRenaming = renamingId === category.id;
    const openCount = groupTasks.filter((t) => !isDone(t)).length;
    const isReal = category.id !== UNCATEGORIZED.id;

    return (
      <SortableItem
        key={category.id}
        id={category.id}
        disabled={!canReorderStructure || !isReal}
      >
        {(grip) => (
          <motion.div
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.3, delay: Math.min(index * 0.04, 0.2) }}
            style={
              category.id !== UNCATEGORIZED.id
                ? { borderLeft: `3px solid ${accentFor(category.id)}` }
                : undefined
            }
            className="min-w-0 overflow-hidden rounded-md border bg-card shadow-sm"
          >
            {/* A row rather than one big button: renaming puts a text input
                in here, and an input nested inside a <button> can't be typed
                into. Only the title area toggles the group now. */}
            <div className="flex w-full flex-wrap items-center justify-between gap-2 border-b bg-muted/30 px-4 py-2.5">
              {isRenaming ? (
                <div className="flex min-w-0 flex-1 flex-col gap-1">
                  <div className="flex min-w-0 flex-wrap items-center gap-2">
                    <Input
                      autoFocus
                      value={renameValue}
                      onChange={(e) => {
                        setRenameValue(e.target.value);
                        setRenameError(null);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") handleRename(category.id);
                        if (e.key === "Escape") {
                          setRenamingId(null);
                          setRenameError(null);
                        }
                      }}
                      aria-label={`Rename ${category.name}`}
                      className="h-8 min-w-0 flex-1"
                    />
                    <Button
                      size="sm"
                      onClick={() => handleRename(category.id)}
                      disabled={!renameValue.trim()}
                    >
                      <Check className="size-3.5" />
                      Save
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => {
                        setRenamingId(null);
                        setRenameError(null);
                      }}
                    >
                      Cancel
                    </Button>
                  </div>
                  {renameError && (
                    <p className="text-xs text-destructive">{renameError}</p>
                  )}
                </div>
              ) : (
                <button
                  onClick={() => toggleCollapsed(category.id)}
                  aria-expanded={!isCollapsed}
                  className="flex min-w-0 flex-1 items-center gap-2 text-left"
                >
                  {grip}
                  <motion.span
                    animate={{ rotate: isCollapsed ? -90 : 0 }}
                    transition={{ duration: 0.2 }}
                    className="shrink-0 text-muted-foreground"
                  >
                    <ChevronDown className="size-4" />
                  </motion.span>
                  <h3 className="truncate text-sm font-semibold">{category.name}</h3>
                  <span className="shrink-0 text-xs text-muted-foreground">
                    {openCount} open / {groupTasks.length} task
                    {groupTasks.length === 1 ? "" : "s"}
                  </span>
                </button>
              )}

              {!isRenaming && (
                <div className="flex shrink-0 items-center gap-1">
                  <CategoryDonut tasks={groupTasks} statuses={statuses} />
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => {
                      setAddTaskTo(category);
                      setExpanded((prev) => new Set(prev).add(category.id));
                    }}
                    title={`Add a task to ${category.name}`}
                  >
                    <Plus className="size-3.5" />
                    <span className="hidden sm:inline">Add task</span>
                  </Button>
                  {/* Desktop inline controls */}
                  <div className="hidden items-center gap-1 sm:flex">
                    {category.id !== UNCATEGORIZED.id && (
                      <AssigneePicker
                        people={orgPeople}
                        value={category.assigned_to}
                        onChange={(userId) => handleCategoryAssigneeChange(category.id, userId)}
                        label={`Assign ${category.name}`}
                      />
                    )}
                    {category.id !== UNCATEGORIZED.id && (
                      <button
                        onClick={() => startRename(category)}
                        className="flex size-7 items-center justify-center text-muted-foreground hover:text-primary"
                        aria-label={`Rename ${category.name}`}
                        title="Rename category"
                      >
                        <Pencil className="size-4" />
                      </button>
                    )}
                    {canDeleteStructure && category.id !== UNCATEGORIZED.id && (
                      <button
                        onClick={() => handleDeleteCategory(category.id)}
                        className="flex size-7 items-center justify-center text-muted-foreground hover:text-destructive"
                        aria-label={`Delete ${category.name}`}
                        title="Delete category"
                      >
                        <Trash2 className="size-4" />
                      </button>
                    )}
                  </div>
                  {/* Mobile 3-dot menu */}
                  {category.id !== UNCATEGORIZED.id && (
                    <div className="sm:hidden">
                      <DropdownMenu>
                        <DropdownMenuTrigger
                          render={
                            <button
                              type="button"
                              className="flex size-8 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
                              aria-label={`Actions for ${category.name}`}
                            >
                              <MoreHorizontal className="size-4" />
                            </button>
                          }
                        />
                        <DropdownMenuContent align="end" className="w-48">
                          <DropdownMenuItem onClick={() => startRename(category)}>
                            <Pencil className="size-3.5" />
                            Rename
                          </DropdownMenuItem>
                          {canDeleteStructure && (
                            <>
                              <DropdownMenuSeparator />
                              <DropdownMenuItem
                                onClick={() => handleDeleteCategory(category.id)}
                                className="text-destructive focus:text-destructive"
                              >
                                <Trash2 className="size-3.5" />
                                Delete
                              </DropdownMenuItem>
                            </>
                          )}
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </div>
                  )}
                </div>
              )}
            </div>

            <AnimatePresence initial={false}>
              {!isCollapsed && (
                <motion.div
                  initial={{ height: 0, opacity: 0 }}
                  animate={{ height: "auto", opacity: 1 }}
                  exit={{ height: 0, opacity: 0 }}
                  transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
                  className="min-w-0 overflow-hidden"
                >
                  {/* Mobile: stacked cards. */}
                  <div className="md:hidden">
                    {groupTasks.map((task) => (
                      <TaskCard
                        key={task.id}
                        task={task}
                        statuses={statuses}
                        visibleColumns={visibleColumns}
                        canDelete={canDelete}
                        isSelected={selected.has(task.id)}
                        isDone={isDone(task)}
                        commentCount={commentCounts[task.id] ?? 0}
                        deleteRequested={requestedDeleteIds.has(task.id)}
                        onToggleSelect={toggleSelected}
                        onOpenTask={onOpenTask}
                        onPatch={patch}
                        onDelete={handleDeleteTask}
                        onRequestDelete={handleRequestDelete}
                      />
                    ))}
                    <div className="flex flex-col gap-2 p-3">
                      <div className="flex items-center gap-2">
                        <input
                          value={newTaskName[category.id] ?? ""}
                          onChange={(e) =>
                            setNewTaskName((prev) => ({
                              ...prev,
                              [category.id]: e.target.value,
                            }))
                          }
                          onKeyDown={(e) => {
                            if (e.key === "Enter") handleAddTask(category.id);
                          }}
                          placeholder="Add task"
                          aria-label={`Add a task to ${category.name}`}
                          className="min-w-0 flex-1 rounded-lg border px-2.5 py-1.5 text-sm outline-none placeholder:text-muted-foreground focus:border-primary/50"
                        />
                        <Button
                          size="sm"
                          onClick={() => handleAddTask(category.id)}
                          disabled={!(newTaskName[category.id] ?? "").trim()}
                        >
                          <Plus className="size-3.5" />
                          Add
                        </Button>
                      </div>
                      <Button
                        size="sm"
                        variant="ghost"
                        className="self-start"
                        onClick={() => setAddTaskTo(category)}
                      >
                        Add with details…
                      </Button>
                    </div>
                  </div>

                  {/* md and up: the full table. */}
                  <div className="hidden overflow-x-auto md:block">
                    <table className="w-full min-w-[840px] border-collapse text-sm">
                      <thead>
                        <tr className="border-b text-left text-xs text-muted-foreground">
                          <th className="w-8 px-3 py-2" />
                          <th className="w-10 px-3 py-2 font-medium">#</th>
                          <th className="w-24 px-3 py-2 font-medium">Created</th>
                          <th className="px-3 py-2 font-medium">Task name</th>
                          {visibleColumns.has("description") && (
                            <th className="px-3 py-2 font-medium">Description</th>
                          )}
                          {visibleColumns.has("priority") && (
                            <th className="w-28 px-3 py-2 font-medium">Priority</th>
                          )}
                          {visibleColumns.has("status") && (
                            <th className="w-40 px-3 py-2 font-medium">Status</th>
                          )}
                          {visibleColumns.has("dueDate") && (
                            <th className="w-32 px-3 py-2 font-medium">Due date</th>
                          )}
                          {visibleColumns.has("comments") && (
                            <th className="w-20 px-3 py-2 font-medium">Comments</th>
                          )}
                          <th className="w-10 px-3 py-2" />
                        </tr>
                      </thead>
                      <tbody>
                        {groupTasks.map((task) => (
                          <TaskRow
                            key={task.id}
                            task={task}
                            statuses={statuses}
                            visibleColumns={visibleColumns}
                            canDelete={canDelete}
                            isSelected={selected.has(task.id)}
                            isDone={isDone(task)}
                            commentCount={commentCounts[task.id] ?? 0}
                            deleteRequested={requestedDeleteIds.has(task.id)}
                            onToggleSelect={toggleSelected}
                            onOpenTask={onOpenTask}
                            onPatch={patch}
                            onDelete={handleDeleteTask}
                            onRequestDelete={handleRequestDelete}
                          />
                        ))}
                        <tr>
                          <td colSpan={colSpan} className="px-3 py-2">
                            {/* Typing and pressing Enter still works, but it
                                is no longer the only way in: Add commits the
                                line, and Add with details opens the full form
                                with a confirm button. */}
                            <div className="flex items-center gap-2">
                              <input
                                value={newTaskName[category.id] ?? ""}
                                onChange={(e) =>
                                  setNewTaskName((prev) => ({
                                    ...prev,
                                    [category.id]: e.target.value,
                                  }))
                                }
                                onKeyDown={(e) => {
                                  if (e.key === "Enter") handleAddTask(category.id);
                                }}
                                placeholder="Add task"
                                aria-label={`Add a task to ${category.name}`}
                                className="min-w-0 flex-1 rounded-lg border px-2.5 py-1.5 text-sm outline-none placeholder:text-muted-foreground focus:border-primary/50"
                              />
                              <Button
                                size="sm"
                                onClick={() => handleAddTask(category.id)}
                                disabled={!(newTaskName[category.id] ?? "").trim()}
                              >
                                <Plus className="size-3.5" />
                                Add
                              </Button>
                              <Button
                                size="sm"
                                variant="ghost"
                                onClick={() => setAddTaskTo(category)}
                              >
                                Add with details…
                              </Button>
                            </div>
                          </td>
                        </tr>
                      </tbody>
                    </table>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </motion.div>
        )}
      </SortableItem>
    );
  }

  return (
    <div className="flex min-w-0 flex-col gap-4">
      <TableToolbar
        statuses={statuses}
        filters={filters}
        onFiltersChange={updateFilters}
        visibleColumns={visibleColumns}
        onVisibleColumnsChange={updateVisibleColumns}
        search={search}
        onSearchChange={setSearch}
        resultCount={filteredTasks.length}
        importBatches={importBatches}
      />

      {/* Categories are still all listed even when most come back empty —
          they're the project's structure, and a member needs the heading there
          to add a task under it. What needs saying is why they're empty. */}
      {!canSeeAllTasks && (
        <p className="rounded-xl border border-dashed px-3 py-2 text-xs leading-relaxed text-muted-foreground">
          You&apos;re seeing the tasks <strong>assigned to you</strong> or that{" "}
          <strong>you created</strong>. Other people&apos;s work in this project stays with
          them, ask a project manager if you need something you can&apos;t find.
        </p>
      )}

      <DndContext
        sensors={sensors}
        collisionDetection={closestCorners}
        onDragEnd={handleStructureDragEnd}
      >
        <div className="flex min-w-0 flex-col gap-5">
          <SortableContext
            items={subProjectSections.sections.map((s) => s.subProject.id)}
            strategy={verticalListSortingStrategy}
          >
            {subProjectSections.sections.map((section) => (
              <SubProjectSection
                key={section.subProject.id}
                projectId={projectId}
                subProject={section.subProject}
                color={section.subProject.color}
                assignedTo={section.subProject.assigned_to}
                assignablePeople={orgPeople}
                isCollapsed={!expandedSubProjects.has(section.subProject.id)}
                isRenaming={subProjectRenamingId === section.subProject.id}
                renameValue={subProjectRenameValue}
                renameError={subProjectRenameError}
                canDeleteStructure={canDeleteStructure}
                canReorderStructure={canReorderStructure}
                readOnly={false}
                categories={categories}
                onToggleCollapsed={() => toggleSubProjectCollapsed(section.subProject.id)}
                onStartRename={() => startSubProjectRename(section.subProject)}
                onRenameChange={setSubProjectRenameValue}
                onRenameSubmit={() => handleSubProjectRename(section.subProject.id)}
                onRenameCancel={() => {
                  setSubProjectRenamingId(null);
                  setSubProjectRenameError(null);
                }}
                onDelete={() => handleDeleteSubProject(section.subProject.id)}
                onColorChange={(color) => handleSubProjectColorChange(section.subProject.id, color)}
                onAssigneeChange={(userId) =>
                  handleSubProjectAssigneeChange(section.subProject.id, userId)
                }
                onCategoryCreated={(category) =>
                  onCategoriesChange((prev) => upsertById(prev, category))
                }
              >
                <SortableContext
                  items={section.groups.map((g) => g.category.id)}
                  strategy={verticalListSortingStrategy}
                >
                  {section.groups.length === 0 ? (
                    <p className="rounded-xl border border-dashed px-3 py-3 text-xs text-muted-foreground">
                      No categories here yet.
                    </p>
                  ) : (
                    section.groups.map(renderGroup)
                  )}
                </SortableContext>
              </SubProjectSection>
            ))}
          </SortableContext>

          {subProjectSections.ungrouped.length > 0 && (
            <SubProjectSection
              projectId={projectId}
              subProject={UNGROUPED_SUB_PROJECT}
              color={null}
              assignedTo={null}
              assignablePeople={undefined}
              isCollapsed={!expandedSubProjects.has(UNGROUPED_SUB_PROJECT.id)}
              isRenaming={false}
              renameValue=""
              renameError={null}
              canDeleteStructure={canDeleteStructure}
              canReorderStructure={canReorderStructure}
              readOnly
              categories={categories}
              onToggleCollapsed={() => toggleSubProjectCollapsed(UNGROUPED_SUB_PROJECT.id)}
              onStartRename={() => {}}
              onRenameChange={() => {}}
              onRenameSubmit={() => {}}
              onRenameCancel={() => {}}
              onDelete={() => {}}
              onColorChange={() => {}}
              onAssigneeChange={() => {}}
              onCategoryCreated={() => {}}
            >
              <SortableContext
                items={subProjectSections.ungrouped.map((g) => g.category.id)}
                strategy={verticalListSortingStrategy}
              >
                {subProjectSections.ungrouped.map(renderGroup)}
              </SortableContext>
            </SubProjectSection>
          )}

          {subProjectSections.uncategorized && renderGroup(subProjectSections.uncategorized, 0)}

          {categories.length === 0 && (
            <p className="rounded-xl border border-dashed px-3 py-4 text-sm text-muted-foreground">
              No categories yet, use <strong>Add category</strong> inside a sub-assignment above to
              make the first one.
            </p>
          )}
        </div>
      </DndContext>

      {/* Keyed by category so reopening it for a different group starts from a
          blank form rather than the last one's half-typed fields. */}
      {addTaskTo && (
        <NewTaskDialog
          key={addTaskTo.id}
          projectId={projectId}
          categoryId={addTaskTo.id === UNCATEGORIZED.id ? null : addTaskTo.id}
          categoryName={addTaskTo.name}
          statuses={statuses}
          members={members}
          orgPeople={orgPeople}
          currentUserId={currentUserId}
          initialName={newTaskName[addTaskTo.id] ?? ""}
          open
          onOpenChange={(open) => {
            if (!open) setAddTaskTo(null);
          }}
          onCreated={(task) => {
            onTasksChange((prev) => upsertById(prev, task));
            setNewTaskName((prev) => ({ ...prev, [addTaskTo.id]: "" }));
          }}
        />
      )}

      <AnimatePresence>
        {selected.size > 0 && (
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 20 }}
            className="fixed inset-x-3 bottom-[calc(3.5rem+var(--sab)+0.75rem)] z-30 mx-auto flex w-fit max-w-[calc(100%-1.5rem)] flex-wrap items-center justify-center gap-2 rounded-md border bg-popover px-3 py-2.5 shadow-lg sm:inset-x-0 sm:bottom-4 sm:px-4"
          >
            <span className="flex items-center gap-1.5 text-sm font-medium">
              <CheckSquare className="size-4 text-primary" />
              {selected.size} selected
            </span>
            <div className="flex items-center gap-1">
              {(["high", "medium", "low"] as const).map((p) => (
                <button
                  key={p}
                  onClick={() => bulkSetPriority(p)}
                  className="rounded-full border px-2 py-1 text-xs capitalize hover:bg-muted"
                >
                  {p}
                </button>
              ))}
            </div>
            <select
              onChange={(e) => e.target.value && bulkSetStatus(e.target.value)}
              defaultValue=""
              className="rounded-full border bg-background px-2 py-1 text-xs"
            >
              <option value="" disabled>
                Set status…
              </option>
              {statuses.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.label}
                </option>
              ))}
            </select>
            {canDelete ? (
              <Button size="sm" variant="destructive" onClick={bulkDelete}>
                <Trash2 className="size-3.5" />
                Delete
              </Button>
            ) : (
              <Button size="sm" variant="outline" onClick={bulkRequestDelete}>
                <Clock className="size-3.5" />
                Request delete
              </Button>
            )}
            <button
              onClick={() => setSelected(new Set())}
              className="text-muted-foreground hover:text-foreground"
            >
              <X className="size-4" />
            </button>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
