"use client";

import { useState, useTransition } from "react";
import { Check, Loader2, Pencil, Plus, Trash2, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { HelpTip } from "@/components/help-tip";
import { SettingsSection } from "./settings-section";
import { createStatus, deleteStatus, updateStatus } from "./actions";

type StatusRow = { id: string; label: string; color: string; position: number };

export function StatusesTab({ statuses }: { statuses: StatusRow[] }) {
  const [list, setList] = useState(statuses);
  const [label, setLabel] = useState("");
  const [color, setColor] = useState("#2383e2");
  const [addError, setAddError] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editLabel, setEditLabel] = useState("");
  const [editColor, setEditColor] = useState("#2383e2");
  const [editError, setEditError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function handleAdd() {
    const trimmed = label.trim();
    if (!trimmed) return;
    setAddError(null);
    startTransition(async () => {
      const result = await createStatus(trimmed, color);
      if ("error" in result) {
        setAddError(result.error ?? "Could not create that status.");
        return;
      }
      // The real row from the database, not a locally-made-up id — so a
      // delete or edit right after adding actually finds the right row.
      if (result.data) setList((prev) => [...prev, result.data as StatusRow]);
      setLabel("");
    });
  }

  function handleDelete(id: string) {
    setList((prev) => prev.filter((s) => s.id !== id));
    startTransition(() => {
      deleteStatus(id);
    });
  }

  function startEdit(status: StatusRow) {
    setEditingId(status.id);
    setEditLabel(status.label);
    setEditColor(status.color);
    setEditError(null);
  }

  function cancelEdit() {
    setEditingId(null);
    setEditError(null);
  }

  function saveEdit(id: string) {
    const trimmed = editLabel.trim();
    if (!trimmed) return;
    setEditError(null);
    startTransition(async () => {
      const result = await updateStatus(id, trimmed, editColor);
      if ("error" in result) {
        setEditError(result.error ?? "Could not save that change.");
        return;
      }
      if (result.data) {
        const saved = result.data as StatusRow;
        setList((prev) => prev.map((s) => (s.id === id ? saved : s)));
      }
      setEditingId(null);
    });
  }

  return (
    <SettingsSection
      title="Workflow statuses"
      description={
        <>
          The columns of your workflow. Whatever colour you set here is the colour the status
          wears everywhere, the table chips, the Kanban board, the dashboard breakdown and the
          Status column of the PDF report.
          <HelpTip topic="statuses" className="ml-1 align-text-bottom">
            Two labels are load-bearing: <strong>Done</strong> is what every completion figure
            counts and what closes a recurring task, and <strong>Feedback needed</strong> emails
            the assignment&apos;s manager. Renaming either will change that behaviour.
          </HelpTip>
        </>
      }
    >
      <div className="flex flex-col gap-2 rounded-md border p-3">
        {list.map((status) => (
          <div key={status.id} className="flex items-center gap-2 rounded-lg px-2 py-1.5 hover:bg-muted">
            {editingId === status.id ? (
              <>
                <input
                  type="color"
                  value={editColor}
                  onChange={(e) => setEditColor(e.target.value)}
                  className="size-7 shrink-0 cursor-pointer rounded-md border"
                  aria-label={`${status.label} colour`}
                />
                <Input
                  autoFocus
                  value={editLabel}
                  onChange={(e) => {
                    setEditLabel(e.target.value);
                    setEditError(null);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") saveEdit(status.id);
                    if (e.key === "Escape") cancelEdit();
                  }}
                  className="h-8 flex-1"
                  aria-label={`Rename ${status.label}`}
                />
                <Button
                  size="sm"
                  onClick={() => saveEdit(status.id)}
                  disabled={pending || !editLabel.trim()}
                >
                  <Check className="size-3.5" />
                </Button>
                <Button size="sm" variant="ghost" onClick={cancelEdit} disabled={pending}>
                  <X className="size-3.5" />
                </Button>
              </>
            ) : (
              <>
                <span
                  className="size-3 shrink-0 rounded-full"
                  style={{ backgroundColor: status.color }}
                />
                <span className="flex-1 text-sm">{status.label}</span>
                <button
                  onClick={() => startEdit(status)}
                  className="text-muted-foreground hover:text-primary"
                  aria-label={`Edit ${status.label}`}
                  title="Edit status"
                >
                  <Pencil className="size-3.5" />
                </button>
                <button
                  onClick={() => handleDelete(status.id)}
                  className="text-muted-foreground hover:text-destructive"
                  aria-label={`Delete ${status.label}`}
                  title="Delete status"
                >
                  <Trash2 className="size-3.5" />
                </button>
              </>
            )}
          </div>
        ))}
        {editError && <p className="px-2 text-xs text-destructive">{editError}</p>}
        {list.length === 0 && (
          <p className="px-2 py-1.5 text-sm text-muted-foreground">No statuses yet.</p>
        )}
      </div>

      <div className="flex items-center gap-2">
        <input
          type="color"
          value={color}
          onChange={(e) => setColor(e.target.value)}
          className="size-8 shrink-0 cursor-pointer rounded-md border"
          aria-label="New status colour"
        />
        <Input
          value={label}
          onChange={(e) => {
            setLabel(e.target.value);
            setAddError(null);
          }}
          placeholder="New status label"
          onKeyDown={(e) => e.key === "Enter" && handleAdd()}
        />
        <Button size="sm" onClick={handleAdd} disabled={pending || !label.trim()}>
          {pending ? <Loader2 className="size-4 animate-spin" /> : <Plus className="size-4" />}
          Add
        </Button>
      </div>
      {addError && <p className="text-xs text-destructive">{addError}</p>}
    </SettingsSection>
  );
}
