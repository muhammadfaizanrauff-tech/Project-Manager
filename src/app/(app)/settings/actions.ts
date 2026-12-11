"use server";

import { revalidatePath } from "next/cache";
import { recordAudit } from "@/lib/audit";
import { getCurrentProfile, getCurrentUser } from "@/lib/auth";
import { decryptPassword, encryptPassword } from "@/lib/crypto";
import { notifyAddedToOrganization, notifyWelcomeUser } from "@/lib/email";
import { orgIdsForUser } from "@/lib/organizations";
import { AVATAR_BUCKET, uploadPublicImage } from "@/lib/storage";
import { createClient } from "@/lib/supabase/server";
import { createServiceClient } from "@/lib/supabase/service";
import { deleteOrganization } from "./organization-actions";

async function requireRole(...roles: Array<"admin" | "sub_admin" | "manager">) {
  const profile = await getCurrentProfile();
  if (!profile || !roles.includes(profile.role as "admin" | "sub_admin" | "manager")) {
    throw new Error("Not authorized.");
  }
  return profile;
}

// ── Profile ─────────────────────────────────────────────────────────────
export async function updateOwnProfile(fullName: string) {
  const supabase = await createClient();
  const user = await getCurrentUser();
  if (!user) return { error: "Not signed in." };

  const { error } = await supabase
    .from("profiles")
    .update({ full_name: fullName })
    .eq("id", user.id);
  if (error) return { error: error.message };
  revalidatePath("/settings");
  return { ok: true };
}

// ── Users ───────────────────────────────────────────────────────────────
export async function createManagedUser(input: {
  email: string;
  password: string;
  fullName: string;
  role: "admin" | "sub_admin" | "manager" | "member";
  /** Which organizations to place them in. Ignored for Managers/Sub-Admins — see below. */
  organizationIds?: string[];
}) {
  const actor = await requireRole("admin", "sub_admin", "manager");
  let role = input.role;
  if (actor.role === "manager") role = "member";
  // A Sub-Admin may bring a new team member in as a fellow Sub-Admin — that's
  // the whole point of the role, an organisation staffing its own leadership
  // rather than waiting on the Admin — but never as an Admin, even via a
  // hand-crafted request past the UI's own picker.
  else if (actor.role === "sub_admin" && role === "admin") {
    role = "member";
  }

  const service = createServiceClient();
  const { data, error } = await service.auth.admin.createUser({
    email: input.email,
    password: input.password,
    email_confirm: true,
    user_metadata: { full_name: input.fullName, role },
  });
  if (error) return { error: error.message };

  await service
    .from("profiles")
    .upsert({ id: data.user.id, full_name: input.fullName, role, created_by: actor.id });

  await service.from("credentials").upsert({
    user_id: data.user.id,
    encrypted_password: encryptPassword(input.password),
    updated_at: new Date().toISOString(),
  });

  // A new user has to land in an organization or nobody — not even the person
  // who just created them — will be able to staff them onto a project. A
  // Manager's or Sub-Admin's new users always join their own organizations;
  // the Admin picks explicitly.
  const orgIds =
    actor.role === "manager" || actor.role === "sub_admin"
      ? await orgIdsForUser(actor.id)
      : Array.from(new Set(input.organizationIds ?? []));

  if (orgIds.length > 0) {
    await service
      .from("organization_members")
      .insert(orgIds.map((orgId) => ({ org_id: orgId, user_id: data.user.id })));
  }

  void notifyWelcomeUser({
    userId: data.user.id,
    organizationId: orgIds[0] ?? null,
    role,
    email: input.email,
    password: input.password,
  });

  void recordAudit({
    actorId: actor.id,
    action: "user.create",
    entityType: "user",
    entityId: data.user.id,
    entityName: input.fullName,
    meta: { role, organizations: orgIds.length },
  });

  revalidatePath("/settings");
  return { ok: true };
}

