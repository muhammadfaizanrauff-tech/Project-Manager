import { NextResponse, type NextRequest } from "next/server";
import {
  authenticateApiRequest,
  unauthorizedResponse,
  requireWriteAccess,
  type ApiContext,
} from "@/lib/api-auth";
import { recordAudit } from "@/lib/audit";

type Params = { params: Promise<{ path: string[] }> };

export async function GET(request: NextRequest, { params }: Params) {
  const ctx = await authenticateApiRequest(request);
  if (!ctx) return unauthorizedResponse();

  const { path } = await params;
  const [resource, id, sub, subId] = path;

  if (resource === "me" && !id) return handleGetMe(ctx);
  if (resource === "organizations" && !id) return handleGetOrganizations(ctx);
  if (resource === "projects" && !id) return handleGetProjects(ctx);
  if (resource === "projects" && id && !sub) return handleGetProject(ctx, id);
  if (resource === "projects" && id && sub === "tasks" && !subId)
    return handleGetTasks(ctx, id);
  if (resource === "projects" && id && sub === "tasks" && subId)
    return handleGetTask(ctx, id, subId);

  return NextResponse.json({ error: "Not found." }, { status: 404 });
}

export async function POST(request: NextRequest, { params }: Params) {
  const ctx = await authenticateApiRequest(request);
  if (!ctx) return unauthorizedResponse();

  const { path } = await params;
  const [resource, id, sub, subId, action] = path;

  if (resource === "projects" && id && sub === "tasks" && !subId) {
    const denied = requireWriteAccess(ctx);
    if (denied) return denied;
    return handleCreateTask(ctx, id, request);
  }
  if (resource === "projects" && id && sub === "tasks" && subId && action === "comments") {
    const denied = requireWriteAccess(ctx);
    if (denied) return denied;
    return handleAddComment(ctx, id, subId, request);
  }

  return NextResponse.json({ error: "Not found." }, { status: 404 });
}

export async function PATCH(request: NextRequest, { params }: Params) {
  const ctx = await authenticateApiRequest(request);
  if (!ctx) return unauthorizedResponse();

  const { path } = await params;
  const [resource, id, sub, subId] = path;

  if (resource === "projects" && id && sub === "tasks" && subId) {
    const denied = requireWriteAccess(ctx);
    if (denied) return denied;
    return handleUpdateTask(ctx, id, subId, request);
  }

  return NextResponse.json({ error: "Not found." }, { status: 404 });
}

export async function DELETE(request: NextRequest, { params }: Params) {
  const ctx = await authenticateApiRequest(request);
  if (!ctx) return unauthorizedResponse();

  const { path } = await params;
  const [resource, id, sub, subId] = path;

  if (resource === "projects" && id && sub === "tasks" && subId) {
    const denied = requireWriteAccess(ctx);
    if (denied) return denied;
    return handleDeleteTask(ctx, id, subId);
  }

  return NextResponse.json({ error: "Not found." }, { status: 404 });
}

// ── Helpers ─────────────────────────────────────────────────────────────

async function userProfile(ctx: ApiContext) {
  const { data } = await ctx.supabase
    .from("profiles")
    .select("id, full_name, email, role, avatar_url")
    .eq("id", ctx.userId)
    .single();
  return data;
}

async function canAccessProject(ctx: ApiContext, projectId: string) {
  const { data: profile } = await ctx.supabase
    .from("profiles")
    .select("role")
    .eq("id", ctx.userId)
    .single();

  if (profile?.role === "admin") return true;

  const { data: project } = await ctx.supabase
    .from("projects")
    .select("id, created_by, organization_id")
    .eq("id", projectId)
    .single();

  if (!project) return false;
  if (project.created_by === ctx.userId) return true;

  if (profile?.role === "sub_admin" && project.organization_id) {
    const { data: orgMember } = await ctx.supabase
      .from("organization_members")
      .select("user_id")
      .eq("org_id", project.organization_id)
      .eq("user_id", ctx.userId)
      .maybeSingle();
    if (orgMember) return true;
  }

  const { data: manager } = await ctx.supabase
    .from("project_managers")
    .select("user_id")
    .eq("project_id", projectId)
    .eq("user_id", ctx.userId)
    .maybeSingle();
  if (manager) return true;

  const { data: member } = await ctx.supabase
    .from("project_members")
    .select("user_id")
    .eq("project_id", projectId)
    .eq("user_id", ctx.userId)
    .maybeSingle();
  if (member) return true;

  return false;
}

