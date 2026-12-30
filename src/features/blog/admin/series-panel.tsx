"use client";

// PF-25: series group long topics into numbered parts, chapters or episodes.

import { useState } from "react";
import { toast } from "sonner";
import { LineInput } from "@/components/ui/field";
import { Overline } from "@/components/ui/overline";
import { toFormErrors } from "@/features/auth/form-errors";
import { adminBlogApi } from "@/lib/api/endpoints";
import type { PartLabel, Series, SeriesRequest } from "@/lib/api/types";

const action =
  "hit-area font-mono text-[11px] text-muted-foreground transition-colors hover:text-foreground";
const select =
  "border-0 border-b border-border bg-transparent py-1.5 font-mono text-[11px] text-muted-foreground outline-none focus:border-foreground";
const LABELS: PartLabel[] = ["part", "chapter", "episode"];

function failure(err: unknown, fallback: string) {
  const e = toFormErrors(err);
  toast.error(e.fields.title ?? e.fields.part_label ?? e.message ?? fallback);
}

function SeriesForm({
  initial,
  submitLabel,
  onSubmit,
  onCancel,
}: Readonly<{
  initial: SeriesRequest;
  submitLabel: string;
  /** Resolves true when saved. */
  onSubmit: (body: SeriesRequest) => Promise<boolean>;
  onCancel?: () => void;
}>) {
  const [form, setForm] = useState(initial);
  return (
    <form
      method="post"
      className="flex flex-1 flex-wrap items-center gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        if (!form.title.trim()) return;
        void onSubmit({ ...form, title: form.title.trim(), description: form.description?.trim() || null }).then(
          (ok) => ok && !onCancel && setForm(initial),
        );
      }}
    >
      <LineInput
        aria-label="Series title"
        placeholder="New series"
        value={form.title}
        maxLength={200}
        onChange={(e) => setForm({ ...form, title: e.target.value })}
        className="min-w-0 flex-1"
      />
      <select
        aria-label="Numbered as"
        value={form.part_label}
        onChange={(e) => setForm({ ...form, part_label: e.target.value as PartLabel })}
        className={select}
      >
        {LABELS.map((l) => (
          <option key={l} value={l}>
            {l}s
          </option>
        ))}
      </select>
      <button type="submit" disabled={!form.title.trim()} className={`${action} disabled:opacity-40`}>
        {submitLabel}
      </button>
      {onCancel && (
        <button type="button" onClick={onCancel} className={action}>
          cancel
        </button>
      )}
    </form>
  );
}

export function SeriesPanel({
  series,
  onChange,
}: Readonly<{ series: Series[]; onChange: () => void }>) {
  const [editing, setEditing] = useState<number | null>(null);
  const [deleting, setDeleting] = useState<number | null>(null);

  return (
    <section className="rule-dashed pt-10">
      <Overline className="mb-4 block">Series · parts, chapters, episodes</Overline>
      <ul className="mb-5 divide-y divide-dashed divide-border/60">
        {series.length === 0 && (
          <li className="py-2 text-[12px] text-muted-foreground">No series yet.</li>
        )}
        {series.map((s) => (
          <li key={s.id} className="flex flex-wrap items-center justify-between gap-4 py-2 text-[13px]">
            {editing === s.id ? (
              <SeriesForm
                initial={{ title: s.title, part_label: s.part_label, description: s.description }}
                submitLabel="save"
                onCancel={() => setEditing(null)}
                onSubmit={async (body) => {
                  try {
                    await adminBlogApi.updateSeries(s.id, body);
                    setEditing(null);
                    onChange();
                    return true;
                  } catch (err) {
                    failure(err, "Could not save the series");
                    return false;
                  }
                }}
              />
            ) : (
              <>
                <span className="text-foreground">
                  {s.title}{" "}
                  <span className="font-mono text-[11px] text-muted-foreground">
                    {s.post_count} published {s.part_label}
                    {s.post_count === 1 ? "" : "s"}
                  </span>
                </span>
                <span className="flex items-center gap-3">
                  {deleting === s.id ? (
                    <>
                      <span className="font-mono text-[11px] text-muted-foreground">delete? posts stay</span>
                      <button
                        type="button"
                        className="font-mono text-[11px] text-destructive hover:underline"
                        onClick={async () => {
                          try {
                            await adminBlogApi.deleteSeries(s.id);
                            setDeleting(null);
                            onChange();
                          } catch (err) {
                            failure(err, "Could not delete the series");
                          }
                        }}
                      >
                        yes
                      </button>
                      <button type="button" onClick={() => setDeleting(null)} className={action}>
                        no
                      </button>
                    </>
                  ) : (
                    <>
                      <button type="button" onClick={() => setEditing(s.id)} className={action}>
                        edit
                      </button>
                      <button type="button" onClick={() => setDeleting(s.id)} className={`${action} hover:text-destructive`}>
                        delete
                      </button>
                    </>
                  )}
                </span>
              </>
            )}
          </li>
        ))}
      </ul>
      <SeriesForm
        initial={{ title: "", part_label: "part", description: null }}
        submitLabel="add"
        onSubmit={async (body) => {
          try {
            await adminBlogApi.createSeries(body);
            onChange();
            return true;
          } catch (err) {
            failure(err, "Could not add the series");
            return false;
          }
        }}
      />
    </section>
  );
}
