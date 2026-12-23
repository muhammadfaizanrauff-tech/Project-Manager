"use client";

import { useState, useTransition } from "react";
import { Loader2 } from "lucide-react";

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
import { MultiSelect, type MultiSelectOption } from "@/components/multi-select";
import { PriorityChip, StatusChip } from "@/components/task-chips";
import type { Status, TaskRecord } from "@/lib/tasks";
import type { AssignablePerson } from "@/lib/projects";
import { createTask } from "./task-actions";

const NO_STATUS = "__none__";

/**
 * The long-form counterpart to the one-line "Add" box in each category: fill in
 * everything the task needs, then confirm it with the button at the bottom.
 * Nothing is written until that button is pressed, so a half-filled form can be
 * abandoned without leaving an empty task behind.
 */
function defaultDueDate(): string {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  return d.toISOString().slice(0, 10);
}

function defaultDueTime(): string {
  const d = new Date();
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

export function NewTaskDialog({
  projectId,
  categoryId,
  categoryName,
  statuses,
  members,
  orgPeople,
  currentUserId,
  initialName,
  open,
  onOpenChange,
  onCreated,
}: {
  projectId: string;
  /** null for the Uncategorized group. */
  categoryId: string | null;
  categoryName: string;
  statuses: Status[];
  members: { id: string; full_name: string | null; role: string }[];
  /** Everyone in the project's organization, offered only to managers+ —
   *  see TaskSheet for the same pattern. */
  orgPeople?: AssignablePerson[];
  currentUserId?: string;
  /** Whatever was already typed into the quick-add box, carried over. */
  initialName?: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreated: (task: TaskRecord) => void;
}) {
  const [name, setName] = useState(initialName ?? "");
  const [description, setDescription] = useState("");
  const [priority, setPriority] = useState<"high" | "medium" | "low">("medium");
  const [statusId, setStatusId] = useState<string>(NO_STATUS);
  const [dueDate, setDueDate] = useState(defaultDueDate);
  const [dueTime, setDueTime] = useState(defaultDueTime);
  const [assigneeIds, setAssigneeIds] = useState<string[]>(() =>
    currentUserId ? [currentUserId] : [],
  );
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const assigneeOptions: MultiSelectOption[] = (orgPeople ?? members).map((p) => ({
    value: p.id,
    label: p.full_name || "Unnamed",
  }));

  function reset() {
    setName("");
    setDescription("");
    setPriority("medium");
    setStatusId(NO_STATUS);
    setDueDate(defaultDueDate());
    setDueTime(defaultDueTime());
    setAssigneeIds(currentUserId ? [currentUserId] : []);
    setError(null);
  }

  function submit() {
    const trimmed = name.trim();
    if (!trimmed || pending) return;
    if (dueDate && !dueTime) {
      setError("Give the task a due time, so due date reminders know when to count down from.");
      return;
    }
    setError(null);

    startTransition(async () => {
      const result = await createTask(projectId, categoryId, trimmed, {
        description: description.trim() || null,
        priority,
        status_id: statusId === NO_STATUS ? null : statusId,
        due_date: dueDate || null,
        due_time: dueDate ? dueTime : null,
        assignee_ids: assigneeIds,
      });
      if (result.error) {
        setError(result.error);
        return;
      }
      if (result.data) onCreated(result.data as TaskRecord);
      reset();
      onOpenChange(false);
    });
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        onOpenChange(next);
        if (!next) reset();
      }}
    >
      <DialogContent className="max-w-full h-[100dvh] w-full rounded-none ring-0 sm:h-auto sm:ring-1 sm:ring-foreground/10 sm:max-w-lg sm:rounded-lg">
        <DialogHeader>
          <DialogTitle>Add a task</DialogTitle>
          <DialogDescription>
            It goes into <strong>{categoryName}</strong>. Fill in whatever you know, the rest
            can be changed later.
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-1 flex-col gap-4 overflow-y-auto px-0.5 sm:max-h-[60vh] sm:flex-initial">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="new-task-name">Task name</Label>
            <Input
              id="new-task-name"
              autoFocus
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="What needs doing?"
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <Label htmlFor="new-task-description">Description</Label>
            <Textarea
              id="new-task-description"
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Add more detail…"
            />
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="flex flex-col gap-1.5">
              <Label>Priority</Label>
              <Select
                value={priority}
                onValueChange={(v) => v && setPriority(v as typeof priority)}
              >
                <SelectTrigger className="w-full">
                  {/* Matches the chips in the list below rather than printing
                      the raw "medium", which is what Base UI does by default. */}
                  <SelectValue>
                    {(v) => <PriorityChip priority={(v as typeof priority) ?? "medium"} />}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  {(["high", "medium", "low"] as const).map((p) => (
                    <SelectItem key={p} value={p}>
                      <PriorityChip priority={p} />
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="flex flex-col gap-1.5">
              <Label>Status</Label>
              <Select value={statusId} onValueChange={(v) => v && setStatusId(v)}>
                <SelectTrigger className="w-full">
                  {/* Base UI's Value renders the raw value unless told
                      otherwise, and a status is keyed by id. */}
                  <SelectValue>
                    {(v) => {
                      const status = statuses.find((s) => s.id === v);
                      return status ? <StatusChip status={status} /> : "No status";
                    }}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={NO_STATUS}>No status</SelectItem>
                  {statuses.map((s) => (
                    <SelectItem key={s.id} value={s.id}>
                      <StatusChip status={s} />
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="new-task-due">Due date</Label>
              <Input
                id="new-task-due"
                type="date"
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="new-task-due-time">Due time</Label>
              <Input
                id="new-task-due-time"
                type="time"
                value={dueTime}
                onChange={(e) => setDueTime(e.target.value)}
                disabled={!dueDate}
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <Label>Assignees</Label>
              <MultiSelect
                options={assigneeOptions}
                selected={assigneeIds}
                onChange={setAssigneeIds}
                placeholder="Unassigned"
              />
            </div>
          </div>

          {error && <p className="text-xs text-destructive">{error}</p>}
        </div>

        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)} disabled={pending}>
            Cancel
          </Button>
          <Button onClick={submit} disabled={pending || !name.trim()}>
            {pending && <Loader2 className="size-4 animate-spin" />}
            Add task
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