/**
 * Edit an existing account.
 *
 * The Admin can change everything — display name, sign-in email, role, which
 * organizations they belong to, their avatar, and their password. A Sub-Admin
 * gets the same narrow name+avatar edit a Manager gets, plus a role toggle
 * limited to Manager/Member (never admin/sub_admin, on either side), confined
 * to their own organizations. A Manager can only rename a Member inside one
 * of their own organizations. Every field outside what a role may touch is
 * ignored rather than rejected, so each narrower form simply does less rather
 * than erroring.
 *
 * FormData because the avatar is a File.
 */
export async function updateManagedUser(formData: FormData) {
  const actor = await requireRole("admin", "sub_admin", "manager");
  const service = createServiceClient();

  const userId = String(formData.get("userId") ?? "");
  if (!userId) return { error: "Missing user." };

  const { data: target } = await service
    .from("profiles")
    .select("id, full_name, role")
    .eq("id", userId)
    .maybeSingle();
  if (!target) return { error: "User not found." };

  const isAdmin = actor.role === "admin";
  const isSubAdmin = actor.role === "sub_admin";

  if (!isAdmin) {
    // Neither a Manager nor a Sub-Admin may touch an Admin or Sub-Admin account.
    if (target.role === "admin" || target.role === "sub_admin") {
      return { error: "You can't edit that account." };
    }
    // A Manager may only touch Members.
    if (actor.role === "manager" && target.role !== "member") {
      return { error: "Managers can only edit member accounts." };
    }
    const [actorOrgs, { data: targetOrgs }] = await Promise.all([
      orgIdsForUser(actor.id),
      service.from("organization_members").select("org_id").eq("user_id", userId),
    ]);
    if (!(targetOrgs ?? []).some((r) => actorOrgs.includes(r.org_id))) {
      return { error: "That user isn't in one of your organizations." };
    }
  }

  const fullName = String(formData.get("fullName") ?? "").trim();
  if (!fullName) return { error: "Name is required." };

  const email = String(formData.get("email") ?? "").trim();
  const newPassword = String(formData.get("password") ?? "");
  const role = String(formData.get("role") ?? "") as "admin" | "sub_admin" | "manager" | "member";
  const avatar = formData.get("avatar");
  // Admin may set any role. A Sub-Admin may promote a manager/member they can
  // already edit up to manager, member, or a fellow sub_admin — never admin.
  // (The target-role check above already keeps a Sub-Admin off admin/
  // sub_admin targets; this guards the new value on the other side.)
  const canSetRole =
    isAdmin || (isSubAdmin && (role === "manager" || role === "member" || role === "sub_admin"));

  // Never let the last Admin demote themselves out of existence — there would
  // be nobody left who can create organizations or approve requests.
  if (isAdmin && target.role === "admin" && role && role !== "admin") {
    const { count } = await service
      .from("profiles")
      .select("id", { count: "exact", head: true })
      .eq("role", "admin");
    if ((count ?? 0) <= 1) {
      return { error: "This is the only Admin account, promote someone else first." };
    }
  }

  let avatarUrl: string | undefined;
  if (avatar instanceof File && avatar.size > 0) {
    const upload = await uploadPublicImage(AVATAR_BUCKET, avatar);
    if (upload.error) return { error: upload.error };
    avatarUrl = upload.url;
  }

  const { error: profileError } = await service
    .from("profiles")
    .update({
      full_name: fullName,
      ...(canSetRole && role ? { role } : {}),
      ...(avatarUrl ? { avatar_url: avatarUrl } : {}),
    })
    .eq("id", userId);
  if (profileError) return { error: profileError.message };

  if (isAdmin) {
    const authPatch: { email?: string; password?: string; user_metadata?: object } = {
      user_metadata: { full_name: fullName, role: role || target.role },
    };
    if (email) authPatch.email = email;
    if (newPassword) {
      if (newPassword.length < 8) {
        return { error: "A new password needs to be at least 8 characters." };
      }
      authPatch.password = newPassword;
    }

    const { error: authError } = await service.auth.admin.updateUserById(userId, authPatch);
    if (authError) return { error: authError.message };

    // Keep the Admin-visible copy in step with what the account now uses.
    if (newPassword) {
      await service.from("credentials").upsert({
        user_id: userId,
        encrypted_password: encryptPassword(newPassword),
        updated_at: new Date().toISOString(),
      });
    }

    // Organizations are submitted as the complete list, so diff rather than
    // clear-and-reinsert — a wipe would briefly orphan the user from every
    // picker if the follow-up insert failed.
    //
    // Gated on its own flag rather than on organizationIds being present:
    // deselecting every organization submits no ids at all, and that has to
    // mean "remove them from all" rather than "leave them alone".
    if (String(formData.get("syncOrganizations") ?? "") === "1") {
      const desired = Array.from(
        new Set(formData.getAll("organizationIds").map(String).filter(Boolean)),
      );
      const { data: existing } = await service
        .from("organization_members")
        .select("org_id")
        .eq("user_id", userId);

      const current = new Set((existing ?? []).map((r) => r.org_id));
      const toAdd = desired.filter((id) => !current.has(id));
      const toRemove = Array.from(current).filter((id) => !desired.includes(id));

      if (toAdd.length > 0) {
        await service
          .from("organization_members")
          .insert(toAdd.map((orgId) => ({ org_id: orgId, user_id: userId })));
        for (const orgId of toAdd) {
          void notifyAddedToOrganization({ userId, organizationId: orgId });
        }
      }
      if (toRemove.length > 0) {
        await service
          .from("organization_members")
          .delete()
          .eq("user_id", userId)
          .in("org_id", toRemove);
      }
    }
  }

  void recordAudit({
    actorId: actor.id,
    action: "user.update",
    entityType: "user",
    entityId: userId,
    entityName: fullName,
    meta: {
      changedEmail: isAdmin && Boolean(email),
      changedRole: isAdmin && Boolean(role) && role !== target.role,
      changedPassword: isAdmin && Boolean(newPassword),
    },
  });

  revalidatePath("/settings");
  revalidatePath("/projects");
  return { ok: true };
}

