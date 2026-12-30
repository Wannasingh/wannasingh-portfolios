"use client";

// PF-25: the report queue. Each report shows what was reported and why; an admin dismisses
// it, removes the comment, or unpublishes the post. Acting closes every open report on the
// same post or comment.

import { useState } from "react";
import Link from "next/link";
import { toast } from "sonner";
import { PageColumn, PageHeader } from "@/components/layout/page";
import { BackLink } from "@/components/ui/back-link";
import { Badge } from "@/components/ui/badge";
import { EmptyState, ErrorState, LoadingState } from "@/components/ui/states";
import { Skeleton } from "@/components/ui/skeleton";
import { TagFilter } from "@/components/ui/tag-filter";
import { useApiQuery, useBlogChanged } from "@/hooks/use-api-query";
import { queryKeys } from "@/lib/api/query-keys";
import { errorMessage } from "@/lib/api/client";
import { adminBlogApi } from "@/lib/api/endpoints";
import type { Report, ReportAction, ReportStatus } from "@/lib/api/types";
import { formatDate, formatRelative, plural } from "@/lib/format";
import { postHref } from "@/features/blog/category-color";
import { CommentMarkdown } from "@/features/blog/post-markdown";
import { reasonLabel } from "@/features/blog/report-menu";
import { cn } from "@/lib/utils";

const STATUS_OPTIONS: Array<{ value: ReportStatus; label: string }> = [
  { value: "open", label: "Open" },
  { value: "actioned", label: "Actioned" },
  { value: "dismissed", label: "Dismissed" },
];

const ACTION_TEXT: Record<string, string> = {
  remove_comment: "comment removed",
  unpublish_post: "post unpublished",
};

const control =
  "hit-area font-mono text-[11px] text-muted-foreground transition-colors hover:text-foreground disabled:opacity-40";

export default function ReportsAdminPage() {
  const [status, setStatus] = useState<ReportStatus | null>("open");
  const reports = useApiQuery(queryKeys.adminReports(status ?? "all"), () =>
    adminBlogApi.reports(status ?? "all"),
  );
  const changed = useBlogChanged();

  return (
    <PageColumn className="max-w-3xl">
      <BackLink href="/admin/blog">cd ../posts</BackLink>
      <PageHeader
        label="admin · blog"
        title="Reports"
        subtitle="Posts and comments readers flagged. Acting on one closes every open report on the same thing."
      />
      <div className="mb-6">
        <TagFilter
          label="Status"
          allLabel="All"
          options={STATUS_OPTIONS}
          value={status}
          onChange={setStatus}
        />
      </div>
      {reports.status === "loading" && (
        <LoadingState label="Loading reports">
          <Skeleton className="mb-2 h-2.5 w-16" />
          <ul className="divide-y divide-dashed divide-border border-y border-dashed border-border">
            {Array.from({ length: 3 }, (_, i) => (
              <li key={i} className="py-4">
                <div className="flex gap-2">
                  <Skeleton className="h-2.5 w-20" />
                  <Skeleton className="h-2.5 w-28" />
                </div>
                <Skeleton className="mt-3 h-4 w-3/4" />
                <Skeleton className="mt-2 h-12 w-full rounded-sm" />
                <div className="mt-3 flex gap-4">
                  <Skeleton className="h-3 w-14" />
                  <Skeleton className="h-3 w-24" />
                  <Skeleton className="h-3 w-20" />
                </div>
              </li>
            ))}
          </ul>
        </LoadingState>
      )}
      {reports.status === "error" && (
        <ErrorState error={reports.error} onRetry={reports.reload} />
      )}
      {reports.status === "success" && reports.data.length === 0 && (
        <EmptyState
          title={status === "open" ? "Nothing to review." : "No reports here."}
          hint={status === "open" ? "New reports appear here." : undefined}
        />
      )}
      {reports.status === "success" && reports.data.length > 0 && (
        <>
          <p className="mb-2 font-mono text-[11px] text-muted-foreground">
            {plural(reports.data.length, "report")}
          </p>
          <ul className="divide-y divide-dashed divide-border border-y border-dashed border-border">
            {reports.data.map((report) => (
              <li key={report.id}>
                <ReportRow report={report} onDone={changed} />
              </li>
            ))}
          </ul>
        </>
      )}
    </PageColumn>
  );
}

