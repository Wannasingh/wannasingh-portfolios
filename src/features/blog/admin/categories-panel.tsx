"use client";

import { useState } from "react";
import { toast } from "sonner";
import { adminBlogApi } from "@/lib/api/endpoints";
import type { Category } from "@/lib/api/types";
import { LineInput } from "@/components/ui/field";
import { Overline } from "@/components/ui/overline";
import { toFormErrors } from "@/features/auth/form-errors";
import { categoryColor } from "@/features/blog/category-color";

const action =
  "hit-area font-mono text-[11px] text-muted-foreground transition-colors hover:text-foreground";

function failure(err: unknown, fallback: string) {
  const e = toFormErrors(err);
  toast.error(e.fields.name ?? e.message ?? fallback);
}

/** Add, rename and delete categories. Deleting one leaves its posts uncategorised. */
export function CategoriesPanel({
  categories,
  onChange,
}: Readonly<{ categories: Category[]; onChange: () => void }>) {
  const [adding, setAdding] = useState("");
  const [editing, setEditing] = useState<{ id: number; name: string } | null>(
    null,
  );
  const [deleting, setDeleting] = useState<number | null>(null);

  async function add() {
    if (!adding.trim()) return;
    try {
      await adminBlogApi.createCategory(adding.trim());
      setAdding("");
      onChange();
    } catch (err) {
      failure(err, "Could not add the category");
    }
  }

  async function rename() {
    if (!editing) return;
    try {
      await adminBlogApi.updateCategory(editing.id, editing.name.trim());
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
      <Overline className="mb-4 block">Categories</Overline>
      <ul className="mb-5 divide-y divide-dashed divide-border/60">
        {categories.length === 0 && (
          <li className="py-2 text-[12px] text-muted-foreground">
            No categories yet.
          </li>
        )}
        {categories.map((c) => (
          <li
            key={c.id}
            className="flex items-center justify-between gap-4 py-2 text-[13px]"
          >
            {editing?.id === c.id ? (
              <LineInput
                autoFocus
                aria-label="Category name"
                value={editing.name}
                maxLength={100}
                onChange={(e) => setEditing({ id: c.id, name: e.target.value })}
                onKeyDown={(e) => {
                  if (e.key === "Enter") void rename();
                  if (e.key === "Escape") setEditing(null);
                }}
              />
            ) : (
              <span className="flex items-center gap-2 text-foreground">
                <span
                  aria-hidden
                  className="h-2 w-2 rounded-full"
                  style={{ background: categoryColor(c.id) }}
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
                    onClick={() => setEditing({ id: c.id, name: c.name })}
                    className={action}
                  >
                    rename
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
        className="flex items-center gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          void add();
        }}
      >
        <LineInput
          aria-label="New category"
          placeholder="New category"
          value={adding}
          maxLength={100}
          onChange={(e) => setAdding(e.target.value)}
        />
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