// ── GET handlers ────────────────────────────────────────────────────────

async function handleGetMe(ctx: ApiContext) {
  const profile = await userProfile(ctx);
  if (!profile) return NextResponse.json({ error: "Profile not found." }, { status: 404 });
  return NextResponse.json({ data: profile });
}

async function handleGetOrganizations(ctx: ApiContext) {
  const { data: orgRows } = await ctx.supabase
    .from("organization_members")
    .select("org_id")
    .eq("user_id", ctx.userId);

  const orgIds = (orgRows ?? []).map((r) => r.org_id);
  if (orgIds.length === 0) return NextResponse.json({ data: [] });

  const { data: orgs } = await ctx.supabase
    .from("organizations")
    .select("id, name, description, logo_url, timezone, created_at")
    .in("id", orgIds)
    .order("name");

  return NextResponse.json({ data: orgs ?? [] });
}

async function handleGetProjects(ctx: ApiContext) {
  const { data: profile } = await ctx.supabase
    .from("profiles")
    .select("role")
    .eq("id", ctx.userId)
    .single();

  const isAdmin = profile?.role === "admin";

  if (isAdmin) {
    const { data } = await ctx.supabase
      .from("projects")
      .select("id, name, logo_url, start_date, end_date, organization_id, created_at")
      .order("created_at", { ascending: false });
    return NextResponse.json({ data: data ?? [] });
  }

  const [{ data: orgRows }, { data: managerRows }, { data: memberRows }, { data: createdRows }] =
    await Promise.all([
      ctx.supabase.from("organization_members").select("org_id").eq("user_id", ctx.userId),
      ctx.supabase.from("project_managers").select("project_id").eq("user_id", ctx.userId),
      ctx.supabase.from("project_members").select("project_id").eq("user_id", ctx.userId),
      ctx.supabase.from("projects").select("id").eq("created_by", ctx.userId),
    ]);

  const projectIds = new Set<string>();
  for (const r of managerRows ?? []) projectIds.add(r.project_id);
  for (const r of memberRows ?? []) projectIds.add(r.project_id);
  for (const r of createdRows ?? []) projectIds.add(r.id);

  const orgIds = (orgRows ?? []).map((r) => r.org_id);
  if (orgIds.length > 0) {
    const { data: orgProjects } = await ctx.supabase
      .from("projects")
      .select("id")
      .in("organization_id", orgIds);
    if (profile?.role === "sub_admin") {
      for (const r of orgProjects ?? []) projectIds.add(r.id);
    }
  }

  if (projectIds.size === 0) return NextResponse.json({ data: [] });

  const { data } = await ctx.supabase
    .from("projects")
    .select("id, name, logo_url, start_date, end_date, organization_id, created_at")
    .in("id", Array.from(projectIds))
    .order("created_at", { ascending: false });

  return NextResponse.json({ data: data ?? [] });
}

async function handleGetProject(ctx: ApiContext, projectId: string) {
  if (!(await canAccessProject(ctx, projectId))) {
    return NextResponse.json({ error: "Not found." }, { status: 404 });
  }

  const [{ data: project }, { data: subProjects }, { data: categories }, { data: statuses }] =
    await Promise.all([
      ctx.supabase
        .from("projects")
        .select("id, name, logo_url, start_date, end_date, organization_id, created_at")
        .eq("id", projectId)
        .single(),
      ctx.supabase
        .from("sub_projects")
        .select("id, name, position, color, assigned_to")
        .eq("project_id", projectId)
        .order("position"),
      ctx.supabase
        .from("categories")
        .select("id, name, position, sub_project_id, assigned_to")
        .eq("project_id", projectId)
        .order("position"),
      ctx.supabase
        .from("statuses")
        .select("id, label, color, position")
        .order("position"),
    ]);

  return NextResponse.json({
    data: {
      ...project,
      sub_assignments: subProjects ?? [],
      categories: categories ?? [],
      statuses: statuses ?? [],
    },
  });
}