function ReportRow({ report, onDone }: Readonly<{ report: Report; onDone: () => void }>) {
  const [busy, setBusy] = useState<ReportAction | null>(null);
  const [confirm, setConfirm] = useState<ReportAction | null>(null);
  const open = report.status === "open";
  const comment = report.comment;

  async function act(action: ReportAction) {
    setBusy(action);
    try {
      const { closed } = await adminBlogApi.resolveReport(report.id, action);
      toast.success(
        action === "dismiss"
          ? `Dismissed (${plural(closed, "report")} closed)`
          : `${ACTION_TEXT[action]} · ${plural(closed, "report")} closed`,
      );
      onDone();
    } catch (error) {
      toast.error(errorMessage(error, "Could not resolve the report"));
    } finally {
      setBusy(null);
      setConfirm(null);
    }
  }

  const destructive: ReportAction | null = comment
    ? comment.deleted
      ? null
      : "remove_comment"
    : report.post.published
      ? "unpublish_post"
      : null;

  return (
    <article className="py-4">
      <p className="flex flex-wrap items-center gap-x-2 gap-y-1 font-mono text-[11px] text-muted-foreground">
        <Badge variant={open ? "notice" : "tag"}>{report.status}</Badge>
        <span className="text-foreground">{reasonLabel(report.reason)}</span>
        <span>· {comment ? "comment" : "post"} ·</span>
        <span>by @{report.reporter}</span>
        <time dateTime={report.created_at} title={formatDate(report.created_at, true)}>
          · {formatRelative(report.created_at)}
        </time>
        {open && report.open_for_target > 1 && (
          <span className="text-destructive">· {report.open_for_target} open reports on this</span>
        )}
      </p>

      <Link
        href={comment ? `${postHref(report.post)}#comment-${comment.id}` : postHref(report.post)}
        className="mt-2 block text-[14px] text-foreground hover:underline"
      >
        {report.post.title}
        {!report.post.published && (
          <span className="ml-2 font-mono text-[11px] text-muted-foreground">(draft)</span>
        )}
      </Link>

      {comment && (
        <div className="mt-2 rounded-sm border border-border bg-muted/30 px-3 py-2">
          <p className="mb-1 font-mono text-[11px] text-muted-foreground">
            @{comment.author ?? "deleted"} wrote:
          </p>
          {comment.deleted || comment.text === null ? (
            <p className="font-mono text-[12px] italic text-muted-foreground">[comment deleted]</p>
          ) : (
            <CommentMarkdown text={comment.text} />
          )}
        </div>
      )}

      {report.note && (
        <p className="mt-2 text-[12px] text-muted-foreground">
          <span className="font-mono">note:</span> {report.note}
        </p>
      )}

      <div className="mt-3 flex flex-wrap items-center gap-4">
        {open ? (
          confirm ? (
            <>
              <span className="font-mono text-[11px] text-muted-foreground">
                {confirm === "remove_comment" ? "remove this comment?" : "unpublish this post?"}
              </span>
              <button
                type="button"
                disabled={busy !== null}
                onClick={() => void act(confirm)}
                className="font-mono text-[11px] text-destructive hover:underline"
              >
                {busy ? "working…" : "yes"}
              </button>
              <button type="button" onClick={() => setConfirm(null)} className={control}>
                no
              </button>
            </>
          ) : (
            <>
              <button type="button" disabled={busy !== null} onClick={() => void act("dismiss")} className={control}>
                {busy === "dismiss" ? "dismissing…" : "dismiss"}
              </button>
              {destructive && (
                <button
                  type="button"
                  disabled={busy !== null}
                  onClick={() => setConfirm(destructive)}
                  className={cn(control, "hover:text-destructive")}
                >
                  {destructive === "remove_comment" ? "remove comment" : "unpublish post"}
                </button>
              )}
            </>
          )
        ) : (
          <span className="font-mono text-[11px] text-muted-foreground">
            {report.status === "dismissed" ? "dismissed" : (ACTION_TEXT[report.action ?? ""] ?? "actioned")}
            {report.resolved_at && ` · ${formatRelative(report.resolved_at)}`}
          </span>
        )}
      </div>
    </article>
  );
}
