"use client";

import { useState } from "react";
import { toast } from "sonner";
import { adminBlogApi } from "@/lib/api/endpoints";
import type { Category } from "@/lib/api/types";
import { LineInput } from "@/components/ui/field";
import { Overline } from "@/components/ui/overline";
import { toFormErrors } from "@/features/auth/form-errors";
import { categoryColor } from "@/features/blog/category-color";
import { categoryOptions, parentChoices } from "@/features/blog/admin/category-tree";

const action =
  "hit-area font-mono text-[11px] text-muted-foreground transition-colors hover:text-foreground";

function failure(err: unknown, fallback: string) {
  const e = toFormErrors(err);
  toast.error(e.fields.name ?? e.fields.parent_id ?? e.fields.id ?? e.message ?? fallback);
}

const select =
  "border-0 border-b border-border bg-transparent py-1.5 font-mono text-[11px] text-muted-foreground outline-none focus:border-foreground";

/** "Top level" or one of the top-level categories. */
function ParentSelect({
  categories,
  value,
  onChange,
  except,
}: Readonly<{
  categories: Category[];
  value: number | null;
  onChange: (id: number | null) => void;
  except?: number;
}>) {
  return (
    <select
      aria-label="Parent category"
      value={value ?? ""}
      onChange={(e) => onChange(e.target.value ? Number(e.target.value) : null)}
      className={select}
    >
      <option value="">top level</option>
      {parentChoices(categories, except).map((c) => (
        <option key={c.id} value={c.id}>
          in {c.name}
        </option>
      ))}
    </select>
  );
}

/**
 * Add, rename, move and delete categories. Sub-categories go one level deep. Deleting one
 * leaves its posts uncategorised; a category with sub-categories can't be deleted.
 */
export function CategoriesPanel({
  categories,
  onChange,
}: Readonly<{ categories: Category[]; onChange: () => void }>) {
  const [adding, setAdding] = useState("");
  const [addParent, setAddParent] = useState<number | null>(null);
  const [editing, setEditing] = useState<{
    id: number;
    name: string;
    parent: number | null;
  } | null>(null);
  const byId = new Map(categories.map((c) => [c.id, c]));
  const ordered = categoryOptions(categories).map((o) => ({ ...o, category: byId.get(o.id)! }));
  const hasChildren = (id: number) => categories.some((c) => c.parent_id === id);
  const [deleting, setDeleting] = useState<number | null>(null);

  async function add() {
    if (!adding.trim()) return;
    try {
      await adminBlogApi.createCategory(adding.trim(), addParent);
      setAdding("");
      onChange();
    } catch (err) {
      failure(err, "Could not add the category");
    }
  }

  async function rename() {
    if (!editing) return;
    try {
      await adminBlogApi.updateCategory(editing.id, editing.name.trim(), editing.parent);
      setEditing(null);
      onChange();
    } catch (err) {
      failure(err, "Could not rename the category");
    }
  }

  async function remove(id: number) {
    try {
      await adminBlogApi.deleteCategory(id);
      setDeleting(null);
      onChange();
      toast.success("Category deleted");
    } catch (err) {
      failure(err, "Could not delete the category");
    }
  }

  return (
    <section className="rule-dashed pt-10">
      <Overline className="mb-4 block">Categories &amp; sub-categories</Overline>
      <ul className="mb-5 divide-y divide-dashed divide-border/60">
        {categories.length === 0 && (
          <li className="py-2 text-[12px] text-muted-foreground">
            No categories yet.
          </li>
        )}
        {ordered.map(({ category: c, depth }) => (
          <li
            key={c.id}
            className={`flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-2 text-[13px] ${depth ? "pl-5" : ""}`}
          >
            {editing?.id === c.id ? (
              <span className="flex min-w-0 flex-1 items-center gap-3">
                <LineInput
                  autoFocus
                  aria-label="Category name"
                  value={editing.name}
                  maxLength={100}
                  onChange={(e) => setEditing({ ...editing, name: e.target.value })}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") void rename();
                    if (e.key === "Escape") setEditing(null);
                  }}
                />
                {!hasChildren(c.id) && (
                  <ParentSelect
                    categories={categories}
                    value={editing.parent}
                    except={c.id}
                    onChange={(parent) => setEditing({ ...editing, parent })}
                  />
                )}
              </span>
            ) : (
              <span className="flex min-w-0 items-center gap-2 text-foreground">
                {depth === 1 && <span aria-hidden className="text-muted-foreground">└</span>}
                <span
                  aria-hidden
                  className="h-2 w-2 shrink-0 rounded-full"
                  style={{ background: categoryColor(c.parent_id ?? c.id) }}
                />
                {c.name}
                <span className="font-mono text-[11px] text-muted-foreground">
                  {c.post_count ?? 0} published
                </span>
              </span>
            )}
            <span className="flex shrink-0 items-center gap-3">
              {editing?.id === c.id ? (
                <>
                  <button type="button" onClick={rename} className={action}>
                    save
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditing(null)}
                    className={action}
                  >
                    cancel
                  </button>
                </>
              ) : deleting === c.id ? (
                <>
                  <span className="font-mono text-[11px] text-muted-foreground">
                    delete? posts keep, uncategorised
                  </span>
                  <button
                    type="button"
                    onClick={() => remove(c.id)}
                    className="font-mono text-[11px] text-destructive hover:underline"
                  >
                    yes
                  </button>
                  <button
                    type="button"
                    onClick={() => setDeleting(null)}
                    className={action}
                  >
                    no
                  </button>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() =>
                      setEditing({ id: c.id, name: c.name, parent: c.parent_id ?? null })
                    }
                    className={action}
                  >
                    edit
                  </button>
                  <button
                    type="button"
                    onClick={() => setDeleting(c.id)}
                    className={`${action} hover:text-destructive`}
                  >
                    delete
                  </button>
                </>
              )}
            </span>
          </li>
        ))}
      </ul>
      <form
        method="post"
        className="flex items-center gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          void add();
        }}
      >
        <LineInput
          aria-label="New category"
          placeholder={addParent ? "New sub-category" : "New category"}
          value={adding}
          maxLength={100}
          onChange={(e) => setAdding(e.target.value)}
        />
        <ParentSelect categories={categories} value={addParent} onChange={setAddParent} />
        <button
          type="submit"
          disabled={!adding.trim()}
          className={`${action} disabled:opacity-40`}
        >
          add
        </button>
      </form>
    </section>
  );
}
