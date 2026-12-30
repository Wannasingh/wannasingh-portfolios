"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ExternalLink } from "lucide-react";
import { toast } from "sonner";
import { useApiQuery, useBlogChanged } from "@/hooks/use-api-query";
import { queryKeys } from "@/lib/api/query-keys";
import { adminBlogApi, blogApi } from "@/lib/api/endpoints";
import type {
  AdminPost,
  Category,
  PostStatus,
  Series,
  UpsertPostRequest,
} from "@/lib/api/types";
import { formatDate } from "@/lib/format";
import { PageColumn } from "@/components/layout/page";
import { Badge } from "@/components/ui/badge";
import {
  Field,
  FormMessage,
  LineInput,
  LineTextarea,
} from "@/components/ui/field";
import { ErrorState, LoadingState } from "@/components/ui/states";
import { PostEditorSkeleton } from "@/features/blog/admin/post-editor-skeleton";
import { Kbd } from "@/components/ui/kbd";
import {
  toFormErrors,
  NO_ERRORS,
  type FormErrors,
} from "@/features/auth/form-errors";
import { postHref } from "@/features/blog/category-color";
import { MediaListField } from "@/features/blog/admin/media-list-field";
import { categoryOptions } from "@/features/blog/admin/category-tree";
import { partLabel } from "@/features/blog/post-meta";
import { MarkdownEditor } from "@/features/blog/admin/markdown-editor";
import { cn } from "@/lib/utils";
import { BackLink } from "@/components/ui/back-link";
import { Switch } from "@/components/ui/switch";

const EMPTY: UpsertPostRequest = {
  title: "",
  description: null,
  media: [],
  category_id: null,
  series_id: null,
  series_position: null,
  content: "",
  status: "draft",
  featured: false,
};

function fromPost(post: AdminPost): UpsertPostRequest {
  return {
    title: post.title,
    description: post.description,
    media: post.media.map((m) => ({ ...m })),
    category_id: post.category?.id ?? null,
    series_id: post.series?.id ?? null,
    series_position: post.series?.position ?? null,
    content: post.content,
    status: post.status,
    featured: post.featured,
  };
}

const selectClass =
  "w-full border-0 border-b border-border bg-transparent px-0 py-2 text-[13px] text-foreground outline-none focus:border-foreground";

export default function PostEditorPage({
  id,
}: Readonly<{ id: number | null }>) {
  // Frozen: the form below is built from this once; a background refresh must not touch it.
  const loaded = useApiQuery(
    queryKeys.adminEditor(id),
    async () => {
      const [post, categories, series] = await Promise.all([
        id === null ? Promise.resolve(null) : adminBlogApi.post(id),
        blogApi.categories(),
        blogApi.series(),
      ]);
      return { post, categories, series };
    },
    { frozen: true },
  );

  return (
    <PageColumn className="max-w-4xl">
      <BackLink href="/admin/blog">cd ../posts</BackLink>
      {loaded.status === "loading" && (
        <LoadingState label="Loading editor">
          <PostEditorSkeleton />
        </LoadingState>
      )}
      {loaded.status === "error" && (
        <div className="pt-16">
          <ErrorState error={loaded.error} onRetry={loaded.reload} />
        </div>
      )}
      {loaded.status === "success" && (
        <Editor
          key={loaded.data.post?.id ?? "new"}
          post={loaded.data.post}
          categories={loaded.data.categories}
          series={loaded.data.series}
        />
      )}
    </PageColumn>
  );
}

