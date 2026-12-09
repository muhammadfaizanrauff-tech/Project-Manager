"use client";

import { useState, useTransition } from "react";
import { FolderPlus, Loader2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { SubProjectRecord } from "@/lib/tasks";
import { createSubProject } from "./sub-project-actions";

/** Same shape as AddCategoryButton, one level up: adding a sub-project from
 *  the toolbar, idempotent by name within the project. */
export function AddSubProjectButton({
  projectId,
  subProjects,
  onCreated,
}: {
  projectId: string;
  subProjects: SubProjectRecord[];
  onCreated: (subProject: SubProjectRecord) => void;
}) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function submit() {
    const trimmed = name.trim();
    if (!trimmed || pending) return;

    const clash = subProjects.find(
      (sp) => sp.name.trim().toLowerCase() === trimmed.toLowerCase(),
    );
    if (clash) {
      setError(`"${clash.name}" already exists in this project.`);
      return;
    }

    setError(null);
    startTransition(async () => {
      const result = await createSubProject(projectId, trimmed);
      if (result.error) {
        setError(result.error);
        return;
      }
      if (result.data) onCreated(result.data as SubProjectRecord);
      setName("");
      setOpen(false);
    });
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) {
          setName("");
          setError(null);
        }
      }}
    >
      <DialogTrigger render={<Button variant="outline" size="sm" />}>
        <FolderPlus className="size-3.5" />
        Add sub-assignment
      </DialogTrigger>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>Add a sub-assignment</DialogTitle>
          <DialogDescription>
            Sub-assignments group the categories in this assignment. Each name can only be used once.
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-col gap-1.5">
          <Label htmlFor="new-sub-project-name">Sub-assignment name</Label>
          <Input
            id="new-sub-project-name"
            autoFocus
            value={name}
            onChange={(e) => {
              setName(e.target.value);
              setError(null);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                submit();
              }
            }}
            placeholder="e.g. Phase 1"
          />
          {error && <p className="text-xs text-destructive">{error}</p>}
        </div>

        <DialogFooter>
          <Button variant="ghost" onClick={() => setOpen(false)} disabled={pending}>
            Cancel
          </Button>
          <Button onClick={submit} disabled={pending || !name.trim()}>
            {pending && <Loader2 className="size-4 animate-spin" />}
            Add sub-assignment
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
