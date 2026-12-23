"use client";

import { useState, useTransition } from "react";
import { CheckCircle2, Circle, GripVertical, ListChecks, Plus, Trash2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { Subtask } from "@/lib/task-extras";
import { addSubtask, deleteSubtask, toggleSubtask } from "./task-extras-actions";

export function TaskChecklist({
  projectId,
  taskId,
  subtasks,
  onChange,
}: {
  projectId: string;
  taskId: string;
  subtasks: Subtask[];
  onChange: (subtasks: Subtask[]) => void;
}) {
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const done = subtasks.filter((s) => s.is_done).length;
  const total = subtasks.length;
  const pct = total > 0 ? Math.round((done / total) * 100) : 0;

  function handleAdd() {
    const trimmed = name.trim();
    if (!trimmed) return;
    setName("");
    setError(null);
    startTransition(async () => {
      const result = await addSubtask(projectId, taskId, trimmed);
      if ("error" in result && result.error) {
        setError(result.error);
      } else if (result.data) {
        onChange([...subtasks, result.data as Subtask]);
      }
    });
  }

  function handleToggle(subtask: Subtask) {
    onChange(
      subtasks.map((s) => (s.id === subtask.id ? { ...s, is_done: !s.is_done } : s)),
    );
    startTransition(async () => {
      const result = await toggleSubtask(projectId, taskId, subtask.id, !subtask.is_done);
      if (result && "error" in result && result.error) {
        onChange(
          subtasks.map((s) => (s.id === subtask.id ? { ...s, is_done: subtask.is_done } : s)),
        );
        setError(result.error);
      }
    });
  }

  function handleDelete(subtask: Subtask) {
    onChange(subtasks.filter((s) => s.id !== subtask.id));
    startTransition(async () => {
      const result = await deleteSubtask(projectId, taskId, subtask.id);
      if (result && "error" in result && result.error) {
        onChange(subtasks);
        setError(result.error);
      }
    });
  }

  return (
    <div className="flex flex-col gap-4">
      {/* Header with count */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <ListChecks className="size-4 text-muted-foreground" />
          <span className="text-sm font-medium">Checklist</span>
          {total > 0 && (
            <span className="rounded-full bg-muted px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
              {done}/{total}
            </span>
          )}
        </div>
        {total > 0 && pct === 100 && (
          <span className="flex items-center gap-1 text-xs font-medium text-emerald-600 dark:text-emerald-400">
            <CheckCircle2 className="size-3.5" />
            Complete
          </span>
        )}
      </div>

      {/* Progress bar */}
      {total > 0 && (
        <div className="flex items-center gap-3">
          <div className="h-2 flex-1 overflow-hidden rounded-full bg-muted">
            <div
              className={`h-full rounded-full transition-all duration-500 ease-out ${
                pct === 100
                  ? "bg-emerald-500 dark:bg-emerald-400"
                  : "bg-primary"
              }`}
              style={{ width: `${pct}%` }}
            />
          </div>
          <span className="min-w-[2.5rem] text-right text-xs font-medium text-muted-foreground">
            {pct}%
          </span>
        </div>
      )}

      {/* Error */}
      {error && (
        <div className="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive">
          {error}
          <button
            onClick={() => setError(null)}
            className="ml-2 text-destructive/70 underline hover:text-destructive"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Empty state */}
      {total === 0 && (
        <div className="flex flex-col items-center gap-2 rounded-lg border border-dashed py-6 text-center">
          <div className="flex size-10 items-center justify-center rounded-full bg-muted">
            <ListChecks className="size-5 text-muted-foreground" />
          </div>
          <div>
            <p className="text-sm font-medium text-muted-foreground">No checklist items yet</p>
            <p className="text-xs text-muted-foreground/70">
              Break this task into smaller steps
            </p>
          </div>
        </div>
      )}

      {/* Checklist items */}
      {total > 0 && (
        <div className="flex flex-col gap-0.5">
          {subtasks.map((subtask) => (
            <div
              key={subtask.id}
              className={`group flex items-center gap-2.5 rounded-lg px-2 py-2 transition-colors hover:bg-muted/60 ${
                subtask.is_done ? "opacity-60" : ""
              }`}
            >
              <button
                onClick={() => handleToggle(subtask)}
                className="shrink-0 focus-visible:outline-none"
              >
                {subtask.is_done ? (
                  <CheckCircle2 className="size-[18px] text-emerald-500 dark:text-emerald-400" />
                ) : (
                  <Circle className="size-[18px] text-muted-foreground/50 hover:text-primary" />
                )}
              </button>
              <span
                className={`flex-1 text-sm leading-snug ${
                  subtask.is_done
                    ? "text-muted-foreground line-through decoration-muted-foreground/50"
                    : ""
                }`}
              >
                {subtask.name}
              </span>
              <button
                onClick={() => handleDelete(subtask)}
                className="shrink-0 rounded p-0.5 text-muted-foreground/0 transition-colors hover:text-destructive group-hover:text-muted-foreground/50"
              >
                <Trash2 className="size-3.5" />
              </button>
            </div>
          ))}
        </div>
      )}

      {/* Add new item */}
      <div className="flex items-center gap-2 rounded-lg border bg-muted/30 px-2 py-1.5">
        <Plus className="size-4 shrink-0 text-muted-foreground/50" />
        <Input
          value={name}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && handleAdd()}
          placeholder="Add a checklist item…"
          className="h-7 border-none bg-transparent px-0 text-sm shadow-none focus-visible:ring-0"
          disabled={pending}
        />
        {name.trim() && (
          <Button
            size="sm"
            variant="ghost"
            onClick={handleAdd}
            disabled={pending}
            className="h-7 shrink-0 px-2 text-xs"
          >
            Add
          </Button>
        )}
      </div>
    </div>
  );
}
