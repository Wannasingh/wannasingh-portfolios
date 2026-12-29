import type { Category } from "@/lib/api/types";

export interface CategoryOption {
  id: number;
  /** "Databases" or "Databases / Galera". */
  label: string;
  depth: 0 | 1;
}

/** Top-level categories A–Z, each followed by its sub-categories A–Z. */
export function categoryOptions(categories: Category[]): CategoryOption[] {
  const byName = (a: Category, b: Category) => a.name.localeCompare(b.name);
  const roots = categories.filter((c) => !c.parent_id).sort(byName);
  return roots.flatMap((root) => [
    { id: root.id, label: root.name, depth: 0 as const },
    ...categories
      .filter((c) => c.parent_id === root.id)
      .sort(byName)
      .map((c) => ({ id: c.id, label: `${root.name} / ${c.name}`, depth: 1 as const })),
  ]);
}

/** Categories that can hold sub-categories (one level deep). */
export function parentChoices(categories: Category[], except?: number): Category[] {
  const hasChildren = new Set(categories.map((c) => c.parent_id).filter(Boolean));
  return categories
    .filter((c) => !c.parent_id && c.id !== except)
    .filter((c) => except === undefined || !hasChildren.has(except) || c.id !== except)
    .sort((a, b) => a.name.localeCompare(b.name));
}
