import "server-only";
import { getCurrentProfile } from "@/lib/auth";
import { visiblePeopleForUser } from "@/lib/organizations";
import { createClient } from "@/lib/supabase/server";

export type ProjectPerson = { id: string; full_name: string | null };

export type ProjectListItem = {
  id: string;
  name: string;
  logo_url: string | null;
  start_date: string;
  end_date: string | null;
  organization_id: string | null;
  organization_name: string | null;
  /** Null means "Unfiled" — a project that predates folders (schema-v13) or one
   *  deliberately taken out of every folder. */
  folder_id: string | null;
  folder_name: string | null;
  managers: ProjectPerson[];
  member_count: number;
  task_total: number;
  task_done: number;
  /** Mirrors can_access_project() (schema-v16.sql) — true if the viewer can
   *  actually open this project, not just see that it exists. Every org
   *  member now gets the row back (projects_select widened in schema-v16),
   *  so the list needs its own flag to tell a real card from a locked one. */
  isAccessible: boolean;
};

// A project's managers live in project_managers (schema-v9.sql) — one row per
// manager. Fetched in a single query and grouped here rather than per project.
async function managersByProject(
  supabase: Awaited<ReturnType<typeof createClient>>,
  projectIds: string[],
): Promise<Map<string, ProjectPerson[]>> {
  const grouped = new Map<string, ProjectPerson[]>();
  if (projectIds.length === 0) return grouped;

  const { data } = await supabase
    .from("project_managers")
    .select("project_id, profiles:user_id(id, full_name)")
    .in("project_id", projectIds);

  for (const row of data ?? []) {
    const person = row.profiles as unknown as ProjectPerson | null;
    if (!person) continue;
    const list = grouped.get(row.project_id) ?? [];
    list.push(person);
    grouped.set(row.project_id, list);
  }
  return grouped;
}

const PROJECT_COLUMNS = "id, name, logo_url, start_date, end_date, organization_id, created_by";

/**
 * Projects, with `folder_id` when the database has it.
 *
 * Schema files here are applied by hand, so the app can be live before
 * schema-v13.sql has been run. Selecting a column Postgres doesn't have yet
 * fails the whole query, which would empty the projects page rather than merely
 * hiding folders — so the folder column is asked for optimistically and dropped
 * if the database says it doesn't exist (42703, undefined column).
 */
async function selectProjectRows(supabase: Awaited<ReturnType<typeof createClient>>) {
  const withFolders = await supabase
    .from("projects")
    .select(`${PROJECT_COLUMNS}, folder_id`)
    .order("created_at", { ascending: false });

  if (!withFolders.error) {
    return { rows: withFolders.data as (Record<string, unknown> & { id: string })[] | null };
  }

  // Retried on *any* error rather than only "undefined column": Supabase
  // reports a column its schema cache doesn't know about differently from one
  // Postgres itself rejects, and getting that distinction wrong here would show
  // an empty projects page. If the plain query fails too, the caller gets the
  // same empty list it would have got before folders existed.
  const withoutFolders = await supabase
    .from("projects")
    .select(PROJECT_COLUMNS)
    .order("created_at", { ascending: false });

  return { rows: withoutFolders.data as (Record<string, unknown> & { id: string })[] | null };
}

