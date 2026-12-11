"use server";

import { revalidatePath } from "next/cache";
import { recordAudit } from "@/lib/audit";
import { createClient } from "@/lib/supabase/server";
import { ensureProjectAccess } from "@/lib/project-access";

async function actor() {
  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  if (!data.user) return { id: null, name: null };
  const { data: profile } = await supabase
    .from("profiles")
    .select("full_name")
    .eq("id", data.user.id)
    .maybeSingle();
  return { id: data.user.id, name: profile?.full_name ?? null };
}

async function client() {
  return createClient();
}

/** Case-insensitive name lookup within one project — same shape as
 *  task-actions.ts's findCategoryByName, for the same reason (idempotency). */
async function findSubProjectByName(
  supabase: Awaited<ReturnType<typeof client>>,
  projectId: string,
  name: string,
) {
  const { data } = await supabase
    .from("sub_projects")
    .select("id, project_id, name, position, color, assigned_to")
    .eq("project_id", projectId)
    .ilike("name", name.replace(/[%_\\]/g, "\\$&"))
    .order("position")
    .limit(1)
    .maybeSingle();
  return data;
}

export async function createSubProject(projectId: string, name: string, color: string) {
  const supabase = await client();
  const trimmed = name.trim();
  if (!trimmed) return { error: "Give the sub-assignment a name." };

  const existing = await findSubProjectByName(supabase, projectId, trimmed);
  if (existing) return { data: existing };

  const { count } = await supabase
    .from("sub_projects")
    .select("id", { count: "exact", head: true })
    .eq("project_id", projectId);

  const { data, error } = await supabase
    .from("sub_projects")
    .insert({ project_id: projectId, name: trimmed, position: count ?? 0, color })
    .select("id, project_id, name, position, color, assigned_to")
    .single();

  if (error) {
    if (error.code === "23505") {
      const winner = await findSubProjectByName(supabase, projectId, trimmed);
      if (winner) return { data: winner };
    }
    return { error: error.message };
  }

  const who = await actor();
  void recordAudit({
    actorId: who.id,
    action: "sub_project.create",
    entityType: "sub_project",
    entityId: data.id,
    entityName: trimmed,
    projectId,
  });

  revalidatePath(`/projects/${projectId}`);
  return { data };
}

export async function renameSubProject(
  projectId: string,
  subProjectId: string,
  name: string,
) {
  const supabase = await client();
  const trimmed = name.trim();
  if (!trimmed) return { error: "Give the sub-assignment a name." };

  const clash = await findSubProjectByName(supabase, projectId, trimmed);
  if (clash && clash.id !== subProjectId) {
    return { error: `There's already a sub-assignment called "${clash.name}".` };
  }

  const { data, error } = await supabase
    .from("sub_projects")
    .update({ name: trimmed })
    .eq("id", subProjectId)
    .select("id, project_id, name, position, color, assigned_to")
    .single();

  if (error) return { error: error.message };

  const who = await actor();
  void recordAudit({
    actorId: who.id,
    action: "sub_project.rename",
    entityType: "sub_project",
    entityId: subProjectId,
    entityName: trimmed,
    projectId,
  });

  revalidatePath(`/projects/${projectId}`);
  return { data };
}

/** Same permission level as rename — anyone with project access, not just
 *  managers+ (sub_projects_update → can_access_project, unchanged). */
export async function setSubProjectColor(
  projectId: string,
  subProjectId: string,
  color: string,
) {
  const supabase = await client();

  const { data, error } = await supabase
    .from("sub_projects")
    .update({ color })
    .eq("id", subProjectId)
    .select("id, project_id, name, position, color, assigned_to")
    .single();

  if (error) return { error: error.message };

  const who = await actor();
  void recordAudit({
    actorId: who.id,
    action: "sub_project.recolor",
    entityType: "sub_project",
    entityId: subProjectId,
    entityName: data.name,
    projectId,
  });

  revalidatePath(`/projects/${projectId}`);
  return { data };
}

/** Assigning grants access — the picked person may not be on the project
 *  yet, and "assigned" should mean they can actually open it. The picker
 *  itself is only shown to managers+ (see page.tsx's orgPeople), so this
 *  isn't reachable with an arbitrary org member unless the actor is
 *  trusted to add one. */
export async function setSubProjectAssignee(
  projectId: string,
  subProjectId: string,
  userId: string | null,
) {
  const supabase = await client();
  if (userId) await ensureProjectAccess(projectId, userId);

  const { data, error } = await supabase
    .from("sub_projects")
    .update({ assigned_to: userId })
    .eq("id", subProjectId)
    .select("id, project_id, name, position, color, assigned_to")
    .single();

  if (error) return { error: error.message };

  const who = await actor();
  void recordAudit({
    actorId: who.id,
    action: "sub_project.assign",
    entityType: "sub_project",
    entityId: subProjectId,
    entityName: data.name,
    projectId,
  });

  revalidatePath(`/projects/${projectId}`);
  return { data };
}

/** Deleting a sub-project never deletes its categories — schema-v17.sql made
 *  sub_project_id "on delete set null", so they fall back to the Ungrouped
 *  bucket in the UI instead of disappearing. */
export async function deleteSubProject(projectId: string, subProjectId: string) {
  const supabase = await client();
  const { data: existing } = await supabase
    .from("sub_projects")
    .select("name")
    .eq("id", subProjectId)
    .maybeSingle();

  const { error } = await supabase.from("sub_projects").delete().eq("id", subProjectId);
  if (error) return { error: error.message };

  const who = await actor();
  void recordAudit({
    actorId: who.id,
    action: "sub_project.delete",
    entityType: "sub_project",
    entityId: subProjectId,
    entityName: existing?.name ?? null,
    projectId,
  });

  revalidatePath(`/projects/${projectId}`);
  return { ok: true };
}

/** Full renumber of one project's sub-projects after a drag-reorder — same
 *  "flatten to 0..n" shape kanban-view.tsx already uses for tasks. */
export async function reorderSubProjects(projectId: string, orderedIds: string[]) {
  const supabase = await client();

  await Promise.all(
    orderedIds.map((id, position) =>
      supabase.from("sub_projects").update({ position }).eq("id", id),
    ),
  );

  revalidatePath(`/projects/${projectId}`);
  return { ok: true };
}

/** Reorder a category within its sub-project, or regroup it into a different
 *  one — one action for both, mirroring how updateTask already carries
 *  { category_id, position } together for kanban drag-drop. */
export async function moveCategory(
  projectId: string,
  categoryId: string,
  placement: { subProjectId: string; position: number },
) {
  const supabase = await client();

  const { data, error } = await supabase
    .from("categories")
    .update({ sub_project_id: placement.subProjectId, position: placement.position })
    .eq("id", categoryId)
    .select("id, project_id, sub_project_id, name, position, assigned_to")
    .single();

  if (error) return { error: error.message };

  revalidatePath(`/projects/${projectId}`);
  return { data };
}