export async function revealUserPassword(userId: string) {
  await requireRole("admin");
  const service = createServiceClient();
  const { data, error } = await service
    .from("credentials")
    .select("encrypted_password")
    .eq("user_id", userId)
    .maybeSingle();
  if (error || !data) return { error: "No stored password for this user." };
  return { password: decryptPassword(data.encrypted_password) };
}

export async function changeUserPassword(userId: string, newPassword: string) {
  const admin = await requireRole("admin");
  const service = createServiceClient();

  const { error } = await service.auth.admin.updateUserById(userId, {
    password: newPassword,
  });
  if (error) return { error: error.message };

  await service.from("credentials").upsert({
    user_id: userId,
    encrypted_password: encryptPassword(newPassword),
    updated_at: new Date().toISOString(),
  });

  void recordAudit({
    actorId: admin.id,
    action: "password.change",
    entityType: "user",
    entityId: userId,
  });

  revalidatePath("/settings");
  return { ok: true };
}

export async function deleteManagedUser(userId: string, targetRole: "admin" | "sub_admin" | "manager" | "member") {
  const actor = await requireRole("admin", "sub_admin", "manager");
  if (actor.role === "manager" && targetRole !== "member") {
    return { error: "Managers can only delete members." };
  }
  if (actor.role === "sub_admin" && (targetRole === "admin" || targetRole === "sub_admin")) {
    return { error: "You can't delete that account." };
  }

  const service = createServiceClient();

  // A Manager or Sub-Admin may only reach people inside their own
  // organizations — without this check the user id alone would be enough to
  // delete anyone's account.
  if (actor.role === "manager" || actor.role === "sub_admin") {
    const [actorOrgs, { data: targetOrgs }] = await Promise.all([
      orgIdsForUser(actor.id),
      service.from("organization_members").select("org_id").eq("user_id", userId),
    ]);
    const shared = (targetOrgs ?? []).some((r) => actorOrgs.includes(r.org_id));
    if (!shared) return { error: "That user isn't in one of your organizations." };
  }

  const { data: target } = await service
    .from("profiles")
    .select("full_name")
    .eq("id", userId)
    .maybeSingle();

  const { error } = await service.auth.admin.deleteUser(userId);
  if (error) return { error: error.message };

  void recordAudit({
    actorId: actor.id,
    action: "user.delete",
    entityType: "user",
    entityId: userId,
    entityName: target?.full_name ?? null,
    meta: { role: targetRole },
  });

  revalidatePath("/settings");
  return { ok: true };
}