function Editor({
  post: initialPost,
  categories: initialCategories,
  series,
}: Readonly<{ post: AdminPost | null; categories: Category[]; series: Series[] }>) {
  const router = useRouter();
  const changed = useBlogChanged();
  const [post, setPost] = useState(initialPost);
  const [form, setForm] = useState<UpsertPostRequest>(
    initialPost ? fromPost(initialPost) : EMPTY,
  );
  const [saved, setSaved] = useState<UpsertPostRequest>(form);
  const [categories, setCategories] = useState(initialCategories);
  const [errors, setErrors] = useState<FormErrors>(NO_ERRORS);
  const [busy, setBusy] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [newCategory, setNewCategory] = useState<string | null>(null);

  const dirty = useMemo(
    () => JSON.stringify(form) !== JSON.stringify(saved),
    [form, saved],
  );
  const set = <K extends keyof UpsertPostRequest>(
    key: K,
    value: UpsertPostRequest[K],
  ) => setForm((f) => ({ ...f, [key]: value }));

  const save = useCallback(
    async (status: PostStatus = form.status) => {
      const body = {
        ...form,
        status,
        description: form.description?.trim() || null,
      };
      setBusy(true);
      setErrors(NO_ERRORS);
      try {
        const result = post
          ? await adminBlogApi.updatePost(post.id, body)
          : await adminBlogApi.createPost(body);
        const next = fromPost(result);
        setPost(result);
        setForm(next);
        setSaved(next);
        changed();
        toast.success(
          status === "published"
            ? post?.status === "published"
              ? "Post updated"
              : "Post published"
            : "Draft saved",
        );
        if (!post) router.replace(`/admin/blog/${result.id}`);
      } catch (err) {
        setErrors(toFormErrors(err));
      } finally {
        setBusy(false);
      }
    },
    [changed, form, post, router],
  );

  // ⌘S / Ctrl+S saves without changing the status.
  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && event.key === "s") {
        event.preventDefault();
        if (!busy) void save();
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [busy, save]);

  async function createCategory() {
    const name = newCategory?.trim();
    if (!name) return setNewCategory(null);
    try {
      const created = await adminBlogApi.createCategory(name);
      setCategories((list) =>
        [...list, created].sort((a, b) => a.name.localeCompare(b.name)),
      );
      set("category_id", created.id);
      setNewCategory(null);
      changed();
    } catch (err) {
      const e = toFormErrors(err);
      toast.error(
        e.fields.name ?? e.message ?? "Could not create the category",
      );
    }
  }

  async function remove() {
    if (!post) return;
    setBusy(true);
    try {
      await adminBlogApi.deletePost(post.id);
      changed();
      toast.success("Post deleted");
      router.replace("/admin/blog");
    } catch (err) {
      toast.error(toFormErrors(err).message ?? "Could not delete the post");
      setBusy(false);
    }
  }

  const published = post?.status === "published";

  return (
    <form
      method="post"
      className="pb-10 pt-10"
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
    >
      <header className="mb-8 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <h1 className="text-[20px] font-normal text-foreground">
            {post ? "Edit post" : "New post"}
          </h1>
          {post && (
            <Badge variant={published ? "tag" : "notice"}>{post.status}</Badge>
          )}
          {dirty && (
            <span className="font-mono text-[11px] text-highlight">
              ● unsaved
            </span>
          )}
        </div>
        <p className="font-mono text-[11px] text-muted-foreground">
          {post?.updated_at
            ? `saved ${formatDate(post.updated_at, true)}`
            : post
              ? `created ${formatDate(post.published_at, true)}`
              : ""}
          {post && published && (
            <Link
              href={postHref(post)}
              target="_blank"
              className="hit-area ml-3 inline-flex items-center gap-1 hover:text-foreground"
            >
              view <ExternalLink className="h-3 w-3" />
            </Link>
          )}
        </p>
      </header>

      <div className="space-y-6">
        <Field label="Title" htmlFor="title" error={errors.fields.title}>
          <LineInput
            id="title"
            value={form.title}
            onChange={(e) => set("title", e.target.value)}
            placeholder="What is this post about?"
            maxLength={255}
            aria-invalid={Boolean(errors.fields.title)}
            className="text-[16px]"
            autoFocus={!post}
          />
        </Field>

        <Field
          label="Summary"
          htmlFor="description"
          error={errors.fields.description}
        >
          <LineTextarea
            id="description"
            value={form.description ?? ""}
            onChange={(e) => set("description", e.target.value)}
            placeholder="One or two sentences for the stamp, search results and link previews."
            rows={2}
            maxLength={4000}
          />
        </Field>

        <div className="flex items-start justify-between gap-6 border-b border-dashed border-border pb-5">
          <label htmlFor="featured" className="space-y-1">
            <span className="block text-[13px] text-foreground">Feature on /blog</span>
            <span className="block text-[12px] text-muted-foreground">
              Adds it to the carousel at the top of the blog (last slide). Reorder in the post list.
            </span>
          </label>
          <Switch
            id="featured"
            checked={form.featured}
            onCheckedChange={(on) => set("featured", on)}
            className="mt-0.5"
          />
        </div>

        <Field
          label="Category"
          htmlFor="category"
          error={errors.fields.category_id}
        >
          {newCategory === null ? (
            <div className="flex items-center gap-4">
              <select
                id="category"
                value={form.category_id ?? ""}
                onChange={(e) =>
                  set(
                    "category_id",
                    e.target.value ? Number(e.target.value) : null,
                  )
                }
                className={selectClass}
              >
                <option value="">Uncategorised</option>
                {categoryOptions(categories).map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.label}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={() => setNewCategory("")}
                className="hit-area shrink-0 font-mono text-[11px] text-muted-foreground hover:text-foreground"
              >
                + new
              </button>
            </div>
          ) : (
            <div className="flex items-center gap-4">
              <LineInput
                id="category"
                autoFocus
                value={newCategory}
                placeholder="New category name"
                maxLength={100}
                onChange={(e) => setNewCategory(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    void createCategory();
                  } else if (e.key === "Escape") setNewCategory(null);
                }}
              />
              <button
                type="button"
                onClick={createCategory}
                className="shrink-0 font-mono text-[11px] text-foreground hover:underline"
              >
                add
              </button>
              <button
                type="button"
                onClick={() => setNewCategory(null)}
                className="shrink-0 font-mono text-[11px] text-muted-foreground hover:text-foreground"
              >
                cancel
              </button>
            </div>
          )}
        </Field>

        <Field
          label="Series"
          htmlFor="series"
          error={errors.fields.series_id ?? errors.fields.series_position}
        >
          <div className="flex items-center gap-4">
            <select
              id="series"
              value={form.series_id ?? ""}
              onChange={(e) => {
                const value = e.target.value ? Number(e.target.value) : null;
                setForm((f) => ({
                  ...f,
                  series_id: value,
                  series_position: value === null ? null : f.series_position,
                }));
              }}
              className={selectClass}
            >
              <option value="">Not part of a series</option>
              {series.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.title} · {s.part_label}s
                </option>
              ))}
            </select>
            {form.series_id !== null && (
              <label className="flex shrink-0 items-center gap-2 font-mono text-[11px] text-muted-foreground">
                {partLabel(series.find((s) => s.id === form.series_id)?.part_label ?? "part")}
                <LineInput
                  type="number"
                  min={1}
                  max={9999}
                  value={form.series_position ?? ""}
                  onChange={(e) =>
                    set("series_position", e.target.value ? Number(e.target.value) : null)
                  }
                  aria-label="Part number"
                  className="w-16"
                />
              </label>
            )}
          </div>
          {series.length === 0 && (
            <p className="mt-1 text-[12px] text-muted-foreground">
              Create a series (part, chapter or episode) under Categories &amp; series in the post list.
            </p>
          )}
        </Field>

        <Field label="Media" htmlFor="media" error={undefined}>
          <MediaListField
            value={form.media}
            onChange={(media) => set("media", media)}
            error={errors.fields.media}
          />
        </Field>

        <div>
          <MarkdownEditor
            value={form.content}
            onChange={(v) => set("content", v)}
            error={errors.fields.content}
          />
        </div>
      </div>

      <FormMessage className="mt-4">{errors.message}</FormMessage>

      <footer className="sticky bottom-14 z-10 mt-8 flex flex-wrap items-center justify-between gap-4 border-y border-dashed border-border bg-background/90 py-3 font-mono text-[12px] backdrop-blur">
        <div className="flex items-center gap-4">
          {post &&
            (confirmDelete ? (
              <span className="flex items-center gap-3">
                <span className="text-muted-foreground">
                  delete this post and its comments?
                </span>
                <button
                  type="button"
                  disabled={busy}
                  onClick={remove}
                  className="text-destructive hover:underline"
                >
                  yes, delete
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmDelete(false)}
                  className="text-muted-foreground hover:text-foreground"
                >
                  no
                </button>
              </span>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmDelete(true)}
                className="hit-area text-muted-foreground hover:text-destructive"
              >
                delete
              </button>
            ))}
        </div>
        <div className="flex items-center gap-5">
          <span className="hidden text-[11px] text-muted-foreground sm:inline">
            <Kbd>⌘</Kbd> <Kbd>S</Kbd> save
          </span>
          {published ? (
            <>
              <button
                type="button"
                disabled={busy}
                onClick={() => save("draft")}
                className="hit-area text-muted-foreground hover:text-foreground disabled:opacity-50"
              >
                unpublish
              </button>
              <SaveButton
                busy={busy}
                disabled={!dirty}
                onClick={() => save("published")}
                label="update"
              />
            </>
          ) : (
            <>
              <button
                type="button"
                disabled={busy || (!dirty && Boolean(post))}
                onClick={() => save("draft")}
                className="hit-area text-muted-foreground hover:text-foreground disabled:opacity-50"
              >
                save draft
              </button>
              <SaveButton
                busy={busy}
                onClick={() => save("published")}
                label="publish"
              />
            </>
          )}
        </div>
      </footer>
    </form>
  );
}

function SaveButton({
  busy,
  disabled = false,
  onClick,
  label,
}: Readonly<{
  busy: boolean;
  disabled?: boolean;
  onClick: () => void;
  label: string;
}>) {
  return (
    <button
      type="button"
      disabled={busy || disabled}
      onClick={onClick}
      className={cn(
        "rounded-sm border border-foreground px-3 py-1 text-foreground transition-colors hover:bg-foreground hover:text-background",
        "disabled:cursor-not-allowed disabled:border-border disabled:text-muted-foreground disabled:hover:bg-transparent",
      )}
    >
      {busy ? "saving…" : label}
    </button>
  );
}