async function handleGetTasks(ctx: ApiContext, projectId: string) {
  if (!(await canAccessProject(ctx, projectId))) {
    return NextResponse.json({ error: "Not found." }, { status: 404 });
  }

  const tasksRes = await ctx.supabase
    .from("tasks")
    .select(
      "id, name, description, priority, status_id, due_date, due_time, assignee_id, " +
      "category_id, position, created_by, created_at, updated_at, estimate_minutes, recurrence",
    )
    .eq("project_id", projectId)
    .order("position");

  const tasks = (tasksRes.data ?? []) as unknown as Record<string, unknown>[];
  const taskIds = tasks.map((t) => t.id as string);
  const assigneeMap: Record<string, string[]> = {};
  if (taskIds.length > 0) {
    const assigneeRes = await ctx.supabase
      .from("task_assignees")
      .select("task_id, user_id")
      .in("task_id", taskIds);
    for (const r of (assigneeRes.data ?? []) as unknown as { task_id: string; user_id: string }[]) {
      (assigneeMap[r.task_id] ??= []).push(r.user_id);
    }
  }

  const enriched = tasks.map((t) => ({
    ...t,
    assignee_ids: assigneeMap[t.id as string] ?? (t.assignee_id ? [t.assignee_id] : []),
  }));

  return NextResponse.json({ data: enriched });
}

async function handleGetTask(ctx: ApiContext, projectId: string, taskId: string) {
  if (!(await canAccessProject(ctx, projectId))) {
    return NextResponse.json({ error: "Not found." }, { status: 404 });
  }

  const [taskRes, assigneesRes, commentsRes] = await Promise.all([
    ctx.supabase
      .from("tasks")
      .select(
        "id, name, description, priority, status_id, due_date, due_time, assignee_id, " +
        "category_id, position, created_by, created_at, updated_at, estimate_minutes, recurrence",
      )
      .eq("id", taskId)
      .eq("project_id", projectId)
      .single(),
    ctx.supabase
      .from("task_assignees")
      .select("user_id")
      .eq("task_id", taskId),
    ctx.supabase
      .from("comments")
      .select("id, body, author_id, created_at")
      .eq("task_id", taskId)
      .order("created_at"),
  ]);

  const task = taskRes.data as unknown as Record<string, unknown> | null;
  if (!task) return NextResponse.json({ error: "Task not found." }, { status: 404 });

  const assignees = (assigneesRes.data ?? []) as unknown as { user_id: string }[];
  const comments = commentsRes.data ?? [];

  return NextResponse.json({
    data: {
      ...task,
      assignee_ids: assignees.map((a) => a.user_id),
      comments,
    },
  });
}

// ── Write handlers ──────────────────────────────────────────────────────

async function handleCreateTask(ctx: ApiContext, projectId: string, request: Request) {
  if (!(await canAccessProject(ctx, projectId))) {
    return NextResponse.json({ error: "Not found." }, { status: 404 });
  }

  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const name = typeof body.name === "string" ? body.name.trim() : "";
  if (!name) return NextResponse.json({ error: "name is required." }, { status: 400 });

  const categoryId = typeof body.category_id === "string" ? body.category_id : null;
  const priority = ["high", "medium", "low"].includes(body.priority as string)
    ? (body.priority as string)
    : "medium";
  const statusId = typeof body.status_id === "string" ? body.status_id : null;
  const dueDate = typeof body.due_date === "string" ? body.due_date : null;
  const dueTime = typeof body.due_time === "string" ? body.due_time : null;
  const description = typeof body.description === "string" ? body.description : null;

  let position = 0;
  if (categoryId) {
    const { data: first } = await ctx.supabase
      .from("tasks")
      .select("position")
      .eq("category_id", categoryId)
      .order("position", { ascending: true })
      .limit(1)
      .maybeSingle();
    position = (first?.position ?? 0) - 1;
  }

  const { data: task, error } = await ctx.supabase
    .from("tasks")
    .insert({
      project_id: projectId,
      category_id: categoryId,
      name,
      description,
      priority,
      status_id: statusId,
      due_date: dueDate,
      due_time: dueTime,
      position,
      created_by: ctx.userId,
      assignee_id: null,
    })
    .select("id, name, priority, status_id, created_at")
    .single();

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  void recordAudit({
    actorId: ctx.userId,
    action: "task.create",
    entityType: "task",
    entityId: task.id,
    entityName: name,
    projectId,
    meta: { via: "api" },
  });

  return NextResponse.json({ data: task }, { status: 201 });
}

