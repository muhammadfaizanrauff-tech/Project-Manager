"use server";

import { revalidatePath } from "next/cache";
import { recordAudit } from "@/lib/audit";
import { getCurrentProfile } from "@/lib/auth";
import { publishEvent, projectAudience } from "@/lib/notifications";
import { createClient } from "@/lib/supabase/server";

export type ImportRow = {
  name: string;
  description?: string;
  priority?: string;
  status?: string;
  dueDate?: string;
  category?: string;
};

export type ImportSummary = {
  created: number;
  warnings: string[];
  batchId?: string;
};

const VALID_PRIORITIES = new Set(["high", "medium", "low"]);

export async function bulkImportTasks(
  projectId: string,
  rows: ImportRow[],
  fileName = "Pasted rows",
): Promise<ImportSummary | { error: string }> {
  // Open to anyone who can work in the project — importing is adding tasks in
  // bulk, and members have always been able to add them one at a time. RLS is
  // the real gate: tasks_insert, categories_insert and import_batches_insert
  // all grant on can_access_project, so someone without access to the project
  // gets nothing written regardless of what they post here.
  const profile = await getCurrentProfile();
  if (!profile) {
    return { error: "You need to be signed in to import tasks." };
  }

  const supabase = await createClient();
  const { data: user } = await supabase.auth.getUser();
  const warnings: string[] = [];

  const [{ data: existingCategories }, { data: statuses }] = await Promise.all([
    supabase.from("categories").select("id, name").eq("project_id", projectId),
    supabase.from("statuses").select("id, label"),
  ]);

  // A newly created category needs a sub-project to belong to — same
  // "General" fallback schema-v16.sql's own backfill used, found or created
  // here so an import never leaves categories stranded in Ungrouped.
  let { data: defaultSubProject } = await supabase
    .from("sub_projects")
    .select("id")
    .eq("project_id", projectId)
    .ilike("name", "General")
    .limit(1)
    .maybeSingle();
  if (!defaultSubProject) {
    const { data: created } = await supabase
      .from("sub_projects")
      .insert({ project_id: projectId, name: "General", position: 0 })
      .select("id")
      .single();
    defaultSubProject = created;
  }
  const defaultSubProjectId = defaultSubProject?.id ?? null;

  const categoryByName = new Map(
    (existingCategories ?? []).map((c) => [c.name.trim().toLowerCase(), c.id]),
  );
  const statusByLabel = new Map(
    (statuses ?? []).map((s) => [s.label.trim().toLowerCase(), s.id]),
  );

  let nextCategoryPosition = existingCategories?.length ?? 0;
  // Keyed by the lower-cased name, not the raw one: a sheet containing both
  // "Design" and "design" means one category, and inserting both would trip the
  // unique index added in schema-v11.sql.
  const newCategoryNames = new Map<string, string>();
  for (const row of rows) {
    const name = row.category?.trim();
    if (!name) continue;
    const key = name.toLowerCase();
    if (!categoryByName.has(key) && !newCategoryNames.has(key)) {
      newCategoryNames.set(key, name);
    }
  }

  for (const name of newCategoryNames.values()) {
    const { data, error } = await supabase
      .from("categories")
      .insert({
        project_id: projectId,
        sub_project_id: defaultSubProjectId,
        name,
        position: nextCategoryPosition++,
      })
      .select("id, name")
      .single();
    if (error) {
      warnings.push(`Could not create category "${name}": ${error.message}`);
      continue;
    }
    categoryByName.set(name.toLowerCase(), data.id);
  }

  const taskRows = rows.map((row, index) => {
    let priority: "high" | "medium" | "low" = "medium";
    if (row.priority) {
      const normalized = row.priority.trim().toLowerCase();
      if (VALID_PRIORITIES.has(normalized)) {
        priority = normalized as "high" | "medium" | "low";
      } else {
        warnings.push(`Row ${index + 1}: unknown priority "${row.priority}", defaulted to Medium.`);
      }
    }

    let status_id: string | null = null;
    if (row.status) {
      const normalized = row.status.trim().toLowerCase();
      status_id = statusByLabel.get(normalized) ?? null;
      if (!status_id) {
        warnings.push(`Row ${index + 1}: unknown status "${row.status}", left unset.`);
      }
    }

    let category_id: string | null = null;
    if (row.category) {
      category_id = categoryByName.get(row.category.trim().toLowerCase()) ?? null;
    }

    let due_date: string | null = null;
    if (row.dueDate) {
      const parsed = new Date(row.dueDate);
      if (!Number.isNaN(parsed.getTime())) {
        due_date = parsed.toISOString().slice(0, 10);
      } else {
        warnings.push(`Row ${index + 1}: unrecognized date "${row.dueDate}", left blank.`);
      }
    }

    return {
      project_id: projectId,
      category_id,
      name: row.name.trim(),
      description: row.description?.trim() || null,
      priority,
      status_id,
      due_date,
      created_by: user.user?.id,
    };
  });

  const validRows = taskRows.filter((r) => r.name.length > 0);
  if (validRows.length === 0) {
    return { error: "No valid rows to import, every row needs a task name." };
  }

  // The batch row is written *before* the tasks so every task can point back
  // at it. That's what makes "show me only what came in from this file"
  // possible later, in the table's Filter → Imported batch section.
  const { data: batch } = await supabase
    .from("import_batches")
    .insert({
      project_id: projectId,
      file_name: fileName,
      source: "project",
      imported_by: user.user?.id,
      row_count: rows.length,
      created_count: validRows.length,
      warnings,
    })
    .select("id")
    .single();

  const { error: insertError } = await supabase
    .from("tasks")
    .insert(validRows.map((row) => ({ ...row, import_batch_id: batch?.id ?? null })));
  if (insertError) {
    // Don't leave a batch claiming tasks that were never created.
    if (batch?.id) await supabase.from("import_batches").delete().eq("id", batch.id);
    return { error: `Import failed: ${insertError.message}` };
  }

  const { data: project } = await supabase
    .from("projects")
    .select("name")
    .eq("id", projectId)
    .maybeSingle();

  void recordAudit({
    actorId: user.user?.id,
    action: "import.run",
    entityType: "import",
    entityId: batch?.id ?? null,
    entityName: fileName,
    projectId,
    projectName: project?.name ?? null,
    meta: { created: validRows.length, rows: rows.length, warnings: warnings.length },
  });

  void projectAudience(projectId).then((recipients) =>
    publishEvent({
      projectId,
      actorId: user.user?.id,
      type: "import",
      title: `${profile.full_name ?? "Someone"} imported ${validRows.length} task${
        validRows.length === 1 ? "" : "s"
      }`,
      body: `From "${fileName}" into ${project?.name ?? "the project"}.`,
      meta: { batchId: batch?.id, fileName },
      recipientIds: recipients,
    }),
  );

  revalidatePath(`/projects/${projectId}`);
  return { created: validRows.length, warnings, batchId: batch?.id };
}