export async function listProjects(): Promise<ProjectListItem[]> {
  const supabase = await createClient();
  const profile = await getCurrentProfile();

  const { rows } = await selectProjectRows(supabase);
  if (!rows) return [];

  // Same reason as the column above: the table itself may not exist yet, and a
  // missing folder list must not take the projects page down with it.
  const foldersQuery = await supabase.from("project_folders").select("id, name");

  const [managers, { data: orgs }, { data: myOrgRows }, { data: myManagerRows }, { data: myMemberRows }] =
    await Promise.all([
      managersByProject(
        supabase,
        rows.map((p) => p.id),
      ),
      supabase.from("organizations").select("id, name"),
      // The viewer's own rows, always readable under RLS regardless of role —
      // used below to compute isAccessible without a separate query per project.
      profile
        ? supabase.from("organization_members").select("org_id").eq("user_id", profile.id)
        : Promise.resolve({ data: [] }),
      profile
        ? supabase.from("project_managers").select("project_id").eq("user_id", profile.id)
        : Promise.resolve({ data: [] }),
      profile
        ? supabase.from("project_members").select("project_id").eq("user_id", profile.id)
        : Promise.resolve({ data: [] }),
    ]);
  const orgNameById = new Map((orgs ?? []).map((o) => [o.id, o.name]));
  const folderNameById = new Map(
    (foldersQuery.data ?? []).map((f) => [f.id as string, f.name as string]),
  );
  const myOrgIds = new Set((myOrgRows ?? []).map((r) => r.org_id));
  const myManagedProjectIds = new Set((myManagerRows ?? []).map((r) => r.project_id));
  const myMemberProjectIds = new Set((myMemberRows ?? []).map((r) => r.project_id));

  const projects = rows as unknown as {
    id: string;
    name: string;
    logo_url: string | null;
    start_date: string;
    end_date: string | null;
    organization_id: string | null;
    created_by: string | null;
    folder_id?: string | null;
  }[];

  const results: ProjectListItem[] = await Promise.all(
    projects.map(async (p) => {
      const [{ count: memberCount }, { data: tasks }] = await Promise.all([
        supabase
          .from("project_members")
          .select("user_id", { count: "exact", head: true })
          .eq("project_id", p.id),
        supabase
          .from("tasks")
          .select("id, status_id, statuses:status_id(label)")
          .eq("project_id", p.id),
      ]);

      const taskTotal = tasks?.length ?? 0;
      const taskDone =
        tasks?.filter(
          (t) => (t.statuses as unknown as { label: string } | null)?.label === "Done",
        ).length ?? 0;

      // Mirrors can_access_project() (schema-v16.sql) exactly: admin, an
      // org-matching sub_admin, this project's manager/member, or its creator.
      const isAccessible =
        profile?.role === "admin" ||
        (profile?.role === "sub_admin" &&
          !!p.organization_id &&
          myOrgIds.has(p.organization_id)) ||
        myManagedProjectIds.has(p.id) ||
        myMemberProjectIds.has(p.id) ||
        p.created_by === profile?.id;

      return {
        id: p.id,
        name: p.name,
        logo_url: p.logo_url,
        start_date: p.start_date,
        end_date: p.end_date,
        organization_id: p.organization_id,
        organization_name: p.organization_id
          ? orgNameById.get(p.organization_id) ?? null
          : null,
        folder_id: p.folder_id ?? null,
        folder_name: p.folder_id ? folderNameById.get(p.folder_id) ?? null : null,
        managers: managers.get(p.id) ?? [],
        member_count: memberCount ?? 0,
        task_total: taskTotal,
        task_done: taskDone,
        isAccessible,
      };
    }),
  );

  return results;
}

export type AssignablePerson = {
  id: string;
  full_name: string | null;
  role: "admin" | "sub_admin" | "manager" | "member";
  org_ids: string[];
};

/**
 * Who the signed-in user may put on a project, each tagged with the
 * organizations they belong to.
 *
 * The Admin can staff anyone. Everyone else only ever sees people from the
 * organizations they belong to — that's the whole point of organizations, and
 * it's why one company's Manager never sees another company's staff list. The
 * one exception is the Admins themselves: they're always offered, since they
 * work across every organization and need to be assignable to any project.
 *
 * The org tags come back with the people rather than as a second query per
 * selection, so the project dialogs can re-filter the picker the instant a
 * different organization is chosen without a round trip.
 */
export async function listAssignablePeopleWithOrgs(): Promise<AssignablePerson[]> {
  const profile = await getCurrentProfile();
  if (!profile) return [];

  const people = await visiblePeopleForUser(profile.id, profile.role, {
    includeAdmins: true,
  });
  if (people.length === 0) return [];

  const supabase = await createClient();
  const { data: orgRows } = await supabase
    .from("organization_members")
    .select("org_id, user_id")
    .in(
      "user_id",
      people.map((p) => p.id),
    );

  const orgsByUser = new Map<string, string[]>();
  for (const row of orgRows ?? []) {
    const list = orgsByUser.get(row.user_id) ?? [];
    list.push(row.org_id);
    orgsByUser.set(row.user_id, list);
  }

  return people.map((p) => ({ ...p, org_ids: orgsByUser.get(p.id) ?? [] }));
}

export type ProjectDetail = {
  id: string;
  name: string;
  logo_url: string | null;
  start_date: string;
  end_date: string | null;
  created_by: string | null;
  organization_id: string | null;
  organization_name: string | null;
  organization_logo_url: string | null;
  managers: ProjectPerson[];
  members: { id: string; full_name: string | null; role: string }[];
};

export async function getProject(id: string): Promise<ProjectDetail | null> {
  const supabase = await createClient();

  const { data: project, error } = await supabase
    .from("projects")
    .select("id, name, logo_url, start_date, end_date, created_by, organization_id, organization:organization_id(name, logo_url)")
    .eq("id", id)
    .maybeSingle();

  if (error || !project) return null;

  const [{ data: members }, managers] = await Promise.all([
    supabase
      .from("project_members")
      .select("profiles:user_id(id, full_name, role)")
      .eq("project_id", id),
    managersByProject(supabase, [id]),
  ]);

  const organization = project.organization as unknown as
    | { name: string; logo_url: string | null }
    | null;

  return {
    id: project.id,
    name: project.name,
    logo_url: project.logo_url,
    start_date: project.start_date,
    end_date: project.end_date,
    created_by: project.created_by,
    organization_id: project.organization_id,
    organization_name: organization?.name ?? null,
    organization_logo_url: organization?.logo_url ?? null,
    managers: managers.get(id) ?? [],
    members: (members ?? []).map(
      (m) => m.profiles as unknown as { id: string; full_name: string | null; role: string },
    ),
  };
}