async function handleUpdateTask(
  ctx: ApiContext,
  projectId: string,
  taskId: string,
  request: Request,
) {
  if (!(await canAccessProject(ctx, projectId))) {
    return NextResponse.json({ error: "Not found." }, { status: 404 });
  }

  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const updates: Record<string, unknown> = {};
  if (typeof body.name === "string") updates.name = body.name.trim();
  if (typeof body.description === "string") updates.description = body.description;
  if (["high", "medium", "low"].includes(body.priority as string))
    updates.priority = body.priority;
  if (body.status_id === null || typeof body.status_id === "string")
    updates.status_id = body.status_id;
  if (body.due_date === null || typeof body.due_date === "string")
    updates.due_date = body.due_date;
  if (body.due_time === null || typeof body.due_time === "string")
    updates.due_time = body.due_time;
  if (body.category_id === null || typeof body.category_id === "string")
    updates.category_id = body.category_id;

  if (Object.keys(updates).length === 0 && !Array.isArray(body.assignee_ids)) {
    return NextResponse.json({ error: "No valid fields to update." }, { status: 400 });
  }

  if (Object.keys(updates).length > 0) {
    const { error } = await ctx.supabase
      .from("tasks")
      .update(updates)
      .eq("id", taskId)
      .eq("project_id", projectId);
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  }

  if (Array.isArray(body.assignee_ids)) {
    const newIds = (body.assignee_ids as string[]).filter(
      (v) => typeof v === "string" && v.length > 0,
    );
    const { data: existing } = await ctx.supabase
      .from("task_assignees")
      .select("user_id")
      .eq("task_id", taskId);
    const currentIds = (existing ?? []).map((r) => r.user_id);

    const toAdd = newIds.filter((id) => !currentIds.includes(id));
    const toRemove = currentIds.filter((id) => !newIds.includes(id));

    if (toRemove.length > 0) {
      await ctx.supabase
        .from("task_assignees")
        .delete()
        .eq("task_id", taskId)
        .in("user_id", toRemove);
    }
    if (toAdd.length > 0) {
      await ctx.supabase
        .from("task_assignees")
        .insert(toAdd.map((uid) => ({ task_id: taskId, user_id: uid })));
    }

    await ctx.supabase
      .from("tasks")
      .update({ assignee_id: newIds[0] ?? null })
      .eq("id", taskId);
  }

  void recordAudit({
    actorId: ctx.userId,
    action: "task.update",
    entityType: "task",
    entityId: taskId,
    projectId,
    meta: { via: "api", fields: Object.keys(updates) },
  });

  const { data: updated } = await ctx.supabase
    .from("tasks")
    .select(
      "id, name, description, priority, status_id, due_date, due_time, assignee_id, " +
      "category_id, position, created_by, created_at, updated_at",
    )
    .eq("id", taskId)
    .single();

  return NextResponse.json({ data: updated });
}

async function handleDeleteTask(ctx: ApiContext, projectId: string, taskId: string) {
  if (!(await canAccessProject(ctx, projectId))) {
    return NextResponse.json({ error: "Not found." }, { status: 404 });
  }

  const { data: task } = await ctx.supabase
    .from("tasks")
    .select("name")
    .eq("id", taskId)
    .eq("project_id", projectId)
    .single();

  if (!task) return NextResponse.json({ error: "Task not found." }, { status: 404 });

  const { error } = await ctx.supabase
    .from("tasks")
    .delete()
    .eq("id", taskId);

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  void recordAudit({
    actorId: ctx.userId,
    action: "task.delete",
    entityType: "task",
    entityId: taskId,
    entityName: task.name,
    projectId,
    meta: { via: "api" },
  });

  return NextResponse.json({ ok: true });
}

async function handleAddComment(
  ctx: ApiContext,
  projectId: string,
  taskId: string,
  request: Request,
) {
  if (!(await canAccessProject(ctx, projectId))) {
    return NextResponse.json({ error: "Not found." }, { status: 404 });
  }

  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const commentBody = typeof body.body === "string" ? body.body.trim() : "";
  if (!commentBody) return NextResponse.json({ error: "body is required." }, { status: 400 });

  const { data: comment, error } = await ctx.supabase
    .from("comments")
    .insert({
      task_id: taskId,
      author_id: ctx.userId,
      body: commentBody,
    })
    .select("id, body, author_id, created_at")
    .single();

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  void recordAudit({
    actorId: ctx.userId,
    action: "comment.create",
    entityType: "comment",
    entityId: comment.id,
    projectId,
    meta: { via: "api" },
  });

  return NextResponse.json({ data: comment }, { status: 201 });
}
