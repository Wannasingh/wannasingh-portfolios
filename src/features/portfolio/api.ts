// Project data, shared by the landing page, the Work page and the terminal.

import { db, type Project } from "@/app/lib/api-client";

export const DEFAULT_CATEGORY = "Engineering";

export async function listProjects(): Promise<Project[]> {
  const { data } = await db
    .from("projects")
    .select("*")
    .order("is_featured", { ascending: false })
    .order("created_at", { ascending: false }).execute();
  return Array.isArray(data) ? (data as Project[]) : [];
}

export function projectCategory(project: Pick<Project, "category">): string {
  return project.category || DEFAULT_CATEGORY;
}

export function projectHref(project: Pick<Project, "id">): string {
  return `/#${project.id}`;
}