// ── Statuses ────────────────────────────────────────────────────────────
export async function createStatus(label: string, color: string) {
  await requireRole("admin");
  const supabase = await createClient();
  const { count } = await supabase.from("statuses").select("id", { count: "exact", head: true });
  // Returning the inserted row (not just { ok: true }) matters here: the UI
  // needs the real database id to edit or delete this status afterward,
  // rather than faking one it can never actually match against.
  const { data, error } = await supabase
    .from("statuses")
    .insert({ label, color, position: count ?? 0 })
    .select("id, label, color, position")
    .single();
  if (error) return { error: error.message };
  revalidatePath("/settings");
  return { data };
}

export async function updateStatus(id: string, label: string, color: string) {
  await requireRole("admin");
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("statuses")
    .update({ label, color })
    .eq("id", id)
    .select("id, label, color, position")
    .single();
  if (error) return { error: error.message };
  revalidatePath("/settings");
  return { data };
}

export async function deleteStatus(id: string) {
  await requireRole("admin");
  const supabase = await createClient();
  const { error } = await supabase.from("statuses").delete().eq("id", id);
  if (error) return { error: error.message };
  revalidatePath("/settings");
  return { ok: true };
}

// ── Delete requests ─────────────────────────────────────────────────────
// A Sub-Admin may resolve requests for their own organization's projects —
// delete_requests_select/_update (schema-v18.sql) and projects_delete/
// tasks_delete (can_manage_project, schema-v16.sql) already scope every
// operation below to what they can actually reach, so the only gate needed
// here is letting them in the door at all.
export async function approveDeleteRequest(requestId: string) {
  await requireRole("admin", "sub_admin");
  const supabase = await createClient();

  const { data: request, error: fetchError } = await supabase
    .from("delete_requests")
    .select("task_id, project_id, organization_id, kind")
    .eq("id", requestId)
    .single();
  if (fetchError || !request) return { error: "Delete request not found." };

  if (request.kind === "organization") {
    // Deleting an organization stays Admin-only (organizations_delete_admin,
    // schema-v16.sql), and a Sub-Admin must not be able to resolve the very
    // request they filed. Checked here rather than left to RLS because an
    // RLS-blocked delete comes back with no error and no rows — the request
    // would read "approved" while the organization was still there.
    const actor = await getCurrentProfile();
    if (actor?.role !== "admin") {
      return { error: "Only the Admin can approve an organization deletion." };
    }
    if (!request.organization_id) return { error: "That request has no organization." };

    const result = await deleteOrganization(request.organization_id);
    if ("error" in result && result.error) return { error: result.error };
  } else if (request.kind === "project") {
    // Cascades to the project's tasks, categories, members and remaining
    // delete requests via the schema's on delete cascade.
    const { error: deleteError } = await supabase
      .from("projects")
      .delete()
      .eq("id", request.project_id);
    if (deleteError) return { error: deleteError.message };
    revalidatePath("/projects");
  } else if (request.task_id) {
    const { error: deleteError } = await supabase
      .from("tasks")
      .delete()
      .eq("id", request.task_id);
    if (deleteError) return { error: deleteError.message };
  }

  const { error } = await supabase
    .from("delete_requests")
    .update({ status: "approved", resolved_at: new Date().toISOString() })
    .eq("id", requestId);
  if (error) return { error: error.message };

  const admin = await getCurrentProfile();
  void recordAudit({
    actorId: admin?.id,
    action: "delete_request.resolve",
    entityType: request.kind,
    entityId: requestId,
    projectId: request.project_id,
    meta: { outcome: "approved", kind: request.kind },
  });

  revalidatePath("/settings");
  return { ok: true };
}

