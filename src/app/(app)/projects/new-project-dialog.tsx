"use client";

import { useRef, useState } from "react";
import { useActionState } from "react";
import { ImagePlus, Loader2, Plus } from "lucide-react";

import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { AssignablePerson } from "@/lib/projects";
import { createProject, type CreateProjectState } from "./actions";
import {
  ProjectPeopleFields,
  type FolderOption,
  type OrgOption,
} from "./project-people-fields";

const initialState: CreateProjectState = {};

export function NewProjectDialog({
  people,
  organizations,
  folders,
  defaultFolderId,
  defaultFolderName,
  canAssignPeople,
  isAdmin,
  defaultOrganizationName,
  defaultOrganizationId,
  trigger,
}: {
  people: AssignablePerson[];
  organizations: OrgOption[];
  folders: FolderOption[];
  /** Where this person's projects go by default — the folder their assigned
   *  work already lives in. Opens the picker on it for Admins and Managers, and
   *  is the folder a member's project is filed into without asking. */
  defaultFolderId?: string | null;
  defaultFolderName?: string | null;
  canAssignPeople: boolean;
  isAdmin: boolean;
  /** Only set for members, who file their project without a picker. */
  defaultOrganizationName?: string | null;
  /** Pre-selects an organization in the picker — used when this dialog is
   *  opened from inside that organization's own workspace page. */
  defaultOrganizationId?: string | null;
  /** Custom trigger element, e.g. a smaller button on an organization card. */
  trigger?: React.ReactElement;
}) {
  const [open, setOpen] = useState(false);
  const [logoPreview, setLogoPreview] = useState<string | null>(null);
  const [memberIds, setMemberIds] = useState<string[]>([]);
  const [managerIds, setManagerIds] = useState<string[]>([]);
  const [state, formAction, pending] = useActionState(createProject, initialState);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const today = new Date().toISOString().slice(0, 10);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger
        render={
          trigger ?? (
            <Button className="rounded-full">
              <Plus className="size-4" />
              New Assignment
            </Button>
          )
        }
      />
      <DialogContent className="max-w-full h-[100dvh] w-full rounded-none ring-0 sm:h-auto sm:ring-1 sm:ring-foreground/10 sm:max-w-lg sm:rounded-lg">
        <DialogHeader>
          <DialogTitle>Create an assignment</DialogTitle>
        </DialogHeader>

        <form action={formAction} className="flex flex-col gap-4">
          <div className="flex items-center gap-4">
            <Avatar className="size-14 rounded-xl" size="lg">
              {logoPreview && <AvatarImage src={logoPreview} className="rounded-xl" />}
              <AvatarFallback className="rounded-xl">
                <ImagePlus className="size-5" />
              </AvatarFallback>
            </Avatar>
            <div className="flex flex-col gap-1.5">
              <Label>Assignment logo (optional)</Label>
              <Input
                ref={fileInputRef}
                type="file"
                name="logo"
                accept="image/png,image/jpeg,image/webp,image/svg+xml"
                className="max-w-56 text-xs"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) setLogoPreview(URL.createObjectURL(file));
                }}
              />
            </div>
          </div>

          <div className="flex flex-col gap-1.5">
            <Label htmlFor="name">Assignment name</Label>
            <Input id="name" name="name" placeholder="Website Redesign" required />
          </div>

          {canAssignPeople && (
            <ProjectPeopleFields
              organizations={organizations}
              people={people}
              canChooseOrganization
              defaultOrganizationId={defaultOrganizationId}
              folders={folders}
              defaultFolderId={defaultFolderId}
              managerIds={managerIds}
              memberIds={memberIds}
              onManagerIdsChange={setManagerIds}
              onMemberIdsChange={setMemberIds}
            />
          )}

          {canAssignPeople ? (
            <p className="rounded-lg bg-muted/60 px-3 py-2 text-xs leading-relaxed text-muted-foreground">
              A new assignment opens for <strong>you alone</strong> until you assign someone —
              everyone else in its organization sees it exist, as a locked card. Add members to
              let people work on it, or fellow managers to share control of it.
              {isAdmin && " As Admin you can open every assignment regardless."}
            </p>
          ) : (
            <p className="rounded-lg bg-muted/60 px-3 py-2 text-xs leading-relaxed text-muted-foreground">
              {defaultOrganizationName ? (
                <>
                  This assignment is filed under <strong>{defaultOrganizationName}</strong>
                  {defaultFolderName ? (
                    <>
                      {" "}
                      in the <strong>{defaultFolderName}</strong> folder
                    </>
                  ) : null}{" "}
                  automatically.{" "}
                </>
              ) : null}
              It opens for <strong>you alone</strong> until a manager adds someone to it —
              everyone else in the organization will still see it exist, as a locked card.
            </p>
          )}

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="startDate">Creation date</Label>
              <Input id="startDate" name="startDate" type="date" defaultValue={today} />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="endDate">Tentative end date</Label>
              <Input id="endDate" name="endDate" type="date" />
            </div>
          </div>

          {state.error && (
            <p className="rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive">
              {state.error}
            </p>
          )}

          <DialogFooter>
            <Button type="submit" disabled={pending}>
              {pending && <Loader2 className="size-4 animate-spin" />}
              Create assignment
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
