import "server-only";
import { createServiceClient } from "@/lib/supabase/service";

/**
 * Grants project access if the user doesn't already have it through any of
 * can_access_project's routes (creator, manager, or existing member).
 * Assigning someone to a sub-assignment, category, or task is only
 * meaningful if they can actually open it, so every assignment action calls
 * this first. Never revokes — unassigning never takes access away; that
 * stays a separate, deliberate action, same as removing someone from
 * staffing does today.
 *
 * Service client because this decides another user's access, which the
 * caller's own RLS view can't be trusted to grant (same reasoning as
 * src/lib/organizations.ts).
 */
export async function ensureProjectAccess(projectId: string, userId: string): Promise<void> {
  const service = createServiceClient();
  const [{ data: project }, { data: manager }, { data: member }] = await Promise.all([
    service.from("projects").select("created_by").eq("id", projectId).maybeSingle(),
    service
      .from("project_managers")
      .select("user_id")
      .eq("project_id", projectId)
      .eq("user_id", userId)
      .maybeSingle(),
    service
      .from("project_members")
      .select("user_id")
      .eq("project_id", projectId)
      .eq("user_id", userId)
      .maybeSingle(),
  ]);
  if (project?.created_by === userId || manager || member) return;
  await service.from("project_members").insert({ project_id: projectId, user_id: userId });
}