export async function rejectDeleteRequest(requestId: string) {
  const admin = await requireRole("admin", "sub_admin");
  const supabase = await createClient();

  const { data: request } = await supabase
    .from("delete_requests")
    .select("kind")
    .eq("id", requestId)
    .maybeSingle();

  // Same reason approveDeleteRequest checks this: for an organization
  // request RLS lets the update through for nobody but the Admin, and a
  // blocked update returns no error, so a Sub-Admin would be told their
  // rejection landed when the request was still sitting there.
  if (request?.kind === "organization" && admin.role !== "admin") {
    return { error: "Only the Admin can reject an organization deletion." };
  }

  const { error } = await supabase
    .from("delete_requests")
    .update({ status: "rejected", resolved_at: new Date().toISOString() })
    .eq("id", requestId);
  if (error) return { error: error.message };

  void recordAudit({
    actorId: admin.id,
    action: "delete_request.resolve",
    entityType: request?.kind ?? "task",
    entityId: requestId,
    meta: { outcome: "rejected", ...(request?.kind ? { kind: request.kind } : {}) },
  });

  revalidatePath("/settings");
  return { ok: true };
}

// ── Password change requests ────────────────────────────────────────────
// Users can't change their own password directly — they file a request here
// (see src/app/change-password/actions.ts) that the Admin approves.
export async function revealRequestedPassword(requestId: string) {
  await requireRole("admin");
  const service = createServiceClient();
  const { data, error } = await service
    .from("password_change_requests")
    .select("encrypted_password")
    .eq("id", requestId)
    .maybeSingle();
  if (error || !data) return { error: "Request not found." };
  return { password: decryptPassword(data.encrypted_password) };
}

export async function approvePasswordRequest(requestId: string) {
  await requireRole("admin");
  const service = createServiceClient();

  const { data: request } = await service
    .from("password_change_requests")
    .select("user_id, encrypted_password, status")
    .eq("id", requestId)
    .maybeSingle();
  if (!request) return { error: "Request not found." };
  if (request.status !== "pending") return { error: "That request was already resolved." };

  const { error: updateError } = await service.auth.admin.updateUserById(request.user_id, {
    password: decryptPassword(request.encrypted_password),
  });
  if (updateError) return { error: updateError.message };

  // Keep the Admin-visible copy in sync with what the account now uses.
  await service.from("credentials").upsert({
    user_id: request.user_id,
    encrypted_password: request.encrypted_password,
    updated_at: new Date().toISOString(),
  });

  const { error } = await service
    .from("password_change_requests")
    .update({ status: "approved", resolved_at: new Date().toISOString() })
    .eq("id", requestId);
  if (error) return { error: error.message };

  revalidatePath("/settings");
  return { ok: true };
}

export async function rejectPasswordRequest(requestId: string) {
  await requireRole("admin");
  const service = createServiceClient();

  const { error } = await service
    .from("password_change_requests")
    .update({ status: "rejected", resolved_at: new Date().toISOString() })
    .eq("id", requestId);
  if (error) return { error: error.message };

  revalidatePath("/settings");
  return { ok: true };
}

// ── Meeting links (global) ───────────────────────────────────────────────
export async function createMeetingLink(label: string, url: string) {
  await requireRole("admin", "sub_admin", "manager");
  const supabase = await createClient();
  const user = await getCurrentUser();
  const { error } = await supabase
    .from("meeting_links")
    .insert({ label, url, project_id: null, created_by: user?.id });
  if (error) return { error: error.message };
  revalidatePath("/settings");
  return { ok: true };
}

export async function deleteMeetingLink(id: string) {
  await requireRole("admin", "sub_admin", "manager");
  const supabase = await createClient();
  const { error } = await supabase.from("meeting_links").delete().eq("id", id);
  if (error) return { error: error.message };
  revalidatePath("/settings");
  return { ok: true };
}
